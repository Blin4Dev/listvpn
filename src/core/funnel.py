"""Воронка OEV (feature funnel): автосообщения бота от /start до возврата ушедших — версия после созвона 15 декабря.

Шаги (как на майнд-карте):
  вход       m0  приветствие + бронь номера (шлёт сам бот на /start)
  дожим      d1  +15 мин, не оплатил и без пробника — кружок «Я отдаю Panamera»
             d2  +4 ч  — кружок «Дам три дня бесплатно»
             d3  +16 ч, не оплатил — ответ на «это скам»
             d4  +22 ч, не оплатил (и на пробнике) — кружок «бронь сгорает через 2 часа»
  подключение h0 оплата прошла — кружок + номера + ключ
             h1  +20 мин после первой оплаты, трафика нет — копия ключа
             h2  +4 ч, трафика нет — iPhone и App Store
             h3  +24 ч, трафика нет — подключим за руку
  вирус      v1  +2 ч после первого трафика (> 5 МБ) — позови друга
             v2  второй оплативший друг — уровни
  удержание  l1  за 30 мин до розыгрыша с датой — эфир
             l2  сбой — вручную из панели (+24 ч всем активным)
             l3  за 5 дней до конца — польза + бонус за продление без паузы
             l4  за 3 дня до конца — честное напоминание
  возврат    wb3 / wb10 / wb24 — через 3, 10, 24 дня после конца подписки

Тексты и включение шагов — панель → «Воронка»; кружки и видео — там же (mp4, загружаются один раз,
дальше бот шлёт по file_id). Кнопки ведут в кабинет бота (callback c:…) — см. src/bot/cabinet.py.
Шлёт только тем, кто пришёл в бота после включения воронки (funnel_since), чтобы не поднять старую базу.
"""
from __future__ import annotations

import json
import os
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Optional

try:
    from . import database as db  # type: ignore
    from . import projects  # type: ignore
except ImportError:
    import database as db  # type: ignore
    import projects  # type: ignore

MSK = timezone(timedelta(hours=3))
_MONTHS = ("января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря")

# действия кнопок → кнопка Telegram (кабинет бота / ссылка / мини-приложение)
ACTIONS = {
    "trial": "c:trial", "buy": "c:renew", "renew": "c:renew", "raffle": "c:raffle", "raffle_rules": "c:more",
    "add": "c:add", "copy": "c:keytext", "club": "c:club", "support": "c:support", "ref": "c:ref",
    "reflink": "c:reflink", "levels": "c:levels", "numbers": "c:raffle", "howto": "c:howto", "connect": "c:connect",
    "video_ios": "c:vid:appstore", "video": "c:connect", "autopay_on": "c:auto_on", "ifnot": "c:ifnot",
    "support_plus": "c:support", "profile": "c:profile",
}

