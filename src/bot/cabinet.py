"""Кабинет в боте (feature bot_cabinet, OEV после созвона 15 декабря): всё кнопками под сообщением, как у FlyCon —
ключ, продление, устройства, рефералы, розыгрыш, клуб, профиль и поддержка работают в чате, даже если мини-приложение
не открылось.

  /start новичку — приветствие воронки (m0) с бронью номера на 24 часа: «Открыть приложение» / «Попробовать бесплатно» (мини-апп) / «Купить сразу»;
  /start тому, у кого есть подписка, и «🏠 Главное меню» — «Личный кабинет» с 8 кнопками (продление и поддержка первыми).

Данные и действия — те же ручки API, что у мини-приложения (/api/app/…): бот ходит в API от имени человека
(X-Bot-User + внутренний секрет INTERNAL_API_SECRET), поэтому цены, пробник, платежи, сброс ключа и автопродление
считаются в одном месте. Экраны редактируют одно сообщение (callback c:<экран>[:параметр]).
"""
from __future__ import annotations

import io
import json
import os
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from html import escape
from typing import Any, Callable, Optional

import database as db  # type: ignore
import projects  # type: ignore
import funnel  # type: ignore

MSK = timezone(timedelta(hours=3))
MENU_TEXT = "🏠 Главное меню"
APP_STORE = {
    "happ": {"android": "https://play.google.com/store/apps/details?id=com.happproxy&hl=ru",
             "ios": "https://apps.apple.com/ru/app/happ-proxy-utility-plus/id6746188973",
             "windows": "https://github.com/Happ-proxy/happ-desktop/releases/latest/download/setup-Happ.x64.exe",
             "macos": "https://apps.apple.com/ru/app/happ-proxy-utility-plus/id6746188973"},
    "incy": {"android": "https://play.google.com/store/apps/details?id=llc.itdev.incy",
             "ios": "https://apps.apple.com/ru/app/incy/id6756943388",
             "windows": "https://github.com/INCY-DEV/incy-platforms/releases/latest/download/incy-windows-setup.exe",
             "macos": "https://apps.apple.com/ru/app/incy/id6756943388"},
}
METHOD_TITLE = {"sbp": "СБП", "card": "картой", "sberpay": "SberPay", "tg_stars": "Stars"}
METHOD_BTN = {"sbp": "СБП", "card": "Карта РФ", "sberpay": "SberPay", "tg_stars": "Telegram Stars"}

P = projects.current


def enabled() -> bool:
    try:
        return bool(P().feature("bot_cabinet"))
    except Exception:  # noqa: BLE001
        return False


# ── API ядра от имени человека ──
def _api_base() -> str:
    return (os.getenv("BOT_CORE_URL") or f"http://127.0.0.1:{os.getenv('API_PORT', '8000')}").rstrip("/")


def core_http(method: str, path: str, tg_id: int, body: Optional[dict[str, Any]] = None) -> tuple[int, Any]:
    """запрос к /api/app/… как человек tg_id. Возвращает (код, json)."""
    url = f"{_api_base()}/api/app{path}"
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"X-Project": P().id, "X-Bot-User": str(int(tg_id)), "Content-Type": "application/json",
               "X-Internal-Secret": os.getenv("INTERNAL_API_SECRET", "")}
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=25) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8") or "null")
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", "replace") if e.fp else ""
        try:
            return e.code, json.loads(raw)
        except ValueError:
            return e.code, {"detail": {"message": raw[:200]}}
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        return 0, {"detail": {"message": f"нет связи с сервером: {e}"}}


def core(method: str, path: str, tg_id: int, body: Optional[dict[str, Any]] = None) -> tuple[int, Any]:
    return core_http(method, path, tg_id, body)


def core_internal_http(path: str, body: dict[str, Any]) -> tuple[int, Any]:
    """служебный POST в ядро (не от имени человека)."""
    req = urllib.request.Request(f"{_api_base()}{path}", data=json.dumps(body).encode("utf-8"), method="POST",
                                 headers={"X-Project": P().id, "Content-Type": "application/json",
                                          "X-Internal-Secret": os.getenv("INTERNAL_API_SECRET", "")})
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8") or "null")
    except urllib.error.HTTPError as e:
        return e.code, (e.read().decode("utf-8", "replace") if e.fp else "")[:200]
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        return 0, str(e)


def core_internal(path: str, body: dict[str, Any]) -> tuple[int, Any]:
    return core_internal_http(path, body)


def _err(res: Any, fallback: str = "Не получилось — попробуй ещё раз") -> str:
    d = (res or {}).get("detail") if isinstance(res, dict) else None
    if isinstance(d, dict):
        return str(d.get("message") or fallback)
    if isinstance(d, str):
        return d
    return fallback


def _code(res: Any) -> str:
    d = (res or {}).get("detail") if isinstance(res, dict) else None
    return str((d or {}).get("code") or "") if isinstance(d, dict) else ""


# ── состояние разговора (выбор тарифа, ожидание текста) ──
_state: dict[tuple[str, int], dict[str, Any]] = {}
_state_lock = threading.Lock()


def st(tg: int) -> dict[str, Any]:
    with _state_lock:
        s = _state.setdefault((P().id, int(tg)), {})
        s["at"] = time.time()
        if len(_state) > 20000:
            old = sorted(_state.items(), key=lambda kv: kv[1].get("at", 0))[:5000]
            for k, _v in old:
                _state.pop(k, None)
        return s


# ── форматирование ──
def _dt(v: Any) -> Optional[datetime]:
    if not v:
        return None
    try:
        d = datetime.fromisoformat(str(v).replace("Z", "+00:00"))
    except ValueError:
        return None
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def date_ru(v: Any, year: bool = True) -> str:
    return funnel.date_ru(_dt(v), year)


def rub(x: Any) -> str:
    try:
        return f"{float(x):,.0f}".replace(",", "\u00a0") + "\u00a0₽"
    except (TypeError, ValueError):
        return "—"


def plural(n: int, a: str, b: str, c: str) -> str:
    return funnel.plural(n, a, b, c)


def months_ru(m: int) -> str:
    return f"{m} {plural(m, 'месяц', 'месяца', 'месяцев')}"


def mult_ru(x: Any) -> str:
    return funnel._fmt_mult(float(x or 1))


def btn(text: str, cb: str) -> dict[str, Any]:
    return {"text": text, "callback_data": cb[:64]}


def url_btn(text: str, url: str) -> dict[str, Any]:
    return {"text": text, "url": url}


def copy_btn(text: str, value: str) -> dict[str, Any]:
    return {"text": text, "copy_text": {"text": value[:256]}}


def app_btn(text: str, path: str = "") -> Optional[dict[str, Any]]:
    url = P().miniapp_url
    return {"text": text, "web_app": {"url": f"{url}{path}"}} if url else None


def trial_btn() -> dict[str, Any]:
    """«Попробовать N дней бесплатно»: открывает пробник в мини-приложении; без него — экран в боте."""
    text = f"🎁 Попробовать {funnel.trial_days_ru()} бесплатно"
    return app_btn(text, "/opn/trial") or btn(text, "c:trial")


MAIN = [btn(MENU_TEXT, "c:main")]


def kb(*rows: Any) -> dict[str, Any]:
    return {"inline_keyboard": [[b for b in r if b] for r in rows if r and any(r)]}


