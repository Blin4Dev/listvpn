"""Конкурс (панель → Конкурс), свой у каждого проекта.

1) Таблица покупок: с момента старта и до конца каждая оплаченная подписка (покупка или продление) — отдельной строкой.
2) Билеты (feature contest_tickets, сейчас — FGN):
   • своя оплата — билеты по сроку (панель, по умолчанию 1 за любой срок);
     первая покупка без приглашения — по переключателю first_purchase;
   • оплатил приглашённый друг (первый раз или продлил) — билет и пригласившему;
     both_extra — другу ещё и второй билет сверх его собственного;
   • нарезчикам — 1 билет за каждые N просмотров, вносятся в панели по ссылке на видео.
   Билеты за оплаты всегда можно пересчитать из платежей (recount): правила или даты поменяли — числа верные.
   Возврат платежа — его билеты в розыгрыше не участвуют.
3) Розыгрыш: реестр билетов (номер → человек), его SHA-256 и случайный ключ. Номер победителя места —
   sha256("<реестр>:<ключ>:<попытка>") по числу билетов, поэтому результат можно перепроверить.
4) Призы: подписку выдаём кнопкой в панели, остальное — вручную.
5) Сам бот о конкурсе никому не пишет. Единственные сообщения — победителям, по отдельной кнопке в панели.
"""
from __future__ import annotations

import hashlib
import json
import secrets
import threading
from datetime import datetime, timezone
from typing import Any, Optional

try:
    from . import database as db  # type: ignore
    from . import projects  # type: ignore
except ImportError:
    import database as db  # type: ignore
    import projects  # type: ignore

PURPOSES = ("subscription", "extend")  # что считается «купил подписку»
PAID = ("paid", "completed")
_KEYS = ("contest_enabled", "contest_start_at", "contest_end_at", "contest_title", "contest_cleared_at")
MONTHS = (1, 3, 6, 12)
MAX_PLACES = 500
DEFAULT_RULES: dict[str, Any] = {
    "by_months": {"1": 1, "3": 1, "6": 1, "12": 1},  # билеты за свою оплату
    "first_purchase": True,    # первая покупка без приглашения тоже даёт билет
    "friend": 1,               # пригласившему за каждую оплату друга
    "both_extra": False,       # другу — ещё один билет сверх своего
    "views_per_ticket": 50000,
    "one_prize": True,         # один человек — одно место
    "public": True,            # показывать конкурс в мини-приложении и боте
    "media_url": "",           # подробности для нарезчиков
}
_SCHEMA_OK = False
_lock = threading.Lock()


class ContestError(ValueError):
    pass


def ensure_schema() -> None:
    global _SCHEMA_OK
    if _SCHEMA_OK:
        return
    db.execute(
        "CREATE TABLE IF NOT EXISTS contest_tickets (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT NOT NULL, "
        "user_id INTEGER NOT NULL, kind TEXT NOT NULL, payment_id TEXT, friend_id INTEGER, months INTEGER, count INTEGER NOT NULL, "
        "link TEXT, views INTEGER, note TEXT, created_by TEXT, created_at TEXT NOT NULL)")  # kind: payment | friend | video | manual
    db.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_ctick_pay ON contest_tickets(project_id, kind, payment_id, user_id) "
               "WHERE payment_id IS NOT NULL")
    db.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_ctick_link ON contest_tickets(project_id, link) WHERE link IS NOT NULL")
    db.execute("CREATE INDEX IF NOT EXISTS idx_ctick_user ON contest_tickets(user_id)")
    db.execute(
        "CREATE TABLE IF NOT EXISTS contest_winners (project_id TEXT NOT NULL, place INTEGER NOT NULL, user_id INTEGER NOT NULL, "
        "ticket INTEGER NOT NULL, attempt INTEGER NOT NULL, prize TEXT NOT NULL, months INTEGER NOT NULL DEFAULT 0, "
        "status TEXT NOT NULL DEFAULT 'pending', notified_at TEXT, granted_at TEXT, created_at TEXT NOT NULL, "
        "PRIMARY KEY (project_id, place))")  # status: pending | granting | done
    _SCHEMA_OK = True