STEPS: list[dict[str, Any]] = [
    {"id": "m0", "stage": "Вход", "title": "Приветствие + бронь номера", "when": "сразу после /start", "cond": "новый человек",
     "circle": False, "buttons": [("⚡ Открыть приложение", "app"), ("🎁 Попробовать {trial_days} бесплатно", "trial"), ("🛒 Купить сразу", "buy"), ("🏆 Условия розыгрыша", "raffle")],
     "text": "<b>Привет! Это {brand} — быстрый интернет от Амирхана Оева.</b>\n\n"
             "Одна подписка — до {pack} устройств: телефон, ноутбук, телевизор. Ключ ставится одной кнопкой, "
             "а если не встал — копируешь и вставляешь сам.\n\n"
             "Попробуй <b>{trial_days} бесплатно</b> — за подписку на новостной канал {brand}. Карта не нужна.\n\n"
             "{reservation_line}"},
    {"id": "d1", "stage": "Дожим", "title": "Кружок: «Я отдаю Panamera»", "when": "+15 минут после /start", "cond": "не оплатил и без пробника",
     "circle": True, "media": "circle_d1", "after_min": 15, "buttons": [("🎁 Попробовать {trial_days} бесплатно", "trial"), ("🛒 Купить сразу", "buy")],
     "text": "«Я отдаю Porsche Panamera. И сейчас без каких-либо ха-ха и шуток. Он достанется тому, кто будет в списках на "
             "двадцати пяти тысячах. Ты уже в боте, твой номер держится за тобой сутки. Кнопка ниже, а я подожду.»"},
    {"id": "d2", "stage": "Дожим", "title": "Кружок: «Дам три дня бесплатно»", "when": "+4 часа после /start", "cond": "не оплатил и без пробника",
     "circle": True, "media": "circle_d2", "after_min": 240, "buttons": [("🎁 Попробовать {trial_days} бесплатно", "trial")],
     "text": "«Дам три дня бесплатно. Просто подпишись на мой канал. Кнопка ниже. Сам проверишь всё, сам увидишь всё. "
             "С нас не убудет, а тебе — ништячки.»"},
    {"id": "d3", "stage": "Дожим", "title": "Ответ на страх «это скам»", "when": "+16 часов после /start", "cond": "не оплатил",
     "circle": False, "after_min": 960, "buttons": [("🏆 Как устроен розыгрыш", "raffle_rules"), ("🎁 Попробовать {trial_days} бесплатно", "trial")],
     "text": "Сомневаешься, что призы настоящие и не спишем лишнего?\n\n"
             "1. Список всех номеров и его хеш SHA-256 публикуем за час до эфира — дописать задним числом нельзя.\n"
             "2. Для пробника карта не нужна.\n"
             "3. Автопродление по умолчанию выключено — без твоего согласия ничего не спишем."},
    {"id": "d4", "stage": "Дожим", "title": "Кружок: «бронь сгорает через 2 часа»", "when": "+22 часа после /start",
     "cond": "не оплатил (и на пробнике тоже), бронь ещё действует",
     "circle": True, "media": "circle_d4", "after_min": 1320, "buttons": [("🔥 Выбрать тариф и забрать номер", "buy")],
     "text": "«Два часа. Потом твой номер на розыгрыш Panamera сгорит. Кнопка вот тут, ниже. Нажимай, давай, не опаздывай.»"},
    {"id": "h0", "stage": "Подключение", "title": "Оплата прошла + ключ", "when": "сразу после оплаты", "cond": "оплата прошла",
     "circle": True, "media": "circle_h0", "buttons": [("⚡ Добавить ключ в приложение", "add"), ("📋 Скопировать ключ", "copy"), ("🦁 Войти в OEV TIME", "club")],
     "circle_text": "«Так, оплата прошла. Ты теперь в братстве {brand}. Тебе выдан ключ, он просто автоматически вставляется. "
                    "Если он не вставился — напиши нам сюда.»",
     "text": "<b>✅ Оплата прошла — подписка до {until}.</b>\n\n{numbers_line}Ключ вставляется одной кнопкой. "
             "Не встал — скопируй и вставь вручную."},
    {"id": "h1", "stage": "Подключение", "title": "Не заработало — копия ключа", "when": "+20 минут после оплаты", "cond": "трафика нет",
     "circle": False, "after_min": 20, "media": "video_howto", "buttons": [("📋 Скопировать ключ", "copy"), ("🎥 Видео на 20 секунд", "video"), ("💬 Поддержка", "support")],
     "text": "Вижу, ключ ещё не заработал. Бывает.\n\nСкопируй ключ и вставь в Happ вручную — так встаёт всегда. "
             "Или посмотри видео на 20 секунд.\n\nНе вышло — жми «Поддержка», подключим вместе."},
    {"id": "h2", "stage": "Подключение", "title": "iPhone: нет Happ в App Store", "when": "+4 часа после оплаты", "cond": "трафика нет",
     "circle": False, "after_min": 240, "buttons": [("🎥 Видео для iPhone (40 сек)", "video_ios"), ("💬 Написать в поддержку", "support")],
     "text": "Если у тебя iPhone и Happ не находится в российском App Store — это решается за 40 секунд сменой региона, "
             "данные не пропадут. Или поставь INCY.\n\nПомочь настроить?"},
    {"id": "h3", "stage": "Подключение", "title": "Подключим за руку", "when": "+24 часа после оплаты", "cond": "трафика нет",
     "circle": False, "after_min": 1440, "buttons": [("🆘 Подключиться с поддержкой (+2 дня)", "support_plus")],
     "text": "Ты оплатил доступ, но ни разу не подключился — не хотим, чтобы дни шли впустую.\n\n"
             "Напиши в поддержку: подключим за 2 минуты и добавим +2 дня сверху."},
    {"id": "v1", "stage": "Вирус", "title": "Позови друга на пике", "when": "+2 часа после первого подключения", "cond": "трафик > 5 МБ (первый раз)",
     "circle": False, "after_min": 120, "buttons": [("📤 Пригласить друга", "ref"), ("🔗 Скопировать ссылку", "reflink")],
     "text": "Интернет работает. {free_line}\n\nПозови друга: ему {trial_days} бесплатно, тебе за его оплату "
             "+{friend} номера в розыгрыше Panamera и процент на реферальный баланс."},
    {"id": "v2", "stage": "Вирус", "title": "Уровни рефералки", "when": "при втором оплатившем друге", "cond": "оплатили 2 друга",
     "circle": False, "buttons": [("📊 Уровни и награды", "levels")],
     "text": "По твоей ссылке оплатили уже 2 друга: +{friend2} номера в розыгрыше и {rate}% их оплат на реферальном балансе.\n\n"
             "Чем больше друзей, тем выше уровень — процент растёт до 50%. Деньги можно вывести на карту или списать при продлении."},
    {"id": "l1", "stage": "Удержание", "title": "Розыгрыш в прямом эфире", "when": "за 30 минут до розыгрыша с датой", "cond": "подписка активна",
     "circle": False, "buttons": [("📺 Смотреть эфир", "live"), ("🏆 Мои номера", "numbers")],
     "text": "Через полчаса — розыгрыш {prize} в прямом эфире.\n\n{numbers_line}Эфир — в новостном канале {brand}."},
    {"id": "l2", "stage": "Удержание", "title": "Сбой: резервный сервер + сутки", "when": "вручную из панели", "cond": "кнопка «Сообщить о сбое»",
     "circle": False, "buttons": [("🔄 Обновить ключ в приложении", "app_sub"), ("💬 Поддержка", "support")],
     "text": "Сегодня связь штормит — мы уже переключили серверы на резервные.\n\n"
             "На всякий случай добавили тебе +{hours} часа. Если тормозит — обнови подписку в приложении."},
    {"id": "l3", "stage": "Удержание", "title": "Месяц почти закончился", "when": "за 5 дней до конца подписки", "cond": "подписка активна",
     "circle": False, "before_days": 5, "buttons": [("🔄 Продлить", "renew"), ("🔁 Включить автопродление", "autopay_on")],
     "text": "Твой месяц с {brand}:\n{traffic_line}• Через 5 дней подписка закончится.\n\n"
             "Продлишь без паузы — номера со следующего продления считаются ×{next_mult}. {autopay_line}"},
    {"id": "l4", "stage": "Удержание", "title": "Подписка заканчивается", "when": "за 3 дня до конца подписки", "cond": "подписка активна",
     "circle": False, "before_days": 3, "buttons": [("🔄 Продлить по СБП", "renew"), ("💬 Поддержка", "support")],
     "text": "Через 3 дня заканчивается подписка {brand}. {autopay_line}\n\n"
             "Не продлишь — бонус ×{mult} сбросится до ×1, клуб OEV TIME закроется."},
    {"id": "wb3", "stage": "Возврат", "title": "Возврат: день +3", "when": "через 3 дня после конца подписки", "cond": "подписка закончилась",
     "circle": False, "after_end_days": 3, "buttons": [("🔄 Продлить и сохранить бонус", "renew"), ("🦁 Что сейчас в клубе", "club")],
     "text": "Твой бонус ×{last_mult} ещё можно сохранить — продли сегодня, и он не сгорит."},
    {"id": "wb10", "stage": "Возврат", "title": "Возврат: день +10", "when": "через 10 дней после конца подписки", "cond": "подписка закончилась",
     "circle": False, "after_end_days": 10, "buttons": [("🔄 Продлить", "renew"), ("💬 Поддержка", "support")],
     "text": "{brand} ждёт тебя. Ключ тот же — продли, и всё заработает за минуту на всех твоих устройствах."},
    {"id": "wb24", "stage": "Возврат", "title": "Возврат: день +24", "when": "через 24 дня после конца подписки", "cond": "подписка закончилась",
     "circle": False, "after_end_days": 24, "buttons": [("🔄 Продлить", "renew"), ("🦁 Что сейчас в клубе", "club")],
     "text": "Скоро бой. В OEV TIME уже вышел инсайд Амирхана — клуб откроется сразу после оплаты."},
]
STEP = {s["id"]: s for s in STEPS}
MEDIA_SLOTS = [
    ("circle_d1", "Кружок d1 · «Я отдаю Panamera»", "video_note"),
    ("circle_d2", "Кружок d2 · «Дам три дня бесплатно»", "video_note"),
    ("circle_d4", "Кружок d4 · «бронь сгорает»", "video_note"),
    ("circle_h0", "Кружок h0 · «оплата прошла»", "video_note"),
    ("video_howto", "Видео: как вставить ключ (20 сек)", "video"),
    ("video_appstore", "Видео: iPhone, смена региона App Store (40 сек)", "video"),
    ("video_ios", "Видео: подключение на iPhone", "video"),
    ("video_android", "Видео: подключение на Android", "video"),
    ("video_windows", "Видео: подключение на Windows", "video"),
    ("video_macos", "Видео: подключение на macOS", "video"),
]
MEDIA_KIND = {k: kind for k, _t, kind in MEDIA_SLOTS}
WINDOW = timedelta(hours=3)  # шаг «опоздал» больше чем на 3 ч (бот лежал) — не шлём
TRAFFIC_SEEN = 5 * 1024 * 1024

