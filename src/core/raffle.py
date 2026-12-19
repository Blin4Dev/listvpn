"""Розыгрыш OPN (feature opn_raffle): номера за оплаты подписки.

Номера = (номера тарифа + номера за оплативших друзей) × бонус.
  • номера тарифа — по сроку оплаты (панель: 1 мес → 1, 3 мес → 3, 6 мес → 8, 12 мес → 20);
  • бонус — больший из двух: «за продление без пауз» (1-я оплата ×1.0, 2-я подряд ×1.5, 3-я и дальше ×2.0)
    и «за длинный тариф» (6 мес ×1.5, 12 мес ×2 — сразу);
  • «без пауз» — следующая оплата пришла не позже, чем через N дней после конца оплаченного срока
    (панель, по умолчанию 3). Иначе бонус снова с ×1.0;
  • друг оплатил подписку впервые — пригласившему +2 номера × его текущий бонус;
  • дробь округляем вверх (в пользу человека). Пробник номеров не даёт.
Каждый номер — порядковый номер в реестре проекта (ticket_from..ticket_to). Перед эфиром панель выгружает
реестр CSV и его SHA-256. В розыгрыше участвуют номера тех, у кого подписка активна.

Здесь же — закрытый клуб (feature club): одноразовое приглашение в Telegram-чат для активных подписчиков,
а кто перестал быть подписчиком — удаляется из чата фоновой проверкой; и пробник за подписку на канал
(feature trial_channel): отписался во время пробника — пробник завершается.
"""
from __future__ import annotations

import hashlib
import json
import math
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

try:
    from . import database as db  # type: ignore
    from . import projects  # type: ignore
except ImportError:
    import database as db  # type: ignore
    import projects  # type: ignore

DEFAULT_COUPONS = {1: 1, 3: 3, 6: 8, 12: 20}
DEFAULT_PLAN_MULT = {6: 1.5, 12: 2.0}
DEFAULT_STREAK = [1.0, 1.5, 2.0]
DEFAULT_PRIZES = [
    {"title": "Porsche Panamera GTS", "subtitle": "Открытый SHA-256 реестр за 1 час до эфира",
     "when": "При 25 000 участников", "image": "panamera", "goal": 25000},
    {"title": "iPhone 17 Pro Max", "subtitle": "Участвуют все твои номера", "when": "Первый розыгрыш · 1 января",
     "image": "iphone", "date": "2027-01-01T00:00:00+03:00"},
]
PURPOSES = ("subscription", "extend")
_SCHEMA_OK = False


def enabled(project_id: Optional[str] = None) -> bool:
    try:
        p = projects.get(project_id) if project_id else projects.current()
        return bool(p.feature("opn_raffle")) and db.get_setting("raffle_enabled", "1") != "0"
    except Exception:  # noqa: BLE001
        return False


def ensure_schema() -> None:
    global _SCHEMA_OK
    if _SCHEMA_OK:
        return
    db.execute(
        "CREATE TABLE IF NOT EXISTS raffle_entries (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT NOT NULL, "
        "user_id INTEGER NOT NULL, kind TEXT NOT NULL, payment_id TEXT, friend_id INTEGER, months INTEGER, base INTEGER NOT NULL, "
        "mult REAL NOT NULL, count INTEGER NOT NULL, ticket_from INTEGER NOT NULL, ticket_to INTEGER NOT NULL, created_at TEXT NOT NULL)")
    db.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_raffle_pay ON raffle_entries(project_id, kind, payment_id, user_id)")
    db.execute("CREATE INDEX IF NOT EXISTS idx_raffle_user ON raffle_entries(user_id)")
    db.execute(
        "CREATE TABLE IF NOT EXISTS raffle_streaks (project_id TEXT NOT NULL, user_id INTEGER NOT NULL, streak INTEGER NOT NULL, "
        "paid_until TEXT, updated_at TEXT NOT NULL, PRIMARY KEY (project_id, user_id))")
    db.execute(
        "CREATE TABLE IF NOT EXISTS club_invites (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT NOT NULL, user_id INTEGER NOT NULL, "
        "telegram_id INTEGER, link TEXT NOT NULL, created_at TEXT NOT NULL, removed_at TEXT)")
    db.execute("CREATE INDEX IF NOT EXISTS idx_club_user ON club_invites(user_id)")
    # бронь номера на 24 часа после /start (бот OPN): оплатил вовремя — этот номер твой, нет — сгорает
    db.execute(
        "CREATE TABLE IF NOT EXISTS raffle_reservations (project_id TEXT NOT NULL, user_id INTEGER NOT NULL, number INTEGER NOT NULL, "
        "created_at TEXT NOT NULL, expires_at TEXT NOT NULL, used_payment_id TEXT, PRIMARY KEY (project_id, user_id))")
    _SCHEMA_OK = True