def _parse(v: Optional[str]) -> Optional[datetime]:
    if not v:
        return None
    try:
        d = datetime.fromisoformat(str(v).replace("Z", "+00:00"))
    except ValueError:
        return None
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _json(key: str, default: Any) -> Any:
    try:
        v = json.loads(db.get_setting(key, "") or "null")
        return v if v is not None else default
    except (TypeError, ValueError):
        return default


def tickets_available() -> bool:
    try:
        return bool(projects.current().feature("contest_tickets"))
    except Exception:  # noqa: BLE001
        return False


# ── настройки ──
def config() -> dict[str, Any]:
    s = db.get_settings(list(_KEYS))
    start, end = _parse(s.get("contest_start_at")), _parse(s.get("contest_end_at"))
    return {
        "enabled": s.get("contest_enabled") == "1",
        "start_at": start.isoformat() if start else None,
        "end_at": end.isoformat() if end else None,
        "title": s.get("contest_title") or "",
    }


def _project_defaults() -> dict[str, Any]:
    v = projects.current().cfg.get("contest")
    return v if isinstance(v, dict) else {}


def rules() -> dict[str, Any]:
    out = {**DEFAULT_RULES, **(_project_defaults().get("rules") or {}), **(_json("contest_rules", {}) or {})}
    out["by_months"] = {str(m): int((out.get("by_months") or {}).get(str(m), 1)) for m in MONTHS}
    return out


def prizes() -> list[dict[str, Any]]:
    """[{from, to, title, months}] — months > 0: подписка, выдаётся кнопкой в панели."""
    v = _json("contest_prizes", None)
    return v if isinstance(v, list) else list(_project_defaults().get("prizes") or [])


def set_config(*, enabled: Optional[bool] = None, start_at: Optional[str] = None, title: Optional[str] = None,
               end_at: Optional[str] = None) -> dict[str, Any]:
    cur = config()
    start = _parse(start_at) if start_at is not None else _parse(cur["start_at"])
    end = _parse(end_at) if end_at is not None else _parse(cur["end_at"])
    if (start_at and start is None) or (end_at and end is None):
        raise ContestError("Неверная дата")
    if enabled and start is None:
        start, start_at = _now(), ""  # без даты — с этого момента
    if start and end and end <= start:
        raise ContestError("Конец конкурса должен быть позже старта")
    if start_at is not None:
        new = start.astimezone(timezone.utc).isoformat() if start else ""
        if new != (cur["start_at"] or ""):
            db.set_setting("contest_cleared_at", "")
        db.set_setting("contest_start_at", new)
    if end_at is not None:
        db.set_setting("contest_end_at", end.astimezone(timezone.utc).isoformat() if end else "")
    if title is not None:
        db.set_setting("contest_title", title.strip()[:120])
    if enabled is not None:
        db.set_setting("contest_enabled", "1" if enabled else "0")
    return config()


def set_rules(data: dict[str, Any]) -> dict[str, Any]:
    r = rules()
    for k in ("first_purchase", "both_extra", "one_prize", "public"):
        if k in data:
            r[k] = bool(data[k])
    try:
        if "friend" in data:
            r["friend"] = max(0, min(100, int(data["friend"])))
        if "views_per_ticket" in data:
            r["views_per_ticket"] = max(1, min(10 ** 9, int(data["views_per_ticket"])))
        if "by_months" in data:
            r["by_months"] = {str(m): max(0, min(1000, int((data["by_months"] or {}).get(str(m), r["by_months"][str(m)])))) for m in MONTHS}
    except (TypeError, ValueError, AttributeError):
        raise ContestError("В правилах должны быть целые числа")
    if "media_url" in data:
        u = str(data["media_url"] or "").strip()[:300]
        if u.startswith("@"):
            u = "https://t.me/" + u[1:]
        if u and not u.startswith("https://"):
            raise ContestError("Ссылка для нарезчиков — https://… или @канал")
        r["media_url"] = u
    db.set_setting("contest_rules", json.dumps(r, ensure_ascii=False))
    return r


