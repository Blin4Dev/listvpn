"""Автопродление (feature autopay): ЮKassa сохраняет способ оплаты, и за сутки до конца подписки
сервис сам списывает продление на тот же срок и то же число устройств.

  • по умолчанию выключено — включает только сам человек (мини-приложение: оплата / профиль / продление; бот: профиль);
  • включил без сохранённого способа — способ сохранится при следующей оплате картой, SberPay или СБП
    (в платёж ЮKassa уходит save_payment_method; форма ЮKassa сама покажет способы, которые можно сохранить);
  • списание: за CHARGE_BEFORE до конца подписки, без подтверждения (payment_method_id). Не прошло —
    повтор через RETRY_AFTER, пока подписка не кончилась + GRACE (по договорённости — доступ держим ещё 48 ч);
    после MAX_FAILS неудач подряд — автопродление выключается, человеку пишем;
  • выключил — сохранённый способ забываем (повторно включить = снова сохранить при оплате);
  • автоплатежи в магазине ЮKassa включаются отдельно (заявка менеджеру ЮKassa) — без этого ЮKassa
    отклонит save_payment_method; ошибку видно в панели и в логах.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Optional

try:
    from . import database as db  # type: ignore
    from . import projects  # type: ignore
except ImportError:
    import database as db  # type: ignore
    import projects  # type: ignore

# способы ЮKassa, которые храним (по договорённости: карта, SberPay, СБП)
SAVE_TYPES = {"bank_card": "card", "sberbank": "sberpay", "sbp": "sbp"}
SAVE_METHODS = ("card", "sberpay", "sbp")
CHARGE_BEFORE = timedelta(hours=24)
RETRY_AFTER = timedelta(hours=12)
GRACE = timedelta(hours=48)
MAX_FAILS = 4

_SCHEMA_OK = False


def available(project_id: Optional[str] = None) -> bool:
    try:
        p = projects.get(project_id) if project_id else projects.current()
        return bool(p.feature("autopay"))
    except Exception:  # noqa: BLE001
        return False


def ensure_schema() -> None:
    global _SCHEMA_OK
    if _SCHEMA_OK:
        return
    db.execute(
        "CREATE TABLE IF NOT EXISTS autopay (project_id TEXT NOT NULL, user_id INTEGER NOT NULL, enabled INTEGER NOT NULL DEFAULT 0, "
        "pm_id TEXT, pm_type TEXT, pm_title TEXT, months INTEGER, devices INTEGER, fails INTEGER NOT NULL DEFAULT 0, "
        "next_try_at TEXT, last_error TEXT, last_payment_id TEXT, grace_sub_id INTEGER, updated_at TEXT NOT NULL, "
        "PRIMARY KEY (project_id, user_id))")
    db.execute(
        "CREATE TABLE IF NOT EXISTS autopay_charges (payment_id TEXT PRIMARY KEY, project_id TEXT NOT NULL, user_id INTEGER NOT NULL, "
        "subscription_id INTEGER, cycle_expires_at TEXT, status TEXT NOT NULL DEFAULT 'pending', error TEXT, created_at TEXT NOT NULL)")
    db.execute("CREATE INDEX IF NOT EXISTS idx_autopay_charges_user ON autopay_charges(user_id)")
    _SCHEMA_OK = True


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _parse(v: Any) -> Optional[datetime]:
    if not v:
        return None
    try:
        dt = datetime.fromisoformat(str(v).replace("Z", "+00:00"))
    except ValueError:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def get(user_id: int, project_id: Optional[str] = None) -> dict[str, Any]:
    ensure_schema()
    pid = project_id or projects.current().id
    row = db.fetchone("SELECT * FROM autopay WHERE project_id = ? AND user_id = ?", (pid, int(user_id)))
    return row or {"project_id": pid, "user_id": int(user_id), "enabled": 0, "pm_id": None, "pm_type": None,
                   "pm_title": None, "months": None, "devices": None, "fails": 0, "next_try_at": None,
                   "last_error": None, "last_payment_id": None, "grace_sub_id": None}


def _upsert(user_id: int, **fields: Any) -> dict[str, Any]:
    ensure_schema()
    pid = projects.current().id
    cur = get(user_id, pid)
    cur.update(fields)
    db.execute(
        "INSERT INTO autopay (project_id, user_id, enabled, pm_id, pm_type, pm_title, months, devices, fails, next_try_at, "
        "last_error, last_payment_id, grace_sub_id, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) "
        "ON CONFLICT(project_id, user_id) DO UPDATE SET enabled = excluded.enabled, pm_id = excluded.pm_id, "
        "pm_type = excluded.pm_type, pm_title = excluded.pm_title, months = excluded.months, devices = excluded.devices, "
        "fails = excluded.fails, next_try_at = excluded.next_try_at, last_error = excluded.last_error, "
        "last_payment_id = excluded.last_payment_id, grace_sub_id = excluded.grace_sub_id, updated_at = excluded.updated_at",
        (pid, int(user_id), int(bool(cur.get("enabled"))), cur.get("pm_id"), cur.get("pm_type"), cur.get("pm_title"),
         cur.get("months"), cur.get("devices"), int(cur.get("fails") or 0), cur.get("next_try_at"), cur.get("last_error"),
         cur.get("last_payment_id"), cur.get("grace_sub_id"), db.utcnow_iso()))
    try:  # старое поле users.autopay_enabled — для панели и выгрузок
        db.execute("UPDATE users SET autopay_enabled = ?, autopay_method = ? WHERE id = ?",
                   (int(bool(cur.get("enabled"))), cur.get("pm_type"), int(user_id)))
    except Exception:  # noqa: BLE001
        pass
    return get(user_id, pid)


def set_enabled(user_id: int, on: bool) -> dict[str, Any]:
    """переключатель. Выключение забывает сохранённый способ — без согласия ничего не списываем."""
    if on:
        return _upsert(user_id, enabled=1, fails=0, next_try_at=None, last_error=None)
    return _upsert(user_id, enabled=0, pm_id=None, pm_type=None, pm_title=None, fails=0, next_try_at=None, last_error=None)


def wants_save(user_id: int, method: str, explicit: Optional[bool] = None) -> bool:
    """нужно ли просить ЮKassa сохранить способ в этом платеже."""
    if not available() or str(method or "") not in SAVE_METHODS:
        return False
    if explicit is not None:
        return bool(explicit)
    return bool(get(user_id).get("enabled"))


def method_title(pm: dict[str, Any]) -> str:
    t = str(pm.get("type") or "")
    if t == "bank_card":
        card = pm.get("card") or {}
        last4 = str(card.get("last4") or "")
        kind = str(card.get("card_type") or "").replace("Unknown", "").strip()
        return f"{kind or 'Карта'} •• {last4}".strip() if last4 else "Карта"
    if t == "sberbank":
        return "SberPay"
    if t == "sbp":
        bank = ((pm.get("sbp_operation") or {}).get("bank_name") or (pm.get("bank") or {}).get("name") or "").strip()
        return f"СБП · {bank}" if bank else "СБП"
    return str(pm.get("title") or t or "способ оплаты")


def remember_method(payment: dict[str, Any], yp: dict[str, Any]) -> bool:
    """оплата прошла: ЮKassa сохранила способ → запомнить (срок и устройства — для следующих списаний)."""
    pm = yp.get("payment_method") if isinstance(yp.get("payment_method"), dict) else {}
    uid = int(payment["user_id"])
    devices = int(payment.get("plan_devices") or 0) + int(payment.get("extra_devices") or 0)
    months = int(payment.get("months") or 1)
    if (payment.get("purpose") or "subscription") not in ("subscription", "extend"):
        return False
    with projects.use(projects.of_user(uid) or projects.current().id):
        if not available():
            return False
        cur = get(uid)
        if not (pm.get("saved") and pm.get("id") and str(pm.get("type")) in SAVE_TYPES):
            # без сохранения: только срок/устройства, если автопродление включено
            if cur.get("enabled") and cur.get("pm_id"):
                _upsert(uid, months=months, devices=devices or cur.get("devices"))
            return False
        title = method_title(pm)
        if str(pm["id"]) == str(cur.get("pm_id") or "") and cur.get("pm_title") and not (pm.get("card") or pm.get("sbp_operation")):
            title = cur["pm_title"]  # автосписание: ЮKassa присылает способ без подробностей — название оставляем
        _upsert(uid, enabled=1, pm_id=str(pm["id"]), pm_type=SAVE_TYPES[str(pm["type"])], pm_title=title,
                months=months, devices=devices or None, fails=0, next_try_at=None, last_error=None)
        return True


def status(user: dict[str, Any], sub: Optional[dict[str, Any]] = None, amount: Optional[float] = None) -> dict[str, Any]:
    """для мини-приложения и бота."""
    a = get(int(user["id"]))
    exp = _parse((sub or {}).get("expires_at"))
    next_at = (exp - CHARGE_BEFORE) if (a.get("enabled") and a.get("pm_id") and exp) else None
    return {
        "available": available(),
        "enabled": bool(a.get("enabled")),
        "method": {"type": a.get("pm_type"), "title": a.get("pm_title")} if a.get("pm_id") else None,
        "months": a.get("months"),
        "devices": a.get("devices"),
        "next_charge_at": next_at.isoformat() if next_at else None,
        "amount": amount,
        "fails": int(a.get("fails") or 0),
        "last_error": a.get("last_error"),
        "save_methods": list(SAVE_METHODS),
    }


def due(now: Optional[datetime] = None) -> list[dict[str, Any]]:
    """кому пора списать: включено, способ сохранён, подписка (не пробная) кончается в ближайшие сутки
    или кончилась не больше GRACE назад, и время следующей попытки наступило."""
    ensure_schema()
    now = now or _now()
    pid = projects.current().id
    rows = db.fetchall(
        "SELECT a.*, s.id AS sub_id, s.expires_at AS sub_expires_at, s.status AS sub_status, s.devices_limit AS sub_devices "
        "FROM autopay a JOIN subscriptions s ON s.user_id = a.user_id "
        "JOIN users u ON u.id = a.user_id "
        "WHERE a.project_id = ? AND a.enabled = 1 AND a.pm_id IS NOT NULL AND COALESCE(u.is_banned, 0) = 0 "
        "AND s.type != 'trial' AND s.status IN ('Active', 'Expired') AND s.expires_at IS NOT NULL "
        "AND s.expires_at <= ? AND s.expires_at >= ? "
        "AND (a.next_try_at IS NULL OR a.next_try_at <= ?) "
        "ORDER BY s.expires_at", (pid, (now + CHARGE_BEFORE).isoformat(), (now - GRACE).isoformat(), now.isoformat()))
    out: dict[int, dict[str, Any]] = {}
    for r in rows:  # одна (последняя) подписка на человека
        cur = out.get(int(r["user_id"]))
        if not cur or str(r["sub_expires_at"]) > str(cur["sub_expires_at"]):
            out[int(r["user_id"])] = r
    return list(out.values())


def charge_started(user_id: int, payment_id: str, sub: dict[str, Any]) -> None:
    ensure_schema()
    db.execute("INSERT OR IGNORE INTO autopay_charges (payment_id, project_id, user_id, subscription_id, cycle_expires_at, "
               "status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)",
               (payment_id, projects.current().id, int(user_id), sub.get("sub_id"), sub.get("sub_expires_at"), db.utcnow_iso()))
    _upsert(user_id, last_payment_id=payment_id, next_try_at=(_now() + RETRY_AFTER).isoformat())


def charge_done(payment_id: str, ok: bool, error: str = "") -> Optional[dict[str, Any]]:
    """итог списания. Возвращает строку autopay (для уведомления) или None, если это не автосписание."""
    ensure_schema()
    ch = db.fetchone("SELECT * FROM autopay_charges WHERE payment_id = ?", (payment_id,))
    if not ch or ch.get("status") != "pending":
        return None
    db.execute("UPDATE autopay_charges SET status = ?, error = ? WHERE payment_id = ?",
               ("paid" if ok else "failed", error[:300] or None, payment_id))
    with projects.use(ch["project_id"]):
        uid = int(ch["user_id"])
        if ok:
            return _upsert(uid, fails=0, next_try_at=None, last_error=None)
        a = get(uid)
        fails = int(a.get("fails") or 0) + 1
        if fails >= MAX_FAILS:
            return {**_upsert(uid, enabled=0, pm_id=None, pm_type=None, pm_title=None, fails=fails,
                              last_error=error[:300] or "оплата не прошла", next_try_at=None), "gave_up": True}
        return _upsert(uid, fails=fails, last_error=error[:300] or "оплата не прошла",
                       next_try_at=(_now() + RETRY_AFTER).isoformat())


def is_charge(payment_id: str) -> bool:
    ensure_schema()
    return db.fetchone("SELECT 1 AS x FROM autopay_charges WHERE payment_id = ?", (payment_id,)) is not None


def mark_grace(user_id: int, sub_id: int) -> bool:
    """подписка кончилась, а списание не прошло: доступ держим ещё 48 ч — один раз на подписку."""
    a = get(user_id)
    if int(a.get("grace_sub_id") or 0) == int(sub_id):
        return False
    _upsert(user_id, grace_sub_id=int(sub_id))
    return True


def stats() -> dict[str, Any]:
    ensure_schema()
    pid = projects.current().id
    r = db.fetchone("SELECT SUM(enabled) AS on_, SUM(CASE WHEN enabled = 1 AND pm_id IS NOT NULL THEN 1 ELSE 0 END) AS saved "
                    "FROM autopay WHERE project_id = ?", (pid,)) or {}
    c = db.fetchone("SELECT SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END) AS paid, "
                    "SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed FROM autopay_charges WHERE project_id = ?", (pid,)) or {}
    return {"enabled": int(r.get("on_") or 0), "saved": int(r.get("saved") or 0),
            "charged": int(c.get("paid") or 0), "failed": int(c.get("failed") or 0)}
