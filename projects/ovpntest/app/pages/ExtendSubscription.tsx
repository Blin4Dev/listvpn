import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { fetchQuote, type PaymentMethod, type PaymentQuote } from "../utils/api";
import { useSmartBack } from "../utils/navigation";
import { useTgBack } from "../components/noir";
import { useAppError } from "../components/ErrorModal";
import { Btn, C, H1, IMG, Muted, Seg, SheetPage, Switch, dateRu, fmtMult, money, nb } from "../components/opn";
import { couponsWithBonus, packDevices, payMethods, providerMin, startPayment, useOpnData } from "../components/opnData";
import PayWait from "../components/PayWait";
import AutopayRow from "../components/AutopayRow";
import type { PendingPayment } from "../components/PaymentSheet";

// OPN: П10 «Продление подписки» — период, устройства (от минимума), списание бонусов 1 = 1 ₽

const METHOD_LABEL: Record<string, string> = { sbp: "СБП", card: "карте", sberpay: "SberPay", tg_stars: "Stars" };
const METHOD_SEG: Record<string, string> = { sbp: "СБП", card: "Карта РФ", sberpay: "SberPay", tg_stars: "Stars" };

function StepBtn({ children, onClick, disabled }: { children: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className="opn-press" disabled={disabled} onClick={onClick}
      style={{ appearance: "none", border: 0, cursor: disabled ? "default" : "pointer", width: 34, height: 34, borderRadius: "50%", background: C.card3, color: disabled ? C.faint : C.text, fontSize: 20, lineHeight: 1, fontFamily: C.font }}>
      {children}
    </button>
  );
}