_SCHEMA_OK = False


def available(project_id: Optional[str] = None) -> bool:
    try:
        p = projects.get(project_id) if project_id else projects.current()
        return bool(p.feature("funnel"))
    except Exception:  # noqa: BLE001
        return False


def ensure_schema() -> None:
    global _SCHEMA_OK
    if _SCHEMA_OK:
        return
    db.execute("CREATE TABLE IF NOT EXISTS funnel_sent (project_id TEXT NOT NULL, user_id INTEGER NOT NULL, step TEXT NOT NULL, "
               "ref TEXT NOT NULL DEFAULT '', sent_at TEXT NOT NULL, ok INTEGER NOT NULL DEFAULT 1, "
               "PRIMARY KEY (project_id, user_id, step, ref))")
    db.execute("CREATE INDEX IF NOT EXISTS idx_funnel_step ON funnel_sent(project_id, step)")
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


def date_ru(dt: Optional[datetime], year: bool = True) -> str:
    if not dt:
        return ""
    d = dt.astimezone(MSK)
    return f"{d.day} {_MONTHS[d.month - 1]}" + (f" {d.year}" if year else "")


def num(n: int) -> str:
    return f"{int(n):,}".replace(",", "\u00a0")


def fmt_ranges(rngs: list[tuple[int, int]] | list[list[int]]) -> str:
    """№ 1, № 3 – № 13 (до трёх диапазонов), иначе первый – последний."""
    parts = [f"№ {num(a)}" if a == b else f"№ {num(a)} – № {num(b)}" for a, b in rngs]
    if len(parts) <= 3:
        return ", ".join(parts)
    return f"№ {num(rngs[0][0])} – № {num(rngs[-1][1])}"