def set_prizes(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    if winners():
        raise ContestError("Победители уже выбраны — сначала сбросьте итоги")
    out = []
    for it in items:
        try:
            a = int(it.get("from") or 0)
            b = int(it.get("to") or a)
            months = int(it.get("months") or 0)
        except (TypeError, ValueError):
            raise ContestError("Места и месяцы — целые числа")
        title = str(it.get("title") or "").strip()[:200]
        if not title or a < 1 or b < a or b > MAX_PLACES or not 0 <= months <= 36:
            raise ContestError("Проверьте призы: нужны название и места от меньшего к большему")
        out.append({"from": a, "to": b, "title": title, "months": months})
    out.sort(key=lambda x: x["from"])
    for p, n in zip(out, out[1:]):
        if n["from"] <= p["to"]:
            raise ContestError(f"Место {n['from']} указано дважды")
    db.set_setting("contest_prizes", json.dumps(out, ensure_ascii=False))
    return out


# ── период ──
def in_period(at: datetime) -> bool:
    c = config()
    start, end = _parse(c["start_at"]), _parse(c["end_at"])
    cleared = _parse(db.get_setting("contest_cleared_at", ""))
    return not ((start and at < start) or (end and at >= end) or (cleared and at < cleared))


def is_running(now: Optional[datetime] = None) -> bool:
    return config()["enabled"] and in_period(now or _now())


def phase() -> str:
    """off | soon | running | ended | drawn"""
    c = config()
    if winners():
        return "drawn"
    if not c["enabled"]:
        return "off"
    now, start, end = _now(), _parse(c["start_at"]), _parse(c["end_at"])
    if start and now < start:
        return "soon"
    return "ended" if end and now >= end else "running"


# ── покупки и билеты за них ──
def record_purchase(user: dict[str, Any], payment: dict[str, Any], at: Optional[str] = None) -> bool:
    """вызывается после успешной оплаты; True — записали участника."""
    purpose = payment.get("purpose") or "subscription"
    when = _parse(at or payment.get("paid_at")) or _now()
    if purpose not in PURPOSES or not is_running(when):
        return False
    devices = int(payment.get("plan_devices") or 0) + int(payment.get("extra_devices") or 0)
    cur = db.execute(
        "INSERT OR IGNORE INTO contest_entries (project_id, payment_id, user_id, telegram_id, username, first_name, "
        "purpose, months, devices, amount, currency, provider, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (db.pid(), str(payment.get("payment_id")), int(user["id"]), user.get("telegram_id"), user.get("username"),
         user.get("first_name"), purpose, int(payment.get("months") or 1), devices or None,
         float(payment.get("amount") or 0), payment.get("currency") or "RUB", payment.get("provider"),
         when.astimezone(timezone.utc).isoformat()),
    )
    return cur.rowcount > 0


def _split(user: dict[str, Any], payment: dict[str, Any], r: dict[str, Any]) -> tuple[int, Optional[int], int]:
    """сколько билетов плательщику, кто пригласил, сколько билетов пригласившему."""
    marks = ",".join("?" * len(PURPOSES))
    paid_at = str(payment.get("paid_at") or db.utcnow_iso())
    earlier = db.fetchone(
        f"SELECT 1 AS x FROM payments WHERE user_id = ? AND payment_id != ? AND status IN ('paid', 'completed') AND purpose IN ({marks}) "
        "AND COALESCE(paid_at, created_at) < ? LIMIT 1", (int(user["id"]), str(payment["payment_id"]), *PURPOSES, paid_at))
    ref = int(user["referred_by"]) if user.get("referred_by") and int(user["referred_by"]) != int(user["id"]) else None
    months = max(1, int(payment.get("months") or 1))
    keys = [m for m in MONTHS if m <= months] or [MONTHS[0]]
    own = int(r["by_months"][str(keys[-1])]) if earlier or ref or r["first_purchase"] else 0
    friend = int(r["friend"]) if ref else 0
    if ref and r["both_extra"]:
        own += friend
    return own, ref, friend


def _put(uid: int, kind: str, payment_id: str, count: int, months: int, friend_id: Optional[int], at: str) -> int:
    if count <= 0:
        return 0
    cur = db.execute("INSERT OR IGNORE INTO contest_tickets (project_id, user_id, kind, payment_id, friend_id, months, count, created_at) "
                     "VALUES (?, ?, ?, ?, ?, ?, ?, ?)", (db.pid(), int(uid), kind, payment_id, friend_id, months, int(count), at))
    return int(count) if cur.rowcount > 0 else 0


