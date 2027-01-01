import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { activateTrial, fetchMembership, openTgLink, type PaymentMethod } from "../utils/api";
import { useSmartBack } from "../utils/navigation";
import { useTgBack } from "../components/noir";
import { useAppError } from "../components/ErrorModal";
import { Btn, C, Card, H1, IMG, KV, Muted, Seg, SheetPage, Stepper, Switch, fmtMult, money, nb, plural } from "../components/opn";
import { couponsFor, couponsWithBonus, fullPrice, packDevices, payMethods, estimateTotal, providerMin, refreshOpn, startPayment, useOpnData, useOrderQuote } from "../components/opnData";
import PayWait from "../components/PayWait";
import PeriodPicker from "../components/PeriodPicker";
import AutopayRow from "../components/AutopayRow";
import type { PendingPayment } from "../components/PaymentSheet";

// OEV: шторки П2 «Пробник за канал», П3 «Оплата», П5 «Как считаются купоны»

const METHOD_LABEL: Record<string, string> = { sbp: "СБП", card: "Карта РФ", sberpay: "SberPay", tg_stars: "Telegram Stars" };

function Step({ n, title, sub, last }: { n: number; title: string; sub: string; last?: boolean }) {
  return (
    <div style={{ display: "flex", gap: 12, alignItems: "center", padding: "12px 0", borderBottom: last ? "none" : `1px solid ${C.line}` }}>
      <span style={{ width: 28, height: 28, flex: "none", borderRadius: "50%", background: C.card3, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, fontWeight: 600 }}>{n}</span>
      <span>
        <span style={{ display: "block", fontSize: 15, fontWeight: 600 }}>{title}</span>
        <span style={{ display: "block", fontSize: 12, color: C.dim }}>{sub}</span>
      </span>
    </div>
  );
}

const linkBtn: React.CSSProperties = { appearance: "none", border: 0, background: "transparent", cursor: "pointer", color: C.muted, fontSize: 14, fontWeight: 500, fontFamily: C.font, padding: "10px 0", width: "100%" };

/** П2: 3 дня бесплатно за подписку на канал */
export function TrialSheet() {
  const navigate = useNavigate();
  const goBack = useSmartBack("/");
  useTgBack(goBack);
  const { showError } = useAppError();
  const { opn, tariffs, cfg } = useOpnData();
  const days = Number(cfg?.trialDays || 3);
  const pack = packDevices(tariffs);
  const needChannel = opn.trial_channel && !!opn.channel_url;
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState(false);

  const get = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (needChannel) {
        const m = await fetchMembership(true);
        if (!m.subscribed) {
          showError("Пока не видим подписку на канал. Подпишись и вернись сюда — ключ придёт сразу.");
          return;
        }
      }
      const r = await activateTrial();
      if (!r.success) {
        showError(r.code === "channel_required" ? "Сначала подпишись на канал OEV" : r.message || "Не получилось включить пробный период");
        return;
      }
      refreshOpn();
      navigate("/setup", { replace: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SheetPage image={IMG.logo} onClose={goBack} imageHeight={340}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
        <H1>{days} {plural(days, "день", "дня", "дней")} бесплатно</H1>
        <H1>0{nb}₽</H1>
      </div>
      <Muted style={{ marginTop: 8, fontSize: 14 }}>
        {needChannel ? `Подпишись на новостной канал OEV — и ключ на ${days} ${plural(days, "день", "дня", "дней")} придёт сразу. Карта не нужна.` : `Ключ на ${days} ${plural(days, "день", "дня", "дней")} — сразу и без карты.`}
      </Muted>
      <div style={{ marginTop: 14, padding: "2px 14px", borderRadius: 18, background: C.card2 }}>
        {needChannel ? <Step n={1} title="Подпишись на канал OEV" sub="Новости сервиса, акции и розыгрыши" /> : null}
        <Step n={needChannel ? 2 : 1} title={`Получи ключ на ${days} ${plural(days, "день", "дня", "дней")}`} sub={`${pack} ${plural(pack, "устройство", "устройства", "устройств")}, все серверы`} last />
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 16 }}>
        {needChannel && !opened ? (
          <Btn onClick={() => { openTgLink(opn.channel_url); setOpened(true); }}>Подписаться на канал</Btn>
        ) : (
          <Btn disabled={busy} onClick={() => void get()}>{busy ? "Проверяем…" : needChannel ? "Я подписался — получить ключ" : "Получить ключ"}</Btn>
        )}
        {needChannel && opened ? <Btn kind="ghost" h={40} onClick={() => openTgLink(opn.channel_url)}>Открыть канал ещё раз</Btn> : null}
      </div>
      {needChannel ? (
        <Muted style={{ textAlign: "center", fontSize: 12, color: C.faint, marginTop: 12 }}>
          {opened ? "" : "Откроется канал, потом вернёшься сюда. "}Пробный период — один раз. Если отписаться от канала, пока идут {days} {plural(days, "день", "дня", "дней")}, ключ отключится.
        </Muted>
      ) : null}
      <button type="button" style={linkBtn} onClick={() => navigate("/opn/pay?months=6", { replace: true })}>Купить сразу, без пробника ›</button>
    </SheetPage>
  );
}