def plural(n: int, one: str, few: str, many: str) -> str:
    n = abs(int(n))
    if n % 10 == 1 and n % 100 != 11:
        return one
    if 2 <= n % 10 <= 4 and not 12 <= n % 100 <= 14:
        return few
    return many


# ── настройки (панель) ──
def config() -> dict[str, Any]:
    off = set(json.loads(db.get_setting("funnel_off", "[]") or "[]") or [])
    texts = json.loads(db.get_setting("funnel_texts", "{}") or "{}") or {}
    return {"off": off, "texts": texts, "since": db.get_setting("funnel_since", "") or "",
            "enabled": db.get_setting("funnel_enabled", "0") == "1"}


def set_config(*, enabled: Optional[bool] = None, steps: Optional[dict[str, dict[str, Any]]] = None) -> dict[str, Any]:
    cfg = config()
    if enabled is not None:
        db.set_setting("funnel_enabled", "1" if enabled else "0")
        if enabled and not cfg["since"]:
            db.set_setting("funnel_since", _now().isoformat())
    if steps:
        off, texts = set(cfg["off"]), dict(cfg["texts"])
        for sid, v in steps.items():
            if sid not in STEP:
                continue
            if "enabled" in v:
                (off.discard if v["enabled"] else off.add)(sid)
            if "text" in v:
                t = str(v["text"] or "").strip()
                if t and t != STEP[sid]["text"]:
                    texts[sid] = t[:3500]
                else:
                    texts.pop(sid, None)
        db.set_setting("funnel_off", json.dumps(sorted(off)))
        db.set_setting("funnel_texts", json.dumps(texts, ensure_ascii=False))
    return config()


def step_on(sid: str, cfg: Optional[dict[str, Any]] = None) -> bool:
    cfg = cfg or config()
    return cfg["enabled"] and sid not in cfg["off"]


def media_dir() -> str:
    base = os.path.dirname(os.path.abspath(db.get_db_path())) or "."
    d = os.path.join(base, "funnel-media", projects.current().id)
    os.makedirs(d, exist_ok=True)
    return d


def media_path(key: str) -> Optional[str]:
    if key not in MEDIA_KIND:
        return None
    p = os.path.join(media_dir(), f"{key}.mp4")
    return p if os.path.isfile(p) else None


def media_info() -> list[dict[str, Any]]:
    out = []
    for key, title, kind in MEDIA_SLOTS:
        p = media_path(key)
        out.append({"key": key, "title": title, "kind": kind, "has": bool(p),
                    "size": os.path.getsize(p) if p else 0,
                    "updated_at": datetime.fromtimestamp(os.path.getmtime(p), timezone.utc).isoformat() if p else None})
    return out


def save_media(key: str, data: bytes) -> None:
    if key not in MEDIA_KIND:
        raise ValueError("неизвестный слот")
    with open(os.path.join(media_dir(), f"{key}.mp4"), "wb") as fh:
        fh.write(data)
    db.set_setting(f"funnel_fid_{key}", "")


def delete_media(key: str) -> None:
    p = media_path(key)
    if p:
        os.remove(p)
    db.set_setting(f"funnel_fid_{key}", "")


# ── отправка ──
def trial_days_ru() -> str:
    """срок пробника из панели: «2 дня»."""
    try:
        days = int(float(db.get_setting("trial_days", "") or (projects.current().cfg.get("trial") or {}).get("days") or 3))
    except (TypeError, ValueError):
        days = 3
    return f"{days} {plural(days, 'день', 'дня', 'дней')}"


def _button(label: str, action: str, ctx: dict[str, Any]) -> Optional[dict[str, Any]]:
    p = projects.current()
    label = label.replace("{trial_days}", str(ctx.get("trial_days") or trial_days_ru()))
    if action == "app":
        return {"text": label, "web_app": {"url": p.miniapp_url}} if p.miniapp_url else None
    if action == "live":
        return {"text": label, "url": p.channel_url} if p.channel_url else None
    if action == "app_sub":
        return {"text": label, "web_app": {"url": f"{p.miniapp_url}/subscription"}} if p.miniapp_url else None
    if action == "club" and not ctx.get("club"):
        return None
    if action == "trial" and not ctx.get("trial_ok", True):
        return None
    if action == "trial" and p.miniapp_url:  # подписка на канал и ключ — в мини-приложении
        return {"text": label, "web_app": {"url": f"{p.miniapp_url}/opn/trial"}}
    cb = ACTIONS.get(action)
    return {"text": label, "callback_data": cb} if cb else None