# ── отправка ──
class Ctx:
    """откуда пришло действие: сообщение (новое) или кнопка (правим то же сообщение)."""

    def __init__(self, call: Callable[..., Any], chat_id: int, tg: int, message_id: Optional[int] = None,
                 cq_id: Optional[str] = None, editable: bool = True):
        self.call, self.chat_id, self.tg, self.message_id, self.cq_id, self.editable = call, chat_id, tg, message_id, cq_id, editable
        self.answered = False

    def answer(self, text: str = "", alert: bool = False) -> None:
        if self.cq_id and not self.answered:
            self.answered = True
            self.call("answerCallbackQuery", {"callback_query_id": self.cq_id, "text": text[:190], "show_alert": alert})

    def show(self, text: str, markup: Optional[dict[str, Any]] = None) -> None:
        payload: dict[str, Any] = {"chat_id": self.chat_id, "text": text, "parse_mode": "HTML",
                                   "link_preview_options": {"is_disabled": True}}
        if markup:
            payload["reply_markup"] = markup
        if self.message_id and self.editable:
            if self.call("editMessageText", {**payload, "message_id": self.message_id}) is not None:
                self.answer()
                return
        self.answer()
        res = self.call("sendMessage", payload)
        if isinstance(res, dict) and res.get("message_id"):
            self.message_id = int(res["message_id"])
            self.editable = True


# ── данные ──
def load(c: Ctx, *what: str) -> dict[str, Any]:
    out: dict[str, Any] = {}
    paths = {"sub": "/subscription", "dev": "/devices", "auto": "/autopay", "opn": "/opn", "me": "/me", "plans": "/plans",
             "ref": "/referral", "cfg": "/config", "traffic": "/subscription/traffic", "key": "/subscription/applink?app=other",
             "happ": "/subscription/applink?app=happ", "incy": "/subscription/applink?app=incy", "wd": "/withdrawals",
             "reset": "/subscription/reset-request"}
    for w in what:
        if w == "auto" and not P().feature("autopay"):
            continue
        code, res = core("GET", paths[w], c.tg)
        out[w] = res if code == 200 else None
    me = out.get("me")
    if isinstance(me, dict) and "user" in me:
        out["me"] = me["user"]
    return out


def active_sub(d: dict[str, Any]) -> bool:
    s = d.get("sub") or {}
    return s.get("status") in ("active", "trial") and bool(s.get("until"))


# ── экраны ──
def screen_start(c: Ctx, user: dict[str, Any]) -> None:
    """m0: приветствие новичку + бронь номера."""
    try:
        import raffle  # type: ignore
        if raffle.enabled():
            raffle.reserve(int(user["id"]))
    except Exception as exc:  # noqa: BLE001
        print(f"[cabinet] бронь {user.get('id')}: {exc}", flush=True)
    d = load(c, "sub")
    trial_ok = bool((d.get("sub") or {}).get("trial_available", True))
    ctx = {**funnel.base_ctx(user), "trial_ok": trial_ok, "club": False}
    text = funnel.render("m0", ctx)
    # мини-приложение прямо под приветствием: главная с тарифами и отдельно — пробник (подписка на канал и ключ)
    rows = [[app_btn("⚡ Открыть приложение")]]
    if trial_ok:
        rows.append([trial_btn()])
    rows.append([btn("🛒 Купить сразу", "c:renew"), btn("🏆 Условия розыгрыша", "c:raffle")])
    c.show(text, kb(*rows))


def screen_main(c: Ctx) -> None:
    d = load(c, "sub", "dev", "auto", "opn", "me")
    lines = [f"<b>{escape(P().name)} · Личный кабинет</b>", ""]
    sub = d.get("sub") or {}
    if active_sub(d):
        kind = " · пробный период" if sub.get("status") == "trial" else ""
        lines.append(f"🔑 <b>Подписка:</b> активна до {date_ru(sub.get('until'))}{kind}")
        dev = d.get("dev") or {}
        if dev.get("limit"):
            lines.append(f"📲 <b>Устройств:</b> {int(dev.get('used') or 0)} из {int(dev['limit'])}")
    elif sub.get("expired_key") or sub.get("delete_at"):
        lines.append("🔑 <b>Подписка:</b> закончилась — продли, ключ тот же")
    else:
        lines.append("🔑 <b>Подписка:</b> нет")
    auto = d.get("auto")
    if auto and auto.get("available"):
        if auto.get("enabled") and auto.get("method"):
            lines.append(f"🔁 <b>Автопродление:</b> включено · {escape(auto['method'].get('title') or '')}")
        elif auto.get("enabled"):
            lines.append("🔁 <b>Автопродление:</b> включится при следующей оплате")
        else:
            lines.append("🔁 <b>Автопродление:</b> выключено")
    r = (d.get("opn") or {}).get("raffle") or {}
    if r.get("enabled"):
        rng = r.get("ranges") or []
        if rng:
            nums = funnel.fmt_ranges(rng)
            bonus = f" · бонус ×{mult_ru(r.get('mult'))}" if float(r.get("mult") or 1) > 1 else ""
            lines.append(f"🏆 <b>Номера в розыгрыше:</b> {nums}{bonus}")
        elif r.get("reservation"):
            lines.append(f"🏆 <b>Номер в розыгрыше:</b> № {funnel.num(r['reservation']['number'])} — бронь до оплаты")
    me = d.get("me") or {}
    lines.append(f"💰 <b>Реферальный баланс:</b> {rub(me.get('partner_balance') or 0)}")
    rows: list[list[Any]] = []
    a = app_btn(f"⚡ Открыть приложение {P().name}")
    if a:
        rows.append([a])
    if not active_sub(d) and (sub.get("trial_available")):
        rows.append([trial_btn()])
    rows += [[btn("🔄 Продлить подписку" if active_sub(d) or sub.get("expired_key") else "🛒 Оформить подписку", "c:renew"),
              btn("💬 Поддержка", "c:support")],
             [btn("🔑 Управление подпиской", "c:sub"), btn("📲 Подключить устройство", "c:connect")],
             [btn("🎁 Рефералы", "c:ref"), btn("🏆 Розыгрыш", "c:raffle")],
             [btn("🛡 Клуб OEV TIME", "c:club") if (d.get("opn") or {}).get("club", {}).get("enabled") else None,
              btn("👤 Профиль", "c:profile")]]
    c.show("\n".join(lines), kb(*rows))


def screen_trial(c: Ctx) -> None:
    ch = P().channel_url
    text = (f"<b>🎁 {funnel.trial_days_ru()} бесплатно</b>\n\n"
            f"1. Подпишись на новостной канал {escape(P().name)} — там новости сервиса, сбои и розыгрыши.\n"
            "2. Вернись сюда и нажми «Получить ключ».\n\n"
            f"Карта не нужна. Пробник — один раз. Отпишешься от канала, пока идут {funnel.trial_days_ru()}, — ключ отключится.")
    if P().miniapp_url:
        text += f"\n\nПолучая ключ, ты принимаешь <a href=\"{P().miniapp_url}/legal/offer\">оферту</a>."
    c.show(text, kb([url_btn(f"📢 Подписаться на канал {P().name}", ch)] if ch else None,
                    [btn(f"🔑 Получить ключ на {funnel.trial_days_ru()}", "c:trial_key")], [btn("← Назад", "c:start")]))


