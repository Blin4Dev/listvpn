"""Переходы по своей реф. ссылке через домен проекта (FGN: go.fgn.media/<слово>).

Telegram не говорит боту, откуда пришёл человек, поэтому источник определяем на своём домене:
  go.fgn.media/vasya            → по браузеру соцсети (TikTok / Instagram …) и Referer (YouTube, сайты)
  go.fgn.media/vasya?src=tt     → вручную (tt, ig, yt, tg, vk или любое своё слово)
Переход записывается, человек уходит в бота с start=go_<номер перехода>; на /start бот связывает
его с переходом: реферал засчитывается владельцу ссылки, у человека запоминается источник (первый).
Домен — переменная проекта REF_DOMAIN (.env: FGN__REF_DOMAIN=go.fgn.media).
"""
from __future__ import annotations

import hashlib
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

try:
    from . import database as db  # type: ignore
    from . import projects  # type: ignore
except ImportError:
    import database as db  # type: ignore
    import projects  # type: ignore

PAYLOAD_PREFIX = "go_"
DEDUP_MINUTES = 30  # повторный переход с того же адреса по той же ссылке — тот же переход

SOURCES = {  # порядок — как в статистике
    "tiktok": "TikTok",
    "instagram": "Instagram",
    "youtube": "YouTube",
    "telegram": "Telegram",
    "vk": "ВКонтакте",
    "facebook": "Facebook",
    "twitter": "X (Twitter)",
    "other": "Другое",
}
_ALIASES = {
    "tt": "tiktok", "tik": "tiktok", "tiktok": "tiktok", "tk": "tiktok",
    "ig": "instagram", "inst": "instagram", "insta": "instagram", "instagram": "instagram",
    "yt": "youtube", "youtube": "youtube", "shorts": "youtube",
    "tg": "telegram", "telegram": "telegram",
    "vk": "vk", "vkontakte": "vk",
    "fb": "facebook", "facebook": "facebook",
    "x": "twitter", "tw": "twitter", "twitter": "twitter",
}
# встроенные браузеры соцсетей (User-Agent)
_UA = (
    ("tiktok", re.compile(r"musical_ly|BytedanceWebview|TikTok|trill_|\bTTWebView", re.I)),
    ("instagram", re.compile(r"Instagram", re.I)),
    ("facebook", re.compile(r"FBAN|FBAV|FB_IAB|FBIOS", re.I)),
    ("vk", re.compile(r"VKAndroidApp|VKClient|com\.vkontakte|VK App", re.I)),
    ("telegram", re.compile(r"Telegram", re.I)),
    ("youtube", re.compile(r"com\.google\.ios\.youtube|YouTube", re.I)),
    ("twitter", re.compile(r"Twitter", re.I)),
)
# откуда пришли (Referer)
_REF = (
    ("tiktok", re.compile(r"(^|\.)tiktok\.com$|(^|\.)tiktokv\.com$", re.I)),
    ("instagram", re.compile(r"(^|\.)instagram\.com$", re.I)),
    ("youtube", re.compile(r"(^|\.)youtube\.com$|(^|\.)youtu\.be$", re.I)),
    ("telegram", re.compile(r"(^|\.)t\.me$|(^|\.)telegram\.org$", re.I)),
    ("vk", re.compile(r"(^|\.)vk\.com$|(^|\.)vk\.ru$", re.I)),
    ("facebook", re.compile(r"(^|\.)facebook\.com$|(^|\.)fb\.com$", re.I)),
    ("twitter", re.compile(r"(^|\.)twitter\.com$|(^|\.)x\.com$|(^|\.)t\.co$", re.I)),
)
_CUSTOM_RE = re.compile(r"[^a-z0-9_-]+")

_schema_ready = False


def ensure_schema() -> None:
    global _schema_ready
    if _schema_ready:
        return
    db.execute(
        "CREATE TABLE IF NOT EXISTS ref_clicks ("
        "id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT, owner_id INTEGER NOT NULL, slug TEXT, "
        "source TEXT NOT NULL, ua TEXT, referer TEXT, ip_hash TEXT, created_at TEXT NOT NULL, "
        "user_id INTEGER, started_at TEXT)"
    )
    db.execute("CREATE INDEX IF NOT EXISTS idx_ref_clicks_owner ON ref_clicks(owner_id, source)")
    cols = {r["name"] for r in db.fetchall("PRAGMA table_info(users)")}
    if "ref_source" not in cols:
        db.execute("ALTER TABLE users ADD COLUMN ref_source TEXT")
    _schema_ready = True


def domain(project_id: Optional[str] = None) -> str:
    P = projects.get(project_id) if project_id else projects.current()
    return (P.env("REF_DOMAIN") or "").strip().lower().strip("/").removeprefix("https://").removeprefix("http://")


