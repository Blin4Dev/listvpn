from __future__ import annotations

import json
import os
import queue
import re
import sqlite3
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Optional

# src/core и src/api в path
_HERE = os.path.dirname(os.path.abspath(__file__))
for _p in (os.path.join(_HERE, "..", "core"), os.path.join(_HERE, "..", "api")):
    _p = os.path.abspath(_p)
    if os.path.isdir(_p) and _p not in sys.path:
        sys.path.insert(0, _p)

import database as db  # type: ignore
import projects  # type: ignore
import fulfillment  # type: ignore
import reminders  # type: ignore
import services  # type: ignore
import forum  # type: ignore
import blacklist  # type: ignore
import names  # type: ignore
import resale  # type: ignore
import ambassadors  # type: ignore
import refgo  # type: ignore
import cabinet  # type: ignore
import funnel  # type: ignore
import contest  # type: ignore

API_BASE = "https://api.telegram.org"


def _env(*keys: str, default: str = "") -> str:
    for key in keys:
        val = (os.getenv(key) or "").strip()
        if val:
            return val
    return default


# сеть проектов: у каждого проекта свой бот. Один процесс опрашивает всех ботов, каждого — в своём потоке
# и в контексте своего проекта (projects.current()): токен, мини-приложение, тексты — проекта.
def P() -> "projects.Project":
    return projects.current()


def _miniapp_url() -> str:
    return P().miniapp_url


def _support_url() -> str:
    return P().support_url  # fallback, если нет мини-приложения

# premium emoji (нужен premium/fragment + bot api 9.4+)
EMOJI_FOX = _env("EMOJI_FOX", default="5963229754516574142")  # premium-эмодзи в приветствии /start
EMOJI_KEY = _env("EMOJI_KEY", default="6005570495603282482")
EMOJI_CHAT = _env("EMOJI_CHAT", default="5994297722574737553")


# последняя ошибка Telegram в этом потоке: (код, описание) — чтобы polling мог сказать, почему не получает апдейты
_tl = threading.local()


def last_error() -> Optional[tuple[int, str]]:
    return getattr(_tl, "err", None)