# ── настройки (панель → Розыгрыш) ──
def _json(key: str, default: Any) -> Any:
    try:
        v = json.loads(db.get_setting(key, "") or "null")
        return v if v is not None else default
    except (TypeError, ValueError):
        return default


def config() -> dict[str, Any]:
    coupons = {int(k): int(v) for k, v in (_json("raffle_coupons", {}) or {}).items()} or dict(DEFAULT_COUPONS)
    plan_mult = {int(k): float(v) for k, v in (_json("raffle_plan_mult", {}) or {}).items()} if db.get_setting("raffle_plan_mult", "") else dict(DEFAULT_PLAN_MULT)
    streak = [float(x) for x in (_json("raffle_streak", []) or [])] or list(DEFAULT_STREAK)
    return {
        "enabled": db.get_setting("raffle_enabled", "1") != "0",
        "coupons": coupons,
        "plan_mult": plan_mult,
        "streak": streak,
        "grace_days": int(float(db.get_setting("raffle_grace_days", "3") or 3)),
        "friend": int(float(db.get_setting("raffle_friend", "2") or 2)),
        "prizes": _json("raffle_prizes", None) or list(DEFAULT_PRIZES),
        "club_chat_id": (db.get_setting("club_chat_id", "") or "").strip(),
        "club_title": db.get_setting("club_title", "") or "Закрытый клуб OEV TIME",
        "club_line": db.get_setting("club_line", "") or "Инсайды и закрытые эфиры",
        "servers": int(float(db.get_setting("opn_servers", "0") or 0)),
    }


def set_config(data: dict[str, Any]) -> dict[str, Any]:
    if "enabled" in data:
        db.set_setting("raffle_enabled", "1" if data["enabled"] else "0")
    if "coupons" in data:
        db.set_setting("raffle_coupons", json.dumps({str(int(k)): max(0, int(v)) for k, v in data["coupons"].items()}))
    if "plan_mult" in data:
        db.set_setting("raffle_plan_mult", json.dumps({str(int(k)): max(1.0, float(v)) for k, v in data["plan_mult"].items()}))
    if "streak" in data:
        st = [max(1.0, float(x)) for x in data["streak"]][:6] or list(DEFAULT_STREAK)
        db.set_setting("raffle_streak", json.dumps(st))
    if "grace_days" in data:
        db.set_setting("raffle_grace_days", str(max(0, min(60, int(data["grace_days"])))))
    if "friend" in data:
        db.set_setting("raffle_friend", str(max(0, min(100, int(data["friend"])))))
    if "prizes" in data:
        db.set_setting("raffle_prizes", json.dumps(list(data["prizes"])[:6], ensure_ascii=False))
    for k in ("club_chat_id", "club_title", "club_line"):
        if k in data:
            db.set_setting(k, str(data[k] or "").strip()[:200])
    if "servers" in data:
        db.set_setting("opn_servers", str(max(0, int(data["servers"] or 0))))
    return config()


def coupons_for(months: int, cfg: Optional[dict[str, Any]] = None) -> int:
    c = (cfg or config())["coupons"]
    if months in c:
        return int(c[months])
    # срок не из списка — по ближайшему меньшему
    keys = sorted(k for k in c if k <= months)
    return int(c[keys[-1]]) if keys else 0


def plan_mult_for(months: int, cfg: Optional[dict[str, Any]] = None) -> float:
    pm = (cfg or config())["plan_mult"]
    keys = sorted(k for k in pm if k <= months)
    return float(pm[keys[-1]]) if keys else 1.0