def _award(user: dict[str, Any], payment: dict[str, Any], r: dict[str, Any]) -> tuple[int, Optional[int], int]:
    at = str(payment.get("paid_at") or db.utcnow_iso())
    own, ref, friend = _split(user, payment, r)
    pay, months = str(payment["payment_id"]), max(1, int(payment.get("months") or 1))
    got = _put(int(user["id"]), "payment", pay, own, months, None, at)
    ref_got = _put(ref, "friend", pay, friend, months, int(user["id"]), at) if ref else 0
    return got, ref, ref_got


def on_payment(user: dict[str, Any], payment: dict[str, Any]) -> int:
    """оплата прошла: строка в таблицу покупок и билеты. Возвращает билеты плательщика."""
    p = db.fetchone("SELECT * FROM payments WHERE payment_id = ?", (str(payment.get("payment_id")),)) or payment
    u = db.fetchone("SELECT * FROM users WHERE id = ?", (int(user["id"]),)) or user
    record_purchase(u, p)
    if not tickets_available() or (p.get("purpose") or "subscription") not in PURPOSES:
        return 0
    ensure_schema()
    if not is_running(_parse(p.get("paid_at"))) or winners():
        return 0
    r = rules()
    got, _, _ = _award(u, p, r)
    return got


def recount() -> dict[str, int]:
    """билеты за оплаты — заново из платежей по текущим датам и правилам (видео и ручные не трогаем)."""
    ensure_schema()
    if winners():
        raise ContestError("Победители уже выбраны — сначала сбросьте итоги")
    c = config()
    if not c["enabled"] or not c["start_at"]:
        return {"payments": 0}
    r, n = rules(), 0
    marks = ",".join("?" * len(PURPOSES))
    with db.transaction():
        db.execute("DELETE FROM contest_tickets WHERE project_id = ? AND kind IN ('payment', 'friend')", (db.pid(),))
        rows = db.fetchall(
            "SELECT p.* FROM payments p JOIN users u ON u.id = p.user_id WHERE u.project_id = ? AND p.status IN ('paid', 'completed') "
            f"AND p.purpose IN ({marks}) ORDER BY COALESCE(p.paid_at, p.created_at), p.id", (db.pid(), *PURPOSES))
        for p in rows:
            at = _parse(p.get("paid_at") or p.get("created_at"))
            if not at or not in_period(at):
                continue
            u = db.fetchone("SELECT * FROM users WHERE id = ?", (int(p["user_id"]),))
            if not u:
                continue
            record_purchase(u, p, at=p.get("paid_at") or p.get("created_at"))
            _award(u, {**p, "paid_at": p.get("paid_at") or p.get("created_at")}, r)
            n += 1
    return {"payments": n}


# ── нарезчики и ручные билеты ──
def norm_link(link: str) -> str:
    v = (link or "").strip()
    if not v.lower().startswith(("https://", "http://")) or len(v) > 500 or " " in v:
        raise ContestError("Вставьте ссылку на видео целиком: https://…")
    v = v.split("://", 1)[1].rstrip("/")
    host, _, rest = v.partition("/")
    host = host.lower().removeprefix("www.").removeprefix("m.")
    if "youtube.com" not in host:  # у YouTube id видео в параметрах, у остальных параметры — только метки
        rest = rest.split("?", 1)[0].rstrip("/")
    return f"https://{host}/{rest}"


def add_video(user_id: int, link: str, views: int, by: str) -> dict[str, Any]:
    """видео нарезчика. Та же ссылка ещё раз — обновляем просмотры, билеты пересчитываются."""
    ensure_schema()
    if winners():
        raise ContestError("Победители уже выбраны — сначала сбросьте итоги")
    url, views = norm_link(link), int(views)
    if views < 0 or views > 10 ** 11:
        raise ContestError("Проверьте число просмотров")
    count = views // int(rules()["views_per_ticket"])
    old = db.fetchone("SELECT * FROM contest_tickets WHERE project_id = ? AND link = ?", (db.pid(), url))
    if old and int(old["user_id"]) != int(user_id):
        raise ContestError("Это видео уже записано на другого человека")
    if old:
        db.execute("UPDATE contest_tickets SET views = ?, count = ?, created_by = ? WHERE id = ?", (views, count, by, old["id"]))
    else:
        db.execute("INSERT INTO contest_tickets (project_id, user_id, kind, count, link, views, created_by, created_at) "
                   "VALUES (?, ?, 'video', ?, ?, ?, ?, ?)", (db.pid(), int(user_id), count, url, views, by, db.utcnow_iso()))
    diff = count - int((old or {}).get("count") or 0)
    return {"count": count, "added": diff, "updated": bool(old)}