/** П3: оплата выбранного тарифа */
export function PaySheet() {
  const navigate = useNavigate();
  const goBack = useSmartBack("/");
  useTgBack(goBack);
  const { showError } = useAppError();
  const [params] = useSearchParams();
  const { opn, tariffs, cfg, me, autopay } = useOpnData();
  // срок — с экрана, откуда пришли (?months=), здесь его можно поменять
  const [monthsPick, setMonths] = useState(Number(params.get("months") || 6));
  const periods = useMemo(() => [...(tariffs?.periods || [])].filter((p) => Number(p.price) > 0).sort((a, b) => a.months - b.months), [tariffs]);
  const period = periods.find((p) => p.months === monthsPick) || periods.find((p) => p.months === 6) || periods[0];
  const months = period?.months || monthsPick;
  const pack = packDevices(tariffs);
  // число устройств — с главной (?devices=), здесь его можно поправить
  const maxDev = Math.max(pack, Number(tariffs?.max_devices || 100));
  const [devPick, setDevPick] = useState(Number(params.get("devices")) || 0);
  const dev = Math.min(maxDev, Math.max(pack, Math.round(devPick) || pack));
  const methods = useMemo(() => payMethods(cfg), [cfg]);
  const main: PaymentMethod = (methods.find((m) => m.id === "sbp") || methods[0])?.id || "sbp";
  const [method, setMethod] = useState<PaymentMethod>(main);
  useEffect(() => setMethod(main), [main]);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<PendingPayment | null>(null);
  const trialOk = me?.trial_available !== false && cfg?.trialEnabled !== false;
  const c = couponsWithBonus(opn, months);

  const stars = method === "tg_stars";
  const bal = Math.floor(Number(me?.partner_balance || 0));
  const [useBal, setUseBal] = useState(false);
  const { quote, fresh, refresh } = useOrderQuote({ ready: !!tariffs, pack, months, method, devices: dev, useBalance: useBal && !stars });
  const live = fresh ? quote : null;
  const total = live ? Number(live.total ?? live.charge ?? live.price)
    : period ? estimateTotal(fullPrice(tariffs, period, dev, stars), Number(quote?.discount_percent || 0), useBal && !stars ? bal : 0) : 0;
  const applied = Number(live?.referral_applied || 0);
  const pay = async (m: PaymentMethod) => {
    if (busy) return;
    const tot = m === method ? total : 0;
    if (m !== "tg_stars" && tot && tot < providerMin(cfg, m)) { showError(`Минимум для этого способа — ${providerMin(cfg, m)} ₽`); return; }
    setBusy(true);
    try {
      setPending(await startPayment({ months, devices: dev, pack, method: m, useBalance: useBal, returnTo: "/setup", expected: live ? total : undefined }));
    } catch (e) {
      showError(e instanceof Error ? e.message : "Ошибка оплаты"); refresh();
    } finally {
      setBusy(false);
    }
  };
  const priceLabel = stars ? `${Math.round(total)} ⭐` : money(total);

  return (
    <>
      <SheetPage image={IMG.card} onClose={goBack} imageHeight={300}>
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
          <H1 style={{ fontSize: 26 }}>Оплата OEV</H1>
          <H1 style={{ fontSize: 26 }}>{priceLabel}</H1>
        </div>
        <PeriodPicker tariffs={tariffs} periods={periods} months={months} devices={quote?.devices_locked ? Number(quote.devices_total || dev) : dev}
          percent={Number(quote?.discount_percent || 0)} stars={stars} onChange={setMonths} />
        <div style={{ marginTop: 10, padding: "0 14px", borderRadius: 18, background: C.card2 }}>
          {quote?.devices_locked ? null : <KV k={<>Устройства<span style={{ display: "block", fontSize: 12, color: C.faint }}>{pack} в тарифе</span></>} v={<Stepper value={dev} min={pack} max={maxDev} onChange={setDevPick} size={32} />} />}
          {quote?.discount_percent ? <KV k="Скидка" v={`−${quote.discount_percent}%`} vColor={C.green} /> : null}
          {opn.raffle.enabled && c.base ? (
            <KV k="Купоны на розыгрыш" v={<>+{c.count}{c.mult > 1 ? <span style={{ color: C.redText }}> · бонус {fmtMult(c.mult)}</span> : null}</>} />
          ) : null}
          {bal > 0 && !stars ? (
            <KV k={<>Списать бонусы<span style={{ display: "block", fontSize: 12, color: C.faint }}>{useBal && applied > 0 ? `−${money(applied)}` : `есть ${money(bal)}, 1 бонус = 1${nb}₽`}</span></>}
              v={<Switch on={useBal} onChange={setUseBal} />} />
          ) : null}
          <KV k="Способ оплаты" v={METHOD_LABEL[method] || method} last={!autopay} />
          {autopay ? <AutopayRow method={method} last /> : null}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 16 }}>
          <Btn disabled={busy || (!total && !applied) || (useBal && !fresh)} onClick={() => void pay(method)}>{busy ? "Создаём платёж…" : live && applied > 0 && total <= 0 ? "Оплатить бонусами" : `Оплатить ${priceLabel} · ${METHOD_LABEL[method] || ""}`}</Btn>
          {methods.length > 1 ? (
            <Btn kind="dark" h={50} onClick={() => setMore((v) => !v)} style={{ background: C.card2 }}>{more ? "Скрыть способы" : "Другой способ: карта, Stars ›"}</Btn>
          ) : null}
          {more ? (
            <Seg items={methods.map((m) => ({ id: m.id, label: METHOD_LABEL[m.id] || m.title }))} value={method} onChange={(v) => setMethod(v)} h={44} />
          ) : null}
        </div>
        {trialOk ? <button type="button" style={linkBtn} onClick={() => navigate("/opn/trial", { replace: true })}>Сначала попробовать {Number(cfg?.trialDays || 3)} дня бесплатно ›</button> : null}
        <Muted style={{ textAlign: "center", fontSize: 12, color: C.faint, marginTop: 4 }}>
          {autopay?.enabled && method !== "tg_stars"
            ? "Способ оплаты сохранится — подписка будет продлеваться сама, за сутки до конца. Выключить — в Профиле."
            : autopay ? "Без автопродления подписка просто закончится в срок. Включить или выключить — в Профиле."
              : "Деньги сами не списываются: подписка просто закончится в срок. Продлить — в любой момент на главной."}
        </Muted>
      </SheetPage>
      {pending ? <PayWait payment={pending} coupons={opn.raffle.enabled ? c.count : 0} onClose={() => setPending(null)} onDone={() => navigate("/setup", { replace: true })} /> : null}
    </>
  );
}