def keyboard(step: dict[str, Any], ctx: dict[str, Any]) -> Optional[dict[str, Any]]:
    rows: list[list[dict[str, Any]]] = []
    btns = [b for b in (_button(lbl, act, ctx) for lbl, act in step.get("buttons") or []) if b]
    # длинные — по одной в ряд, короткие — по две
    row: list[dict[str, Any]] = []
    for b in btns:
        if len(b["text"]) > 22 or not rows and not row:
            if row:
                rows.append(row)
                row = []
            rows.append([b])
        else:
            row.append(b)
            if len(row) == 2:
                rows.append(row)
                row = []
    if row:
        rows.append(row)
    return {"inline_keyboard": rows} if rows else None


class _Safe(dict):
    def __missing__(self, key: str) -> str:
        return ""


def render(sid: str, ctx: dict[str, Any], cfg: Optional[dict[str, Any]] = None, field: str = "text") -> str:
    cfg = cfg or config()
    step = STEP[sid]
    tpl = cfg["texts"].get(sid) if field == "text" else None
    tpl = tpl or step.get(field) or ""
    try:
        return tpl.format_map(_Safe(ctx)).strip()
    except (ValueError, IndexError):
        return tpl.strip()


def send_media(call: Callable[..., Any], uploader: Callable[..., Any], chat_id: int, key: str,
               reply_markup: Optional[dict[str, Any]] = None) -> bool:
    """кружок/видео: по file_id, если уже загружали, иначе загрузить файл и запомнить file_id."""
    kind = MEDIA_KIND.get(key)
    path = media_path(key)
    if not kind or not path:
        return False
    method, field = ("sendVideoNote", "video_note") if kind == "video_note" else ("sendVideo", "video")
    extra: dict[str, Any] = {"reply_markup": reply_markup} if reply_markup else {}
    fid = db.get_setting(f"funnel_fid_{key}", "") or ""
    if fid:
        if call(method, {"chat_id": chat_id, field: fid, **extra}) is not None:
            return True
    res = uploader(method, field, {"chat_id": chat_id, **extra}, path)
    if not res:
        return False
    try:
        obj = res.get(field) or {}
        if isinstance(obj, dict) and obj.get("file_id"):
            db.set_setting(f"funnel_fid_{key}", str(obj["file_id"]))
    except AttributeError:
        pass
    return True


def send_step(call: Callable[..., Any], uploader: Callable[..., Any], chat_id: int, sid: str, ctx: dict[str, Any],
              cfg: Optional[dict[str, Any]] = None) -> bool:
    """одно сообщение воронки: кружок (если загружен) + текст с кнопками."""
    cfg = cfg or config()
    step = STEP[sid]
    kb = keyboard(step, ctx)
    text = render(sid, ctx, cfg)
    if step.get("circle"):
        key = step.get("media")
        if sid == "h0":
            # кружок «оплата прошла» — отдельно, под ним номера и ключ с кнопками
            if not send_media(call, uploader, chat_id, key) and step.get("circle_text"):
                call("sendMessage", {"chat_id": chat_id, "text": f"🎥 <i>{render(sid, ctx, cfg, 'circle_text')}</i>",
                                     "parse_mode": "HTML"})
        elif send_media(call, uploader, chat_id, key, kb):
            return True
        else:
            # кружок ещё не загружен в панели — та же речь текстом
            text = f"🎥 <i>{text}</i>"
    payload: dict[str, Any] = {"chat_id": chat_id, "text": text, "parse_mode": "HTML",
                               "link_preview_options": {"is_disabled": True}}
    if kb:
        payload["reply_markup"] = kb
    return call("sendMessage", payload) is not None


def _sent(uid: int, sid: str, ref: str = "") -> bool:
    return db.fetchone("SELECT 1 AS x FROM funnel_sent WHERE project_id = ? AND user_id = ? AND step = ? AND ref = ?",
                       (projects.current().id, int(uid), sid, ref)) is not None


def _mark(uid: int, sid: str, ref: str = "", ok: bool = True) -> None:
    db.execute("INSERT OR IGNORE INTO funnel_sent (project_id, user_id, step, ref, sent_at, ok) VALUES (?, ?, ?, ?, ?, ?)",
               (projects.current().id, int(uid), sid, ref, db.utcnow_iso(), 1 if ok else 0))


def stats() -> dict[str, int]:
    ensure_schema()
    rows = db.fetchall("SELECT step, COUNT(*) AS n FROM funnel_sent WHERE project_id = ? AND ok = 1 GROUP BY step",
                       (projects.current().id,))
    out = {r["step"]: int(r["n"]) for r in rows}
    out["v1_seen"] = out.pop("v1_seen", 0)
    return out