def api(method: str, payload: Optional[dict[str, Any]] = None, *, timeout: float = 35.0,
        _retries: int = 1) -> Any:
    _tl.err = None
    url = f"{API_BASE}/bot{P().bot_token}/{method}"
    data = json.dumps(payload or {}).encode("utf-8")
    req = urllib.request.Request(
        url, data=data, headers={"Content-Type": "application/json"}, method="POST"
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            body = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", errors="replace") if e.fp else ""
        try:
            body = json.loads(raw)
        except json.JSONDecodeError:
            _tl.err = (e.code, raw[:200] or str(e.reason))
            return None
        # 429: один retry по retry_after. getUpdates не должен спать минутами —
        # иначе /start висит, пока бот «уважает» лимит рассылки.
        if e.code == 429 and _retries > 0:
            try:
                ra = float(((body or {}).get("parameters") or {}).get("retry_after") or 1)
            except (TypeError, ValueError):
                ra = 1.0
            cap = 5.0 if method == "getUpdates" else 15.0
            time.sleep(min(ra, cap) + 0.1)
            return api(method, payload, timeout=timeout, _retries=_retries - 1)
    except urllib.error.URLError as e:
        _tl.err = (0, f"нет связи с Telegram: {e.reason}")
        return None
    except (TimeoutError, OSError) as e:
        _tl.err = (0, f"нет связи с Telegram: {e}")
        return None
    if not body.get("ok"):
        _tl.err = (int(body.get("error_code") or 0), str(body.get("description") or "ошибка Telegram"))
        return None
    return body.get("result")


def _support_button(**extra: Any) -> Optional[dict[str, Any]]:
    """кнопка «поддержка» в мини-приложении."""
    if _miniapp_url():
        return {"text": "Поддержка", "web_app": {"url": f"{_miniapp_url()}/support"}, **extra}
    if _support_url():
        return {"text": "Поддержка", "url": _support_url(), **extra}
    return None


def _open_app_keyboard() -> dict[str, Any]:
    """клавиатура для сервисных сообщений (оплата)."""
    buttons: list[list[dict[str, Any]]] = []
    if _miniapp_url():
        buttons.append([{"text": P().bot_text("open_app_text", f"🚀 Открыть {P().name}"), "web_app": {"url": _miniapp_url()}}])
    sup = _support_button()
    if sup:
        buttons.append([{**sup, "text": "💬 Поддержка"}])
    return {"inline_keyboard": buttons} if buttons else {}


def _utf16_len(s: str) -> int:
    """длина в utf-16 code units (смещения entity в telegram)."""
    return len(s.encode("utf-16-le")) // 2


def _welcome_text_entities() -> tuple[str, list[dict[str, Any]]]:
    """приветствие: premium-эмодзи + bold «добро пожаловать!».
    Свой текст проекта — project.json → bot.welcome_message (с ![x](tg://emoji?id=…)), у FGN он свой."""
    custom = P().bot_text("welcome_message", "")
    if custom:
        segments = reminders.markup_segments(custom)
    else:
        # первый эмодзи: project.json → bot.welcome_emoji (обычный или ![x](tg://emoji?id=…)), иначе лиса
        own_emoji = P().bot_text("welcome_emoji", "")
        segments = [
            *(reminders.markup_segments(own_emoji) if own_emoji
              else [("🦊", {"type": "custom_emoji", "custom_emoji_id": EMOJI_FOX})]),
            (" ", None),
            (P().bot_text("welcome_title", "Добро пожаловать!"), {"type": "bold"}),
            (P().bot_text("welcome_gap", "\n\n") + P().bot_text("welcome_text", "Пришло время по-настоящему качественного сервиса."), None),
        ]
    text = ""
    entities: list[dict[str, Any]] = []
    offset = 0
    for chunk, ent in segments:
        length = _utf16_len(chunk)
        if ent:
            entities.append({**ent, "offset": offset, "length": length})
        text += chunk
        offset += length
    return text, entities


def _launch_button() -> dict[str, Any]:
    if _miniapp_url():
        return {"text": "Запустить", "web_app": {"url": _miniapp_url()}}
    return {"text": "Запустить", "url": f"https://t.me/{P().bot_username}"}


def _send_chat(chat_id: int, payload: dict[str, Any], *, timeout: float = 12.0) -> bool:
    """sendMessage; при ошибке пишем в лог (раньше /start молча терялся)."""
    body = {"chat_id": chat_id, **payload}
    if api("sendMessage", body, timeout=timeout) is not None:
        return True
    err = last_error()
    print(f"[bot:{P().id}] sendMessage не прошёл ({err[0] if err else '—'}: {err[1] if err else 'нет ответа'})",
          flush=True)
    return False


def _send_welcome(chat_id: int) -> None:
    """/start: приветствие + кнопки «запустить» / «поддержка».
    Сначала bot api 9.4+ (style/premium-эмодзи); Telegram отверг — то же без украшений.
    Иначе пользователь ждал онбординг через полчаса или не получал ничего."""
    text, entities = _welcome_text_entities()
    launch = _launch_button()
    fancy: list[list[dict[str, Any]]] = [[{**launch, "style": "danger", "icon_custom_emoji_id": EMOJI_KEY}]]
    sup = _support_button(icon_custom_emoji_id=EMOJI_CHAT)
    if sup:
        fancy.append([sup])
    plain: list[list[dict[str, Any]]] = [[dict(launch)]]
    sup_plain = _support_button()
    if sup_plain:
        plain.append([sup_plain])
    try:
        if contest.visible() and contest.app_url():
            for kb in (fancy, plain):
                kb.insert(1, [{"text": "🏆 Конкурс", "web_app": {"url": contest.app_url()}}])
    except Exception as exc:  # noqa: BLE001 — приветствие важнее
        print(f"[bot] кнопка конкурса: {type(exc).__name__}: {exc}", flush=True)
    preview = {"link_preview_options": {"is_disabled": True}}
    attempts: list[dict[str, Any]] = [
        {**preview, "text": text, "entities": entities, "reply_markup": {"inline_keyboard": fancy}},
        {**preview, "text": text, "entities": entities, "reply_markup": {"inline_keyboard": plain}},
        {**preview, "text": text, "reply_markup": {"inline_keyboard": plain}},
        {**preview, "text": text},
    ]
    for payload in attempts:
        if _send_chat(chat_id, payload):
            return
        code = (last_error() or (0, ""))[0]
        # сеть/таймаут: не долбить ещё несколько раз по 12с
        if code not in (400, 404):
            return


def _with_query(url: str, key: str, value: str) -> str:
    parts = urllib.parse.urlsplit(url)
    q = urllib.parse.parse_qsl(parts.query, keep_blank_values=True)
    q = [(k, v) for k, v in q if k != key] + [(key, value)]
    return urllib.parse.urlunsplit(parts._replace(path=parts.path or "/", query=urllib.parse.urlencode(q)))


def _send_migration_notice(chat_id: int, user: Optional[dict[str, Any]]) -> None:
    """FGN, перенос ресейла: один раз вместе с приветствием — «Ваши подписки переезжают» + ссылка
    из переноса и кнопка «Перенести ключ» (мини-приложение с ?migrate=1 сразу выдаёт подписку)."""
    if P().id != resale.TARGET_PROJECT or not user:
        return
    try:
        notice = resale.take_start_notice(user)
    except Exception as exc:  # noqa: BLE001 — приветствие не ломаем
        print(f"[resale] уведомление о переносе {user.get('id')}: {type(exc).__name__}: {exc}", flush=True)
        return
    if not notice:
        return
    segments: list[tuple[str, Optional[dict[str, Any]]]] = [
        (f"Ваши подписки переезжают в {notice['target']}!", {"type": "bold"}),
        (f"\n\nПодробная информация: {notice['info_url']}\n\nПожалуйста, ознакомьтесь с данной информацией!", None),
    ]
    text, entities, offset = "", [], 0
    for chunk, ent in segments:
        length = _utf16_len(chunk)
        if ent:
            entities.append({**ent, "offset": offset, "length": length})
        text += chunk
        offset += length
    payload: dict[str, Any] = {"chat_id": chat_id, "text": text, "entities": entities}
    if _miniapp_url():
        payload["reply_markup"] = {"inline_keyboard": [[{
            "text": "Перенести ключ", "style": "success", "icon_custom_emoji_id": EMOJI_KEY,
            "web_app": {"url": _with_query(_miniapp_url(), "migrate", "1")},
        }]]}
    ok = False
    try:
        ok = api("sendMessage", payload) is not None
    except Exception as exc:  # noqa: BLE001
        print(f"[resale] уведомление о переносе {user.get('id')}: {type(exc).__name__}: {exc}", flush=True)
    if not ok:
        resale.release_start_notice(notice["ids"])


def _send_banned(chat_id: int) -> None:
    """заблокированному: сообщение о блокировке вместо приветствия."""
    text = "⛔️ Ваш аккаунт заблокирован за нарушение правил сервиса."
    kb = {"reply_markup": {"inline_keyboard": [[_support_button()]]}} if _support_button() else {}
    if _send_chat(chat_id, {
        "text": text,
        "entities": [
            {"type": "custom_emoji", "custom_emoji_id": reminders.EMOJI_STOP, "offset": 0, "length": 2},
            {"type": "bold", "offset": 3, "length": len(text) - 3},
        ],
        **kb,
    }):
        return
    _send_chat(chat_id, {"text": text, **kb})


def _app_login_prompt(chat_id: int, frm: dict[str, Any], payload: str) -> None:
    """запрос входа в приложение: показать устройство и кнопки «Подтвердить» / «Это не я»."""
    code, res = cabinet.core_internal("/api/internal/app-login", {
        "action": "open", "payload": payload, "telegram_id": int(frm.get("id") or chat_id),
        "username": frm.get("username")})
    if not isinstance(res, dict) or not res.get("ok"):
        api("sendMessage", {"chat_id": chat_id, "text": (res or {}).get("text") if isinstance(res, dict) else
                            "Не получилось проверить ссылку — попробуйте ещё раз в приложении."})
        return
    dev = f"\nУстройство: {res['device']}" if res.get("device") else ""
    what = "Вход в приложение" if res.get("purpose") == "login" else "Привязка Telegram к аккаунту в приложении"
    api("sendMessage", {"chat_id": chat_id,
                        "text": f"🔐 {what} {P().name}.{dev}\n\nЕсли это вы — подтвердите. Если нет — нажмите «Это не я».",
                        "reply_markup": {"inline_keyboard": [[
                            {"text": "✅ Подтвердить", "callback_data": f"al:ok:{res['id']}"},
                            {"text": "🚫 Это не я", "callback_data": f"al:no:{res['id']}"}]]}})


def handle_start(message: dict[str, Any]) -> None:
    chat_id = message["chat"]["id"]
    frm = message.get("from") or {}
    telegram_id = int(frm.get("id") or chat_id)

    # payload у /start
    text = message.get("text") or ""
    parts = text.split(maxsplit=1)
    payload = parts[1].strip() if len(parts) > 1 else ""

    existed = db.fetchone("SELECT id FROM users WHERE telegram_id = ? AND project_id = ?",
                          (telegram_id, P().id)) is not None
    user = fulfillment.get_user(_ensure_user(telegram_id, frm))
    is_new = not existed

    if user and user.get("is_banned"):
        _send_banned(chat_id)
        return

    # вход в приложение (API v1): /start login_<код> или link_<код> — подтверждение кнопками
    if payload.startswith(("login_", "link_")):
        _app_login_prompt(chat_id, frm, payload)
        return

    # first_start_at один раз — до медленных вызовов, чтобы онбординг не сдвинулся
    if user:
        db.execute(
            "UPDATE users SET first_start_at = ? WHERE id = ? AND first_start_at IS NULL",
            (db.utcnow_iso(), user["id"]),
        )

    amb = None
    if payload and user:
        try:
            amb = ambassadors.by_tg(payload, P().id)
        except Exception as exc:  # noqa: BLE001
            print(f"[ambassador] {exc}", flush=True)
    slug_owner = None
    if payload and user and not amb:
        try:
            slug_owner = ambassadors.by_slug(payload, P().id)
        except Exception as exc:  # noqa: BLE001
            print(f"[ref_slug] {exc}", flush=True)
    go_click = None
    if payload.startswith(refgo.PAYLOAD_PREFIX) and user:
        try:
            go_click = refgo.click_from_payload(payload, P().id)
        except Exception as exc:  # noqa: BLE001
            print(f"[refgo] {exc}", flush=True)
    if go_click:
        # переход через домен (go.fgn.media/<слово>): реферал владельцу ссылки + источник (TikTok / YouTube …)
        _apply_referral(user, str(go_click["owner_id"]), is_new)
        try:
            refgo.attach(go_click, user)
        except Exception as exc:  # noqa: BLE001
            print(f"[refgo] attach: {exc}", flush=True)
    elif amb:
        # своя ссылка амбассадора (t.me/бот?start=<что угодно>) — как реф. ссылка на него
        _apply_referral(user, str(amb["id"]), is_new)
    elif slug_owner:
        # своя реф. ссылка, которую человек выбрал в мини-приложении
        _apply_referral(user, str(slug_owner["id"]), is_new)
    elif payload.startswith("ref_") and user:
        _apply_referral(user, payload[4:].strip(), is_new)
    elif payload.startswith("trk_") and user:
        _apply_tracking(user, payload[4:].strip(), frm, is_new)
    elif payload.startswith("promo_") and user:
        _apply_promo(chat_id, user, payload[6:].strip())
    elif payload.startswith("gift_") and user and _send_gift(chat_id, payload[5:].strip()):
        return
    elif re.fullmatch(r"(?i)giftn?_[a-z0-9]{6,16}", payload) and user and _send_gift(chat_id, payload.upper()):
        return  # ссылки старого бота FGN: ?start=GIFT_XXXX
    elif payload.startswith("pay_") and user and _send_payment_return(chat_id, user, payload[4:].strip()):
        return
    elif payload.startswith("payfail_") and user and _send_payment_return(chat_id, user, payload[8:].strip(), failed=True):
        return

    # приветствие сразу: blacklist.enforce может сходить в Remnawave и задержать ответ
    if cabinet.enabled():
        # OEV: новичку — приветствие с бронью номера, подписчику — личный кабинет кнопками
        try:
            cabinet.on_start(api, chat_id, user)
        except Exception as exc:  # noqa: BLE001
            print(f"[cabinet] /start: {type(exc).__name__}: {exc}", flush=True)
            _send_welcome(chat_id)
    else:
        _send_welcome(chat_id)
    try:
        blacklist.enforce(user, log=lambda m: print(m, flush=True))
    except Exception as exc:  # noqa: BLE001
        print(f"[blacklist] ошибка проверки: {exc}", flush=True)
    if user and user.get("is_banned"):
        _send_banned(chat_id)
        return
    _send_migration_notice(chat_id, user)


def _send_gift(chat_id: int, raw: str) -> bool:
    """/start gift_XXXX: что за подарок + кнопка активации в мини-приложении."""
    if not re.fullmatch(r"(?:GIFTN?_)?[A-Za-z0-9]{6,16}", raw or ""):
        return False
    try:
        import reflevels  # type: ignore
        # новые ссылки: gift_<hex>; коды старого бота FGN: GIFT_XXXX / GIFTN_XXXX (и без префикса)
        cands = [reflevels.normalize_gift_code(raw)] if raw.upper().startswith("GIFT") else []
        cands += ["GIFT-" + raw.upper(), "GIFT-N" + raw.upper()]
        info, code = None, cands[0]
        for c in cands:
            info = reflevels.gift_preview(c)
            if info:
                code = c
                break
    except Exception as exc:  # noqa: BLE001
        print(f"[bot] gift preview error: {type(exc).__name__}: {exc}", flush=True)
        info = None
        code = "GIFT-" + raw.upper()
    if not info:
        api("sendMessage", {"chat_id": chat_id, "text": "⚠️ Подарок не найден. Проверьте ссылку."})
        return True
    if info["status"] != "issued":
        text = {"redeemed": "Этот подарок уже активирован.", "revoked": "Этот подарок отменён.",
                "expired": "Срок действия подарка истёк."}.get(info["status"], "Подарок недоступен.")
        api("sendMessage", {"chat_id": chat_id, "text": f"⚠️ {text}"})
        return True
    m = info["months"]
    period = {1: "1 месяц", 3: "3 месяца", 6: "6 месяцев", 12: "12 месяцев"}.get(m, f"{m} мес.")
    text = f"🎁 Вам подарок — подписка на {period}.\n\nКод: <code>{code}</code>"
    markup: dict[str, Any] = {}
    if _miniapp_url():
        url = f"{_miniapp_url()}/gift/activate?code={urllib.parse.quote(code)}"
        markup = {"reply_markup": {"inline_keyboard": [[{"text": "Активировать", "style": "primary", "web_app": {"url": url}}]]}}
    else:
        text += "\n\nОткройте приложение → «Активировать подарок» и введите код."
    api("sendMessage", {"chat_id": chat_id, "text": text, "parse_mode": "HTML", **markup})
    return True


def _send_payment_return(chat_id: int, user: dict[str, Any], payment_id: str, failed: bool = False) -> bool:
    """возврат после оплаты (ЮKassa): кнопка на платёж в мини-приложении; false если не найден."""
    if not _miniapp_url() or not re.fullmatch(r"[a-f0-9]{16,64}", payment_id or ""):
        return False
    pay = db.fetchone("SELECT status FROM payments WHERE payment_id = ? AND user_id = ?", (payment_id, int(user["id"])))
    if not pay:
        return False
    status = pay.get("status")
    if status in ("paid", "processing"):
        text, failed = "✅ Оплата прошла", False
    elif status == "failed" or failed:
        text, failed = ("❌ Платёж отклонён\n\nПроизошла ошибка на стороне провайдера. "
                        "Если деньги списались, они вернутся автоматически в течение 3 дней."), True
    else:
        text = "Возвращаемся к оплате"
    api("sendMessage", {
        "chat_id": chat_id,
        "text": text,
        "reply_markup": {"inline_keyboard": [[{
            "text": "Попробовать снова" if failed else "Открыть", "style": "primary",
            "web_app": {"url": f"{_miniapp_url()}/payment/return?payment_id={payment_id}{'&result=fail' if failed else ''}"},
        }]]},
    })
    return True


def _apply_tracking(user: dict[str, Any], code: str, frm: dict[str, Any], is_new: bool) -> None:
    """учёт перехода по трекинг-ссылке + её приветствие."""
    if not code:
        return
    try:
        full_name = " ".join(x for x in (frm.get("first_name"), frm.get("last_name")) if x) or None
        link = services.register_tracking_click(
            code,
            user_id=int(user["id"]),
            telegram_id=int(user["telegram_id"]),
            username=user.get("username"),
            full_name=full_name,
            is_new_user=is_new,
        )
    except Exception as exc:  # noqa: BLE001
        print(f"[bot] tracking error: {type(exc).__name__}: {exc}", flush=True)
        return
    if link and link.get("welcome_message"):
        api("sendMessage", {
            "chat_id": int(user["telegram_id"]),
            "text": str(link["welcome_message"]),
            "link_preview_options": {"is_disabled": True},
        })


def _apply_promo(chat_id: int, user: dict[str, Any], code: str) -> None:
    """активация промокода из deep-link (/start promo_CODE)."""
    if not code:
        return
    try:
        info = services.activate_promocode(int(user["id"]), code)
        if info.get("type") == "days":
            _send_day_gift(chat_id, int(info["days"]), "promo")
            return
        safe_code = forum._esc(str(info.get("code") or code).upper())
        msg: dict[str, Any] = {
            "chat_id": chat_id,
            "text": f"✅ Промокод <b>{safe_code}</b> активирован — скидка {int(info['percent'])}%.",
            "parse_mode": "HTML",
        }
        # кнопка запуска мини-приложения своего проекта — сразу оформить подписку со скидкой
        if _miniapp_url():
            msg["reply_markup"] = {"inline_keyboard": [[{
                "text": P().bot_text("open_app_text", f"🚀 Открыть {P().name}"),
                "style": "success",
                "web_app": {"url": _miniapp_url()},
            }]]}
        api("sendMessage", msg)
    except services.ServiceError as exc:
        api("sendMessage", {"chat_id": chat_id, "text": f"⚠️ {exc.message}"})
    except Exception as exc:  # noqa: BLE001
        print(f"[bot] promo error: {type(exc).__name__}: {exc}", flush=True)


def days_ru(n: int) -> str:
    n = int(n)
    w = "день" if n % 10 == 1 and n % 100 != 11 else ("дня" if 2 <= n % 10 <= 4 and not 12 <= n % 100 <= 14 else "дней")
    return f"{n} {w}"


def day_gift_text(days: int, source: str) -> str:
    if source == "winback":
        return (f"🎁 Давно не виделись! Дарим {days_ru(days)} подписки {P().name}.\n\n"
                "Чтобы получить, нажмите кнопку «Забрать».")
    return f"🎁 Вы получили {days_ru(days)} к подписке, чтобы получить нажмите кнопку «Забрать»."


def day_gift_markup() -> Optional[dict[str, Any]]:
    """кнопка «Забрать» открывает мини-приложение — там подарок и начисляется."""
    if not _miniapp_url():
        return None
    return {"inline_keyboard": [[{"text": "Забрать", "style": "success", "web_app": {"url": f"{_miniapp_url()}/?gifts=1"}}]]}


def _send_day_gift(chat_id: int, days: int, source: str) -> bool:
    markup = day_gift_markup()
    text = day_gift_text(days, source)
    if not markup:
        text += "\n\nОткройте приложение — подарок ждёт на главной."
    return api("sendMessage", {"chat_id": chat_id, "text": text, **({"reply_markup": markup} if markup else {})}) is not None


def _ensure_user(telegram_id: int, frm: dict[str, Any]) -> int:
    """создаёт пользователя в бд при отсутствии; возвращает internal id."""
    uname = names.tg_username(frm.get("username"))
    row = db.fetchone("SELECT id FROM users WHERE telegram_id = ? AND project_id = ?", (telegram_id, P().id))
    if row:
        if uname:
            db.execute("UPDATE users SET username = ? WHERE id = ?", (uname, row["id"]))
        return int(row["id"])
    import secrets
    import string

    def _ref_code() -> str:
        alphabet = string.ascii_uppercase + string.digits
        while True:
            code = "".join(secrets.choice(alphabet) for _ in range(8))
            if not db.fetchone("SELECT id FROM users WHERE referral_code = ?", (code,)):
                return code

    try:
        db.execute(
            "INSERT INTO users (project_id, telegram_id, username, first_name, last_name, balance, status, is_banned, "
            "referral_code, is_partner, partner_balance, partner_rate, autopay_enabled, created_at) "
            "VALUES (?, ?, ?, ?, ?, 0, 'None', 0, ?, 0, 0, 25, 0, ?)",
            (
                P().id,
                telegram_id,
                uname,
                None,  # имя/фамилию не храним
                None,
                _ref_code(),
                db.utcnow_iso(),
            ),
        )
        return db.last_id()
    except sqlite3.IntegrityError:
        row = db.fetchone("SELECT id FROM users WHERE telegram_id = ? AND project_id = ?", (telegram_id, P().id))
        if not row:
            raise
        if uname:
            db.execute("UPDATE users SET username = ? WHERE id = ?", (uname, row["id"]))
        return int(row["id"])


def _apply_referral(user: dict[str, Any], code: str, is_new: bool = True) -> None:
    # реферер только у нового юзера (иначе фарм со старого)
    if not code or user.get("referred_by") or not is_new:
        return
    # ref_<uid>; старые ref_<CODE> ок
    ref = None
    # пригласивший — только из этого же проекта
    if code.isdigit():
        ref = db.fetchone("SELECT id, referred_by FROM users WHERE id = ? AND project_id = ?", (int(code), P().id))
    if not ref:
        ref = db.fetchone("SELECT id, referred_by FROM users WHERE referral_code = ? AND project_id = ?", (code, P().id))
    if not ref or int(ref["id"]) == int(user["id"]):
        return
    # без петель a<->b
    if ref.get("referred_by") and int(ref["referred_by"]) == int(user["id"]):
        return
    db.execute("UPDATE users SET referred_by = ? WHERE id = ?", (ref["id"], user["id"]))


def handle_pre_checkout(query: dict[str, Any]) -> None:
    # подтвердить за 10с
    payment_id = query.get("invoice_payload") or ""
    payment = fulfillment.get_payment(payment_id) if payment_id else None
    ok = fulfillment.stars_precheckout_ok(payment, query)
    body: dict[str, Any] = {"pre_checkout_query_id": query["id"], "ok": ok}
    if not ok:
        body["error_message"] = "Платёж не найден или уже обработан. Попробуйте снова."
    api("answerPreCheckoutQuery", body)


def handle_successful_payment(message: dict[str, Any]) -> None:
    sp = message.get("successful_payment") or {}
    payment_id = sp.get("invoice_payload") or ""
    charge_id = sp.get("telegram_payment_charge_id") or ""
    chat_id = message["chat"]["id"]
    if not payment_id:
        return
    result = fulfillment.fulfill_payment(
        payment_id, stars_charge_id=charge_id, amount=sp.get("total_amount"),
        stars_payer_id=(message.get("from") or {}).get("id"),
    )
    if result.get("ok"):
        api("sendMessage", {
            "chat_id": chat_id,
            "text": "✅ <b>Оплата получена!</b>\nПодписка активирована. Откройте приложение, чтобы получить ключ.",
            "parse_mode": "HTML",
            "reply_markup": _open_app_keyboard(),
        })
    else:
        api("sendMessage", {
            "chat_id": chat_id,
            "text": "⚠️ Оплата получена, но при активации возникла ошибка. Мы уже разбираемся — напишите в поддержку, если ключ не появился.",
            "parse_mode": "HTML",
        })


def _multipart(method: str, field: str, payload: dict[str, Any], data: bytes, filename: str, mime: str) -> Any:
    """Bot API с файлом (кружок, видео, QR-код). Ответ — result или None."""
    boundary = "----blinbot" + os.urandom(12).hex()
    body = bytearray()
    for name, value in payload.items():
        v = json.dumps(value, ensure_ascii=False) if isinstance(value, (dict, list)) else str(value)
        body += f"--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n".encode() + v.encode("utf-8") + b"\r\n"
    body += (f"--{boundary}\r\nContent-Disposition: form-data; name=\"{field}\"; filename=\"{filename}\"\r\n"
             f"Content-Type: {mime}\r\n\r\n").encode() + data + b"\r\n"
    body += f"--{boundary}--\r\n".encode()
    req = urllib.request.Request(f"{API_BASE}/bot{P().bot_token}/{method}", data=bytes(body),
                                 headers={"Content-Type": f"multipart/form-data; boundary={boundary}"}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            res = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        print(f"[bot:{P().id}] {method} с файлом: {e.code} {e.read()[:200]!r}", flush=True)
        return None
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as e:
        print(f"[bot:{P().id}] {method} с файлом: {e}", flush=True)
        return None
    return res.get("result") if res.get("ok") else None


def upload_bytes(method: str, field: str, payload: dict[str, Any], data: bytes, filename: str, mime: str) -> Any:
    return _multipart(method, field, payload, data, filename, mime)


def upload_path(method: str, field: str, payload: dict[str, Any], path: str) -> Any:
    with open(path, "rb") as fh:
        data = fh.read()
    return _multipart(method, field, payload, data, os.path.basename(path), "video/mp4")


def _channel_matches(chat: dict[str, Any]) -> bool:
    ch = str(P().channel_id or "").strip()
    if not ch:
        return False
    if ch.lstrip("-").isdigit():
        return str(chat.get("id")) == ch
    return ("@" + str(chat.get("username") or "")).lower() == ("@" + ch.lstrip("@")).lower()


def handle_chat_member(upd: dict[str, Any]) -> None:
    """бот — админ новостного канала: отписка/подписка приходит сразу → пробник за канал выключаем/включаем без ожидания."""
    if not P().feature("trial_channel") or not _channel_matches(upd.get("chat") or {}):
        return
    member = (upd.get("new_chat_member") or {})
    tg = int((member.get("user") or {}).get("id") or 0)
    status = str(member.get("status") or "")
    if not tg or not status:
        return
    code, res = cabinet.core_internal("/api/internal/channel-member", {"telegram_id": tg, "status": status})
    if code != 200:
        print(f"[bot:{P().id}] канал: не обработал {tg} {status}: {code} {res}", flush=True)


def _funnel_traffic(user: dict[str, Any]) -> Optional[int]:
    code, res = cabinet.core("GET", "/subscription/traffic", int(user["telegram_id"]))
    if code != 200 or not isinstance(res, dict) or not res.get("available"):
        return None
    try:
        return int(res.get("used_bytes") or 0)
    except (TypeError, ValueError):
        return None


def _funnel_devices(user: dict[str, Any]) -> Optional[int]:
    code, res = cabinet.core("GET", "/devices", int(user["telegram_id"]))
    return int((res or {}).get("used") or 0) if code == 200 and isinstance(res, dict) else None


def start_funnel() -> None:
    """воронка OEV: раз в минуту по проектам с feature funnel."""
    def _loop() -> None:
        time.sleep(30)
        while True:
            for p in projects.all_projects():
                if not p.bot_token or not p.feature("funnel"):
                    continue
                with projects.use(p.id):
                    try:
                        funnel.run_once(api, upload_path, _funnel_traffic, log=lambda m: print(m, flush=True),
                                        devices_used=_funnel_devices)
                    except Exception as exc:  # noqa: BLE001
                        print(f"[funnel:{p.id}] ошибка прохода: {type(exc).__name__}: {exc}", flush=True)
            time.sleep(60)
    threading.Thread(target=_loop, name="funnel", daemon=True).start()


def handle_callback(cq: dict[str, Any]) -> None:
    """кнопки форума «выводы»: одобрить / отклонить."""
    data = str(cq.get("data") or "")
    cq_id = cq.get("id")
    from_id = int((cq.get("from") or {}).get("id") or 0)
    msg = cq.get("message") or {}
    chat_id = (msg.get("chat") or {}).get("id")
    message_id = msg.get("message_id")
    thread_id = msg.get("message_thread_id")

    def answer(text: str = "") -> None:
        api("answerCallbackQuery", {"callback_query_id": cq_id, "text": text})

    # кабинет в боте: кнопки c:<экран>
    if data.startswith("c:") and cabinet.enabled():
        cabinet.on_callback(api, upload_bytes, cq)
        return

    # вход в приложение: al:ok:<id> / al:no:<id>
    if data.startswith(("al:ok:", "al:no:")):
        _, act, lid = data.split(":", 2)
        code, res = cabinet.core_internal("/api/internal/app-login", {
            "action": "confirm" if act == "ok" else "deny", "login_id": lid, "telegram_id": from_id,
            "username": (cq.get("from") or {}).get("username")})
        text = (res or {}).get("text") if isinstance(res, dict) else None
        answer()
        if chat_id and message_id:
            api("editMessageText", {"chat_id": chat_id, "message_id": message_id,
                                    "text": text or "Не получилось — попробуйте ещё раз в приложении."})
        return

    # приглашение в семью из приложения: famacc:<id> / famdec:<id>
    if data.startswith(("famacc:", "famdec:")):
        kind, _, inv_id = data.partition(":")
        code, res = cabinet.core_internal("/api/internal/family-invite", {
            "invite_id": int(inv_id or 0), "telegram_id": from_id, "accept": kind == "famacc"})
        text = (res or {}).get("text") if isinstance(res, dict) else None
        answer()
        if chat_id and message_id:
            api("editMessageText", {"chat_id": chat_id, "message_id": message_id,
                                    "text": text or "Не получилось — попробуйте позже."})
        return

    # кнопки опроса из уже отправленных сообщений: опрос удалён
    if data == "survey:start" or data.startswith(("sv:", "svm:", "svd:")):
        answer("Опрос больше не проводится")
        return

    # старые кнопки выводов: только панель
    if data.startswith("wd_ok_") or data.startswith("wd_no_"):
        answer("Выводы обрабатываются в панели: Пользователи → Выводы")
        return

    answer()


def process_update(update: dict[str, Any]) -> None:
    try:
        if "pre_checkout_query" in update:
            handle_pre_checkout(update["pre_checkout_query"])
            return
        if "callback_query" in update:
            handle_callback(update["callback_query"])
            return
        if "chat_member" in update:
            handle_chat_member(update["chat_member"])
            return
        message = update.get("message") or update.get("edited_message")
        if not message:
            return
        if message.get("successful_payment"):
            handle_successful_payment(message)
            return
        text = message.get("text") or ""
        if text.startswith("/start"):
            handle_start(message)
            return
        if cabinet.enabled() and (message.get("chat") or {}).get("type") == "private" and "edited_message" not in update:
            cabinet.on_message(api, message)
            return
    except Exception as exc:  # noqa: BLE001
        print(f"[bot] ошибка обработки апдейта: {type(exc).__name__}: {exc}", flush=True)


# getUpdates не должен ждать fulfill/remnawave: иначе /start стоит в очереди минутами
_UPDATE_WORKERS = 12
_update_q: "queue.Queue[Optional[tuple[str, dict[str, Any]]]]" = queue.Queue(maxsize=500)
_workers_lock = threading.Lock()
_workers_started = False


def _update_worker() -> None:
    while True:
        item = _update_q.get()
        try:
            if not item:
                continue
            pid, upd = item
            with projects.use(pid):
                process_update(upd)
        except Exception as exc:  # noqa: BLE001
            print(f"[bot] ошибка воркера: {type(exc).__name__}: {exc}", flush=True)
        finally:
            _update_q.task_done()


def _ensure_update_workers() -> None:
    global _workers_started
    with _workers_lock:
        if _workers_started:
            return
        _workers_started = True
        for i in range(_UPDATE_WORKERS):
            threading.Thread(target=_update_worker, name=f"bot-upd-{i}", daemon=True).start()


def _dispatch_update(pid: str, upd: dict[str, Any]) -> None:
    try:
        _update_q.put((pid, upd), timeout=1.0)
    except queue.Full:
        with projects.use(pid):
            process_update(upd)


def _poll(pid: str, token: str) -> None:
    """long polling одного бота (в контексте его проекта). Токен сменили / убрали в панели — поток завершается."""
    _ensure_update_workers()
    with projects.use(pid):
        me = api("getMe")
        if me:
            print(f"[bot:{pid}] запущен как @{me.get('username')}", flush=True)
        else:
            print(f"[bot:{pid}] предупреждение: getMe не ответил (проверьте токен/сеть).", flush=True)
        # polling: снять webhook
        api("deleteWebhook", {"drop_pending_updates": False})
        cmds = [{"command": "start", "description": P().bot_text("command_description", f"Запустить {P().name}")}]
        if cabinet.enabled():
            cmds.append({"command": "menu", "description": "🏠 Главное меню"})
        api("setMyCommands", {"commands": cmds})
        offset = 0
        allowed = ["message", "edited_message", "callback_query", "pre_checkout_query", "chat_member"]
        reported = ""
        while P().bot_token == token and P().active:
            try:
                updates = api("getUpdates", {
                    "offset": offset, "timeout": 25, "limit": 100, "allowed_updates": allowed,
                }, timeout=35)
                if updates is None:
                    # getUpdates не прошёл: раньше молча крутились в цикле и бот «молчал»
                    code, desc = last_error() or (0, "нет ответа")
                    msg = desc
                    if code == 409:
                        msg = ("этот токен уже опрашивает другая программа (другой бот/сервер с тем же токеном) "
                               "или ей выставлен webhook — остановите её или выпустите боту новый токен в @BotFather")
                    elif code == 401:
                        msg = "токен недействителен — обновите его в панели (Настройки → Проект)"
                    if msg != reported:
                        print(f"[bot:{pid}] не получает сообщения: {msg} ({code or '—'}: {desc})", flush=True)
                        reported = msg
                    time.sleep(2 if code == 409 else 1)
                    if code == 409:
                        api("deleteWebhook", {"drop_pending_updates": False})
                    continue
                if reported:
                    print(f"[bot:{pid}] снова получает сообщения", flush=True)
                    reported = ""
                if not updates or P().bot_token != token or not P().active:
                    continue
                for upd in updates:
                    offset = max(offset, int(upd["update_id"]) + 1)
                    # pre_checkout: Telegram даёт 10с — не кладём в очередь
                    if "pre_checkout_query" in upd:
                        process_update(upd)
                    else:
                        _dispatch_update(pid, upd)
            except Exception as exc:  # noqa: BLE001
                print(f"[bot:{pid}] ошибка цикла: {type(exc).__name__}: {exc}", flush=True)
                time.sleep(2)
        print(f"[bot:{pid}] токен изменён или проект выключен в панели — переподключение", flush=True)


SUPERVISE_SEC = 10


def run() -> None:
    """бот всех проектов сети. Токены — в панели (Настройки → Проект), подхватываются без перезапуска."""

    db.init_db()
    # фоновые напоминания — одни на всю сеть; каждое сообщение уходит ботом проекта пользователя
    api.last_error = last_error  # type: ignore[attr-defined]  # причина отказа Telegram — в логах рассыльщика
    reminders.start_background(api, log=lambda m: print(m, flush=True))
    start_funnel()

    running: dict[str, tuple[str, threading.Thread]] = {}
    warned: set[str] = set()
    while True:
        try:
            for p in projects.all_projects():
                tok = p.bot_token
                cur = running.get(p.id)
                if tok and not p.active:
                    # проект выключен в панели (начальное меню): бот молчит
                    if p.id not in warned:
                        print(f"[bot:{p.id}] проект {p.name} выключен в панели.", flush=True)
                        warned.add(p.id)
                    continue
                if not tok:
                    if p.id not in warned:
                        print(f"[bot:{p.id}] бот проекта {p.name} не подключён — панель → Настройки → Проект.", flush=True)
                        warned.add(p.id)
                    continue
                warned.discard(p.id)
                # второй getUpdates на тот же токен → 409, бот «молчит» минутами
                if cur and cur[1].is_alive():
                    continue
                t = threading.Thread(target=_poll, args=(p.id, tok), name=f"bot-{p.id}", daemon=True)
                running[p.id] = (tok, t)
                t.start()
        except KeyboardInterrupt:
            break
        except Exception as exc:  # noqa: BLE001
            print(f"[bot] супервизор: {type(exc).__name__}: {exc}", flush=True)
        time.sleep(SUPERVISE_SEC)


if __name__ == "__main__":
    run()