def link(slug: Optional[str], project_id: Optional[str] = None) -> Optional[str]:
    d = domain(project_id)
    return f"https://{d}/{slug}" if d and slug else None


def user_link(user: dict[str, Any]) -> Optional[str]:
    """реф. ссылка человека через домен проекта (если он задан): своё слово → слово амбассадора → номер.
    Так у ВСЕХ ссылок видно, откуда пришли."""
    pid = projects.of(user)
    d = domain(pid)
    if not d:
        return None
    key = user.get("ref_slug") or user.get("amb_tg") or str(int(user["id"]))
    return f"https://{d}/{key}"


def label(source: str) -> str:
    return SOURCES.get(source) or source


def detect(ua: str, referer: str, src: str) -> str:
    """источник перехода: метка ?src → браузер соцсети → Referer → «Другое»."""
    s = (src or "").strip().lower()
    if s:
        if s in _ALIASES:
            return _ALIASES[s]
        custom = _CUSTOM_RE.sub("", s)[:24]
        if custom:
            return custom
    for key, rx in _UA:
        if ua and rx.search(ua):
            return key
    host = ""
    if referer:
        m = re.match(r"^[a-z]+://([^/:?#]+)", referer.strip(), re.I)
        host = (m.group(1) if m else "").lower()
    for key, rx in _REF:
        if host and rx.search(host):
            return key
    return "other"


def _ip_hash(ip: str) -> str:
    return hashlib.sha256(("refgo:" + (ip or "")).encode()).hexdigest()[:24] if ip else ""