def add_manual(user_id: int, count: int, note: str, by: str) -> None:
    ensure_schema()
    if winners():
        raise ContestError("Победители уже выбраны — сначала сбросьте итоги")
    if not 1 <= int(count) <= 10000:
        raise ContestError("Билетов — от 1 до 10 000")
    db.execute("INSERT INTO contest_tickets (project_id, user_id, kind, count, note, created_by, created_at) VALUES (?, ?, 'manual', ?, ?, ?, ?)",
               (db.pid(), int(user_id), int(count), (note or "").strip()[:200] or None, by, db.utcnow_iso()))


def delete_ticket(ticket_id: int) -> bool:
    ensure_schema()
    if winners():
        raise ContestError("Победители уже выбраны — сначала сбросьте итоги")
    return db.execute("DELETE FROM contest_tickets WHERE id = ? AND project_id = ? AND kind IN ('video', 'manual')",
                      (int(ticket_id), db.pid())).rowcount > 0


def extra_tickets() -> list[dict[str, Any]]:
    ensure_schema()
    return db.fetchall("SELECT t.*, u.username, u.first_name, u.telegram_id FROM contest_tickets t LEFT JOIN users u ON u.id = t.user_id "
                       "WHERE t.project_id = ? AND t.kind IN ('video', 'manual') ORDER BY t.id DESC LIMIT 500", (db.pid(),))


# ── подсчёт ── (возвращённые платежи не считаются)
_VALID = ("(t.payment_id IS NULL OR EXISTS (SELECT 1 FROM payments p WHERE p.payment_id = t.payment_id "
          "AND p.status IN ('paid', 'completed')))")


def my_count(user_id: int) -> int:
    ensure_schema()
    r = db.fetchone(f"SELECT COALESCE(SUM(t.count), 0) AS n FROM contest_tickets t WHERE t.project_id = ? AND t.user_id = ? AND {_VALID}",
                    (db.pid(), int(user_id)))
    return int((r or {}).get("n") or 0)


def my_split(user_id: int) -> dict[str, int]:
    ensure_schema()
    out = {"payment": 0, "friend": 0, "video": 0, "manual": 0}
    for r in db.fetchall(f"SELECT t.kind, SUM(t.count) AS n FROM contest_tickets t WHERE t.project_id = ? AND t.user_id = ? AND {_VALID} "
                         "GROUP BY t.kind", (db.pid(), int(user_id))):
        out[r["kind"]] = int(r["n"] or 0)
    return out


def totals() -> dict[str, int]:
    ensure_schema()
    r = db.fetchone(f"SELECT COALESCE(SUM(t.count), 0) AS n, COUNT(DISTINCT CASE WHEN t.count > 0 THEN t.user_id END) AS u "
                    f"FROM contest_tickets t WHERE t.project_id = ? AND {_VALID}", (db.pid(),)) or {}
    return {"tickets": int(r.get("n") or 0), "participants": int(r.get("u") or 0)}


def leaderboard(limit: int = 100) -> list[dict[str, Any]]:
    ensure_schema()
    return db.fetchall(
        "SELECT t.user_id, SUM(t.count) AS tickets, SUM(CASE WHEN t.kind = 'payment' THEN t.count ELSE 0 END) AS own, "
        "SUM(CASE WHEN t.kind = 'friend' THEN t.count ELSE 0 END) AS friends, "
        "SUM(CASE WHEN t.kind IN ('video', 'manual') THEN t.count ELSE 0 END) AS extra, u.username, u.first_name, u.telegram_id "
        f"FROM contest_tickets t LEFT JOIN users u ON u.id = t.user_id WHERE t.project_id = ? AND {_VALID} "
        "GROUP BY t.user_id HAVING SUM(t.count) > 0 ORDER BY tickets DESC, t.user_id LIMIT ?", (db.pid(), int(limit)))