def streak_mult(streak: int, cfg: Optional[dict[str, Any]] = None) -> float:
    st = (cfg or config())["streak"]
    return float(st[min(max(streak, 1), len(st)) - 1])


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _parse(v: Optional[str]) -> Optional[datetime]:
    if not v:
        return None
    try:
        d = datetime.fromisoformat(str(v).replace("Z", "+00:00"))
    except ValueError:
        return None
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def streak_state(user_id: int, project_id: Optional[str] = None) -> dict[str, Any]:
    """текущий бонус человека: сколько оплат подряд и не прервалась ли серия."""
    ensure_schema()
    pid = project_id or projects.current().id
    cfg = config()
    row = db.fetchone("SELECT * FROM raffle_streaks WHERE project_id = ? AND user_id = ?", (pid, int(user_id)))
    streak = int(row["streak"]) if row else 0
    until = _parse(row["paid_until"]) if row else None
    alive = bool(until and _now() <= until + timedelta(days=cfg["grace_days"]))
    if not alive:
        streak = 0
    cur = streak_mult(streak, cfg) if streak else 1.0
    nxt = streak_mult(streak + 1, cfg)
    return {"streak": streak, "mult": cur, "next_mult": nxt, "paid_until": until.isoformat() if until else None,
            "grace_days": cfg["grace_days"], "levels": cfg["streak"]}


RESERVE_HOURS = 24


def _next_ticket(pid: str) -> int:
    r = db.fetchone("SELECT MAX(ticket_to) AS m FROM raffle_entries WHERE project_id = ?", (pid,))
    b = db.fetchone("SELECT MAX(number) AS m FROM raffle_reservations WHERE project_id = ?", (pid,))
    return max(int((r or {}).get("m") or 0), int((b or {}).get("m") or 0)) + 1


def reservation(user_id: int, project_id: Optional[str] = None) -> Optional[dict[str, Any]]:
    """действующая бронь (не использована и не сгорела)."""
    ensure_schema()
    pid = project_id or projects.current().id
    r = db.fetchone("SELECT * FROM raffle_reservations WHERE project_id = ? AND user_id = ?", (pid, int(user_id)))
    if not r or r.get("used_payment_id"):
        return None
    exp = _parse(r.get("expires_at"))
    if not exp or exp <= _now():
        return None
    return r


def reserve(user_id: int) -> Optional[dict[str, Any]]:
    """/start: закрепить за новичком следующий номер на 24 часа. Уже платил — брони нет; сгорела — новая."""
    if not enabled():
        return None
    ensure_schema()
    pid = projects.current().id
    if db.fetchone("SELECT id FROM raffle_entries WHERE project_id = ? AND user_id = ? AND kind = 'payment'", (pid, int(user_id))):
        return None
    cur = reservation(user_id, pid)
    if cur:
        return cur
    old = db.fetchone("SELECT * FROM raffle_reservations WHERE project_id = ? AND user_id = ?", (pid, int(user_id)))
    if old and old.get("used_payment_id"):
        return None
    now = _now()
    num = _next_ticket(pid)
    db.execute("INSERT OR REPLACE INTO raffle_reservations (project_id, user_id, number, created_at, expires_at, used_payment_id) "
               "VALUES (?, ?, ?, ?, ?, NULL)", (pid, int(user_id), num, now.isoformat(),
                                                (now + timedelta(hours=RESERVE_HOURS)).isoformat()))
    return reservation(user_id, pid)


def ranges(user_id: int, project_id: Optional[str] = None) -> list[tuple[int, int]]:
    """номера человека диапазонами (соседние склеены)."""
    ensure_schema()
    pid = project_id or projects.current().id
    rows = db.fetchall("SELECT ticket_from, ticket_to FROM raffle_entries WHERE project_id = ? AND user_id = ? "
                       "AND ticket_to >= ticket_from ORDER BY ticket_from", (pid, int(user_id)))
    out: list[list[int]] = []
    for r in rows:
        a, b = int(r["ticket_from"]), int(r["ticket_to"])
        if out and a <= out[-1][1] + 1:
            out[-1][1] = max(out[-1][1], b)
        else:
            out.append([a, b])
    return [(a, b) for a, b in out]