def screen_trial_key(c: Ctx) -> None:
    core("POST", "/me/terms", c.tg, {})  # получая ключ, человек принимает оферту (ссылка — на экране пробника)
    code, res = core("POST", "/trial", c.tg)
    if code != 200 or not (isinstance(res, dict) and res.get("success", True)):
        if _code(res) == "channel_required" or (isinstance(res, dict) and res.get("code") == "channel_required"):
            c.answer("Сначала подпишись на канал — потом нажми ещё раз", alert=True)
            return
        c.answer(_err(res) if code != 200 else str((res or {}).get("message") or "Пробник уже был"), alert=True)
        return
    d = load(c, "sub", "key", "dev")
    key = (d.get("key") or {}).get("link") or ""
    lim = (d.get("dev") or {}).get("limit") or funnel._pack()
    text = (f"<b>✅ Подписка на канал есть — ключ на {funnel.trial_days_ru()} готов.</b>\n"
            f"Работает до {date_ru((d.get('sub') or {}).get('until'))}, до {lim} {plural(int(lim), 'устройства', 'устройств', 'устройств')}.\n\n"
            f"Нажми на ключ, чтобы скопировать, или добавь одной кнопкой:\n<code>{escape(key)}</code>")
    c.show(text, kb([btn("⚡ Добавить ключ в приложение", "c:add")],
                    [copy_btn("📋 Скопировать ключ", key) if key else None, btn("📖 Как вставить ключ", "c:howto")],
                    [btn("🛒 Купить подписку", "c:renew")], MAIN))
    menu_keyboard(c)


def screen_sub(c: Ctx) -> None:
    d = load(c, "sub", "dev", "traffic", "key")
    if not active_sub(d):
        c.show("<b>🔑 Управление подпиской</b>\n\nАктивной подписки нет. Оформи — ключ придёт сразу.",
               kb([btn("🔄 Продлить подписку", "c:renew")], MAIN))
        return
    sub, dev = d.get("sub") or {}, d.get("dev") or {}
    names = ", ".join(escape(str(x.get("name") or "")) for x in (dev.get("devices") or [])[:3] if x.get("name"))
    tr = d.get("traffic") or {}
    gb = float(tr.get("used_bytes") or 0) / 1024 ** 3
    key = (d.get("key") or {}).get("link") or ""
    title = "Пробный период" if sub.get("status") == "trial" else f"Подписка {escape(P().name)}"
    lines = [f"<b>🔑 Управление подпиской</b>", "", f"<b>{title}</b>", f"• Активна до {date_ru(sub.get('until'))}"]
    if dev.get("limit"):
        lines.append(f"• Устройств: {int(dev.get('used') or 0)} из {int(dev['limit'])}" + (f" ({names})" if names else ""))
    if tr.get("available"):
        lines.append(f"• Трафик: {gb:.1f} ГБ".replace(".", ","))
    lines += ["", f"Ключ подписки — нажми, чтобы скопировать:\n<code>{escape(key)}</code>"]
    c.show("\n".join(lines), kb(
        [btn("⚡ Добавить ключ в приложение", "c:add")],
        [copy_btn("📋 Скопировать ключ", key) if key else None, btn("📱 QR-код подписки", "c:qr")],
        [btn("📲 Управление устройствами", "c:devices"), btn("📖 Как вставить ключ", "c:howto")],
        [btn("🤝 Поделиться с близким", "c:sharesub"), btn("♻️ Сбросить ключ", "c:reset")],
        [btn("🔄 Продлить подписку", "c:renew")], MAIN))


def screen_add(c: Ctx) -> None:
    d = load(c, "happ", "incy")
    h, i = (d.get("happ") or {}).get("open_url"), (d.get("incy") or {}).get("open_url")
    if not h and not i:
        c.show("Активной подписки нет — ключ появится после оплаты или пробника.", kb([btn("🔄 Продлить подписку", "c:renew")], MAIN))
        return
    c.show("<b>Как добавить ключ?</b>\n\n<b>Happ</b> или <b>INCY</b> — одной кнопкой, приложение само подставит ключ.\n"
           "<b>Получить ключ текстом</b> — если кнопка не сработала: скопируешь и вставишь сам.",
           kb([url_btn("⚡ Happ (1 клик)", h) if h else None, url_btn("⚡ INCY (1 клик)", i) if i else None],
              [btn("📋 Получить ключ текстом", "c:keytext")],
              [btn("📥 Нет приложения", "c:connect"), btn("← Подписка", "c:sub")]))


def screen_keytext(c: Ctx) -> None:
    key = (load(c, "key").get("key") or {}).get("link") or ""
    if not key:
        c.show("Активной подписки нет — ключ появится после оплаты или пробника.", kb([btn("🔄 Продлить подписку", "c:renew")], MAIN))
        return
    c.show(f"Твой ключ — нажми на него, он скопируется:\n<code>{escape(key)}</code>\n\n"
           "Открой Happ или INCY → «+» → «Вставить из буфера».",
           kb([copy_btn("📋 Скопировать ключ", key)], [btn("📖 Как вставить ключ", "c:howto"), btn("💬 Поддержка", "c:support")], MAIN))


def screen_howto(c: Ctx) -> None:
    key = (load(c, "key").get("key") or {}).get("link") or ""
    c.show("<b>Как вставить ключ вручную</b>\n\n1. Нажми «Скопировать ключ» — он попадёт в буфер.\n"
           "2. Открой Happ или INCY и нажми «+».\n3. Выбери «Вставить из буфера» — ключ появится в списке.\n"
           "4. Нажми кнопку подключения в приложении.",
           kb([copy_btn("📋 Скопировать ключ", key) if key else None],
              [btn("🎥 Видео на 20 секунд", "c:vid:howto")], [btn("📲 Выбрать устройство", "c:connect")], MAIN))


def screen_qr(c: Ctx, uploader: Callable[..., Any]) -> None:
    key = (load(c, "key").get("key") or {}).get("link") or ""
    if not key:
        c.answer("Активной подписки нет", alert=True)
        return
    c.answer()
    png = qr_png(key)
    caption = ("<b>QR-код подписки</b>\n\nОткрой Happ на телевизоре или втором устройстве → «+» → «Сканировать QR» "
               "и наведи камеру на этот код.")
    markup = kb([btn("← Подписка", "c:sub")])
    if png:
        res = uploader("sendPhoto", "photo", {"chat_id": c.chat_id, "caption": caption, "parse_mode": "HTML",
                                              "reply_markup": markup}, png, "qr.png", "image/png")
        if res:
            return
    a = app_btn("📱 Открыть QR в приложении", "/subscription")
    c.show(caption.replace("на этот код.", "на код в приложении."), kb([a], [btn("← Подписка", "c:sub")]))


def qr_png(text: str) -> Optional[bytes]:
    try:
        import segno  # type: ignore
    except ImportError:
        return None
    buf = io.BytesIO()
    segno.make(text, error="m").save(buf, kind="png", scale=10, border=2)
    return buf.getvalue()


def screen_devices(c: Ctx) -> None:
    dev = load(c, "dev").get("dev")
    if not dev:
        c.show("Устройства появятся после оплаты или пробника.", kb([btn("← Подписка", "c:sub")]))
        return
    items = dev.get("devices") or []
    lim = int(dev.get("limit") or 0)
    lines = [f"<b>Управление устройствами · {len(items)} из {lim}</b>", ""]
    for i in range(max(lim, len(items))):
        if i < len(items):
            it = items[i]
            seen = date_ru(it.get("last_seen"), year=False)
            lines.append(f"{i + 1}. {escape(str(it.get('name') or 'Устройство'))}" + (f" — {seen}" if seen else ""))
        else:
            lines.append(f"{i + 1}. Свободно")
    lines += ["", "Устройство — это приложение с ключом: один телефон с ключом в трёх приложениях занимает три места. "
                  f"Нужно больше {lim} — добавь при продлении."]
    rows = []
    if dev.get("can_delete", True):
        rows += [[btn(f"➖ Отключить: {str(it.get('name') or 'устройство')[:24]}", f"c:devoff:{i}")] for i, it in enumerate(items[:6])]
    rows += [[btn("➕ Добавить место", "c:moredev"), btn("← Подписка", "c:sub")]]
    c.show("\n".join(lines), kb(*rows))