/** П5: калькулятор купонов */
export function CalcSheet() {
  const navigate = useNavigate();
  const goBack = useSmartBack("/");
  useTgBack(goBack);
  const { opn, tariffs, active } = useOpnData();
  const r = opn.raffle;
  const monthsList = useMemo(() => {
    const fromTariffs = (tariffs?.periods || []).map((p) => p.months);
    const list = (fromTariffs.length ? fromTariffs : Object.keys(r.coupons).map(Number)).filter((m) => couponsFor(opn, m) > 0);
    const base = [1, 3, 6, 12].filter((m) => list.includes(m));
    return (base.length >= 2 ? base : list).sort((a, b) => a - b);
  }, [tariffs, r.coupons, opn]);
  const [months, setMonths] = useState(6);
  const [friends, setFriends] = useState(2);
  const levels = r.levels.length ? r.levels : [1, 1.5, 2];
  const [lvl, setLvl] = useState(Math.min(1, levels.length - 1));
  const m = monthsList.includes(months) ? months : monthsList[Math.floor(monthsList.length / 2)] || 1;
  const base = couponsFor(opn, m);
  const fr = friends * r.friend;
  const mult = Math.max(levels[lvl] || 1, Number(r.plan_mult[String(m)] || 1));
  const total = Math.ceil((base + fr) * mult - 1e-9);
  const fmt = (x: number) => String(x).replace(".", ",");
  const lvlName = (i: number) => (i === levels.length - 1 && i > 0 ? `${i + 1}-й+` : `${i + 1}-й`);

  return (
    <SheetPage image={IMG.panamera} onClose={goBack} imageHeight={300}>
      <H1 style={{ fontSize: 26 }}>Как считаются купоны</H1>
      <Muted style={{ marginTop: 6 }}>
        <b style={{ color: C.text }}>(Тариф + {r.friend} за друга) × Бонус за продление.</b> Номера копятся до розыгрыша, пока подписка активна. Реестр с хешем SHA-256 — за час до эфира.
      </Muted>
      <div style={{ fontSize: 13, color: C.dim, margin: "14px 0 6px" }}>Тариф</div>
      <Seg items={monthsList.map((x) => ({ id: x, label: `${x} мес (${couponsFor(opn, x)})` }))} value={m} onChange={setMonths} />
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: C.dim, margin: "14px 0 6px" }}>
        <span>Друзья</span><span>+{r.friend} за оплатившего</span>
      </div>
      <Seg items={[0, 2, 5].map((x) => ({ id: x, label: `${x} ${plural(x, "друг", "друга", "друзей")}${x ? ` (+${x * r.friend})` : ""}` }))} value={friends} onChange={setFriends} />
      <div style={{ fontSize: 13, color: C.dim, margin: "14px 0 6px" }}>Месяц подряд</div>
      <Seg items={levels.map((x, i) => ({ id: i, label: `${lvlName(i)} (${fmtMult(x)})` }))} value={lvl} onChange={setLvl} />
      <Card style={{ marginTop: 14, background: C.bg, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "16px 18px" }}>
        <span>
          <span style={{ display: "block", fontSize: 17, color: C.muted }}>({base}{fr ? ` + ${fr}` : ""}) × {fmt(mult)}</span>
          <span style={{ display: "block", fontSize: 12, color: C.dim }}>номера в реестре розыгрыша</span>
        </span>
        <span style={{ fontSize: 52, fontWeight: 600, letterSpacing: "-0.05em", lineHeight: 1 }}>{total}<span style={{ fontSize: 15, color: C.red, marginLeft: 2 }}>шт</span></span>
      </Card>
      {mult > (levels[lvl] || 1) ? <Muted style={{ fontSize: 12, marginTop: 8 }}>Тариф {m} мес сразу даёт бонус {fmtMult(mult)} — даже в первый месяц.</Muted> : null}
      <div style={{ marginTop: 14 }}>
        <Btn onClick={() => navigate(active ? `/subscription/extend?months=${m}` : `/opn/pay?months=${m}`, { replace: true })}>Забрать свои купоны</Btn>
      </div>
    </SheetPage>
  );
}