# ── розыгрыш ──
def registry() -> tuple[str, str, list[int]]:
    """реестр: CSV «номер;id;telegram;username», его SHA-256 и владелец каждого номера. Заблокированные не участвуют."""
    ensure_schema()
    rows = db.fetchall(
        "SELECT t.user_id, t.count, u.telegram_id, u.username FROM contest_tickets t JOIN users u ON u.id = t.user_id "
        f"WHERE t.project_id = ? AND t.count > 0 AND COALESCE(u.is_banned, 0) = 0 AND {_VALID} ORDER BY t.created_at, t.id", (db.pid(),))
    lines, owners = ["number;user_id;telegram;username"], []
    for r in rows:
        for _ in range(int(r["count"])):
            owners.append(int(r["user_id"]))
            lines.append(f"{len(owners)};{r['user_id']};{r.get('telegram_id') or ''};{r.get('username') or ''}")
    body = "\n".join(lines) + "\n"
    return body, hashlib.sha256(body.encode("utf-8")).hexdigest(), owners


def draw_info() -> Optional[dict[str, Any]]:
    v = _json("contest_draw", None)
    return {k: v.get(k) for k in ("hash", "seed", "tickets", "at")} if isinstance(v, dict) else None


def draw_registry() -> Optional[str]:
    """реестр, по которому разыграли (после розыгрыша он больше не меняется)."""
    v = _json("contest_draw", None)
    return v.get("body") if isinstance(v, dict) else None


def _pick(owners: list[int], sha: str, seed: str, attempt: int) -> int:
    return int(hashlib.sha256(f"{sha}:{seed}:{attempt}".encode()).hexdigest(), 16) % len(owners) + 1


def _places() -> list[tuple[int, dict[str, Any]]]:
    return [(n, p) for p in prizes() for n in range(int(p["from"]), int(p["to"]) + 1)]


def draw() -> list[dict[str, Any]]:
    """выбрать победителей на все места: от первого к последнему."""
    ensure_schema()
    with _lock:
        if winners():
            raise ContestError("Победители уже выбраны")
        if phase() in ("soon", "running"):
            raise ContestError("Конкурс ещё идёт: дождитесь даты конца или выключите его")
        places = _places()
        if not places:
            raise ContestError("Сначала добавьте призы")
        body, sha, owners = registry()
        if not owners:
            raise ContestError("Билетов нет — разыгрывать не между кем")
        seed = secrets.token_hex(16)
        one, taken, attempt, out = rules()["one_prize"], set(), 0, []
        people = len(set(owners))
        for place, p in places:
            if one and len(taken) >= people:
                break  # людей меньше, чем мест
            while True:
                attempt += 1
                num = _pick(owners, sha, seed, attempt)
                if not one or owners[num - 1] not in taken:
                    break
            taken.add(owners[num - 1])
            out.append((place, owners[num - 1], num, attempt, p["title"], int(p.get("months") or 0)))
        with db.transaction():
            for w in out:
                db.execute("INSERT INTO contest_winners (project_id, place, user_id, ticket, attempt, prize, months, created_at) "
                           "VALUES (?, ?, ?, ?, ?, ?, ?, ?)", (db.pid(), *w, db.utcnow_iso()))
            db.set_setting("contest_draw", json.dumps({"hash": sha, "seed": seed, "tickets": len(owners), "at": db.utcnow_iso(),
                                                       "attempt": attempt, "body": body}, ensure_ascii=False))
    return winners()


def redraw(place: int) -> dict[str, Any]:
    """выбрать на место другого человека (не вышел на связь, накрутка). Уже выданное не меняем."""
    ensure_schema()
    with _lock:
        w = db.fetchone("SELECT * FROM contest_winners WHERE project_id = ? AND place = ?", (db.pid(), int(place)))
        d = _json("contest_draw", None)
        if not w or not d:
            raise ContestError("Место не найдено")
        if w["status"] != "pending":
            raise ContestError("Приз на это место уже выдан")
        owners = [int(x.split(";")[1]) for x in str(d["body"]).splitlines()[1:]]
        banned = {int(r["id"]) for r in db.fetchall("SELECT id FROM users WHERE COALESCE(is_banned, 0) = 1")}
        skip = {int(w["user_id"])} | banned | {int(x) for x in d.get("dropped") or []}
        if rules()["one_prize"]:
            skip |= {int(x["user_id"]) for x in winners()}
        if not set(owners) - skip:
            raise ContestError("Больше некого выбрать: у всех участников уже есть место")
        attempt = int(d["attempt"])
        while True:
            attempt += 1
            num = _pick(owners, d["hash"], d["seed"], attempt)
            if owners[num - 1] not in skip:
                break
        d["attempt"], d["dropped"] = attempt, sorted({int(x) for x in d.get("dropped") or []} | {int(w["user_id"])})
        with db.transaction():
            db.execute("UPDATE contest_winners SET user_id = ?, ticket = ?, attempt = ?, notified_at = NULL WHERE project_id = ? AND place = ?",
                       (owners[num - 1], num, attempt, db.pid(), int(place)))
            db.set_setting("contest_draw", json.dumps(d, ensure_ascii=False))
    return next(x for x in winners() if int(x["place"]) == int(place))


