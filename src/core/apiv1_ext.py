# API v1 — расширение под макеты приложения (декабрь 2026):
#   • /app/config, /legal/{kind}            — ссылки (поддержка, оферта, политика), способы оплаты, лимиты
#   • /tariffs (+ поля), /purchases/*        — расчёт цены на сервере, единый объект покупки, повтор и отмена
#   • /referrals/* (+ поля)                  — уровень, ставка, прогресс, заработок за месяц, история выводов
#   • /family/invites/*                      — приглашение по email / Telegram с подтверждением, сроком и отменой
#   • /tasks (+ поля), /tasks/rules          — тип, срок, остаток, прогресс, статус награды, правила зачёта VPN
#   • /servers, /servers/favorites           — каталог серверов подписки со стабильными ID и избранным
#   • /auth/telegram/*, /account/*, /auth/sessions, /auth/recovery — вход через Telegram Desktop (бот),
#     привязка/отвязка email и Telegram, восстановление, управление сессиями
#   • /subscription (+ sync, config_version) — единые статусы, перевыпуск, поколение конфигурации, когда повторить
# Роуты старого apiv1.py не меняются: всё новое — дополнительные поля и методы.
from __future__ import annotations

import hashlib
import json
import re
import secrets
import time
import urllib.parse
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Path, Query, Request
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field

try:
    from . import apiv1 as v1  # type: ignore
    from . import apiv1_app as appx  # type: ignore
    from . import apiv1_auth as tokens  # type: ignore
    from . import apiv1_store as store  # type: ignore
except ImportError:  # pragma: no cover
    import apiv1 as v1  # type: ignore
    import apiv1_app as appx  # type: ignore
    import apiv1_auth as tokens  # type: ignore
    import apiv1_store as store  # type: ignore

PREFIX = v1.PREFIX
_err = v1._err

# ── схема ──
SCHEMA = """
CREATE TABLE IF NOT EXISTS family_invites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id TEXT NOT NULL,
    owner_id INTEGER NOT NULL,
    target_kind TEXT NOT NULL,              -- email | telegram
    target TEXT NOT NULL,                   -- email (нижний регистр) / username без @ / telegram id
    target_user_id INTEGER,                 -- найденный пользователь (если уже есть)
    code TEXT NOT NULL UNIQUE,              -- одноразовый код приглашения (в ссылке и письме)
    status TEXT NOT NULL DEFAULT 'pending', -- pending | accepted | declined | canceled | expired
    delivery TEXT,                          -- email | telegram | none (человека ещё нет — только ссылка)
    sends INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    sent_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    answered_at TEXT,
    accepted_user_id INTEGER
);
CREATE INDEX IF NOT EXISTS idx_family_invites_owner ON family_invites(owner_id, status);
CREATE INDEX IF NOT EXISTS idx_family_invites_target ON family_invites(project_id, target_kind, target, status);

CREATE TABLE IF NOT EXISTS app_tg_logins (
    id TEXT PRIMARY KEY,                    -- login_id
    project_id TEXT NOT NULL,
    code_hash TEXT NOT NULL UNIQUE,         -- код в ссылке на бота (start=login_<code>)
    poll_hash TEXT NOT NULL,                -- секрет опроса (знает только приложение)
    purpose TEXT NOT NULL,                  -- login | link
    user_id INTEGER,                        -- link: чей аккаунт привязываем
    telegram_id INTEGER,
    telegram_username TEXT,
    status TEXT NOT NULL DEFAULT 'pending', -- pending | confirmed | denied | expired | used | conflict
    device TEXT,
    created_at REAL NOT NULL,
    expires_at REAL NOT NULL,
    answered_at REAL
);

CREATE TABLE IF NOT EXISTS app_favorite_servers (
    user_id INTEGER NOT NULL,
    server_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, server_id)
);

CREATE TABLE IF NOT EXISTS app_purchase_cancels (
    payment_id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    canceled_at TEXT NOT NULL
);
"""

_ready = False
HELPERS: dict[str, Any] = {}


def ensure_schema(db: Any) -> None:
    global _ready
    if _ready:
        return
    conn = db.connect()
    conn.executescript(SCHEMA)
    cols = {r[1] for r in conn.execute("PRAGMA table_info(tasks)").fetchall()}
    for col, typ in (("starts_at", "TEXT"), ("ends_at", "TEXT"), ("repeat", "TEXT")):
        if cols and col not in cols:
            conn.execute(f"ALTER TABLE tasks ADD COLUMN {col} {typ}")
    cols = {r[1] for r in conn.execute("PRAGMA table_info(vpn_sessions)").fetchall()}
    if cols and "mode" not in cols:
        conn.execute("ALTER TABLE vpn_sessions ADD COLUMN mode TEXT")
    conn.commit()
    _ready = True


INVITE_TTL_DAYS = 7
INVITE_RESEND_LIMIT = (3, 3600)
INVITE_CREATE_LIMIT = (20, 86400)
TG_LOGIN_TTL = 300
PAY_LINK_TTL_MIN = 60           # ссылка ЮKassa: показываем «открыть снова» не дольше часа (дальше — новый платёж)
SERVERS_CACHE_SEC = 60
_EMAIL_RE = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,190}\.[a-z]{2,24}$", re.I)
_TG_USER_RE = re.compile(r"^@?([A-Za-z][A-Za-z0-9_]{3,31})$")

PURCHASE_TYPES = {"subscription": "subscription", "renewal": "subscription", "devices": "devices", "hwid_slots": "devices"}

# регион по коду страны (ISO-3166 alpha-2)
_REGIONS = {
    "europe": {"AT", "BE", "BG", "CH", "CY", "CZ", "DE", "DK", "EE", "ES", "FI", "FR", "GB", "GR", "HR", "HU", "IE", "IS",
               "IT", "LT", "LU", "LV", "MD", "MT", "NL", "NO", "PL", "PT", "RO", "RS", "SE", "SI", "SK", "UA", "AL", "BA",
               "ME", "MK"},
    "cis": {"RU", "BY", "KZ", "KG", "UZ", "TJ", "TM", "AM", "AZ", "GE"},
    "asia": {"TR", "AE", "IL", "IN", "JP", "KR", "SG", "HK", "TW", "TH", "VN", "MY", "ID", "PH", "CN", "SA", "QA"},
    "america": {"US", "CA", "MX", "BR", "AR", "CL", "CO", "PE"},
    "oceania": {"AU", "NZ"},
    "africa": {"ZA", "EG", "MA", "NG", "KE"},
}
_COUNTRY_RU = {
    "DE": "Германия", "NL": "Нидерланды", "FI": "Финляндия", "FR": "Франция", "GB": "Великобритания", "PL": "Польша",
    "SE": "Швеция", "CH": "Швейцария", "AT": "Австрия", "CZ": "Чехия", "LV": "Латвия", "LT": "Литва", "EE": "Эстония",
    "RU": "Россия", "KZ": "Казахстан", "TR": "Турция", "AE": "ОАЭ", "US": "США", "CA": "Канада", "JP": "Япония",
    "SG": "Сингапур", "HK": "Гонконг", "IT": "Италия", "ES": "Испания", "NO": "Норвегия", "BY": "Беларусь",
    "AM": "Армения", "GE": "Грузия", "MD": "Молдова", "RO": "Румыния", "BG": "Болгария", "HU": "Венгрия",
    "UA": "Украина", "IL": "Израиль", "IN": "Индия", "KR": "Южная Корея", "DK": "Дания", "BE": "Бельгия",
    "PT": "Португалия", "IE": "Ирландия", "RS": "Сербия", "GR": "Греция", "UZ": "Узбекистан", "KG": "Киргизия",
}


def _flag(cc: str) -> str:
    cc = (cc or "").upper()
    if len(cc) != 2 or not cc.isalpha() or cc == "XX":
        return "🌐"
    return chr(0x1F1E6 + ord(cc[0]) - 65) + chr(0x1F1E6 + ord(cc[1]) - 65)


def _cc_from_flag(text: str) -> str:
    chars = [c for c in text if 0x1F1E6 <= ord(c) <= 0x1F1FF]
    if len(chars) >= 2:
        return chr(ord(chars[0]) - 0x1F1E6 + 65) + chr(ord(chars[1]) - 0x1F1E6 + 65)
    return ""


def _region(cc: str) -> str:
    cc = (cc or "").upper()
    return next((r for r, s in _REGIONS.items() if cc in s), "other")


def _sha(s: str) -> str:
    return hashlib.sha256(s.encode()).hexdigest()


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


class PurchaseQuoteIn(BaseModel):
    # subscription — купить, renewal — продлить (то же самое на сервере: срок прибавляется к текущему),
    # devices / hwid_slots — добавить устройства (слоты HWID) к активной подписке на months
    type: str = Field("subscription", max_length=16)
    tariff_code: Optional[str] = Field(None, max_length=32, pattern=r"^[A-Za-z0-9_:\-]+$")
    months: Optional[int] = Field(None, ge=1, le=12)
    devices: Optional[int] = Field(None, ge=1, le=100)        # итоговое число устройств (подписка/продление)
    extra_devices: Optional[int] = Field(None, ge=0, le=100)  # сверх пакета (подписка) или сколько добавить (devices)
    use_referral_balance: bool = False
    method: Optional[str] = Field(None, max_length=16)       # sbp | card | sberpay; не задан — любой включённый


class FamilyInviteCreateIn(BaseModel):
    email: Optional[str] = Field(None, max_length=254)
    telegram_username: Optional[str] = Field(None, max_length=40)
    telegram_id: Optional[int] = Field(None, ge=1, le=2 ** 62)


class TgLoginStartIn(BaseModel):
    device: Optional[str] = Field(None, max_length=80)   # «Windows · OEV Desktop» — покажем в боте


class TgPollIn(BaseModel):
    login_id: str = Field(..., min_length=8, max_length=64)
    poll_token: str = Field(..., min_length=16, max_length=128)