def screen_devoff(c: Ctx, idx: int) -> None:
    dev = load(c, "dev").get("dev") or {}
    items = dev.get("devices") or []
    if not 0 <= idx < len(items) or not items[idx].get("id"):
        c.answer("Устройство уже отключено", alert=False)
        screen_devices(c)
        return
    code, res = core("DELETE", f"/devices/{urllib.parse.quote(str(items[idx]['id']), safe='')}", c.tg)
    if code != 200:
        c.answer(_err(res), alert=True)
        return
    c.show("Устройство отключено, место свободно. Ключ на нём перестанет работать через минуту.",
           kb([btn("← Устройства", "c:devices")]))


def screen_moredev(c: Ctx) -> None:
    d = load(c, "plans")
    price = (d.get("plans") or {}).get("extra_device_price")
    pack = (d.get("plans") or {}).get("min_devices") or funnel._pack()
    p = f" Одно место — {rub(price)} в месяц." if price else ""
    c.show(f"<b>Больше устройств</b>\n\nМинимум — {pack}. Нужно больше, например на семью, — добавь места при продлении: "
           f"«➖» и «➕» рядом с тарифом.{p}", kb([btn("🔄 Продлить с нужным числом мест", "c:renew")], [btn("← Устройства", "c:devices")]))


def screen_sharesub(c: Ctx) -> None:
    key = (load(c, "key").get("key") or {}).get("link") or ""
    if not key:
        c.answer("Активной подписки нет", alert=True)
        return
    share = "https://t.me/share/url?" + urllib.parse.urlencode({"url": key, "text": f"Держи ключ {P().name} — добавь в Happ или INCY"})
    c.show("<b>Поделиться с близким</b>\n\nОтправь ссылку — ключ встанет на его устройство и займёт одно из твоих мест.\n\n"
           f"Чтобы друг оформил свою подписку и получил {funnel.trial_days_ru()} бесплатно — это в «Рефералы».",
           kb([url_btn("📤 Отправить ссылку", share)], [btn("🎁 Рефералы", "c:ref"), btn("← Подписка", "c:sub")]))


def screen_reset(c: Ctx) -> None:
    code, res = core("GET", "/subscription/reset-request", c.tg)
    cur = (res or {}).get("request") if code == 200 and isinstance(res, dict) else None
    if cur and cur.get("status") == "pending":
        c.show("<b>Заявка на сброс ключа уже у поддержки.</b>\n\nКак только её рассмотрят, бот пришлёт ответ.",
               kb([btn("← Подписка", "c:sub")]))
        return
    note = ""
    if cur and cur.get("status") == "rejected" and cur.get("reject_reason"):
        note = f"\n\nПрошлую заявку отклонили: {escape(str(cur['reject_reason']))}"
    c.show("<b>Сбросить ключ?</b>\n\nСтарый перестанет работать на всех устройствах, бот пришлёт новый. Нужно, если ключ попал к чужим.\n\n"
           "Сброс — по заявке: напиши причину, поддержка проверит." + note,
           kb([btn("✍️ Написать причину", "c:reset_req"), btn("✖️ Не надо", "c:sub")]))


def screen_connect(c: Ctx) -> None:
    c.show("<b>📲 Подключение за 30 секунд</b>\n\nВыбери устройство — пришлю кнопку добавления ключа:",
           kb([btn("🤖 Android", "c:os:android"), btn("🍎 iPhone", "c:os:ios")],
              [btn("💻 Windows", "c:os:windows"), btn("🖥 macOS", "c:os:macos")],
              [btn("📺 Телевизор (QR)", "c:qr"), btn("💬 Поддержка", "c:support")], MAIN))


_OS_TEXT = {
    "android": "<b>Android — 2 шага</b>\n\n1. Установи <b>Happ</b> из Google Play.\n2. Нажми «Добавить ключ» — он подставится сам.\n\nНе встал — скопируй ключ и вставь вручную.",
    "ios": "<b>iPhone и iPad — 2 шага</b>\n\n1. Скачай <b>Happ</b> или <b>INCY</b> в App Store. Нет в российском App Store — "
           "видео про смену региона, данные не пропадут.\n2. Нажми «Добавить ключ» — он подставится сам.",
    "windows": "<b>Windows 10 и 11</b>\n\n1. Скачай Happ для Windows.\n2. Нажми «Добавить ключ» или вставь скопированный ключ.",
    "macos": "<b>macOS</b>\n\n1. Установи Happ из Mac App Store.\n2. Нажми «Добавить ключ» или вставь скопированный ключ.",
}


def screen_os(c: Ctx, os_: str) -> None:
    if os_ not in _OS_TEXT:
        screen_connect(c)
        return
    d = load(c, "happ", "key", "cfg")
    links = ((d.get("cfg") or {}).get("app_links") or {})
    store = links.get(f"happ_{'ios' if os_ in ('ios', 'macos') else 'android'}") if os_ in ("ios", "android", "macos") else None
    store = store or APP_STORE["happ"][os_]
    h = (d.get("happ") or {}).get("open_url")
    key = (d.get("key") or {}).get("link") or ""
    store_lbl = {"android": "▶️ Google Play", "ios": "🍎 App Store", "windows": "💾 Скачать Happ", "macos": "🍎 Mac App Store"}[os_]
    rows: list[list[Any]] = [[url_btn("⚡ Добавить ключ в Happ", h)] if h else [btn("🔄 Оформить подписку", "c:renew")],
                             [url_btn(store_lbl, store)]]
    if os_ == "ios":
        rows[1].append(btn("🎥 Видео про App Store", "c:vid:appstore"))
        incy = links.get("incy_ios") or APP_STORE["incy"]["ios"]
        rows.append([url_btn("INCY в App Store", incy), btn("💬 Поддержка", "c:support")])
    elif funnel.media_path(f"video_{os_}"):
        rows[1].append(btn("🎥 Видео", f"c:vid:{os_}"))
    rows.append([copy_btn("📋 Скопировать ключ", key) if key else None, btn("← Устройства", "c:connect")])
    c.show(_OS_TEXT[os_], kb(*rows))


def screen_video(c: Ctx, key: str, uploader: Callable[..., Any]) -> None:
    slot = f"video_{key}"
    if funnel.media_path(slot):
        c.answer("Отправляю видео…")
        funnel.send_media(c.call, uploader_files(uploader), c.chat_id, slot)
        return
    c.answer("Видео скоро добавим — пока текстом", alert=False)
    screen_howto(c)


def uploader_files(uploader: Callable[..., Any]) -> Callable[..., Any]:
    """funnel.send_media загружает путь к файлу; cabinet-загрузчик принимает байты."""
    def up(method: str, field: str, payload: dict[str, Any], path: str) -> Any:
        with open(path, "rb") as fh:
            data = fh.read()
        return uploader(method, field, payload, data, os.path.basename(path), "video/mp4")
    return up