def winners() -> list[dict[str, Any]]:
    ensure_schema()
    return db.fetchall("SELECT w.*, u.username, u.first_name, u.telegram_id, u.email FROM contest_winners w LEFT JOIN users u ON u.id = w.user_id "
                       "WHERE w.project_id = ? ORDER BY w.place", (db.pid(),))


def reset_draw() -> None:
    if any(w["status"] != "pending" or w.get("notified_at") for w in winners()):
        raise ContestError("Призы уже выдают или победителям написали — сбросить итоги нельзя")
    db.execute("DELETE FROM contest_winners WHERE project_id = ?", (db.pid(),))
    db.set_setting("contest_draw", "")


def deliver(grant_days: Any, period_days: dict[int, int]) -> dict[str, Any]:
    """начислить подписки победителям (без сообщений). Повторный вызов доделывает только невыданное."""
    out: dict[str, Any] = {"granted": 0, "failed": []}
    for w in winners():
        months, place = int(w["months"] or 0), int(w["place"])
        if not months or w["status"] == "done":
            continue
        cur = db.execute("UPDATE contest_winners SET status = 'granting' WHERE project_id = ? AND place = ? AND status = 'pending'",
                         (db.pid(), place))
        if cur.rowcount != 1:
            out["failed"].append(place)
            continue
        try:
            grant_days(int(w["user_id"]), int(period_days.get(months, 30 * months)), f"contest{place}")
        except Exception as exc:  # noqa: BLE001
            # «granting» остаётся: дни могли начислиться частично — решает человек, повторно сами не выдаём
            print(f"[contest] место {place}, user {w['user_id']}: {type(exc).__name__}: {exc}", flush=True)
            out["failed"].append(place)
            continue
        db.execute("UPDATE contest_winners SET status = 'done', granted_at = ? WHERE project_id = ? AND place = ?",
                   (db.utcnow_iso(), db.pid(), place))
        out["granted"] += 1
    return out


def message_winners() -> dict[str, int]:
    """написать победителям — только по кнопке в панели; кому уже написали, второй раз не пишем."""
    out = {"notified": 0, "skipped": 0}
    title = config()["title"] or "Конкурс"
    for w in winners():
        if w.get("notified_at"):
            continue
        place = int(w["place"])
        if int(w["months"] or 0):
            tail = "Подписка уже начислена." if w["status"] == "done" else "Скоро начислим подписку."
        else:
            tail = "Напишите в поддержку, чтобы получить приз."
        if _send(int(w["user_id"]), f"🏆 {title}: вы заняли {place} место!\n\nВаш приз: {w['prize']}.\n{tail}"):
            db.execute("UPDATE contest_winners SET notified_at = ? WHERE project_id = ? AND place = ?", (db.utcnow_iso(), db.pid(), place))
            out["notified"] += 1
        else:
            out["skipped"] += 1
    return out


def mark_done(place: int) -> bool:
    """приз передан вручную (техника) или подписку на это место проверили и довыдали."""
    ensure_schema()
    return db.execute("UPDATE contest_winners SET status = 'done', granted_at = ? WHERE project_id = ? AND place = ? AND status != 'done'",
                      (db.utcnow_iso(), db.pid(), int(place))).rowcount > 0


# ── сообщения бота ──
def tickets_ru(n: int) -> str:
    a, b = n % 10, n % 100
    return "билет" if a == 1 and b != 11 else ("билета" if 2 <= a <= 4 and not 12 <= b <= 14 else "билетов")