# ── контекст для шаблонов ──
def base_ctx(user: dict[str, Any]) -> dict[str, Any]:
    p = projects.current()
    try:
        import raffle  # type: ignore
    except ImportError:  # pragma: no cover
        from . import raffle  # type: ignore
    ctx: dict[str, Any] = {"brand": p.name, "pack": _pack(), "trial_days": trial_days_ru(), "friend": 2, "friend2": 4,
                           "mult": "1", "next_mult": "1,5", "last_mult": "1,5", "rate": 20, "prize": "iPhone 17 Pro Max"}
    uid = int(user["id"])
    if raffle.enabled():
        cfg = raffle.config()
        st = raffle.streak_state(uid)
        ctx["friend"] = cfg["friend"]
        ctx["friend2"] = cfg["friend"] * 2
        ctx["mult"] = _fmt_mult(st["mult"])
        ctx["next_mult"] = _fmt_mult(max(st["next_mult"], 1.5 if st["next_mult"] <= 1 else st["next_mult"]))
        ctx["last_mult"] = _fmt_mult(max(st["mult"], 1.5))
        rngs = raffle.ranges(uid)
        if rngs:
            total = raffle.my_count(uid)
            ctx["numbers"] = fmt_ranges(rngs)
            ctx["numbers_line"] = f"Твои номера в реестре розыгрыша: <b>{ctx['numbers']}</b> (всего {total}).\n\n"
        rv = raffle.reservation(uid)
        if rv:
            ctx["number"] = num(int(rv["number"]))
            ctx["reservation_line"] = (f"За тобой закреплён номер <b>№ {ctx['number']}</b> в розыгрыше Porsche Panamera GTS. "
                                       f"Бронь — 24 часа, номер твой после оплаты.")
        else:
            ctx["reservation_line"] = "За каждую оплату — номера в розыгрыше Porsche Panamera GTS."
    else:
        ctx["reservation_line"] = ""
    try:
        try:
            import reflevels  # type: ignore
        except ImportError:  # pragma: no cover
            from . import reflevels  # type: ignore
        ctx["rate"] = int(round(reflevels.effective_rate(user)))
    except Exception:  # noqa: BLE001
        pass
    return ctx


def _fmt_mult(x: float) -> str:
    return (f"{float(x):.1f}").replace(".0", "").replace(".", ",")


def _pack() -> int:
    try:
        return max(1, int(float(db.get_setting("min_devices", "") or 3)))
    except (TypeError, ValueError):
        return 3


def _club_on() -> bool:
    try:
        import raffle  # type: ignore
    except ImportError:  # pragma: no cover
        from . import raffle  # type: ignore
    try:
        return bool(projects.current().feature("club") and raffle.config()["club_chat_id"])
    except Exception:  # noqa: BLE001
        return False


def _autopay_line(uid: int, sub: dict[str, Any]) -> str:
    try:
        import autopay  # type: ignore
    except ImportError:  # pragma: no cover
        from . import autopay  # type: ignore
    a = autopay.get(uid) if autopay.available() else {}
    if a.get("enabled") and a.get("pm_id"):
        exp = _parse(sub.get("expires_at"))
        when = date_ru(exp - autopay.CHARGE_BEFORE, year=False) if exp else "накануне"
        return f"Автопродление включено — спишем {when} ({a.get('pm_title') or 'сохранённый способ'})."
    return "Автопродление выключено — сами ничего не спишем, продление — по кнопке."