# ── продление и оплата ──
def renew_state(tg: int, plans: dict[str, Any]) -> dict[str, Any]:
    s = st(tg).setdefault("renew", {})
    pack = int(plans.get("min_devices") or plans.get("pack_devices") or 3)
    s.setdefault("months", 6 if any(p["months"] == 6 for p in plans.get("periods") or []) else 1)
    s.setdefault("devices", pack)
    s["devices"] = max(pack, min(int(plans.get("max_devices") or 100), int(s["devices"])))
    s.setdefault("bonus", False)
    s.setdefault("method", "sbp")
    s["pack"] = pack
    return s


def screen_renew(c: Ctx) -> None:
    d = load(c, "plans", "me", "opn", "auto", "cfg", "dev")
    plans = d.get("plans") or {}
    periods = [p for p in plans.get("periods") or [] if float(p.get("price") or 0) > 0]
    if not periods:
        c.show("Тарифы сейчас недоступны — напиши в поддержку.", kb([btn("💬 Поддержка", "c:support")], MAIN))
        return
    s = renew_state(c.tg, plans)
    if "devices_init" not in s and (d.get("dev") or {}).get("limit"):
        s["devices"] = max(s["pack"], int(d["dev"]["limit"]))
        s["devices_init"] = True
    methods = [m["id"] for m in ((d.get("cfg") or {}).get("payMethods") or []) if m.get("enabled") is not False] or ["sbp", "card"]
    if s["method"] not in methods:
        s["method"] = methods[0]
    r = (d.get("opn") or {}).get("raffle") or {}
    lines = [f"<b>🔄 Продлить подписку</b>", f"От {s['pack']} устройств. Нужно больше — добавь места кнопками «➖ ➕».", ""]
    for p in sorted(periods, key=lambda x: x["months"]):
        m = int(p["months"])
        price = _price_for(p, s["devices"])
        per = f" ({rub(price / m)} в месяц)" if m > 1 else ""
        extra = ""
        if r.get("enabled"):
            cn = int((r.get("coupons") or {}).get(str(m)) or 0)
            pm = float((r.get("plan_mult") or {}).get(str(m)) or 1)
            if cn:
                extra = f" · {cn} {plural(cn, 'номер', 'номера', 'номеров')}" + (f", бонус ×{mult_ru(pm)}" if pm > 1 else "")
        mark = "▶️ " if m == s["months"] else "• "
        lines.append(f"{mark}<b>{months_ru(m)}</b> — {rub(price)}{per}{extra}")
    bal = float((d.get("me") or {}).get("partner_balance") or 0)
    lines += ["", f"Устройств: <b>{s['devices']}</b> · способ: <b>{METHOD_BTN.get(s['method'], s['method'])}</b>"]
    if bal > 0:
        lines.append("Реферальные бонусы: " + (f"спишем до {rub(bal)} (1 бонус = 1 ₽)" if s["bonus"] else f"есть {rub(bal)} — можно списать"))
    auto = d.get("auto")
    if auto and auto.get("available"):
        lines.append("Автопродление " + ("включено — способ сохранится при оплате картой, SberPay или СБП." if auto.get("enabled")
                                          else "выключено — сами ничего не спишем."))
    if P().miniapp_url:
        lines.append(f"\nОплачивая, ты принимаешь <a href=\"{P().miniapp_url}/legal/offer\">оферту</a>.")
    rows: list[list[Any]] = []
    sel = next((p for p in periods if p["months"] == s["months"]), periods[0])
    rows.append([btn(f"✅ Оплатить {months_ru(sel['months'])} — {rub(_pay_total(c, s, sel))}", "c:pay")])
    rows.append([btn(("🔘 " if p["months"] == s["months"] else "") + f"{p['months']} мес", f"c:rp:{p['months']}")
                 for p in sorted(periods, key=lambda x: x["months"])])
    rows.append([btn("➖", "c:rd:-1"), btn(f"📲 {s['devices']} {plural(s['devices'], 'устройство', 'устройства', 'устройств')}", "c:noop"),
                 btn("➕", "c:rd:1")])
    row = []
    if bal > 0 and s["method"] != "tg_stars":
        row.append(btn(("✅ " if s["bonus"] else "💰 ") + f"Списать бонусы ({int(bal)})", "c:rb"))
    if len(methods) > 1:
        row.append(btn(f"💳 Способ: {METHOD_BTN.get(s['method'], s['method'])}", "c:rm"))
    rows.append(row)
    if auto and auto.get("available"):
        rows.append([btn("🔁 Автопродление: " + ("вкл" if auto.get("enabled") else "выкл"), "c:auto_t")])
    rows.append([btn("💬 Поддержка", "c:support")])
    rows.append(MAIN)
    c.show("\n".join(lines), kb(*rows))


def _pay_total(c: Ctx, s: dict[str, Any], sel: dict[str, Any]) -> float:
    """сумма на кнопке «Оплатить» — как в счёте: со скидкой и списанием бонусов."""
    if s["method"] != "tg_stars":
        code, q = core("POST", "/payment/quote", c.tg, {
            "plan_devices": s["pack"], "months": sel["months"], "method": s["method"],
            "extra_devices": max(0, s["devices"] - s["pack"]), "purpose": "subscription",
            "use_referral_balance": bool(s["bonus"])})
        if code == 200 and isinstance(q, dict) and q.get("total") is not None:
            return float(q["total"])
    return _price_for(sel, s["devices"])


def _price_for(period: dict[str, Any], devices: int) -> float:
    by = period.get("by_devices") or {}
    v = by.get(str(int(devices)))
    if v is None and by:
        v = by.get(max(by.keys(), key=lambda k: int(k)))
    return float(v if v is not None else period.get("price") or 0)


def renew_action(c: Ctx, arg: str, val: str) -> None:
    plans = load(c, "plans").get("plans") or {}
    s = renew_state(c.tg, plans)
    if arg == "rp":
        s["months"] = int(val)
    elif arg == "rd":
        s["devices"] = s["devices"] + int(val)
        s["devices_init"] = True
    elif arg == "rb":
        s["bonus"] = not s["bonus"]
    elif arg == "rm":
        methods = [m["id"] for m in ((load(c, "cfg").get("cfg") or {}).get("payMethods") or []) if m.get("enabled") is not False] or ["sbp", "card"]
        i = methods.index(s["method"]) if s["method"] in methods else -1
        s["method"] = methods[(i + 1) % len(methods)]
    renew_state(c.tg, plans)
    screen_renew(c)


def screen_pay(c: Ctx) -> None:
    plans = load(c, "plans").get("plans") or {}
    s = renew_state(c.tg, plans)
    core("POST", "/me/terms", c.tg, {})
    body = {"plan_devices": s["pack"], "months": s["months"], "method": s["method"],
            "extra_devices": max(0, s["devices"] - s["pack"]), "purpose": "subscription",
            "use_referral_balance": bool(s["bonus"]) and s["method"] != "tg_stars", "return_to": "/"}
    code, res = core("POST", "/payment/create", c.tg, body)
    if code != 200:
        c.answer(_err(res), alert=True)
        return
    if res.get("paid") or res.get("status") == "paid":
        c.show(f"<b>✅ Оплачено бонусами.</b>\n\nПодписка продлена на {months_ru(s['months'])}.",
               kb([app_btn(f"⚡ Открыть приложение {P().name}")], MAIN))
        return
    link = res.get("pay_url") or res.get("invoice_link")
    amount = f"{int(res.get('amount') or 0)} ⭐" if res.get("provider") == "tg_stars" else rub(res.get("amount"))
    applied = float(res.get("referral_applied") or 0)
    note = f"\nСписано бонусами: {rub(applied)}." if applied else ""
    c.show(f"<b>Счёт готов: {amount}</b> · {months_ru(s['months'])}, {s['devices']} {plural(s['devices'], 'устройство', 'устройства', 'устройств')}."
           f"{note}\n\nНажми «Оплатить» — откроется страница оплаты. После оплаты вернись сюда.",
           kb([url_btn(f"💳 Оплатить {amount}", link)] if link else None,
              [btn("✅ Я оплатил", f"c:paycheck:{res.get('payment_id')}")], [btn("← Тарифы", "c:renew")]))