class TgLinkCompleteIn(TgPollIn):
    merge: bool = False


class EmailSendIn(BaseModel):
    email: str = Field(..., min_length=3, max_length=254)


class EmailLinkIn(BaseModel):
    email: str = Field(..., min_length=3, max_length=254)
    code: str = Field(..., min_length=4, max_length=12)
    merge: bool = False


class FavoritesIn(BaseModel):
    ids: list[str] = Field(default_factory=list, max_length=200)


def build_ext_router(core: Any) -> APIRouter:
    db = core.db

    def gate(request: Request, x_app_key: Optional[str] = Header(None, alias="X-App-Key")) -> None:
        appx.ensure_schema()
        ensure_schema(db)
        pid = db.pid()
        if not appx.api_enabled(pid):
            raise _err(503, "API приложения выключено", "api_disabled")
        kid = appx.check_key(x_app_key, pid) if x_app_key else None
        if (x_app_key or appx.key_required(pid)) and not kid:
            raise HTTPException(401, detail={"message": "Неверный ключ приложения — обновите приложение",
                                             "code": "app_key_invalid"})
        request.state.app_key_id = kid

    r = APIRouter(prefix=PREFIX, tags=["api-v1"], dependencies=[Depends(gate)])

    def _principal(authorization: Optional[str]) -> dict[str, Any]:
        raw = (authorization or "").strip()
        if not raw.lower().startswith("bearer "):
            raise HTTPException(401, detail={"message": "Нужен токен: Authorization: Bearer <access_token>",
                                             "code": "token_missing"}, headers={"WWW-Authenticate": "Bearer"})
        try:
            claims = tokens.verify_access(raw[7:].strip())
        except tokens.AuthError as e:
            raise HTTPException(e.status, detail={"message": e.message, "code": e.code})
        user = core.get_user(claims["user_id"])
        if not user:
            raise HTTPException(401, detail={"message": "Пользователь не найден", "code": "session_revoked"})
        if not core.same_project(user):
            raise HTTPException(401, detail={"message": "Токен выдан другому проекту", "code": "wrong_project"})
        return {"user": user, "sid": claims["sid"]}

    def session_dep(authorization: Optional[str] = Header(None)) -> dict[str, Any]:
        return _principal(authorization)

    def auth(authorization: Optional[str] = Header(None)) -> dict[str, Any]:
        user = _principal(authorization)["user"]
        if user.get("is_banned"):
            raise _err(403, "Аккаунт заблокирован", "account_banned")
        return user

    def auth_optional(authorization: Optional[str] = Header(None)) -> Optional[dict[str, Any]]:
        if not (authorization or "").strip():
            return None
        try:
            return _principal(authorization)["user"]
        except HTTPException:
            return None

    def auth_channel(user: dict = Depends(auth)) -> dict[str, Any]:
        if user.get("telegram_id") and core.channel_required() and not core._check_channel_membership(user):
            raise HTTPException(403, detail={"message": f"Подпишитесь на канал {core.P().name}, чтобы продолжить",
                                             "code": "channel_required", "channel_url": core.P().channel_url})
        return user

    def _limit(key: str, rule: tuple[int, int]) -> None:
        ok, retry = core.ratelimit.rate_limit(key, rule[0], rule[1])
        if not ok:
            raise HTTPException(429, detail={"message": f"Слишком часто. Повторите через {retry} сек.",
                                             "code": "rate_limited", "retry_after_seconds": retry})

    def _fresh(user: dict[str, Any]) -> dict[str, Any]:
        return core.get_user(int(user["id"])) or user

    def _wrap_core(e: HTTPException, fallback: str) -> HTTPException:
        d = e.detail if isinstance(e.detail, dict) else {"message": str(e.detail)}
        return HTTPException(e.status_code, detail={**d, "code": d.get("code") or fallback})

    # ═════════════ ссылки, способы оплаты, лимиты ═════════════

    def _links() -> dict[str, Optional[str]]:
        p = core.P()
        site = (p.site_url or p.miniapp_url or "").rstrip("/")
        sup = (p.support_url or "").strip()
        tg_support = sup if sup.startswith(("https://t.me/", "tg://")) else (
            f"https://t.me/{p.bot_username}" if p.bot_username else None)
        return {
            "support_telegram": tg_support,                                  # чат поддержки в Telegram
            "support_url": (sup if sup and not sup.startswith(("https://t.me/", "tg://")) else
                            (f"{site}/support" if site else None)),           # поддержка на сайте
            "terms_url": f"{site}/legal/offer" if site else None,            # условия использования (= оферта)
            "offer_url": f"{site}/legal/offer" if site else None,
            "privacy_url": f"{site}/legal/privacy" if site else None,
            "channel_url": p.channel_url or None,
            "site_url": site or None,
            "bot_url": f"https://t.me/{p.bot_username}" if p.bot_username else None,
        }

    def _methods(request: Request) -> list[dict[str, Any]]:
        out = []
        for m in core.pay_methods(core.app_source(request)):
            if m.get("id") == "tg_stars":
                continue  # Stars — только внутри Telegram
            out.append({"id": m["id"], "title": m.get("title") or m["id"], "enabled": bool(m.get("enabled")),
                        "min_amount": store._num(core.provider_min_rub(str(m["id"]))), "currency": "RUB",
                        "provider": "yookassa", "can_save_for_autopay": m["id"] in ("card", "sberpay", "sbp")})
        return out

    @r.get("/app/config")
    def app_config(request: Request, user: Optional[dict] = Depends(auth_optional)) -> dict[str, Any]:
        """всё, что клиенту нужно до входа: ссылки, способы оплаты, лимиты, включённые разделы."""
        p = core.P()
        meta = core.get_plans_meta()
        try:
            import autopay as _ap  # type: ignore
            autopay_on = _ap.available()
        except Exception:  # noqa: BLE001
            autopay_on = False
        return {
            "project": {"id": p.id, "name": p.name},
            "links": _links(),
            "payments": {"provider": "yookassa", "currency": "RUB", "methods": _methods(request),
                         "return_url_template": appx.return_url_template() or None},
            "limits": {"min_devices": core.plan_min_devices(), "default_devices": core.plan_default_devices(),
                       "max_devices": core.MAX_PLAN_DEVICES, "months": list(core.fulfillment.SUB_PERIODS),
                       "device_addon_months": list(core.fulfillment.DEVICE_ADDON_MONTHS),
                       "max_family_members": core.family.max_members(p.id, int(user["id"]) if user else None),
                       "min_withdraw": store._num(core.services.MIN_WITHDRAW_RUB)},
            "features": {"family": True, "referrals": True, "tasks": True, "whitelist": appx.whitelist_included(),
                         "autopay": autopay_on, "trial": bool(meta.get("trial_enabled")),
                         "channel_required": bool(meta.get("channel_required"))},
            "trial": {"days": meta.get("trial_days"), "devices": meta.get("trial_devices"),
                      "traffic_gb": meta.get("trial_traffic_gb")} if meta.get("trial_enabled") else None,
        }

    @r.get("/legal/{kind}")
    def legal(kind: str = Path(..., pattern=r"^(offer|privacy|terms)$")) -> dict[str, Any]:
        docs = core.app_legal()
        key = "offer" if kind in ("offer", "terms") else "privacy"
        title = {"offer": "Публичная оферта", "terms": "Условия использования", "privacy": "Политика конфиденциальности"}[kind]
        links = _links()
        return {"kind": kind, "title": title, "text": docs.get(key) or "",
                "url": links["privacy_url"] if key == "privacy" else links["offer_url"]}

    # ═════════════ тарифы ═════════════

    def _tariff_rows() -> list[dict[str, Any]]:
        return db.fetchall("SELECT * FROM tariffs WHERE is_active = 1 AND project_id = ? ORDER BY sort_order, period_days, code",
                           (db.pid(),))

    def _availability(user: Optional[dict[str, Any]]) -> tuple[bool, Optional[str]]:
        if not user:
            return True, None
        if user.get("is_banned"):
            return False, "account_banned"
        sub = store.current_subscription(int(user["id"]))
        if sub and sub.get("no_renew"):
            return False, "no_renew"
        if sub and store.state_of(user, sub) == "disabled":
            return False, "subscription_disabled"
        return True, None

    @r.get("/tariffs/full")
    def tariffs_full(request: Request, user: Optional[dict] = Depends(auth_optional)) -> dict[str, Any]:
        """тарифы с устройствами, ценой доп. устройства, лимитами, белыми списками, скоростью и доступностью."""
        meta = core.get_plans_meta()
        pack = core.plan_min_devices()
        avail, why = _availability(_fresh(user) if user else None)
        speed = (db.get_setting("tariff_speed_mbps", "") or "").strip()
        traffic_gb = meta.get("paid_traffic_gb")
        fam_locked = bool(user and core.family_owner_for(_fresh(user)) is not None)
        items = []
        for t in _tariff_rows():
            m = int(t.get("months") or 1)
            disc = None
            if user:
                try:
                    q = core._compute_order_price(_fresh(user), core.CreatePaymentBody(months=m, purpose="subscription"))
                    disc = {"percent": q.get("discount_percent") or 0, "price": store._num(q["price"]),
                            "full_price": store._num(q.get("full_price") or q["price"])}
                except HTTPException:
                    disc = None
            items.append({
                "code": t["code"], "title": t["title"], "months": m, "period_days": int(t["period_days"]),
                "price": store._num(t["price"]), "price_per_month": store._num(float(t["price"]) / max(1, m)),
                "currency": t.get("currency") or "RUB",
                "base_devices": pack, "extra_device_price_per_month": store._num(meta["extra_device_price"]),
                "device_prices": meta.get("device_prices") or {},
                "min_devices": pack, "max_devices": core.MAX_PLAN_DEVICES,
                "traffic_limit_gb": traffic_gb or None,  # null — без лимита
                "speed_limit_mbps": int(speed) if speed.isdigit() else None,  # null — без ограничения
                "whitelist_available": appx.whitelist_included(),
                "your_price": disc,  # с персональной скидкой (только с токеном)
                "available": avail, "unavailable_reason": why,
                "devices_locked": fam_locked,  # гость семьи продлевает общую подписку на её число устройств
            })
        return {"tariffs": items, "currency": "RUB", "price_formula":
                "цена периода за пакет base_devices; каждое устройство сверх пакета — extra_device_price_per_month × месяцы "
                "(точная сумма — POST /purchases/quote)"}

    # ═════════════ покупки ═════════════

    def _body_from(q: PurchaseQuoteIn, fresh: dict[str, Any], source: str = "web") -> Any:
        typ = PURCHASE_TYPES.get((q.type or "subscription").strip().lower())
        if not typ:
            raise _err(422, "type: subscription | renewal | devices | hwid_slots", "bad_type")
        months = q.months
        if q.tariff_code:
            t = db.fetchone("SELECT * FROM tariffs WHERE code = ? AND project_id = ? AND is_active = 1", (q.tariff_code, db.pid()))
            if not t:
                raise _err(404, "Тариф не найден", "tariff_not_found")
            months = int(t.get("months") or 1)
        months = int(months or 1)
        pack = core.plan_min_devices()
        if typ == "subscription":
            extra = q.extra_devices if q.extra_devices is not None else max(0, int(q.devices or pack) - pack)
            body = core.CreatePaymentBody(months=months, purpose="subscription", extra_devices=int(extra),
                                          use_referral_balance=bool(q.use_referral_balance))
        else:
            add = int(q.extra_devices or q.devices or 0)
            if add <= 0:
                raise _err(422, "Сколько устройств добавить: extra_devices ≥ 1", "bad_devices")
            sub = db.fetchone("SELECT id FROM subscriptions WHERE user_id = ? AND status = 'Active' AND type != 'trial' "
                              "ORDER BY id DESC LIMIT 1", (core.devices_target_user_id(fresh),))
            if not sub:
                raise _err(409, "Устройства добавляются к активной платной подписке", "no_subscription")
            body = core.CreatePaymentBody(months=months, purpose="devices", extra_devices=add, subscription_id=int(sub["id"]),
                                          use_referral_balance=bool(q.use_referral_balance))
        body.method = _pick_method(q.method, source)
        return body

    def _pick_method(want: Optional[str], source: str) -> str:
        ms = [m for m in core.pay_methods(source) if m.get("enabled") and m["id"] != "tg_stars"]
        if want:
            if not any(m["id"] == want for m in ms):
                raise _err(422, "Способ оплаты недоступен", "method_unavailable")
            return want
        if not ms:
            raise _err(503, "Оплата сейчас недоступна", "payments_unavailable")
        return str(ms[0]["id"])

    def _quote(fresh: dict[str, Any], q: PurchaseQuoteIn, source: str) -> dict[str, Any]:
        body = _body_from(q, fresh, source)
        try:
            c = core._compute_order_price(fresh, body)
        except HTTPException as e:
            raise _wrap_core(e, "quote_error")
        prev = core._referral_preview(int(fresh["id"]), c["price"], body.method, bool(body.use_referral_balance))
        full = float(c.get("full_price") or c["price"])
        return {
            "type": (q.type or "subscription").lower(), "purpose": c["purpose"], "months": int(c["months"]),
            "devices_total": c.get("devices_total"), "extra_devices": int(c.get("extra") or 0),
            "base_price": store._num(c.get("base_price") or 0) if c.get("base_price") is not None else None,
            "devices_price": store._num(c.get("devices_price") or 0) if c.get("devices_price") is not None else None,
            "full_price": store._num(full), "discount_percent": c.get("discount_percent") or 0,
            "discount_amount": store._num(max(0.0, full - float(c["price"]))), "price": store._num(c["price"]),
            "referral_applied": store._num(prev["referral_applied"]), "amount": store._num(prev["charge"]),
            "currency": "RUB", "method": body.method, "min_amount": store._num(prev["provider_min"]),
            "devices_locked": bool(c.get("devices_locked")), "family_member": c.get("family_sub_id") is not None,
        }

    @r.post("/purchases/quote")
    def purchase_quote(body: PurchaseQuoteIn, request: Request, user: dict = Depends(auth)) -> dict[str, Any]:
        """итоговая сумма считается только на сервере: период × устройства, скидка, реферальный баланс."""
        return _quote(_fresh(user), body, core.app_source(request))

    def _canceled(payment_id: str) -> bool:
        return db.fetchone("SELECT 1 AS x FROM app_purchase_cancels WHERE payment_id = ?", (payment_id,)) is not None

    def _purchase_view(p: dict[str, Any]) -> dict[str, Any]:
        raw = str(p.get("status") or "")
        created = store.parse_iso(p.get("created_at"))
        link_exp = created + timedelta(minutes=PAY_LINK_TTL_MIN) if created else None
        if raw == "paid":
            st = "succeeded"
        elif raw in ("pending", "processing"):
            if _canceled(p["payment_id"]):
                st = "canceled"
            elif link_exp and link_exp <= _now():
                st = "expired"
            else:
                st = "pending"
        elif raw == "refunded":
            st = "refunded"
        else:
            st = "canceled" if "user_canceled" in str(p.get("error") or "") else "failed"
        purpose = p.get("purpose") or "subscription"
        typ = "devices" if purpose == "devices" else ("renewal" if purpose == "extend" else "subscription")
        out: dict[str, Any] = {
            "purchase_id": p["payment_id"], "type": typ, "purpose": purpose, "status": st,
            "amount": store._num(p.get("amount") or 0), "currency": p.get("currency") or "RUB",
            "full_price": store._num(p.get("full_price") or p.get("amount") or 0) if "full_price" in p else None,
            "referral_applied": store._num(p.get("referral_applied") or 0),
            "months": int(p.get("months") or 1),
            "devices": int(p.get("plan_devices") or 0) + int(p.get("extra_devices") or 0) if purpose != "devices" else None,
            "extra_devices": int(p.get("extra_devices") or 0),
            "method": p.get("method"),
            "payment_url": p.get("pay_url") if st == "pending" else None,
            "return_deep_link": (appx.return_url_template() or "").replace("{payment_id}", p["payment_id"]) or None,
            "created_at": store.iso_z(p.get("created_at")),
            "expires_at": _iso(link_exp) if link_exp and st == "pending" else None,
            "paid_at": store.iso_z(p.get("paid_at")),
            "error": (p.get("error") or None) if st == "failed" else None,
            "can_reopen": st in ("pending", "expired", "canceled", "failed"),
            "can_cancel": st == "pending",
            "subscription_expires_at": None,
            "retry_after_seconds": None,
        }
        if st == "succeeded":
            sub = store.current_subscription(int(p["user_id"]))
            out["subscription_expires_at"] = store.iso_z((sub or {}).get("expires_at"))
            job = store.pending_job(int(p["user_id"]))
            if job:  # ключ ещё выдаётся в Remnawave — когда повторить GET /subscription
                due = store.parse_iso(job.get("run_after"))
                out["retry_after_seconds"] = max(store.RETRY_AFTER_SECONDS,
                                                 int((due - _now()).total_seconds()) + 1 if due else 0)
        return out

    def _own_payment(purchase_id: str, user: dict[str, Any]) -> dict[str, Any]:
        p = core.fulfillment.get_payment(purchase_id)
        if not p or int(p["user_id"]) != int(user["id"]):
            raise _err(404, "Покупка не найдена", "purchase_not_found")
        return p

    @r.post("/purchases", status_code=201)
    def purchase_create(body: PurchaseQuoteIn, request: Request, user: dict = Depends(auth_channel)) -> JSONResponse:
        """купить / продлить / добавить устройства (HWID-слоты). Ответ — объект покупки со ссылкой на оплату."""
        fresh = _fresh(user)
        uid = int(fresh["id"])
        _limit(f"v1pay:{uid}", v1.PAY_LIMIT)
        if not fresh.get("terms_accepted_at"):
            raise _err(403, "Сначала примите условия оферты и политику конфиденциальности (POST /users/me/terms)",
                       "terms_not_accepted")
        req = _body_from(body, fresh, core.app_source(request))
        tpl = appx.return_url_template()
        if tpl:
            request.state.pay_return_url = tpl
        try:
            res = core.app_payment_create(req, request, fresh)
        except HTTPException as e:
            raise _wrap_core(e, "payment_error")
        p = core.fulfillment.get_payment(res["payment_id"]) or {}
        p = {**p, "full_price": res.get("full_price") or res.get("amount")}
        return JSONResponse(status_code=201, content=_purchase_view(p))

    @r.get("/purchases")
    def purchases_list(limit: int = Query(20, ge=1, le=100), user: dict = Depends(auth)) -> dict[str, Any]:
        rows = db.fetchall("SELECT * FROM payments WHERE user_id = ? AND provider != 'balance' ORDER BY id DESC LIMIT ?",
                           (int(user["id"]), int(limit)))
        return {"items": [_purchase_view(p) for p in rows]}

    @r.get("/purchases/{purchase_id}")
    def purchase_get(purchase_id: str = Path(..., min_length=1, max_length=64, pattern=r"^[A-Za-z0-9_\-]+$"),
                     user: dict = Depends(auth)) -> dict[str, Any]:
        p = _own_payment(purchase_id, user)
        if p["status"] == "pending":
            ok, _ = core.ratelimit.rate_limit(f"paycheck:{purchase_id}", *v1.PAY_STATUS_LIMIT)
            if ok:
                try:
                    core.fulfillment.confirm_via_provider(purchase_id)
                except Exception as exc:  # noqa: BLE001
                    print(f"[api-v1] статус {purchase_id}: {type(exc).__name__}: {exc}", flush=True)
                p = core.fulfillment.get_payment(purchase_id) or p
        return _purchase_view(p)

    @r.post("/purchases/{purchase_id}/cancel")
    def purchase_cancel(purchase_id: str = Path(..., min_length=1, max_length=64, pattern=r"^[A-Za-z0-9_\-]+$"),
                        user: dict = Depends(auth)) -> dict[str, Any]:
        """человек передумал: покупка больше не показывается как ожидающая. Если он всё же оплатит по старой
        ссылке, оплата будет засчитана (деньги не потеряются)."""
        p = _own_payment(purchase_id, user)
        if p["status"] not in ("pending", "processing"):
            raise _err(409, "Отменить можно только неоплаченную покупку", "not_pending")
        db.execute("INSERT OR IGNORE INTO app_purchase_cancels (payment_id, user_id, canceled_at) VALUES (?, ?, ?)",
                   (purchase_id, int(user["id"]), db.utcnow_iso()))
        return _purchase_view(core.fulfillment.get_payment(purchase_id) or p)

    @r.post("/purchases/{purchase_id}/reopen")
    def purchase_reopen(request: Request,
                        purchase_id: str = Path(..., min_length=1, max_length=64, pattern=r"^[A-Za-z0-9_\-]+$"),
                        user: dict = Depends(auth_channel)) -> JSONResponse:
        """открыть оплату снова: ссылка ещё живая — та же; истекла/отменена — новый платёж с теми же параметрами."""
        p = _own_payment(purchase_id, user)
        view = _purchase_view(p)
        if view["status"] == "succeeded":
            raise _err(409, "Уже оплачено", "already_paid")
        if view["status"] == "pending" and p.get("pay_url"):
            return JSONResponse(status_code=200, content=view)
        db.execute("DELETE FROM app_purchase_cancels WHERE payment_id = ?", (purchase_id,))
        purpose = p.get("purpose") or "subscription"
        q = PurchaseQuoteIn(type="devices" if purpose == "devices" else "subscription", months=int(p.get("months") or 1),
                            extra_devices=int(p.get("extra_devices") or 0),
                            use_referral_balance=float(p.get("referral_applied") or 0) > 0, method=p.get("method"))
        return purchase_create(q, request, user)

    # ═════════════ рефералы ═════════════

    def _ref_full(fresh: dict[str, Any]) -> dict[str, Any]:
        rl = core.reflevels
        uid = int(fresh["id"])
        active = rl.active_referrals(uid)
        lv = rl.level_for(active)
        nxt = rl.next_level(active)
        rate = rl.effective_rate(fresh, active)
        earn = rl.earnings(uid)
        cur_min = int(lv.get("min") or 0)
        target = int(nxt["min"]) if nxt else None
        progress = None
        if nxt:
            span = max(1, int(nxt["min"]) - cur_min)
            progress = {"current": active, "target": target, "left": max(0, target - active),
                        "percent": int(min(100, max(0, (active - cur_min) * 100 / span)))}
        return {
            "invite_link": core.refgo.user_link(fresh) or f"https://t.me/{core.P().bot_username}?start=ref_{uid}",
            "level": {"key": lv["key"], "name": lv["name"], "rate": lv["rate"], "min_active": cur_min},
            "rate_percent": rate, "custom_rate": bool(fresh.get("partner_rate_custom")),
            "next_level": ({"key": nxt["key"], "name": nxt["name"], "rate": nxt["rate"], "min_active": int(nxt["min"])}
                           if nxt else None),
            "progress": progress,
            "stats": {"invited": rl.invited_referrals(uid), "active": active,
                      "earned_total": store._num(earn["total"]), "earned_month": store._num(earn["month"]),
                      "available_to_withdraw": store._num(store.ledger_balance(uid))},
            "levels": [{"key": l["key"], "name": l["name"], "min_active": l["min"], "rate": l["rate"],
                        "gifts_per_month": l["gifts"], "free_month_from_active": l["self_free_from"] or None}
                       for l in rl.levels_public()],
            "active_rule": "активный реферал — приглашённый с действующей платной подпиской (не пробной)",
            "withdraw": {"min_amount": store._num(core.services.MIN_WITHDRAW_RUB), "methods": ["crypto", "sbp"]},
        }

    @r.get("/referrals/me/full")
    def referrals_full(user: dict = Depends(auth)) -> dict[str, Any]:
        return _ref_full(_fresh(user))

    @r.get("/referrals/levels")
    def referrals_levels(user: dict = Depends(auth)) -> dict[str, Any]:
        full = _ref_full(_fresh(user))
        return {"levels": full["levels"], "current": full["level"], "next": full["next_level"]}

    _WD_STATUS = {"pending": "На рассмотрении", "approved": "Одобрена, ждёт перевода", "completed": "Выплачено",
                  "rejected": "Отклонена"}

    @r.get("/referrals/withdrawals")
    def withdrawals_list(limit: int = Query(50, ge=1, le=200), user: dict = Depends(auth)) -> dict[str, Any]:
        rows = db.fetchall("SELECT * FROM withdrawals WHERE user_id = ? ORDER BY id DESC LIMIT ?", (int(user["id"]), int(limit)))
        items = []
        for w in rows:
            s = core.services.serialize_withdrawal(w)
            items.append({"id": s["id"], "amount": store._num(s["amount"]),
                          "method": "crypto" if s["method"] == "usdt_ton" else s["method"],
                          "destination": s.get("address"), "bank": s.get("bank"), "status": s["status"],
                          "status_text": _WD_STATUS.get(s["status"], s["status"]), "reject_reason": s.get("reject_reason"),
                          "refunded": s["refunded"], "tx_hash": s.get("tx_hash"),
                          "created_at": store.iso_z(s.get("created_at")), "approved_at": store.iso_z(s.get("approved_at")),
                          "processed_at": store.iso_z(s.get("processed_at"))})
        return {"items": items}

    # ═════════════ семья: приглашение по email / Telegram ═════════════

    def _owner_guard(fresh: dict[str, Any]) -> int:
        uid = int(fresh["id"])
        if core.family_owner_for(fresh) is not None:
            raise _err(403, "Вы гость семьи — приглашать может только владелец", "family_member")
        if not core.family.has_paid_sub(uid):
            raise _err(409, "Сначала оформите подписку", "no_subscription")
        return uid

    def _expire_invites() -> None:
        db.execute("UPDATE family_invites SET status = 'expired' WHERE status = 'pending' AND expires_at <= ?", (_iso(_now()),))

    def _invite_view(i: dict[str, Any], for_target: bool = False) -> dict[str, Any]:
        out = {"id": int(i["id"]), "status": i["status"], "target_kind": i["target_kind"],
               "target": (f"@{i['target']}" if i["target_kind"] == "telegram" and not str(i["target"]).isdigit() else i["target"]),
               "delivery": i.get("delivery"), "sends": int(i.get("sends") or 1),
               "created_at": store.iso_z(i["created_at"]), "sent_at": store.iso_z(i["sent_at"]),
               "expires_at": store.iso_z(i["expires_at"]), "answered_at": store.iso_z(i.get("answered_at")),
               "invite_link": appx.invite_link(str(i["code"])) if i["status"] == "pending" else None,
               "can_resend": i["status"] in ("pending", "expired"), "can_cancel": i["status"] == "pending"}
        if for_target:
            owner = core.get_user(int(i["owner_id"])) or {}
            out["owner"] = {"user_id": int(i["owner_id"]), "display_name": core._user_label(owner)}
            out.pop("target", None)
            out["code"] = i["code"] if i["status"] == "pending" else None
        return out

    def _find_target(kind: str, target: str) -> Optional[dict[str, Any]]:
        pid = db.pid()
        if kind == "email":
            return db.fetchone("SELECT * FROM users WHERE lower(email) = ? AND project_id = ?", (target, pid))
        if target.isdigit():
            return db.fetchone("SELECT * FROM users WHERE telegram_id = ? AND project_id = ?", (int(target), pid))
        return db.fetchone("SELECT * FROM users WHERE lower(username) = ? AND project_id = ? AND telegram_id IS NOT NULL "
                           "ORDER BY id DESC LIMIT 1", (target.lower(), pid))

    def _deliver(inv: dict[str, Any], owner: dict[str, Any]) -> str:
        """письмо (email) или сообщение бота (Telegram — если человек уже запускал бота). Иначе — только ссылка."""
        p = core.P()
        link = appx.invite_link(str(inv["code"])) or ""
        who = core._user_label(owner)
        exp = store.parse_iso(inv["expires_at"])
        until = exp.astimezone(timezone(timedelta(hours=3))).strftime("%d.%m.%Y") if exp else ""
        if inv["target_kind"] == "email":
            if not core.mailer.is_configured():
                return "none"
            html = (f"<p>{core._esc_html(who)} приглашает вас в семейную подписку {core._esc_html(p.name)}.</p>"
                    f"<p>Код приглашения: <b>{inv['code']}</b></p>"
                    + (f"<p><a href=\"{link}\">Принять приглашение</a></p>" if link else "")
                    + f"<p>Приглашение действует до {until}.</p>")
            ok, err = core.mailer.send(str(inv["target"]), f"Приглашение в семью {p.name}", html=html,
                                       text=f"{who} приглашает вас в семейную подписку {p.name}. Код: {inv['code']}. {link}")
            if not ok:
                print(f"[api-v1] приглашение на {inv['target']}: {err}", flush=True)
            return "email" if ok else "none"
        target = _find_target("telegram", str(inv["target"]))
        if not target or not target.get("telegram_id"):
            return "none"
        kb = {"inline_keyboard": [[{"text": "✅ Принять", "callback_data": f"famacc:{inv['id']}"},
                                   {"text": "✖️ Отклонить", "callback_data": f"famdec:{inv['id']}"}]]}
        res = core.notifier.call("sendMessage", {
            "chat_id": int(target["telegram_id"]), "parse_mode": "HTML", "reply_markup": kb,
            "text": (f"👨‍👩‍👧 <b>{core._esc_html(who)}</b> приглашает вас в семейную подписку {core._esc_html(p.name)}.\n\n"
                     f"Общий лимит устройств, ключ ставится в приложении. Приглашение действует до {until}.")})
        return "telegram" if res is not None else "none"

    @r.post("/family/invites", status_code=201)
    def family_invite_create(body: FamilyInviteCreateIn, user: dict = Depends(auth_channel)) -> JSONResponse:
        fresh = _fresh(user)
        uid = _owner_guard(fresh)
        _limit(f"v1faminv:{uid}", INVITE_CREATE_LIMIT)
        if body.email:
            kind, target = "email", body.email.strip().lower()
            if not _EMAIL_RE.match(target):
                raise _err(400, "Введите корректный email", "bad_email")
            if (fresh.get("email") or "").lower() == target:
                raise _err(400, "Нельзя пригласить себя", "self_invite")
        elif body.telegram_id or body.telegram_username:
            kind = "telegram"
            if body.telegram_id:
                target = str(int(body.telegram_id))
            else:
                m = _TG_USER_RE.match((body.telegram_username or "").strip())
                if not m:
                    raise _err(400, "Укажите Telegram username: @name (5–32 символа)", "bad_username")
                target = m.group(1).lower()
            if target in (str(fresh.get("telegram_id") or ""), str(fresh.get("username") or "").lower()):
                raise _err(400, "Нельзя пригласить себя", "self_invite")
        else:
            raise _err(400, "Передайте email, telegram_username или telegram_id", "target_missing")
        _expire_invites()
        pid = db.pid()
        dup = db.fetchone("SELECT * FROM family_invites WHERE owner_id = ? AND target_kind = ? AND target = ? AND status = 'pending'",
                          (uid, kind, target))
        if dup:
            raise _err(409, "Этому человеку уже отправлено приглашение — повторите отправку или отмените его", "invite_exists")
        live = db.fetchone("SELECT COUNT(*) AS c FROM family_invites WHERE owner_id = ? AND status = 'pending'", (uid,))
        members = db.fetchone("SELECT COUNT(*) AS c FROM family_members WHERE owner_id = ? AND status = 'active'", (uid,))
        cap = core.family.max_members(pid, uid)
        if int((members or {}).get("c") or 0) + int((live or {}).get("c") or 0) >= cap:
            raise _err(409, f"В семье не больше {cap} гостей (с учётом ожидающих приглашений)", "family_full")
        tu = _find_target(kind, target)
        if tu and int(tu["id"]) == uid:
            raise _err(400, "Нельзя пригласить себя", "self_invite")
        if tu and core.family.active_owner_id(int(tu["id"])) == uid:
            raise _err(409, "Этот человек уже в вашей семье", "already_member")
        now = _now()
        code = "FI" + secrets.token_hex(5).upper()
        db.execute("INSERT INTO family_invites (project_id, owner_id, target_kind, target, target_user_id, code, status, "
                   "created_at, sent_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)",
                   (pid, uid, kind, target, int(tu["id"]) if tu else None, code, _iso(now), _iso(now),
                    _iso(now + timedelta(days=INVITE_TTL_DAYS))))
        inv = db.fetchone("SELECT * FROM family_invites WHERE code = ?", (code,)) or {}
        how = _deliver(inv, fresh)
        db.execute("UPDATE family_invites SET delivery = ? WHERE id = ?", (how, int(inv["id"])))
        inv["delivery"] = how
        return JSONResponse(status_code=201, content=_invite_view(inv))

    @r.get("/family/invites")
    def family_invites(user: dict = Depends(auth)) -> dict[str, Any]:
        _expire_invites()
        rows = db.fetchall("SELECT * FROM family_invites WHERE owner_id = ? AND (status = 'pending' OR created_at > ?) "
                           "ORDER BY id DESC LIMIT 50", (int(user["id"]), _iso(_now() - timedelta(days=30))))
        return {"items": [_invite_view(i) for i in rows],
                "pending": sum(1 for i in rows if i["status"] == "pending"), "ttl_days": INVITE_TTL_DAYS}

    def _own_invite(invite_id: int, user: dict[str, Any]) -> dict[str, Any]:
        inv = db.fetchone("SELECT * FROM family_invites WHERE id = ? AND owner_id = ?", (int(invite_id), int(user["id"])))
        if not inv:
            raise _err(404, "Приглашение не найдено", "invite_not_found")
        return inv

    @r.post("/family/invites/{invite_id}/resend")
    def family_invite_resend(invite_id: int = Path(..., ge=1), user: dict = Depends(auth_channel)) -> dict[str, Any]:
        fresh = _fresh(user)
        _owner_guard(fresh)
        _expire_invites()
        inv = _own_invite(invite_id, fresh)
        if inv["status"] not in ("pending", "expired"):
            raise _err(409, "Это приглашение уже нельзя отправить снова", "invite_closed")
        _limit(f"v1faminvre:{invite_id}", INVITE_RESEND_LIMIT)
        now = _now()
        db.execute("UPDATE family_invites SET status = 'pending', sent_at = ?, expires_at = ?, sends = sends + 1 WHERE id = ?",
                   (_iso(now), _iso(now + timedelta(days=INVITE_TTL_DAYS)), int(invite_id)))
        inv = _own_invite(invite_id, fresh)
        how = _deliver(inv, fresh)
        db.execute("UPDATE family_invites SET delivery = ? WHERE id = ?", (how, int(invite_id)))
        return _invite_view(_own_invite(invite_id, fresh))

    @r.delete("/family/invites/{invite_id}")
    def family_invite_cancel(invite_id: int = Path(..., ge=1), user: dict = Depends(auth)) -> dict[str, Any]:
        inv = _own_invite(invite_id, user)
        if inv["status"] != "pending":
            raise _err(409, "Приглашение уже закрыто", "invite_closed")
        db.execute("UPDATE family_invites SET status = 'canceled', answered_at = ? WHERE id = ?", (_iso(_now()), int(invite_id)))
        return _invite_view(_own_invite(invite_id, user))

    def _mine(fresh: dict[str, Any]) -> list[dict[str, Any]]:
        conds, args = [], []
        if fresh.get("email"):
            conds.append("(target_kind = 'email' AND target = ?)")
            args.append(str(fresh["email"]).lower())
        if fresh.get("telegram_id"):
            conds.append("(target_kind = 'telegram' AND target = ?)")
            args.append(str(int(fresh["telegram_id"])))
        if fresh.get("username"):
            conds.append("(target_kind = 'telegram' AND target = ?)")
            args.append(str(fresh["username"]).lower())
        conds.append("target_user_id = ?")
        args.append(int(fresh["id"]))
        return db.fetchall(f"SELECT * FROM family_invites WHERE project_id = ? AND status = 'pending' AND ({' OR '.join(conds)}) "
                           "ORDER BY id DESC", (db.pid(), *args))

    @r.get("/family/invites/incoming")
    def family_invites_incoming(user: dict = Depends(auth)) -> dict[str, Any]:
        _expire_invites()
        return {"items": [_invite_view(i, for_target=True) for i in _mine(_fresh(user))]}

    def _incoming(invite_id: int, fresh: dict[str, Any]) -> dict[str, Any]:
        _expire_invites()
        inv = next((i for i in _mine(fresh) if int(i["id"]) == int(invite_id)), None)
        if not inv:
            raise _err(404, "Приглашение не найдено или уже закрыто", "invite_not_found")
        return inv

    def accept_invite(fresh: dict[str, Any], inv: dict[str, Any]) -> dict[str, Any]:
        """принять: вступление в семью владельца (те же проверки, что у вступления по коду)."""
        owner = core.get_user(int(inv["owner_id"]))
        if not owner or not core.family.has_paid_sub(int(owner["id"])):
            raise _err(409, "У владельца больше нет активной подписки", "owner_no_subscription")
        code = core.family.code_for(int(owner["id"]), core.projects.of(owner))
        try:
            info = core.family.join(fresh, code)
        except core.family.FamilyError as e:
            raise _err(int(getattr(e, "status", 400) or 400), e.message, getattr(e, "code", "family_error"))
        db.execute("UPDATE family_invites SET status = 'accepted', answered_at = ?, accepted_user_id = ? WHERE id = ?",
                   (_iso(_now()), int(fresh["id"]), int(inv["id"])))
        core._family_tg_notify(owner, f"{core._esc_html(core._user_label(fresh))} принял приглашение в вашу семейную подписку.")
        if core.family.freeze_on_join(core.projects.of(fresh)):
            try:
                core.family_freeze_own(_fresh(fresh))
            except Exception as exc:  # noqa: BLE001
                print(f"[family-freeze] invite: {exc}", flush=True)
        return info

    @r.post("/family/invites/{invite_id}/accept")
    def family_invite_accept(invite_id: int = Path(..., ge=1), user: dict = Depends(auth_channel)) -> dict[str, Any]:
        fresh = _fresh(user)
        _limit(f"v1famjoin:{fresh['id']}", v1.FAMILY_JOIN_LIMIT)
        inv = _incoming(invite_id, fresh)
        accept_invite(fresh, inv)
        return {"ok": True, "invite": _invite_view(db.fetchone("SELECT * FROM family_invites WHERE id = ?", (int(invite_id),)) or inv, True),
                "config_retry_after_seconds": _retry_after(int(inv["owner_id"]))}

    @r.post("/family/invites/{invite_id}/decline")
    def family_invite_decline(invite_id: int = Path(..., ge=1), user: dict = Depends(auth)) -> dict[str, Any]:
        fresh = _fresh(user)
        inv = _incoming(invite_id, fresh)
        db.execute("UPDATE family_invites SET status = 'declined', answered_at = ? WHERE id = ?", (_iso(_now()), int(invite_id)))
        owner = core.get_user(int(inv["owner_id"]))
        if owner:
            core._family_tg_notify(owner, f"{core._esc_html(core._user_label(fresh))} отклонил приглашение в семью.")
        return {"ok": True}

    # ═════════════ задания ═════════════

    VPN_RULES = {
        "unit": "minutes",
        "counting": "active_time",                 # засчитывается время между отметками /telemetry/sessions
        "heartbeat_interval_seconds": {"min": 60, "max": 300, "recommended": 120},
        "max_gap_seconds": store.HEARTBEAT_MAX_GAP_SEC,  # больший разрыв — VPN считался выключенным, разрыв не засчитан
        "new_session_starts_from_zero": True,      # новый session_id: время до первой отметки не засчитывается
        "reconnect": "переподключение с тем же session_id продолжает сессию; с новым — начинает новую (разрыв до неё не засчитан)",
        "parallel_sessions": "not_summed",         # два устройства одновременно — время не удваивается
        "distinct_days_required": False,
        "distinct_servers_required": False,
        "modes_counted": ["tun", "proxy"],         # режим не влияет на зачёт (передавайте mode — для статистики)
        "networks_counted": ["wifi", "lte"],
        "claim_requires_panel_connection": True,   # при получении награды сверяемся с панелью, что подключения были
    }

    def _task_meta(t: dict[str, Any], ev: dict[str, Any], fresh: dict[str, Any], sub: Optional[dict[str, Any]]) -> dict[str, Any]:
        kind = str(t.get("kind") or "manual")
        target = max(1, int(t.get("target") or 1))
        start, end = store.parse_iso(t.get("starts_at")), store.parse_iso(t.get("ends_at"))
        now = _now()
        reason = None
        if start and start > now:
            reason = "not_started"
        elif end and end <= now:
            reason = "expired"
        elif kind == "channel" and not fresh.get("telegram_id"):
            reason = "telegram_required"
        elif kind == "channel" and not (t.get("channel_id") or core.P().channel_id):
            reason = "channel_not_configured"
        elif sub is not None and store.state_of(fresh, sub) == "disabled":
            reason = "subscription_disabled"
        elif sub is not None and sub.get("no_renew"):
            reason = "no_renew"
        status = ev["status"]
        reward_status = "claimed" if status == "claimed" else ("available" if status == "completed" and not reason else "locked")
        unit = {"vpn_minutes": "minutes", "referrals": "referrals", "channel": "subscription"}.get(kind, "steps")
        return {
            "id": int(t["id"]), "code": t.get("code"), "type": kind, "title": t["title"],
            "description": t.get("description") or None, "url": t.get("url"),
            "status": status, "available": reason is None, "unavailable_reason": reason,
            "progress": {"current": int(ev["progress"]), "target": target, "unit": unit,
                         "percent": int(min(100, int(ev["progress"]) * 100 / target))},
            "reward": {"days": int(t.get("reward_days") or 0), "status": reward_status},
            "starts_at": store.iso_z(t.get("starts_at")), "ends_at": store.iso_z(t.get("ends_at")),
            "remaining_seconds": int((end - now).total_seconds()) if end and end > now else (0 if end else None),
            "repeat": t.get("repeat") or "once",
            "rules": VPN_RULES if kind == "vpn_minutes" else None,
            # совместимость со старым GET /tasks
            "reward_days": int(t.get("reward_days") or 0), "target": target,
        }

    @r.get("/tasks/full")
    def tasks_full(user: dict = Depends(auth)) -> dict[str, Any]:
        fresh = _fresh(user)
        sub = store.current_subscription(int(fresh["id"]))
        items = []
        for t in db.fetchall("SELECT * FROM tasks WHERE is_active = 1 AND project_id = ? ORDER BY sort_order, id",
                             (db.projects.of_user(fresh) or db.pid(),)):
            ev = store.evaluate_task(fresh, t)
            items.append(_task_meta(t, ev, fresh, sub))
        return {"items": items, "vpn_rules": VPN_RULES}

    @r.get("/tasks/rules")
    def tasks_rules() -> dict[str, Any]:
        return {"vpn_minutes": VPN_RULES}

    # ═════════════ серверы ═════════════

    _srv_cache: dict[str, tuple[float, Any]] = {}

    def _panel_catalog() -> tuple[list[dict[str, Any]], dict[str, dict[str, Any]]]:
        """хосты и ноды панели (кеш минута)."""
        key = db.pid()
        hit = _srv_cache.get(key)
        if hit and time.time() - hit[0] < SERVERS_CACHE_SEC:
            return hit[1]
        client = core._rw_client()
        hosts, nodes = [], {}
        if client:
            def items(x: Any) -> list[dict[str, Any]]:
                if isinstance(x, dict) and "response" in x:
                    x = x["response"]
                if isinstance(x, dict):
                    x = x.get("hosts") or x.get("nodes") or x.get("items") or []
                return [i for i in (x or []) if isinstance(i, dict)]
            try:
                hosts = items(client.get_hosts())
            except Exception as exc:  # noqa: BLE001
                print(f"[api-v1] servers hosts: {exc}", flush=True)
            try:
                for n in items(client.get_nodes()):
                    nodes[str(n.get("uuid"))] = n
            except Exception as exc:  # noqa: BLE001
                print(f"[api-v1] servers nodes: {exc}", flush=True)
        val = (hosts, nodes)
        _srv_cache[key] = (time.time(), val)
        return val

    def _remark(link: str) -> str:
        return urllib.parse.unquote(link.split("#", 1)[1]).strip() if "#" in link else ""

    def _meta_override() -> dict[str, dict[str, Any]]:
        try:
            v = json.loads(db.get_setting("app_servers_meta", "{}") or "{}")
            return v if isinstance(v, dict) else {}
        except ValueError:
            return {}

    @r.get("/servers")
    def servers(request: Request, user: dict = Depends(auth)) -> dict[str, Any]:
        """каталог серверов подписки. id стабилен (uuid хоста в панели); proxy_name — имя в конфиге Mihomo/ссылке."""
        fresh = _fresh(user)
        view = core.family_owner_for(fresh) or fresh
        sub = store.current_subscription(int(view["id"])) or {}
        names: list[str] = []
        try:
            client, rw = core._rw_find_user(view)
            short = str((rw or {}).get("shortUuid") or sub.get("short_uuid") or "")
            cfg = appx.fetch_config(client, short) if client and short else None
            names = [_remark(l) for l in (cfg or "").splitlines() if _remark(l)]
        except Exception as exc:  # noqa: BLE001
            print(f"[api-v1] servers config {fresh.get('id')}: {exc}", flush=True)
        hosts, nodes = _panel_catalog()
        over = _meta_override()
        favs = {r_["server_id"] for r_ in db.fetchall("SELECT server_id FROM app_favorite_servers WHERE user_id = ?", (int(fresh["id"]),))}
        # ноды по инбаунду: хост → ноды, где активен его инбаунд
        by_inbound: dict[str, list[dict[str, Any]]] = {}
        for n in nodes.values():
            prof = n.get("configProfile") or {}
            for ib in prof.get("activeInbounds") or []:
                by_inbound.setdefault(str(ib.get("uuid") if isinstance(ib, dict) else ib), []).append(n)
        out = []
        seen = set()
        for i, name in enumerate(names):
            host = next((h for h in hosts if str(h.get("remark") or "").strip() == name), None)
            sid = str(host.get("uuid")) if host else "r-" + hashlib.sha1(name.encode()).hexdigest()[:12]
            if sid in seen:
                continue
            seen.add(sid)
            ib = str(((host or {}).get("inbound") or {}).get("configProfileInboundUuid") or (host or {}).get("inboundUuid") or "")
            hn = by_inbound.get(ib) or []
            node = hn[0] if hn else None
            cc = str((node or {}).get("countryCode") or _cc_from_flag(name) or "").upper()
            o = over.get(sid) or {}
            clean = re.sub(r"[\U0001F1E6-\U0001F1FF]", "", name).strip(" ·|-")
            parts = [x.strip() for x in re.split(r"[·|,—-]", clean) if x.strip()]
            city = o.get("city") or (parts[1] if len(parts) > 1 else None)
            country = o.get("country") or _COUNTRY_RU.get(cc) or ((parts[0] if parts else cc) if cc else None)
            tags = list(o.get("tags") or [])
            if re.search(r"white|бел", name, re.I) and "whitelist" not in tags:
                tags.append("whitelist")  # сервер «белых списков» (работает при ограничениях мобильной сети)
            online = None
            if hn:
                online = any(bool(n.get("isConnected")) and not n.get("isDisabled") for n in hn)
            if host is not None and host.get("isDisabled"):
                online = False
            users_online = sum(int(n.get("usersOnline") or 0) for n in hn) if hn else None
            if o.get("hidden"):
                continue
            out.append({
                "id": sid, "proxy_name": name, "display_name": o.get("name") or clean or name,
                "country_code": cc or None, "country": country, "city": city, "flag": _flag(cc),
                "region": o.get("region") or _region(cc),
                "available": online if online is not None else True, "status_known": online is not None,
                "load": {"users_online": users_online}, "latency_ms": None,
                "ping_target": {"host": (host or {}).get("address"), "port": (host or {}).get("port")} if host else None,
                "tags": tags, "favorite": sid in favs, "order": i,
            })
        avail = [s for s in out if s["available"] and "whitelist" not in s["tags"]] or [s for s in out if s["available"]]
        rec = min(avail, key=lambda s: (not s["status_known"], s["load"]["users_online"] or 0, s["order"]))["id"] if avail else None
        return {
            "items": out, "recommended_id": rec,
            "best_server_rule": {
                "strategy": "lowest_latency",
                "description": "клиент меряет задержку до ping_target (TCP-connect / URL-test Mihomo) и выбирает минимальную "
                               "среди available=true; избранные — первыми при равной задержке (±20 мс); "
                               "если измерить не удалось — recommended_id (наименьшая нагрузка)",
                "exclude_unavailable": True, "prefer_favorites_within_ms": 20, "fallback": "recommended_id",
                "retest_interval_seconds": 300},
            "latency_note": "задержку сервер не измеряет — она своя у каждого человека и сети; latency_ms всегда null",
            "config_version": _config_version(view, sub),
        }

    @r.put("/servers/favorites")
    def servers_favorites_put(body: FavoritesIn, user: dict = Depends(auth)) -> dict[str, Any]:
        uid = int(user["id"])
        ids = [str(x)[:64] for x in body.ids if str(x).strip()][:200]
        with db.transaction() as conn:
            conn.execute("DELETE FROM app_favorite_servers WHERE user_id = ?", (uid,))
            for sid in dict.fromkeys(ids):
                conn.execute("INSERT INTO app_favorite_servers (user_id, server_id, created_at) VALUES (?, ?, ?)",
                             (uid, sid, db.utcnow_iso()))
        return {"ids": list(dict.fromkeys(ids))}

    @r.post("/servers/{server_id}/favorite")
    def servers_fav_add(server_id: str = Path(..., min_length=1, max_length=64), user: dict = Depends(auth)) -> dict[str, Any]:
        db.execute("INSERT OR IGNORE INTO app_favorite_servers (user_id, server_id, created_at) VALUES (?, ?, ?)",
                   (int(user["id"]), server_id, db.utcnow_iso()))
        return {"id": server_id, "favorite": True}

    @r.delete("/servers/{server_id}/favorite")
    def servers_fav_del(server_id: str = Path(..., min_length=1, max_length=64), user: dict = Depends(auth)) -> dict[str, Any]:
        db.execute("DELETE FROM app_favorite_servers WHERE user_id = ? AND server_id = ?", (int(user["id"]), server_id))
        return {"id": server_id, "favorite": False}

    # ═════════════ подписка: статусы синхронизации ═════════════

    def _retry_after(user_id: int) -> int:
        job = store.pending_job(int(user_id))
        if not job:
            return 0
        due = store.parse_iso(job.get("run_after"))
        return max(store.RETRY_AFTER_SECONDS, int((due - _now()).total_seconds()) + 1 if due else 0)

    def _config_version(view: dict[str, Any], sub: dict[str, Any]) -> str:
        """поколение конфигурации: меняется при перевыпуске ключа, смене срока/лимита устройств, составе семьи."""
        fam = db.fetchone("SELECT COUNT(*) AS c, MAX(COALESCE(accepted_at, created_at)) AS m FROM family_members "
                          "WHERE owner_id = ? AND status = 'active'", (int(view["id"]),)) or {}
        parts = [str(sub.get(k) or "") for k in ("id", "short_uuid", "status", "expires_at", "devices_limit", "key_config",
                                                 "frozen_at", "type")]
        parts += [str(fam.get("c") or 0), str(fam.get("m") or ""), str(view.get("is_banned") or 0)]
        return hashlib.sha256("|".join(parts).encode()).hexdigest()[:16]

    def sync_view(fresh: dict[str, Any]) -> dict[str, Any]:
        view = core.family_owner_for(fresh) or fresh
        sub = store.current_subscription(int(view["id"])) or {}
        job = store.pending_job(int(view["id"]))
        last = db.fetchone("SELECT * FROM provisioning_jobs WHERE user_id = ? ORDER BY id DESC LIMIT 1", (int(view["id"]),))
        state = store.state_of(view, sub) if sub else "none"
        if job:
            sync = {"state": job.get("status") or "queued", "reason": job.get("reason"), "attempts": int(job.get("attempts") or 0),
                    "last_error": job.get("last_error"), "since": store.iso_z(job.get("created_at"))}
        elif last and last.get("status") == "failed":
            sync = {"state": "failed", "reason": last.get("reason"), "attempts": int(last.get("attempts") or 0),
                    "last_error": last.get("last_error"), "since": store.iso_z(last.get("finished_at"))}
        else:
            sync = {"state": "idle", "reason": None, "attempts": 0, "last_error": None,
                    "since": store.iso_z((last or {}).get("finished_at"))}
        reissue = None
        if last and last.get("reason") == "resync":
            reissue = {"state": "done" if last.get("status") == "done" else last.get("status"),
                       "requested_at": store.iso_z(last.get("created_at")), "finished_at": store.iso_z(last.get("finished_at"))}
        return {
            "subscription_state": state,       # none | provisioning | active | expired | disabled
            "sync": sync,                       # idle | queued | running | failed
            "reissue": reissue,                 # последний перевыпуск ключа: queued | running | done | failed
            "config_version": _config_version(view, sub) if sub else None,
            "retry_after_seconds": _retry_after(int(view["id"])) or None,
            "family_role": "member" if int(view["id"]) != int(fresh["id"]) else "owner",
        }

    @r.get("/subscription/sync")
    def subscription_sync(request: Request, user: dict = Depends(auth),
                          if_none_match: Optional[str] = Header(None, alias="If-None-Match")) -> Response:
        """лёгкий опрос: изменилось ли что-то в подписке. ETag = config_version — при совпадении 304."""
        out = sync_view(_fresh(user))
        etag = f"\"{out['config_version']}\"" if out["config_version"] else None
        if etag and if_none_match and if_none_match.strip() == etag and not out["retry_after_seconds"]:
            return Response(status_code=304, headers={"ETag": etag})
        headers = {"ETag": etag} if etag else {}
        if out["retry_after_seconds"]:
            headers["Retry-After"] = str(out["retry_after_seconds"])
        return JSONResponse(content=out, headers=headers)

    # ═════════════ аккаунт: вход через Telegram (бот), привязки, сессии ═════════════

    def _tg_start(purpose: str, user_id: Optional[int], device: Optional[str]) -> dict[str, Any]:
        p = core.P()
        if not p.bot_username or not p.bot_token:
            raise _err(503, "Бот проекта не настроен", "bot_not_configured")
        lid = secrets.token_urlsafe(12)
        code = secrets.token_urlsafe(18).replace("-", "").replace("_", "")[:24]
        poll = secrets.token_urlsafe(32)
        now = time.time()
        db.execute("INSERT INTO app_tg_logins (id, project_id, code_hash, poll_hash, purpose, user_id, status, device, "
                   "created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)",
                   (lid, p.id, _sha(code), _sha(poll), purpose, user_id, (device or "")[:80] or None, now, now + TG_LOGIN_TTL))
        db.execute("DELETE FROM app_tg_logins WHERE expires_at < ?", (now - 86400,))
        payload = f"login_{code}" if purpose == "login" else f"link_{code}"
        return {"login_id": lid, "poll_token": poll, "expires_in": TG_LOGIN_TTL, "poll_interval_seconds": 2,
                "bot_url": f"https://t.me/{p.bot_username}?start={payload}",
                "tg_url": f"tg://resolve?domain={p.bot_username}&start={payload}"}

    def _tg_row(body: TgPollIn, purpose: str) -> dict[str, Any]:
        row = db.fetchone("SELECT * FROM app_tg_logins WHERE id = ? AND purpose = ? AND project_id = ?",
                          (body.login_id, purpose, db.pid()))
        if not row or not secrets.compare_digest(str(row["poll_hash"]), _sha(body.poll_token)):
            raise _err(404, "Запрос входа не найден", "login_not_found")
        if row["status"] == "pending" and float(row["expires_at"]) < time.time():
            db.execute("UPDATE app_tg_logins SET status = 'expired' WHERE id = ?", (row["id"],))
            row["status"] = "expired"
        return row

    @r.post("/auth/telegram/start")
    def tg_login_start(request: Request, body: Optional[TgLoginStartIn] = None) -> dict[str, Any]:
        """вход в приложение (Telegram Desktop и любые устройства без мини-приложения): откройте bot_url,
        в боте нажмите «Подтвердить вход» и опрашивайте /auth/telegram/poll."""
        _limit(f"v1tglogin:{core._client_ip(request)}", (20, 600))
        return _tg_start("login", None, (body or TgLoginStartIn()).device)

    @r.post("/auth/telegram/poll")
    def tg_login_poll(body: TgPollIn, request: Request) -> dict[str, Any]:
        _limit(f"v1tgpoll:{body.login_id}", (200, 600))
        row = _tg_row(body, "login")
        st = row["status"]
        if st != "confirmed":
            return {"status": "used" if st == "used" else st}
        user = core.find_user_by_tg(int(row["telegram_id"]))
        if not user:
            user = core._resolve_app_user_from_tg({"id": int(row["telegram_id"]), "username": row.get("telegram_username")})
        cur = db.execute("UPDATE app_tg_logins SET status = 'used' WHERE id = ? AND status = 'confirmed'", (row["id"],))
        if cur.rowcount != 1:
            return {"status": "used"}
        if user.get("is_banned"):
            raise _err(403, "Аккаунт заблокирован", "account_banned")
        core._notify_login(user, "Telegram (приложение)", request)
        return {"status": "confirmed", "session_token": appx.create_login_ticket(int(user["id"])),
                "expires_in": appx.TICKET_TTL, "next": "POST /auth/token {session_token}"}

    @r.get("/account")
    def account(user: dict = Depends(auth)) -> dict[str, Any]:
        fresh = _fresh(user)
        has_email, has_tg = bool(fresh.get("email")), bool(fresh.get("telegram_id"))
        return {
            "user_id": int(fresh["id"]),
            "methods": [m for m in (
                {"type": "email", "value": fresh.get("email"), "verified": True} if has_email else None,
                {"type": "telegram", "value": int(fresh["telegram_id"]), "username": fresh.get("username") or None,
                 "verified": True} if has_tg else None) if m],
            "email": fresh.get("email") or None,
            "telegram": {"id": int(fresh["telegram_id"]), "username": fresh.get("username") or None} if has_tg else None,
            "can_unlink_email": has_email and has_tg, "can_unlink_telegram": has_email and has_tg,
            "recovery": {"email": has_email, "telegram": has_tg,
                         "hint": "войти можно любым привязанным способом; привяжите второй, чтобы не потерять доступ"},
        }

    @r.post("/account/email/send")
    def account_email_send(body: EmailSendIn, request: Request, user: dict = Depends(auth)) -> dict[str, Any]:
        """код на почту для привязки или смены email. merge — если email уже у другого аккаунта (объединим при подтверждении)."""
        try:
            res = core.app_me_email_request(core.UpdateEmailBody(email=body.email), user=_fresh(user), request=request)
        except HTTPException as e:
            raise _wrap_core(e, "email_error")
        out = {"ok": True, "resend_after": res.get("resend_after"), "code_ttl": core.EMAIL_CODE_TTL,
               "merge": res.get("merge")}
        if res.get("dev_code"):
            out["dev_code"] = res["dev_code"]
        return out

    @r.post("/account/email/verify")
    def account_email_verify(body: EmailLinkIn, request: Request, user: dict = Depends(auth)) -> dict[str, Any]:
        try:
            res = core.app_me_email(core.EmailVerifyBody(email=body.email, code=body.code, merge=body.merge), request,
                                    _fresh(user))
        except HTTPException as e:
            code = "merge_required" if e.status_code == 409 else ("code_invalid" if e.status_code == 401 else "email_error")
            raise _wrap_core(e, code)
        return {"ok": True, "merged": res.get("merged"), "account": account(user)}

    @r.delete("/account/email")
    def account_email_unlink(request: Request, user: dict = Depends(auth)) -> dict[str, Any]:
        fresh = _fresh(user)
        if not fresh.get("telegram_id"):
            raise _err(409, "Нельзя отвязать email: это единственный способ входа", "last_method")
        core.app_me_email_unbind(request, fresh)
        return account(user)

    @r.delete("/account/telegram")
    def account_telegram_unlink(user: dict = Depends(auth)) -> dict[str, Any]:
        fresh = _fresh(user)
        if not fresh.get("email"):
            raise _err(409, "Нельзя отвязать Telegram: это единственный способ входа — сначала привяжите email",
                       "last_method")
        if not fresh.get("telegram_id"):
            raise _err(409, "Telegram не привязан", "not_linked")
        db.execute("UPDATE users SET telegram_id = NULL WHERE id = ?", (int(fresh["id"]),))
        try:
            client, rw = core._rw_find_user(fresh)
            if client and rw:
                client.update_user(id=core._rw_num_id(rw), telegram_id=None)
        except Exception as exc:  # noqa: BLE001
            print(f"[api-v1] unlink tg rw {fresh['id']}: {exc}", flush=True)
        return account(user)

    @r.post("/account/telegram/link/start")
    def account_tg_link_start(body: Optional[TgLoginStartIn] = None, user: dict = Depends(auth)) -> dict[str, Any]:
        """привязать Telegram к аккаунту (вход по email): откройте bot_url и подтвердите в боте, затем /link/complete."""
        fresh = _fresh(user)
        _limit(f"v1tglink:{fresh['id']}", (10, 600))
        return _tg_start("link", int(fresh["id"]), (body or TgLoginStartIn()).device)

    @r.post("/account/telegram/link/complete")
    def account_tg_link_complete(body: TgLinkCompleteIn, user: dict = Depends(auth)) -> dict[str, Any]:
        """pending — ещё не подтвердили в боте (опрашивайте); confirmed — привязали; conflict — Telegram у другого
        аккаунта: повторите с merge=true, чтобы объединить."""
        fresh = _fresh(user)
        row = _tg_row(body, "link")
        if int(row.get("user_id") or 0) != int(fresh["id"]):
            raise _err(404, "Запрос привязки не найден", "login_not_found")
        if row["status"] not in ("confirmed", "conflict"):
            return {"status": row["status"]}
        tg = int(row["telegram_id"])
        clash = db.fetchone("SELECT id FROM users WHERE telegram_id = ? AND id != ? AND project_id = ?", (tg, int(fresh["id"]), db.pid()))
        if clash:
            other = core.get_user(int(clash["id"]))
            if not body.merge:
                db.execute("UPDATE app_tg_logins SET status = 'conflict' WHERE id = ?", (row["id"],))
                return {"status": "conflict", "merge": core.merge_preview(fresh, other) if other else None}
            try:
                core.merge_accounts(int(fresh["id"]), int(clash["id"]))
            except HTTPException as e:
                raise _wrap_core(e, "merge_failed")
        before = fresh
        db.execute("UPDATE users SET telegram_id = ?, username = COALESCE(?, username) WHERE id = ?",
                   (tg, row.get("telegram_username"), int(fresh["id"])))
        db.execute("UPDATE app_tg_logins SET status = 'used' WHERE id = ?", (row["id"],))
        if before.get("telegram_id") != tg:
            try:
                client, rw = core._rw_find_user(before)
                if client and rw:
                    client.update_user(id=core._rw_num_id(rw), telegram_id=tg)
            except Exception as exc:  # noqa: BLE001
                print(f"[api-v1] link tg rw {fresh['id']}: {exc}", flush=True)
        return {"status": "confirmed", "account": account(user)}

    @r.post("/auth/recovery")
    def auth_recovery(body: EmailSendIn, request: Request) -> dict[str, Any]:
        """восстановление доступа: код на почту аккаунта (как вход по почте). Ответ одинаковый, есть ли такой email —
        чтобы нельзя было перебором узнать чужие адреса. Без email — вход через Telegram (/auth/telegram/start)."""
        email = body.email.strip().lower()
        if not core._valid_email(email):
            raise _err(400, "Введите корректный email", "bad_email")
        core._email_send_limits(email, request)
        exists = db.fetchone("SELECT id FROM users WHERE lower(email) = ? AND project_id = ?", (email, db.pid()))
        out: dict[str, Any] = {"ok": True, "resend_after": core.EMAIL_CODE_RESEND, "code_ttl": core.EMAIL_CODE_TTL,
                               "next": "POST /auth/email/verify {email, code} → session_token → POST /auth/token"}
        if exists:
            code, throttled = core.create_email_code(email)
            if not throttled:
                core.send_login_code(email, code)
            if core.ENV != "production" and not core.mailer.is_configured():
                out["dev_code"] = code
        return out

    @r.get("/auth/sessions")
    def auth_sessions(p: dict = Depends(session_dep)) -> dict[str, Any]:
        rows = db.fetchall("SELECT * FROM api_sessions WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ? "
                           "ORDER BY last_used_at DESC", (int(p["user"]["id"]), time.time()))

        def ts(v: Any) -> Optional[str]:
            return _iso(datetime.fromtimestamp(float(v), timezone.utc)) if v else None
        return {"items": [{"id": s["id"], "current": s["id"] == p["sid"], "ip": s.get("ip") or None,
                           "user_agent": s.get("user_agent") or None, "created_at": ts(s.get("created_at")),
                           "last_used_at": ts(s.get("last_used_at")), "expires_at": ts(s.get("expires_at"))} for s in rows]}

    @r.delete("/auth/sessions/{session_id}")
    def auth_session_revoke(session_id: str = Path(..., min_length=8, max_length=64), p: dict = Depends(session_dep)) -> dict[str, Any]:
        row = db.fetchone("SELECT id FROM api_sessions WHERE id = ? AND user_id = ? AND revoked_at IS NULL",
                          (session_id, int(p["user"]["id"])))
        if not row:
            raise _err(404, "Сессия не найдена", "session_not_found")
        tokens.revoke(session_id, "user_revoke")
        return {"ok": True, "current": session_id == p["sid"]}

    @r.post("/auth/sessions/revoke-others")
    def auth_sessions_revoke_others(p: dict = Depends(session_dep)) -> dict[str, Any]:
        cur = db.execute("UPDATE api_sessions SET revoked_at = ?, revoke_reason = 'user_revoke_others' "
                         "WHERE user_id = ? AND id != ? AND revoked_at IS NULL", (time.time(), int(p["user"]["id"]), p["sid"]))
        return {"ok": True, "revoked": int(cur.rowcount or 0)}

    v1.SYNC_HOOK["fn"] = sync_view
    HELPERS.update(accept_invite=accept_invite, sync_view=sync_view)
    return r