# ── проход ──
def run_once(call: Callable[..., Any], uploader: Callable[..., Any], traffic: Callable[[dict[str, Any]], Optional[int]],
             log: Callable[[str], None] = print, now: Optional[datetime] = None,
             devices_used: Optional[Callable[[dict[str, Any]], Optional[int]]] = None) -> int:
    """один проход воронки текущего проекта. traffic(user) → байты за всё время (None — не узнали);
    devices_used(user) → сколько устройств уже подключено."""
    if not available():
        return 0
    ensure_schema()
    cfg = config()
    if not cfg["enabled"]:
        return 0
    now = now or _now()
    since = cfg["since"] or now.isoformat()
    pid = projects.current().id
    sent = 0
    club = _club_on()

    def go(user: dict[str, Any], sid: str, ref: str = "", extra: Optional[dict[str, Any]] = None) -> None:
        nonlocal sent
        if not step_on(sid, cfg) or _sent(int(user["id"]), sid, ref):
            return
        ctx = {**base_ctx(user), "club": club, **(extra or {})}
        ok = send_step(call, uploader, int(user["telegram_id"]), sid, ctx, cfg)
        _mark(int(user["id"]), sid, ref, ok)
        sent += 1 if ok else 0

    # дожим: от первого /start, пока не оплатил
    rows = db.fetchall(
        "SELECT u.* FROM users u WHERE u.project_id = ? AND u.telegram_id IS NOT NULL AND COALESCE(u.is_banned, 0) = 0 "
        "AND u.first_start_at IS NOT NULL AND u.first_start_at >= ? AND u.first_start_at >= ? "
        "AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.user_id = u.id AND p.status = 'paid' "
        "AND p.purpose IN ('subscription', 'extend'))",
        (pid, since, (now - timedelta(hours=26)).isoformat()))
    for u in rows:
        fs = _parse(u["first_start_at"])
        if not fs:
            continue
        has_trial = db.fetchone("SELECT 1 AS x FROM subscriptions WHERE user_id = ? AND type = 'trial'", (u["id"],)) is not None
        for sid in ("d1", "d2", "d3", "d4"):
            due = fs + timedelta(minutes=STEP[sid]["after_min"])
            if not (due <= now < due + WINDOW):
                continue
            if sid in ("d1", "d2") and has_trial:
                continue
            if sid == "d4":
                try:
                    import raffle  # type: ignore
                except ImportError:  # pragma: no cover
                    from . import raffle  # type: ignore
                if not raffle.enabled() or not raffle.reservation(int(u["id"])):
                    continue
            go(u, sid, extra={"trial_ok": not has_trial})

    # оплата прошла (кроме автосписаний — о них своё сообщение)
    pays = db.fetchall(
        "SELECT p.payment_id, p.paid_at, u.* FROM payments p JOIN users u ON u.id = p.user_id "
        "WHERE u.project_id = ? AND p.status = 'paid' AND p.purpose IN ('subscription', 'extend') AND p.paid_at >= ? "
        "AND p.paid_at >= ? AND u.telegram_id IS NOT NULL "
        "AND NOT EXISTS (SELECT 1 FROM autopay_charges a WHERE a.payment_id = p.payment_id)",
        (pid, (now - timedelta(hours=2)).isoformat(), since)) if _table("autopay_charges") else db.fetchall(
        "SELECT p.payment_id, p.paid_at, u.* FROM payments p JOIN users u ON u.id = p.user_id "
        "WHERE u.project_id = ? AND p.status = 'paid' AND p.purpose IN ('subscription', 'extend') AND p.paid_at >= ? "
        "AND p.paid_at >= ? AND u.telegram_id IS NOT NULL", (pid, (now - timedelta(hours=2)).isoformat(), since))
    for r in pays:
        sub = db.fetchone("SELECT expires_at FROM subscriptions WHERE user_id = ? AND status = 'Active' ORDER BY expires_at DESC LIMIT 1",
                          (r["id"],)) or {}
        go(r, "h0", str(r["payment_id"]), {"until": date_ru(_parse(sub.get("expires_at")))})

    # первая оплата: трафика нет → h1/h2/h3; трафик появился → через 2 ч v1
    firsts = db.fetchall(
        "SELECT u.*, MIN(p.paid_at) AS first_paid FROM payments p JOIN users u ON u.id = p.user_id "
        "WHERE u.project_id = ? AND p.status = 'paid' AND p.purpose IN ('subscription', 'extend') AND u.telegram_id IS NOT NULL "
        "GROUP BY u.id HAVING MIN(p.paid_at) >= ? AND MIN(p.paid_at) >= ?",
        (pid, (now - timedelta(days=14)).isoformat(), since))
    for u in firsts:
        fp = _parse(u["first_paid"])
        if not fp:
            continue
        uid = int(u["id"])
        seen = db.fetchone("SELECT sent_at FROM funnel_sent WHERE project_id = ? AND user_id = ? AND step = 'v1_seen'", (pid, uid))
        pending_h = [sid for sid in ("h1", "h2", "h3")
                     if fp + timedelta(minutes=STEP[sid]["after_min"]) <= now < fp + timedelta(minutes=STEP[sid]["after_min"]) + WINDOW
                     and step_on(sid, cfg) and not _sent(uid, sid)]
        if not seen and (pending_h or not _sent(uid, "v1")):
            used = traffic(u)
            if used is not None and used > TRAFFIC_SEEN:
                _mark(uid, "v1_seen")
                seen = {"sent_at": now.isoformat()}
            elif used is not None and used == 0:
                for sid in pending_h:
                    go(u, sid)
        if seen:
            t = _parse(seen["sent_at"])
            if t and t + timedelta(minutes=STEP["v1"]["after_min"]) <= now < t + timedelta(days=2):
                sub = db.fetchone("SELECT devices_limit FROM subscriptions WHERE user_id = ? AND status = 'Active' "
                                  "ORDER BY expires_at DESC LIMIT 1", (uid,)) or {}
                lim = int(sub.get("devices_limit") or _pack())
                used_dev = devices_used(u) if devices_used else 1
                free = max(0, lim - max(1, int(used_dev or 1)))
                free_line = (f"Свободно ещё {free} {plural(free, 'место', 'места', 'мест')} из {lim} — "
                             f"поставь на ноутбук или телевизор.") if free else ""
                go(u, "v1", extra={"free_line": free_line})

    # второй оплативший друг
    refs = db.fetchall(
        "SELECT u.*, COUNT(DISTINCT f.id) AS paid_friends FROM users u JOIN users f ON f.referred_by = u.id "
        "WHERE u.project_id = ? AND u.telegram_id IS NOT NULL AND EXISTS (SELECT 1 FROM payments p WHERE p.user_id = f.id "
        "AND p.status = 'paid' AND p.purpose IN ('subscription', 'extend') AND p.paid_at >= ?) GROUP BY u.id HAVING paid_friends >= 2",
        (pid, since))
    for u in refs:
        go(u, "v2", "2")

    # розыгрыш с датой: за 30 минут — активным подписчикам
    try:
        import raffle  # type: ignore
    except ImportError:  # pragma: no cover
        from . import raffle  # type: ignore
    if raffle.enabled() and step_on("l1", cfg):
        for pr in raffle.config()["prizes"]:
            d = _parse(pr.get("date"))
            if not d or not (d - timedelta(minutes=30) <= now < d):
                continue
            act = db.fetchall("SELECT DISTINCT u.* FROM users u JOIN subscriptions s ON s.user_id = u.id WHERE u.project_id = ? "
                              "AND s.status = 'Active' AND s.type != 'trial' AND s.expires_at > ? AND u.telegram_id IS NOT NULL",
                              (pid, now.isoformat()))
            for u in act:
                go(u, "l1", str(pr.get("date")), {"prize": pr.get("title") or "приза"})

    # конец подписки: за 5 и за 3 дня
    for sid in ("l3", "l4"):
        days = STEP[sid]["before_days"]
        lo, hi = now + timedelta(days=days) - timedelta(hours=6), now + timedelta(days=days)
        subs = db.fetchall(
            "SELECT s.id AS sid, s.expires_at AS sub_expires, s.traffic_used AS t_used, u.* FROM subscriptions s JOIN users u ON u.id = s.user_id "
            "WHERE u.project_id = ? AND s.status = 'Active' AND s.type != 'trial' AND s.expires_at > ? AND s.expires_at <= ? "
            "AND COALESCE(s.no_renew, 0) = 0 AND u.telegram_id IS NOT NULL",
            (pid, lo.isoformat(), hi.isoformat()))
        for s in subs:
            later = db.fetchone("SELECT 1 AS x FROM subscriptions WHERE user_id = ? AND status = 'Active' AND expires_at > ?",
                                (s["id"], s["sub_expires"]))
            if later:
                continue
            gb = float(s.get("t_used") or 0) / 1024 ** 3
            extra = {"autopay_line": _autopay_line(int(s["id"]), {"expires_at": s["sub_expires"]}),
                     "traffic_line": f"• Трафик: {gb:.1f} ГБ\n".replace(".", ",") if gb >= 0.1 else ""}
            go(s, sid, f"{s['sid']}:{s['sub_expires']}", extra)

    # возврат ушедших
    for sid in ("wb3", "wb10", "wb24"):
        d = STEP[sid]["after_end_days"]
        lo, hi = now - timedelta(days=d) - timedelta(hours=6), now - timedelta(days=d)
        ended = db.fetchall(
            "SELECT s.id AS sid, s.expires_at AS sub_expires, u.* FROM subscriptions s JOIN users u ON u.id = s.user_id "
            "WHERE u.project_id = ? AND s.type != 'trial' AND s.expires_at > ? AND s.expires_at <= ? AND u.telegram_id IS NOT NULL "
            "AND COALESCE(u.is_banned, 0) = 0 "
            "AND NOT EXISTS (SELECT 1 FROM subscriptions s2 WHERE s2.user_id = u.id AND s2.status = 'Active' AND s2.expires_at > ?)",
            (pid, lo.isoformat(), hi.isoformat(), now.isoformat()))
        for s in ended:
            if sid == "wb3":
                st = raffle.streak_state(int(s["id"])) if raffle.enabled() else {"mult": 1}
                if float(st.get("mult") or 1) <= 1:
                    continue  # сохранять нечего
            go(s, sid, f"{s['sid']}:{s['sub_expires']}")
    if sent:
        log(f"[funnel:{pid}] отправлено: {sent}")
    return sent