def screen_paycheck(c: Ctx, pid: str) -> None:
    code, res = core("GET", f"/payment/status?payment_id={urllib.parse.quote(pid)}", c.tg)
    status = (res or {}).get("status") if code == 200 else None
    if status == "paid":
        c.answer("Оплата прошла ✅")
        screen_main(c)
    elif status == "failed":
        c.answer("Оплата не прошла — попробуй ещё раз", alert=True)
        screen_renew(c)
    else:
        c.answer("Оплата ещё не пришла. Если уже оплатил — подожди минуту и нажми снова.", alert=True)


# ── поддержка ──
def screen_support(c: Ctx) -> None:
    c.show("<b>💬 Поддержка</b>\n\nОтвечает человек, обычно за пару минут. Напиши, какое устройство и что видишь на экране.\n\n"
           "Частое решается сразу:",
           kb([btn("🔑 Ключ не вставляется", "c:keytext")], [btn("⚠️ Подключился, но не работает", "c:notwork")],
              [btn("🍎 Нет Happ в App Store", "c:os:ios"), btn("💳 Вопрос по оплате", "c:support_write")],
              [btn("✍️ Написать в поддержку", "c:support_write")], MAIN))


def screen_notwork(c: Ctx) -> None:
    c.show("<b>Подключился, но не работает?</b>\n\n1. Обнови подписку в приложении — потяни список серверов вниз или нажми «Обновить».\n"
           "2. Выбери другой сервер и подключись снова.\n\nОбычно со второго раза всё работает. Не помогло — напиши, разберёмся.",
           kb([btn("🆘 Всё равно не работает", "c:support_write")], MAIN))


def screen_support_write(c: Ctx) -> None:
    st(c.tg)["await"] = "support"
    rows = [[btn("✖️ Отмена", "c:support")]]
    a = app_btn("📎 Отправить скриншот в приложении", "/support")
    if a:
        rows.insert(0, [a])
    c.show("✍️ Напиши одним сообщением: какое устройство и что видишь на экране. Поддержка ответит здесь, в чате.", kb(*rows))


# ── рефералы ──
def screen_ref(c: Ctx) -> None:
    d = load(c, "ref", "opn")
    r = d.get("ref") or {}
    lvl = r.get("level") or {}
    levels = r.get("levels") or []
    num_ = next((i + 1 for i, l in enumerate(levels) if l.get("key") == lvl.get("key")), 1)
    friend = int(((d.get("opn") or {}).get("raffle") or {}).get("friend") or 0)
    link = r.get("link") or ""
    text = (f"<b>🎁 Рефералы</b>\n\nУровень {num_} · <b>{int(round(float(lvl.get('rate') or 0)))}%</b> с оплат приглашённых\n"
            f"Доступно к выводу: <b>{rub(r.get('partner_balance') or 0)}</b>\n"
            f"Пригласил: {int(r.get('referrals_count') or 0)} · оплатили: {int(r.get('active_count') or 0)}\n\n"
            f"Другу — {funnel.trial_days_ru()} бесплатно. Тебе за каждую его оплату — процент на реферальный баланс"
            + (f" и +{friend} {plural(friend, 'номер', 'номера', 'номеров')} в розыгрыше Panamera." if friend else ".")
            + f"\n\nТвоя ссылка:\n<code>{escape(link)}</code>")
    share = "https://t.me/share/url?" + urllib.parse.urlencode({"url": link, "text": f"{P().name} — {funnel.trial_days_ru()} бесплатно по моей ссылке"})
    c.show(text, kb([url_btn("📤 Пригласить друга", share)] if link else None,
                    [app_btn("💸 Вывести деньги", "/referral") or btn("💸 Вывести деньги", "c:support_write"), btn("🧾 Мои заявки", "c:reqs")],
                    [copy_btn("🔗 Скопировать ссылку", link) if link else None, btn("📊 Уровни и награды", "c:levels")], MAIN))


def screen_reflink(c: Ctx) -> None:
    link = (load(c, "ref").get("ref") or {}).get("link") or ""
    c.show(f"Твоя ссылка — нажми, чтобы скопировать:\n<code>{escape(link)}</code>",
           kb([copy_btn("🔗 Скопировать ссылку", link)] if link else None, [btn("← Рефералы", "c:ref")]))


def screen_reqs(c: Ctx) -> None:
    wd = load(c, "wd").get("wd") or {}
    items = wd.get("items") or []
    lines = ["<b>Мои заявки</b>", ""]
    if not items:
        lines.append("Заявок на вывод пока нет.")
    for w in items[:10]:
        stt = {"pending": "на рассмотрении", "approved": "одобрена, ждёт перевода", "completed": "выплачено",
               "rejected": "отклонена"}.get(str(w.get("status")), str(w.get("status") or ""))
        lines.append(f"{date_ru(w.get('created_at'), year=False)} · вывод {rub(w.get('amount'))} — {escape(stt)}")
    c.show("\n".join(lines), kb([btn("← Рефералы", "c:ref")]))


def screen_levels(c: Ctx) -> None:
    r = load(c, "ref").get("ref") or {}
    lines = ["<b>Уровни и награды</b>", "", "Чем больше друзей оплатили, тем выше процент:", ""]
    for l in r.get("levels") or []:
        lines.append(f"• <b>{escape(str(l.get('name') or ''))}</b> — {int(round(float(l.get('rate') or 0)))}% "
                     f"(от {int(l.get('min') or 0)} {plural(int(l.get('min') or 0), 'оплатившего', 'оплативших', 'оплативших')})")
    lines += ["", "Деньги можно вывести на карту или списать при продлении: 1 бонус = 1 ₽."]
    c.show("\n".join(lines), kb([btn("← Рефералы", "c:ref")]))


# ── розыгрыш и клуб ──
def screen_raffle(c: Ctx) -> None:
    o = load(c, "opn").get("opn") or {}
    r = o.get("raffle") or {}
    if not r.get("enabled"):
        c.show("Розыгрыш скоро стартует — следи за новостным каналом.", kb(MAIN))
        return
    rng = r.get("ranges") or []
    lines = ["<b>🏆 Розыгрыш</b>", ""]
    if rng:
        nums = funnel.fmt_ranges(rng)
        lines.append(f"Твои номера: <b>{nums}</b>, всего {int(r.get('count') or 0)}.")
    elif r.get("reservation"):
        lines.append(f"За тобой закреплён номер <b>№ {funnel.num(r['reservation']['number'])}</b> — "
                     f"бронь до {date_ru(r['reservation']['expires_at'], year=False)}, номер твой после оплаты.")
    else:
        lines.append("Номеров пока нет — они приходят с каждой оплатой.")
    lines.append("")
    for p in r.get("prizes") or []:
        when = f"<b>{date_ru(p['date'], year=False)}</b> — " if p.get("date") else ""
        tail = f" — {escape(str(p.get('when') or '').lower())}" if not p.get("date") and p.get("when") else ""
        lines.append(f"• {when}{escape(str(p.get('title') or ''))}{tail}.")
    friend = int(r.get("friend") or 0)
    lines += ["", f"Номера дают только за оплату: тариф + {friend} за каждого оплатившего друга, умноженные на бонус "
                  "за месяцы подряд. За пробник номеров нет."]
    c.show("\n".join(lines), kb([btn("🎯 Как получить больше номеров", "c:more")],
                                [btn("📜 Реестр номеров", "c:reg"), app_btn("⚡ Открыть в приложении", "/prizes")], MAIN))