def _add(pid: str, user_id: int, kind: str, payment_id: str, base: int, mult: float, months: Optional[int],
         friend_id: Optional[int] = None, reserved: Optional[int] = None) -> int:
    count = int(math.ceil(base * mult - 1e-9)) if base > 0 else 0
    if count <= 0:
        return 0
    if reserved and kind == "payment":
        # бронь: первый номер — забронированный, остальные — подряд с конца реестра
        if db.fetchone("SELECT id FROM raffle_entries WHERE project_id = ? AND kind = 'payment' AND payment_id = ? AND user_id = ?",
                       (pid, payment_id, int(user_id))):
            return 0
        db.execute("INSERT OR IGNORE INTO raffle_entries (project_id, user_id, kind, payment_id, friend_id, months, base, mult, count, "
                   "ticket_from, ticket_to, created_at) VALUES (?, ?, 'reserve', ?, NULL, ?, 1, 1, 1, ?, ?, ?)",
                   (pid, int(user_id), payment_id, months, int(reserved), int(reserved), db.utcnow_iso()))
        rest = count - 1
        start = _next_ticket(pid)
        db.execute("INSERT INTO raffle_entries (project_id, user_id, kind, payment_id, friend_id, months, base, mult, count, "
                   "ticket_from, ticket_to, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                   (pid, int(user_id), kind, payment_id, friend_id, months, int(base), float(mult), rest, start,
                    start + rest - 1, db.utcnow_iso()))
        db.execute("UPDATE raffle_reservations SET used_payment_id = ? WHERE project_id = ? AND user_id = ?",
                   (payment_id, pid, int(user_id)))
        return count
    if db.fetchone("SELECT id FROM raffle_entries WHERE project_id = ? AND kind = ? AND payment_id = ? AND user_id = ?",
                   (pid, kind, payment_id, int(user_id))):
        return 0  # уже начислено (повтор вебхука)
    start = _next_ticket(pid)
    db.execute("INSERT INTO raffle_entries (project_id, user_id, kind, payment_id, friend_id, months, base, mult, count, "
               "ticket_from, ticket_to, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
               (pid, int(user_id), kind, payment_id, friend_id, months, int(base), float(mult), count, start,
                start + count - 1, db.utcnow_iso()))
    return count


def record_payment(user: dict[str, Any], payment: dict[str, Any], sub_expires_at: Optional[str] = None) -> int:
    """оплата подписки → номера человеку (+ пригласившему за первую оплату друга). Возвращает номера человека."""
    if (payment.get("purpose") or "subscription") not in PURPOSES or payment.get("status") not in (None, "paid", "succeeded"):
        return 0
    pid = projects.of(user)
    if not enabled(pid):
        return 0
    ensure_schema()
    cfg = config()
    uid = int(user["id"])
    months = max(1, int(payment.get("months") or 1))
    pay_id = str(payment.get("payment_id") or payment.get("id"))
    if db.fetchone("SELECT id FROM raffle_entries WHERE project_id = ? AND kind = 'payment' AND payment_id = ? AND user_id = ?",
                   (pid, pay_id, uid)):
        return 0
    # серия «без пауз»
    row = db.fetchone("SELECT * FROM raffle_streaks WHERE project_id = ? AND user_id = ?", (pid, uid))
    until = _parse(row["paid_until"]) if row else None
    if row and until and _now() <= until + timedelta(days=cfg["grace_days"]):
        streak = int(row["streak"]) + 1
    else:
        streak = 1
    new_until = _parse(sub_expires_at) or ((until if until and until > _now() else _now()) + timedelta(days=30 * months))
    db.execute("INSERT INTO raffle_streaks (project_id, user_id, streak, paid_until, updated_at) VALUES (?, ?, ?, ?, ?) "
               "ON CONFLICT(project_id, user_id) DO UPDATE SET streak = excluded.streak, paid_until = excluded.paid_until, "
               "updated_at = excluded.updated_at", (pid, uid, streak, new_until.isoformat(), db.utcnow_iso()))
    mult = max(streak_mult(streak, cfg), plan_mult_for(months, cfg))
    resv = reservation(uid, pid)
    got = _add(pid, uid, "payment", pay_id, coupons_for(months, cfg), mult, months,
               reserved=int(resv["number"]) if resv else None)
    # первая оплата друга → пригласившему
    ref_id = user.get("referred_by")
    if ref_id and cfg["friend"] > 0:
        first = db.fetchone("SELECT COUNT(*) AS n FROM raffle_entries WHERE project_id = ? AND kind = 'payment' AND user_id = ?",
                            (pid, uid))
        if int((first or {}).get("n") or 0) == 1:
            ref_mult = streak_state(int(ref_id), pid)["mult"]
            _add(pid, int(ref_id), "friend", pay_id, cfg["friend"], ref_mult, None, friend_id=uid)
    return got


def my_count(user_id: int, project_id: Optional[str] = None) -> int:
    ensure_schema()
    pid = project_id or projects.current().id
    r = db.fetchone("SELECT COALESCE(SUM(count), 0) AS n FROM raffle_entries WHERE project_id = ? AND user_id = ?",
                    (pid, int(user_id)))
    return int((r or {}).get("n") or 0)