def _table(name: str) -> bool:
    try:
        return db.fetchone("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", (name,)) is not None
    except Exception:  # noqa: BLE001
        return True


def incident(call: Callable[..., Any], hours: int, extend: Callable[[list[int], int], None],
             log: Callable[[str], None] = print) -> dict[str, int]:
    """сбой (панель): +N часов всем активным и сообщение «серверы на резервных»."""
    ensure_schema()
    now = _now()
    pid = projects.current().id
    subs = db.fetchall("SELECT s.id AS sid, u.* FROM subscriptions s JOIN users u ON u.id = s.user_id WHERE u.project_id = ? "
                       "AND s.status = 'Active' AND s.expires_at > ? ", (pid, now.isoformat()))
    extend([int(s["sid"]) for s in subs], hours)
    cfg = config()
    ref = now.strftime("%Y%m%d%H%M")
    sent = 0
    seen: set[int] = set()
    for s in subs:
        if int(s["id"]) in seen or not s.get("telegram_id"):
            continue
        seen.add(int(s["id"]))
        ctx = {**base_ctx(s), "hours": hours}
        if send_step(call, lambda *a, **k: None, int(s["telegram_id"]), "l2", ctx, cfg):
            _mark(int(s["id"]), "l2", ref)
            sent += 1
    log(f"[funnel:{pid}] сбой: +{hours} ч подписок {len(subs)}, сообщений {sent}")
    return {"subscriptions": len(subs), "sent": sent}