def record(owner: dict[str, Any], slug: str, source: str, ua: str, referer: str, ip: str) -> int:
    """записать переход; повтор с того же адреса за DEDUP_MINUTES — тот же переход (не накручивается)."""
    ensure_schema()
    pid = projects.of(owner)
    ih = _ip_hash(ip)
    now = datetime.now(timezone.utc)
    if ih:
        prev = db.fetchone(
            "SELECT id FROM ref_clicks WHERE project_id = ? AND owner_id = ? AND ip_hash = ? AND source = ? "
            "AND created_at > ? ORDER BY id DESC LIMIT 1",
            (pid, int(owner["id"]), ih, source, (now - timedelta(minutes=DEDUP_MINUTES)).isoformat()))
        if prev:
            return int(prev["id"])
    db.execute(
        "INSERT INTO ref_clicks (project_id, owner_id, slug, source, ua, referer, ip_hash, created_at) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        (pid, int(owner["id"]), slug, source, (ua or "")[:300], (referer or "")[:300], ih, now.isoformat()))
    return int(db.last_id())


def payload(click_id: int) -> str:
    return f"{PAYLOAD_PREFIX}{click_id}"


def click_from_payload(value: str, project_id: str) -> Optional[dict[str, Any]]:
    v = str(value or "")
    if not v.startswith(PAYLOAD_PREFIX) or not v[len(PAYLOAD_PREFIX):].isdigit():
        return None
    ensure_schema()
    return db.fetchone("SELECT * FROM ref_clicks WHERE id = ? AND project_id = ?",
                       (int(v[len(PAYLOAD_PREFIX):]), project_id))


def attach(click: dict[str, Any], user: dict[str, Any]) -> None:
    """человек нажал «Старт» по переходу: отметить переход; если он реферал владельца ссылки
    и источник ещё не записан — запомнить источник (первый переход)."""
    ensure_schema()
    uid = int(user["id"])
    if not click.get("user_id"):
        db.execute("UPDATE ref_clicks SET user_id = ?, started_at = ? WHERE id = ? AND user_id IS NULL",
                   (uid, db.utcnow_iso(), int(click["id"])))
    fresh = db.fetchone("SELECT referred_by, ref_source FROM users WHERE id = ?", (uid,)) or {}
    if fresh.get("referred_by") and int(fresh["referred_by"]) == int(click["owner_id"]) and not fresh.get("ref_source"):
        db.execute("UPDATE users SET ref_source = ? WHERE id = ?", (click["source"], uid))


def stats(owner_id: int) -> list[dict[str, Any]]:
    """по источникам: переходы, пришли в бота (рефералы с этим источником), купили."""
    ensure_schema()
    pid = projects.of(db.fetchone("SELECT project_id FROM users WHERE id = ?", (owner_id,)) or {})
    out: dict[str, dict[str, Any]] = {}

    def row(src: str) -> dict[str, Any]:
        return out.setdefault(src, {"source": src, "label": label(src), "clicks": 0, "joined": 0, "paid": 0})

    for r in db.fetchall("SELECT source, COUNT(*) AS n FROM ref_clicks WHERE owner_id = ? AND project_id = ? "
                         "GROUP BY source", (owner_id, pid)):
        row(r["source"])["clicks"] = int(r["n"])
    for r in db.fetchall("SELECT ref_source AS source, COUNT(*) AS n FROM users WHERE referred_by = ? "
                         "AND ref_source IS NOT NULL GROUP BY ref_source", (owner_id,)):
        row(r["source"])["joined"] = int(r["n"])
    for r in db.fetchall(
            "SELECT u.ref_source AS source, COUNT(DISTINCT u.id) AS n FROM users u JOIN payments p ON p.user_id = u.id "
            "WHERE u.referred_by = ? AND u.ref_source IS NOT NULL AND p.status = 'paid' "
            "AND COALESCE(p.purpose, 'subscription') IN ('subscription', 'extend', 'devices') GROUP BY u.ref_source",
            (owner_id,)):
        row(r["source"])["paid"] = int(r["n"])
    order = list(SOURCES)
    return sorted(out.values(), key=lambda x: (order.index(x["source"]) if x["source"] in order else 50, -x["clicks"]))


def slug_stats(owner_id: int) -> dict[str, dict[str, int]]:
    """по каждой своей ссылке (слово в нижнем регистре): переходы, пришли в бота, купили."""
    ensure_schema()
    pid = projects.of(db.fetchone("SELECT project_id FROM users WHERE id = ?", (owner_id,)) or {})
    out: dict[str, dict[str, int]] = {}
    for r in db.fetchall(
            "SELECT lower(c.slug) AS s, COUNT(*) AS clicks, COUNT(DISTINCT u.id) AS joined "
            "FROM ref_clicks c LEFT JOIN users u ON u.id = c.user_id AND u.referred_by = c.owner_id "
            "WHERE c.owner_id = ? AND c.project_id = ? GROUP BY lower(c.slug)", (owner_id, pid)):
        out[r["s"] or ""] = {"clicks": int(r["clicks"]), "joined": int(r["joined"] or 0), "paid": 0}
    for r in db.fetchall(
            "SELECT lower(c.slug) AS s, COUNT(DISTINCT u.id) AS n FROM ref_clicks c "
            "JOIN users u ON u.id = c.user_id AND u.referred_by = c.owner_id "
            "JOIN payments p ON p.user_id = u.id AND p.status = 'paid' "
            "AND COALESCE(p.purpose, 'subscription') IN ('subscription', 'extend', 'devices') "
            "WHERE c.owner_id = ? AND c.project_id = ? GROUP BY lower(c.slug)", (owner_id, pid)):
        out.setdefault(r["s"] or "", {"clicks": 0, "joined": 0, "paid": 0})["paid"] = int(r["n"])
    return out


def slug_sources(owner_id: int, slug: str) -> list[dict[str, Any]]:
    """откуда пришли по ОДНОЙ своей ссылке: по источникам — переходы, пришли в бота, купили."""
    ensure_schema()
    pid = projects.of(db.fetchone("SELECT project_id FROM users WHERE id = ?", (owner_id,)) or {})
    s = str(slug or "").strip().lower()
    out: dict[str, dict[str, Any]] = {}

    def row(src: str) -> dict[str, Any]:
        return out.setdefault(src, {"source": src, "label": label(src), "clicks": 0, "joined": 0, "paid": 0})

    for r in db.fetchall(
            "SELECT c.source, COUNT(*) AS clicks, COUNT(DISTINCT u.id) AS joined FROM ref_clicks c "
            "LEFT JOIN users u ON u.id = c.user_id AND u.referred_by = c.owner_id "
            "WHERE c.owner_id = ? AND c.project_id = ? AND lower(c.slug) = ? GROUP BY c.source", (owner_id, pid, s)):
        x = row(r["source"]); x["clicks"] = int(r["clicks"]); x["joined"] = int(r["joined"] or 0)
    for r in db.fetchall(
            "SELECT c.source, COUNT(DISTINCT u.id) AS n FROM ref_clicks c "
            "JOIN users u ON u.id = c.user_id AND u.referred_by = c.owner_id "
            "JOIN payments p ON p.user_id = u.id AND p.status = 'paid' "
            "AND COALESCE(p.purpose, 'subscription') IN ('subscription', 'extend', 'devices') "
            "WHERE c.owner_id = ? AND c.project_id = ? AND lower(c.slug) = ? GROUP BY c.source", (owner_id, pid, s)):
        row(r["source"])["paid"] = int(r["n"])
    order = list(SOURCES)
    return sorted(out.values(), key=lambda x: (order.index(x["source"]) if x["source"] in order else 50, -x["clicks"]))