def screen_more(c: Ctx) -> None:
    r = (load(c, "opn").get("opn") or {}).get("raffle") or {}
    cp, pm = r.get("coupons") or {}, r.get("plan_mult") or {}
    lv = r.get("levels") or [1, 1.5, 2]
    friend = int(r.get("friend") or 2)
    long_ = ", ".join(f"за {m} мес — {cp.get(str(m))}" for m in (6, 12) if cp.get(str(m)))
    bonus = "".join(f", за {m} мес бонус ×{mult_ru(pm[str(m)])} сразу" for m in (12,) if str(m) in pm)
    c.show(f"<b>Три способа</b>\n\n1. <b>Позови друга</b>: за каждую его оплату — +{friend} номера и процент на реферальный баланс.\n"
           f"2. <b>Длинный тариф</b>: {long_}{bonus}.\n"
           f"3. <b>Продлевай без пауз</b>: со второго месяца подряд номера считаются ×{mult_ru(lv[1] if len(lv) > 1 else 1.5)}, "
           f"с третьего — ×{mult_ru(lv[-1])}.",
           kb([btn("🎁 Рефералы", "c:ref")], [btn("← Розыгрыш", "c:raffle")]))


def screen_reg(c: Ctx) -> None:
    c.show("Полный список номеров и его хеш SHA-256 публикуем в новостном канале за час до каждого эфира. "
           "После публикации дописать в него ничего нельзя.\n\nСвой номер найдёшь поиском по файлу.",
           kb([btn("← Розыгрыш", "c:raffle")]))


def screen_club(c: Ctx) -> None:
    o = load(c, "opn").get("opn") or {}
    club = o.get("club") or {}
    title = escape(str(club.get("title") or "Закрытый клуб OEV TIME"))
    if not club.get("enabled"):
        c.show(f"<b>🛡 {title}</b>\n\nКлуб скоро откроется.", kb(MAIN))
        return
    about = escape(str(club.get("line") or "Подготовка к боям, вес, раздевалка, голосовые и имя соперника раньше всех."))
    if not club.get("can_join"):
        c.show(f"<b>🛡 {title}</b>\n\n{about}\n\nКлуб — для подписчиков: оформи подписку, и вход откроется сразу.",
               kb([btn("🔄 Продлить подписку", "c:renew")], MAIN))
        return
    code, res = core("POST", "/club/invite", c.tg)
    if code != 200 or not (res or {}).get("link"):
        c.answer(_err(res), alert=True)
        return
    c.show(f"<b>🛡 {title}</b>\n\n{about}\n\nТвоя подписка активна — вход открыт. Ссылка одноразовая, действует час. "
           f"Доступ — пока действует подписка {escape(P().name)}.", kb([url_btn("🦁 Войти в OEV TIME", res["link"])], MAIN))


# ── профиль и автопродление ──
def screen_profile(c: Ctx) -> None:
    d = load(c, "me", "sub", "auto", "opn")
    me, sub, auto = d.get("me") or {}, d.get("sub") or {}, d.get("auto") or {}
    r = (d.get("opn") or {}).get("raffle") or {}
    lines = ["<b>👤 Профиль</b>", "", f"ID: <code>{int(me.get('id') or 0)}</code>"]
    if active_sub(d):
        lines.append(f"Подписка: {'пробный период' if sub.get('status') == 'trial' else 'активна'}, до {date_ru(sub.get('until'))}")
    else:
        lines.append("Подписка: нет")
    if auto.get("available"):
        if auto.get("enabled") and auto.get("method"):
            lines.append(f"Автопродление: <b>включено</b> · {escape(auto['method'].get('title') or '')}")
        elif auto.get("enabled"):
            lines.append("Автопродление: <b>включено</b> — способ сохранится при следующей оплате")
        else:
            lines.append("Автопродление: <b>выключено</b> — включаешь только ты")
    if r.get("enabled"):
        lines.append(f"Бонус за месяцы подряд: ×{mult_ru(r.get('mult'))}")
    lines.append(f"Реферальный баланс: {rub(me.get('partner_balance') or 0)}")
    rows: list[list[Any]] = []
    if auto.get("available"):
        rows.append([btn("⏸ Выключить автопродление", "c:auto_off") if auto.get("enabled") else btn("🔁 Включить автопродление", "c:auto_on")])
    rows += [[btn("❔ Что будет, если не продлить", "c:ifnot")], [btn("💬 Поддержка", "c:support"), btn("🎁 Рефералы", "c:ref")], MAIN]
    c.show("\n".join(lines), kb(*rows))


def screen_auto(c: Ctx, on: bool, back: str = "c:profile") -> None:
    code, res = core("POST", "/autopay", c.tg, {"enabled": on})
    if code != 200:
        c.answer(_err(res), alert=True)
        return
    if not on:
        sub = load(c, "sub").get("sub") or {}
        until = date_ru(sub.get("until")) if sub.get("until") else ""
        c.show("Автопродление выключено" + (f". Подписка работает до {until}, потом просто закончится." if until else ".")
               + " Сохранённый способ оплаты удалён.", kb([btn("← Профиль", "c:profile")]))
        return
    if res.get("method"):
        when = date_ru(res.get("next_charge_at")) if res.get("next_charge_at") else "за сутки до конца подписки"
        amount = rub(res["amount"]) if res.get("amount") else "стоимость тарифа"
        text = (f"<b>Автопродление включено.</b>\n\nСпишем {amount} {when} ({escape(res['method'].get('title') or '')}) "
                "и напомним за 3 дня. Выключить — здесь же, одной кнопкой.")
        rows = [[btn("⏸ Выключить автопродление", "c:auto_off")], [btn("← Профиль", "c:profile")]]
    else:
        text = ("<b>Автопродление включено.</b>\n\nСпособ оплаты сохранится при следующей оплате картой, SberPay или СБП — "
                "дальше подписка будет продлеваться сама, за сутки до конца. Напомним за 3 дня. Выключить — одной кнопкой.")
        rows = [[btn("🔄 Продлить сейчас", "c:renew")], [btn("⏸ Выключить автопродление", "c:auto_off")], [btn("← Профиль", "c:profile")]]
    c.show(text, kb(*rows))


def screen_ifnot(c: Ctx) -> None:
    d = load(c, "sub", "opn", "auto")
    sub = d.get("sub") or {}
    o = d.get("opn") or {}
    r, club = o.get("raffle") or {}, o.get("club") or {}
    lines = ["<b>Если не продлить</b>", ""]
    until = date_ru(sub.get("until")) if sub.get("until") else ""
    lines.append(f"Доступ работает до конца оплаченного срока{(' — до ' + until) if until else ''}. Потом:")
    if r.get("enabled"):
        lines.append("• бонус за месяцы подряд сбросится до ×1;")
    if club.get("enabled"):
        lines.append(f"• клуб {escape(str(club.get('title') or 'OEV TIME').replace('Закрытый клуб ', ''))} закроется;")
    lines.append("• ключ хранится ещё 7 дней — продлишь, и всё заработает.")
    auto = d.get("auto") or {}
    tail = ("Автопродление включено — спишем за сутки до конца." if auto.get("enabled") and auto.get("method")
            else "За 3 дня до конца бот напомнит. Сам ничего не спишет.")
    lines += ["", tail]
    c.show("\n".join(lines), kb([btn("🔄 Продлить сейчас", "c:renew")], [btn("← Профиль", "c:profile")]))