export default function ExtendSubscription() {
  const navigate = useNavigate();
  const goBack = useSmartBack("/subscription");
  useTgBack(goBack);
  const { showError } = useAppError();
  const [params] = useSearchParams();
  const { opn, tariffs, me, sub, cfg, devices: devInfo } = useOpnData();
  const pack = packDevices(tariffs);
  const periods = useMemo(() => [...(tariffs?.periods || [])].filter((p) => Number(p.price) > 0).sort((a, b) => a.months - b.months), [tariffs]);
  const [months, setMonths] = useState(Number(params.get("months") || 6));
  const period = periods.find((p) => p.months === months) || periods.find((p) => p.months === 6) || periods[0];
  const m = period?.months || months;
  const current = Number(sub?.key?.devices_limit || devInfo?.limit || pack);
  const [devices, setDevices] = useState<number | null>(null);
  const dev = Math.max(pack, devices ?? current);
  const maxDev = Number(tariffs?.max_devices || 100);
  const methods = useMemo(() => payMethods(cfg), [cfg]);
  const [method, setMethod] = useState<PaymentMethod>("sbp");
  useEffect(() => { if (methods.length && !methods.some((x) => x.id === method)) setMethod(methods[0].id); }, [methods]); // eslint-disable-line react-hooks/exhaustive-deps
  const [useBal, setUseBal] = useState(false);
  const [quote, setQuote] = useState<PaymentQuote | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<PendingPayment | null>(null);
  const bal = Number(me?.partner_balance || 0);
  const stars = method === "tg_stars";

  useEffect(() => {
    if (!period) return;
    let alive = true;
    void fetchQuote({ plan_devices: pack, months: m, method, extra_devices: Math.max(0, dev - pack), purpose: "subscription", use_referral_balance: useBal && !stars })
      .then((q) => { if (alive) setQuote(q); });
    return () => { alive = false; };
  }, [pack, m, method, dev, useBal, stars, period]);

  const locked = !!quote?.devices_locked;
  const base = quote?.full_price ?? quote?.price ?? period?.price ?? 0;
  const total = quote ? Number(quote.total ?? quote.charge) : Number(period?.price || 0);
  const applied = Number(quote?.referral_applied || 0);
  const c = couponsWithBonus(opn, m);
  const from = sub?.until && new Date(sub.until).getTime() > Date.now() ? new Date(sub.until).getTime() : Date.now();
  const newUntil = new Date(from + (period?.days || m * 30) * 86_400_000).toISOString();
  const label = stars ? `${Math.round(total)} ⭐` : money(total);

  const pay = async () => {
    if (busy || !period) return;
    if (!stars && total > 0 && total < providerMin(cfg, method)) { showError(`Минимальная сумма этим способом — ${providerMin(cfg, method)} ₽`); return; }
    setBusy(true);
    try {
      setPending(await startPayment({ months: m, devices: dev, pack, method, useBalance: useBal, returnTo: "/" }));
    } catch (e) {
      showError(e instanceof Error ? e.message : "Ошибка оплаты");
    } finally {
      setBusy(false);
    }
  };

  const rowS: React.CSSProperties = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "12px 0", borderBottom: `1px solid ${C.line}` };

  return (
    <>
      <SheetPage image={IMG.card} onClose={goBack} imageHeight={240}>
        <H1 style={{ fontSize: 26 }}>Продление подписки</H1>
        <Muted style={{ marginTop: 4 }}>Реферальные бонусы можно списать: 1 бонус = 1{nb}₽.</Muted>

        <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.max(1, periods.length)}, minmax(0, 1fr))`, gap: 8, marginTop: 14 }}>
          {periods.map((p) => {
            const on = p.months === m;
            return (
              <button key={p.months} type="button" className="opn-press" onClick={() => setMonths(p.months)}
                style={{ appearance: "none", border: 0, cursor: "pointer", textAlign: "left", padding: "12px", borderRadius: 18, fontFamily: C.font, color: C.text,
                  background: on ? C.card2 : "rgba(255,255,255,0.04)", boxShadow: on ? `inset 0 0 0 2px ${C.text}` : "none" }}>
                <div style={{ fontSize: 17, fontWeight: 600 }}>{p.months}{nb}мес</div>
                <div style={{ fontSize: 13, color: C.dim, marginTop: 8 }}>{money(p.price)}</div>
              </button>
            );
          })}
        </div>

        <div style={{ marginTop: 10, padding: "0 14px", borderRadius: 18, background: C.card2 }}>
          <div style={rowS}>
            <span style={{ fontSize: 14, color: C.muted }}>Тариф {m}{nb}мес</span>
            <span style={{ fontSize: 15, fontWeight: 600 }}>{money(base)}</span>
          </div>
          {locked ? null : (
            <div style={rowS}>
              <span>
                <span style={{ display: "block", fontSize: 14, color: C.muted }}>Устройства</span>
                <span style={{ display: "block", fontSize: 12, color: C.faint }}>в тарифе, минимум {pack}</span>
              </span>
              <span style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <StepBtn disabled={dev <= pack} onClick={() => setDevices(Math.max(pack, dev - 1))}>−</StepBtn>
                <span style={{ fontSize: 17, fontWeight: 600, minWidth: 20, textAlign: "center" }}>{dev}</span>
                <StepBtn disabled={dev >= maxDev} onClick={() => setDevices(Math.min(maxDev, dev + 1))}>+</StepBtn>
              </span>
            </div>
          )}
          {bal > 0 && !stars ? (
            <div style={rowS}>
              <span style={{ fontSize: 14, color: C.muted }}>Списать бонусы · есть {Math.round(bal)}</span>
              <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ fontSize: 14, fontWeight: 600, color: C.green }}>{applied ? `−${money(applied)}` : `0${nb}₽`}</span>
                <Switch on={useBal} onChange={setUseBal} />
              </span>
            </div>
          ) : null}
          <AutopayRow method={method} />
          <div style={{ ...rowS, borderBottom: "none" }}>
            <span style={{ fontSize: 15, fontWeight: 600 }}>К оплате{stars ? "" : ` по ${METHOD_LABEL[method] || ""}`}</span>
            <span style={{ fontSize: 26, fontWeight: 600, letterSpacing: "-0.02em" }}>{label}</span>
          </div>
        </div>
        {methods.length > 1 ? (
          <div style={{ marginTop: 10 }}>
            <Seg items={methods.map((x) => ({ id: x.id, label: METHOD_SEG[x.id] || x.title }))} value={method} onChange={setMethod} h={36} />
          </div>
        ) : null}
        {bal > 0 && !useBal && !stars ? <Muted style={{ fontSize: 12, marginTop: 8 }}>Бонусы не списываем — можно включить выше.</Muted> : null}
        <div style={{ marginTop: 14 }}>
          <Btn disabled={busy || !period || !quote} onClick={() => void pay()}>
            {busy ? "Создаём платёж…" : total <= 0 && applied > 0 ? "Оплатить бонусами" : `Оплатить ${label}${stars ? "" : ` по ${METHOD_LABEL[method] || ""}`}`}
          </Btn>
        </div>
        <Muted style={{ textAlign: "center", fontSize: 12, color: C.faint, marginTop: 10 }}>
          Доступ до {dateRu(newUntil)}{opn.raffle.enabled && c.base ? ` · +${c.count} купонов${c.mult > 1 ? ` · бонус ${fmtMult(c.mult)}` : ""}` : ""}
        </Muted>
      </SheetPage>
      {pending ? <PayWait payment={pending} coupons={opn.raffle.enabled ? c.count : 0} onClose={() => setPending(null)} onDone={() => navigate("/", { replace: true })} /> : null}
    </>
  );
}