def participants(project_id: Optional[str] = None) -> int:
    ensure_schema()
    pid = project_id or projects.current().id
    r = db.fetchone("SELECT COUNT(DISTINCT user_id) AS n FROM raffle_entries WHERE project_id = ?", (pid,))
    return int((r or {}).get("n") or 0)


def last_entry(user_id: int, project_id: Optional[str] = None) -> Optional[dict[str, Any]]:
    ensure_schema()
    pid = project_id or projects.current().id
    return db.fetchone("SELECT * FROM raffle_entries WHERE project_id = ? AND user_id = ? AND kind = 'payment' "
                       "ORDER BY id DESC LIMIT 1", (pid, int(user_id)))


def registry(active_only: bool = True) -> tuple[str, str, int]:
    """реестр номеров для эфира: CSV (номер;id;кто) и его SHA-256. В розыгрыше — номера активных подписчиков."""
    ensure_schema()
    pid = projects.current().id
    rows = db.fetchall("SELECT e.user_id, e.ticket_from, e.ticket_to, u.telegram_id, u.username, u.status FROM raffle_entries e "
                       "LEFT JOIN users u ON u.id = e.user_id WHERE e.project_id = ? ORDER BY e.ticket_from", (pid,))
    lines = ["number;user_id;telegram;username"]
    n = 0
    for r in rows:
        if active_only and str(r.get("status") or "").lower() not in ("active", "trial"):
            continue
        for t in range(int(r["ticket_from"]), int(r["ticket_to"]) + 1):
            lines.append(f"{t};{r['user_id']};{r.get('telegram_id') or ''};{r.get('username') or ''}")
            n += 1
    body = "\n".join(lines) + "\n"
    return body, hashlib.sha256(body.encode("utf-8")).hexdigest(), n


_ACTIVE_SQL = ("EXISTS (SELECT 1 FROM subscriptions s WHERE s.user_id = e.user_id AND s.status = 'Active' "
               "AND s.type != 'trial' AND (s.expires_at IS NULL OR s.expires_at > ?))")


def leaderboard(limit: int = 100) -> list[dict[str, Any]]:
    ensure_schema()
    pid = projects.current().id
    return db.fetchall("SELECT e.user_id, SUM(e.count) AS coupons, MAX(e.created_at) AS last_at, u.username, u.first_name, u.telegram_id, "
                       f"CASE WHEN {_ACTIVE_SQL} THEN 1 ELSE 0 END AS active "
                       "FROM raffle_entries e LEFT JOIN users u ON u.id = e.user_id WHERE e.project_id = ? "
                       "GROUP BY e.user_id ORDER BY coupons DESC LIMIT ?", (db.utcnow_iso(), pid, int(limit)))


def stats() -> dict[str, Any]:
    ensure_schema()
    pid = projects.current().id
    r = db.fetchone("SELECT COALESCE(SUM(count), 0) AS n, COUNT(DISTINCT user_id) AS u, COUNT(*) AS c FROM raffle_entries WHERE project_id = ?", (pid,))
    a = db.fetchone(f"SELECT COUNT(DISTINCT e.user_id) AS u FROM raffle_entries e WHERE e.project_id = ? AND {_ACTIVE_SQL}", (pid, db.utcnow_iso()))
    c = db.fetchone("SELECT COUNT(DISTINCT user_id) AS u FROM club_invites WHERE project_id = ? AND removed_at IS NULL", (pid,))
    return {"tickets": int((r or {}).get("n") or 0), "numbers": int((r or {}).get("n") or 0),
            "participants": int((r or {}).get("u") or 0), "entries": int((r or {}).get("c") or 0),
            "active_participants": int((a or {}).get("u") or 0), "club_members": int((c or {}).get("u") or 0)}


# ── клуб ──
def club_invited(user_id: int) -> Optional[dict[str, Any]]:
    ensure_schema()
    return db.fetchone("SELECT * FROM club_invites WHERE project_id = ? AND user_id = ? AND removed_at IS NULL ORDER BY id DESC LIMIT 1",
                       (projects.current().id, int(user_id)))


def club_save_invite(user: dict[str, Any], link: str) -> None:
    ensure_schema()
    db.execute("INSERT INTO club_invites (project_id, user_id, telegram_id, link, created_at) VALUES (?, ?, ?, ?, ?)",
               (projects.of(user), int(user["id"]), user.get("telegram_id"), link, db.utcnow_iso()))