# ── главное меню-кнопка внизу ──
def menu_keyboard(c: Ctx) -> None:
    """«🏠 Главное меню» под полем ввода — один раз, как только есть подписка (пробник/оплата)."""
    try:
        funnel.ensure_schema()
        uid_row = db.fetchone("SELECT id FROM users WHERE telegram_id = ? AND project_id = ?", (c.tg, P().id))
        if not uid_row or funnel._sent(int(uid_row["id"]), "menu_kb"):
            return
        if c.call("sendMessage", {"chat_id": c.chat_id, "text": "Кабинет всегда под кнопкой «🏠 Главное меню» внизу.",
                                  "reply_markup": {"keyboard": [[{"text": MENU_TEXT}]], "resize_keyboard": True,
                                                   "is_persistent": True}}) is not None:
            funnel._mark(int(uid_row["id"]), "menu_kb")
    except Exception as exc:  # noqa: BLE001
        print(f"[cabinet] menu kb: {exc}", flush=True)


# ── входы из bot.py ──
def on_start(call: Callable[..., Any], chat_id: int, user: dict[str, Any]) -> None:
    c = Ctx(call, chat_id, int(user["telegram_id"]))
    d = load(c, "sub")
    sub = d.get("sub") or {}
    paid_before = db.fetchone("SELECT 1 AS x FROM payments WHERE user_id = ? AND status = 'paid'", (int(user["id"]),))
    if active_sub(d) or sub.get("expired_key") or paid_before:
        screen_main(c)
        if active_sub(d):
            menu_keyboard(c)
    else:
        screen_start(c, user)


def on_callback(call: Callable[..., Any], uploader: Callable[..., Any], cq: dict[str, Any]) -> bool:
    data = str(cq.get("data") or "")
    if not data.startswith("c:"):
        return False
    msg = cq.get("message") or {}
    chat_id = int((msg.get("chat") or {}).get("id") or (cq.get("from") or {}).get("id"))
    tg = int((cq.get("from") or {}).get("id") or chat_id)
    editable = bool(msg.get("text"))  # кружок/фото не редактируются текстом — шлём новое сообщение
    c = Ctx(call, chat_id, tg, msg.get("message_id"), cq.get("id"), editable)
    parts = data[2:].split(":")
    name, arg = parts[0], (parts[1] if len(parts) > 1 else "")
    user = db.fetchone("SELECT * FROM users WHERE telegram_id = ? AND project_id = ?", (tg, P().id))
    if not user:
        c.answer("Нажми /start", alert=True)
        return True
    st(tg).pop("await", None) if name not in ("support_write", "reset_req") else None
    try:
        if name == "start":
            screen_start(c, user)
        elif name == "main":
            screen_main(c)
        elif name == "trial":
            screen_trial(c)
        elif name == "trial_key":
            screen_trial_key(c)
        elif name == "sub":
            screen_sub(c)
        elif name == "add":
            screen_add(c)
        elif name == "keytext":
            screen_keytext(c)
        elif name == "howto":
            screen_howto(c)
        elif name == "qr":
            screen_qr(c, uploader)
        elif name == "devices":
            screen_devices(c)
        elif name == "devoff":
            screen_devoff(c, int(arg or -1))
        elif name == "moredev":
            screen_moredev(c)
        elif name == "sharesub":
            screen_sharesub(c)
        elif name == "reset":
            screen_reset(c)
        elif name == "reset_req":
            st(tg)["await"] = "reset"
            c.show("✍️ Напиши одним сообщением, почему нужно сбросить ключ (например: «ключ попал к чужим»).",
                   kb([btn("✖️ Отмена", "c:sub")]))
        elif name == "connect":
            screen_connect(c)
        elif name == "os":
            screen_os(c, arg)
        elif name == "vid":
            screen_video(c, arg, uploader)
        elif name in ("renew", "buy"):
            screen_renew(c)
        elif name in ("rp", "rd", "rb", "rm"):
            renew_action(c, name, arg)
        elif name == "pay":
            screen_pay(c)
        elif name == "paycheck":
            screen_paycheck(c, arg)
        elif name == "support":
            screen_support(c)
        elif name == "notwork":
            screen_notwork(c)
        elif name == "support_write":
            screen_support_write(c)
        elif name == "ref":
            screen_ref(c)
        elif name == "reflink":
            screen_reflink(c)
        elif name == "reqs":
            screen_reqs(c)
        elif name == "levels":
            screen_levels(c)
        elif name == "raffle":
            screen_raffle(c)
        elif name == "more":
            screen_more(c)
        elif name == "reg":
            screen_reg(c)
        elif name == "club":
            screen_club(c)
        elif name == "profile":
            screen_profile(c)
        elif name == "auto_on":
            screen_auto(c, True)
        elif name == "auto_off":
            screen_auto(c, False)
        elif name == "auto_t":
            auto = load(c, "auto").get("auto") or {}
            core("POST", "/autopay", c.tg, {"enabled": not auto.get("enabled")})
            screen_renew(c)
        elif name == "ifnot":
            screen_ifnot(c)
        else:
            c.answer()
    except Exception as exc:  # noqa: BLE001
        print(f"[cabinet] {data}: {type(exc).__name__}: {exc}", flush=True)
        c.answer("Что-то пошло не так — попробуй ещё раз", alert=True)
    finally:
        c.answer()
    return True


def on_message(call: Callable[..., Any], message: dict[str, Any]) -> bool:
    """текст (не команда): «Главное меню», причина сброса ключа, сообщение в поддержку."""
    chat_id = int(message["chat"]["id"])
    tg = int((message.get("from") or {}).get("id") or chat_id)
    text = (message.get("text") or message.get("caption") or "").strip()
    user = db.fetchone("SELECT * FROM users WHERE telegram_id = ? AND project_id = ?", (tg, P().id))
    if not user:
        return False
    c = Ctx(call, chat_id, tg)
    if text in (MENU_TEXT, "/menu"):
        st(tg).pop("await", None)
        screen_main(c)
        return True
    wait = st(tg).get("await")
    if wait == "reset" and text:
        st(tg).pop("await", None)
        code, res = core("POST", "/subscription/reset-request", tg, {"reason": text[:500]})
        if code == 200:
            c.show("✅ Заявка на сброс ключа отправлена. Поддержка рассмотрит её и пришлёт ответ сюда.", kb([btn("← Подписка", "c:sub")]))
        else:
            c.show(f"⚠️ {escape(_err(res))}", kb([btn("← Подписка", "c:sub")]))
        return True
    if wait == "support" and (text or message.get("photo")):
        if not text:
            c.show("Скриншот лучше отправить в приложении — там поддержка увидит его в чате. Или опиши словами здесь.",
                   kb([app_btn("📎 Отправить в приложении", "/support")], [btn("✖️ Отмена", "c:support")]))
            return True
        st(tg).pop("await", None)
        code, res = core("POST", "/support/messages", tg, {"text": text[:3500]})
        if code == 200:
            c.show("✅ Сообщение у поддержки. Ответ придёт сюда, обычно за пару минут.", kb(MAIN))
        else:
            c.show(f"⚠️ {escape(_err(res))}", kb([btn("💬 Поддержка", "c:support")]))
        return True
    return False