def app_url() -> Optional[str]:
    base = projects.current().miniapp_url
    return f"{base.rstrip('/')}/contest" if base else None


def _send(user_id: int, text: str) -> bool:
    try:
        from . import notifier  # type: ignore
    except ImportError:
        import notifier  # type: ignore
    u = db.fetchone("SELECT telegram_id FROM users WHERE id = ?", (int(user_id),))
    if not u or not u.get("telegram_id"):
        return False
    payload: dict[str, Any] = {"chat_id": int(u["telegram_id"]), "text": text}
    if app_url():
        payload["reply_markup"] = {"inline_keyboard": [[{"text": "🏆 Открыть конкурс", "web_app": {"url": app_url()}}]]}
    try:
        return notifier.call("sendMessage", payload) is not None
    except Exception as exc:  # noqa: BLE001
        print(f"[contest] сообщение {user_id}: {type(exc).__name__}: {exc}", flush=True)
        return False


# ── мини-приложение ──
def _mask(w: dict[str, Any]) -> str:
    name = str(w.get("username") or w.get("first_name") or "").strip()
    if not name:
        return f"ID …{str(w['user_id'])[-3:]}"
    return (("@" if w.get("username") else "") + name[:3] + "***") if len(name) > 3 else name[:1] + "***"


def visible() -> bool:
    return tickets_available() and bool(rules()["public"]) and phase() != "off"


def app_view(user_id: int) -> dict[str, Any]:
    if not visible():
        return {"visible": False}
    c, r, ws, t = config(), rules(), winners(), totals()
    mine = [w for w in ws if int(w["user_id"]) == int(user_id)]
    return {
        "visible": True, "phase": phase(), "title": c["title"] or "Конкурс", "start_at": c["start_at"], "end_at": c["end_at"],
        "my": {"total": my_count(user_id), **my_split(user_id)}, "participants": t["participants"], "tickets": t["tickets"],
        "prizes": prizes(),
        "rules": {k: r[k] for k in ("by_months", "first_purchase", "friend", "both_extra", "views_per_ticket", "one_prize", "media_url")},
        "winners": [{"place": int(w["place"]), "name": _mask(w), "prize": w["prize"], "me": int(w["user_id"]) == int(user_id)} for w in ws],
        "won": [{"place": int(w["place"]), "prize": w["prize"], "months": int(w["months"] or 0), "status": w["status"]} for w in mine],
        "draw": draw_info() if ws else None,
    }


# ── таблица покупок ──
def entries(limit: int = 5000) -> list[dict[str, Any]]:
    return db.fetchall(
        "SELECT * FROM contest_entries WHERE project_id = ? ORDER BY created_at DESC, id DESC LIMIT ?", (db.pid(), int(limit)))


def stats() -> dict[str, Any]:
    r = db.fetchone(
        "SELECT COUNT(*) AS n, COUNT(DISTINCT user_id) AS u, COALESCE(SUM(amount), 0) AS s "
        "FROM contest_entries WHERE project_id = ?", (db.pid(),)) or {}
    return {"purchases": int(r.get("n") or 0), "users": int(r.get("u") or 0), "amount": float(r.get("s") or 0)}


def clear() -> int:
    """новый конкурс с чистого листа: покупки, билеты и итоги удаляются; старые платежи обратно не вернутся."""
    ensure_schema()
    n = db.execute("DELETE FROM contest_entries WHERE project_id = ?", (db.pid(),)).rowcount
    db.execute("DELETE FROM contest_tickets WHERE project_id = ?", (db.pid(),))
    db.execute("DELETE FROM contest_winners WHERE project_id = ?", (db.pid(),))
    db.set_setting("contest_draw", "")
    db.set_setting("contest_cleared_at", db.utcnow_iso())
    return max(0, n)


def panel_view() -> dict[str, Any]:
    out: dict[str, Any] = {**config(), "running": is_running(), "phase": phase(), "stats": stats(), "items": entries(),
                           "tickets_available": tickets_available()}
    if out["tickets_available"]:
        out.update(rules=rules(), prizes=prizes(), totals=totals(), leaderboard=leaderboard(), extra=extra_tickets(),
                   winners=winners(), draw=draw_info())
    return out