# ═════════════ бот: подтверждение входа и приглашений (вызывает src/bot/bot.py) ═════════════

def bot_login_payload(db: Any, payload: str, tg_user: dict[str, Any]) -> Optional[dict[str, Any]]:
    """/start login_<код> или link_<код>: найти запрос и вернуть, что показать в боте."""
    ensure_schema(db)
    kind, _, code = payload.partition("_")
    if kind not in ("login", "link") or not code:
        return None
    row = db.fetchone("SELECT * FROM app_tg_logins WHERE code_hash = ? AND project_id = ?", (_sha(code), db.pid()))
    if not row or row["status"] != "pending" or float(row["expires_at"]) < time.time():
        return {"ok": False, "text": "Ссылка входа устарела — начните вход в приложении заново."}
    return {"ok": True, "id": row["id"], "purpose": row["purpose"], "device": row.get("device")}


def bot_login_answer(db: Any, login_id: str, tg_user: dict[str, Any], accept: bool) -> str:
    ensure_schema(db)
    row = db.fetchone("SELECT * FROM app_tg_logins WHERE id = ? AND project_id = ?", (login_id, db.pid()))
    if not row or row["status"] != "pending" or float(row["expires_at"]) < time.time():
        return "Запрос устарел — начните заново в приложении."
    db.execute("UPDATE app_tg_logins SET status = ?, telegram_id = ?, telegram_username = ?, answered_at = ? WHERE id = ? "
               "AND status = 'pending'", ("confirmed" if accept else "denied", int(tg_user["id"]),
                                          tg_user.get("username"), time.time(), login_id))
    if not accept:
        return "Вход отклонён. Если это были не вы — ничего делать не нужно."
    return "✅ Готово — вернитесь в приложение, вход завершится сам." if row["purpose"] == "login" else \
        "✅ Telegram подтверждён — вернитесь в приложение, привязка завершится сама."
