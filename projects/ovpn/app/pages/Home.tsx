import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { appFetch, openTgLink } from "../utils/api";
import { markHomeIntroPlayed, signalHomeIntroReady } from "../utils/homeIntro";
import { useTgBack } from "../components/noir";
import {
  Badge, Beam, Btn, C, Card, Col, Cols, Icon, IMG, Live, Mark, Logo, Muted, Screen, Stepper, TabBar, Toast, dateRu, fmtMult, money, nb, plural, prizeImage, rise,
} from "../components/opn";
import { couponsWithBonus, packDevices, priceFor, useOpnData, type OpnInfo } from "../components/opnData";

// OEV: главная — П1 (нет подписки: тарифы и купоны) и П6 (подписка активна: карта, шансы, клуб)

export default function Home() {
  const d = useOpnData();
  useTgBack();
  useEffect(() => {
    markHomeIntroPlayed();
    signalHomeIntroReady();
  }, []);
  if (!d.subLoaded) return <Screen tabs><div style={{ height: "60vh" }} /><TabBar /></Screen>;
  return d.active ? <HomeActive /> : <HomeBuy />;
}

function Header({ right }: { right?: React.ReactNode }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", minHeight: 36 }}>
      <Logo />
      {right}
    </div>
  );
}

/** П1: продающий экран — всё на одном экране без прокрутки: тарифы, устройства, покупка, затем пробник */
function HomeBuy() {
  const navigate = useNavigate();
  const { opn, tariffs, me, cfg } = useOpnData();
  const pack = packDevices(tariffs);
  const maxDev = Math.max(pack, Number(tariffs?.max_devices || 100));
  const periods = useMemo(() => {
    const all = [...(tariffs?.periods || [])].filter((p) => Number(p.price) > 0).sort((a, b) => b.months - a.months);
    const main = all.filter((p) => [12, 6, 3, 1].includes(p.months));
    return main.length >= 3 ? main : all.slice(0, 4);
  }, [tariffs]);
  const [months, setMonths] = useState<number | null>(null);
  const [devices, setDevices] = useState<number | null>(null);
  const dev = Math.min(maxDev, Math.max(pack, devices ?? pack));
  const sel = periods.find((p) => p.months === months) || periods.find((p) => p.months === 6) || periods[0];
  const total = sel ? priceFor(tariffs, sel, dev) : 0;
  // сколько в месяц стоит следующее устройство
  const nextDev = sel ? Math.round((priceFor(tariffs, sel, dev + 1) - total) / sel.months) : 0;
  const trialOk = me?.trial_available !== false && cfg?.trialEnabled !== false;
  const trialDays = Number(cfg?.trialDays || 3);
  const prize = opn.raffle.enabled ? opn.raffle.prizes[0] : undefined;
  const servers = opn.servers;

  return (
    <Screen fit backdrop={<><Beam style={{ right: -210, top: 10 }} /><Beam style={{ left: -250, bottom: "22%", opacity: 0.55 }} /></>}>
      <Header right={(
        <div style={{ display: "flex", gap: 6 }}>
          {opn.raffle.enabled ? <button type="button" className="opn-press" onClick={() => navigate("/opn/calc")} style={pill}>Как считаются купоны?</button> : null}
          <button type="button" className="opn-press" aria-label="Поддержка" title="Поддержка" onClick={() => navigate("/support")} style={{ ...pill, width: 34, padding: 0, justifyContent: "center" }}>
            <Icon name="chat" size={17} />
          </button>
        </div>
      )} />

      <Cols center>
      <Col>
      <div className="opn-fit-img" aria-hidden="true">
        <Mark glow style={{ position: "absolute", top: "7%", left: 0, width: "100%", height: "86%" }} />
      </div>
      {servers > 0 ? (
        <div className="opn-rise opn-fit-l3" style={{ ...rise(60), display: "flex", alignItems: "center", justifyContent: "center", gap: 7, fontSize: 13, fontWeight: 500, color: C.green }}>
          <Live /> {servers} {plural(servers, "сервер", "сервера", "серверов")} онлайн
        </div>
      ) : null}
      <div className="opn-rise opn-fit-title" style={{ ...rise(100), textAlign: "center", fontWeight: 700, letterSpacing: "-0.035em", lineHeight: 1.08 }}>
        Быстрый интернет.<br /><span style={{ color: C.dim }}>Без тормозов.</span>
      </div>
      <Muted className="opn-fit-sub" style={{ textAlign: "center", fontSize: 15, color: C.muted }}>
        YouTube, Instagram и любые сайты.<br />Работает даже на мобильной сети.
      </Muted>
      </Col>
      <Col>

      {periods.length ? (
        <div className="opn-rise" role="group" aria-label="Срок подписки" style={{ ...rise(160), display: "grid", gridTemplateColumns: `repeat(${periods.length}, minmax(0, 1fr))`, gap: periods.length > 3 ? 6 : 8 }}>
          {periods.map((p) => {
            const on = sel?.months === p.months;
            const c = couponsWithBonus(opn, p.months, 1);
            const price = priceFor(tariffs, p, dev);
            return (
              <button key={p.months} type="button" className="opn-press opn-plan" aria-pressed={on} onClick={() => setMonths(p.months)}
                style={{ appearance: "none", border: 0, cursor: "pointer", textAlign: "left", padding: periods.length > 3 ? "12px clamp(7px, 2.6vw, 12px) 10px" : "12px 12px 10px", minWidth: 0, borderRadius: 20, fontFamily: C.font, color: C.text, lineHeight: 1.35,
                  background: on ? "#160507" : C.card, boxShadow: `inset 0 0 0 ${on ? 1.5 : 1}px ${on ? C.red : C.line}` }}>
                <div style={{ fontSize: periods.length > 3 ? "clamp(20px, 6.4vw, 26px)" : "clamp(22px, 7vw, 28px)", fontWeight: 600, letterSpacing: "-0.03em", lineHeight: 1 }}>{p.months}<span style={{ fontSize: 13, color: C.muted, fontWeight: 500 }}>{nb}мес</span></div>
                <div className="opn-plan-price" style={{ fontSize: "clamp(12.5px, 3.85vw, 15px)", fontWeight: 600, marginTop: 10, whiteSpace: "nowrap" }}>{money(price)}</div>
                <div style={{ fontSize: "clamp(10px, 3vw, 12px)", letterSpacing: "-0.01em", color: C.dim, whiteSpace: "nowrap" }}>{money(price / p.months)}/мес</div>
                {opn.raffle.enabled && c.base > 0 ? (
                  <div className="opn-fit-l3" style={{ fontSize: "clamp(9.5px, 2.95vw, 12px)", letterSpacing: "-0.01em", whiteSpace: "nowrap", fontWeight: 600, marginTop: 2, color: p.months === 12 ? C.redText : C.text }}>
                    {c.base} {plural(c.base, "купон", "купона", "купонов")}
                  </div>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : <div style={{ height: 110, borderRadius: 20, background: C.card }} />}

      <div className="opn-rise" style={{ ...rise(190), display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "8px 10px 8px 14px", borderRadius: 20, background: C.card, boxShadow: `inset 0 0 0 1px ${C.line}` }}>
        <span style={{ minWidth: 0, lineHeight: 1.3 }}>
          <span style={{ display: "block", fontSize: 15, fontWeight: 600 }}>Устройства</span>
          <span style={{ display: "block", fontSize: 12, color: C.dim }}>
            {dev > pack ? `${pack} в тарифе + ${dev - pack} доп.` : nextDev > 0 ? `ещё одно +${money(nextDev)}/мес` : `${pack} в тарифе`}
          </span>
        </span>
        <Stepper value={dev} min={pack} max={maxDev} onChange={setDevices} />
      </div>

      {prize ? (
        <Card onClick={() => navigate("/prizes")} className="opn-rise opn-fit-l2" style={{ ...rise(220), position: "relative", overflow: "hidden", padding: "10px 14px", minHeight: 56, lineHeight: 1.3 }}>
          <img src={prizeImage(prize.image)} alt="" style={{ position: "absolute", right: -20, top: 0, height: "100%", width: "62%", objectFit: "cover", opacity: 0.9,
            WebkitMaskImage: "linear-gradient(90deg, transparent 0%, #000 45%)", maskImage: "linear-gradient(90deg, transparent 0%, #000 45%)" }} />
          <div style={{ position: "relative", maxWidth: "70%" }}>
            <div style={{ fontSize: 15, fontWeight: 600 }}>Розыгрыш {prize.title.replace(/\s+GTS$/, "")}</div>
            {prize.when ? <div style={{ fontSize: 12, color: C.muted }}>{prize.when}</div> : null}
          </div>
        </Card>
      ) : null}

      <div className="opn-cta">
        {sel ? (
          <Btn onClick={() => navigate(`/opn/pay?months=${sel.months}&devices=${dev}`)}>
            {d_label(me?.subscription_until)} подписку · {money(total)}
          </Btn>
        ) : null}
        {trialOk ? <Btn kind="dark" h={50} onClick={() => navigate("/opn/trial")}>Получить {trialDays} {plural(trialDays, "день", "дня", "дней")} бесплатно</Btn> : null}
      </div>
      {trialOk && opn.trial_channel ? <Muted className="opn-fit-l1" style={{ textAlign: "center", fontSize: 12, color: C.faint }}>Пробник — за подписку на канал OEV, без карты.</Muted> : null}
      </Col>
      </Cols>
    </Screen>
  );
}
const pill: React.CSSProperties = { appearance: "none", border: 0, cursor: "pointer", display: "flex", alignItems: "center", height: 34, padding: "0 12px", borderRadius: 999, background: "transparent", boxShadow: `inset 0 0 0 1px ${C.line}`, color: C.text, fontSize: 13, fontWeight: 500, fontFamily: C.font, whiteSpace: "nowrap" };
const d_label = (until?: string | null) => (until ? "Продлить" : "Купить");

/** П6: подписка активна */
function HomeActive() {
  const navigate = useNavigate();
  const { opn, sub, devices, isTrial } = useOpnData();
  const [toast, setToast] = useState("");
  const [joining, setJoining] = useState(false);
  const limit = Number(devices?.limit || sub?.key?.devices_limit || 0);
  const used = Number(devices?.used || 0);
  const r = opn.raffle;
  const prize = r.prizes[0];
  const second = r.prizes[1];
  const say = (t: string) => { setToast(t); window.setTimeout(() => setToast(""), 2600); };

  const joinClub = async () => {
    if (!opn.club.can_join) { navigate("/subscription/extend"); return; }
    if (joining) return;
    setJoining(true);
    try {
      const res = await appFetch<{ link: string }>("/club/invite", { method: "POST" });
      if (res?.link) openTgLink(res.link);
    } catch (e) {
      say(e instanceof Error ? e.message : "Не получилось");
    } finally {
      setJoining(false);
    }
  };

  return (
    <>
    <Screen tabs fit>
      <Header />
      <Cols>
      <Col>
      <Card className="opn-rise opn-fit-card" style={{ padding: 0, overflow: "hidden", position: "relative", display: "flex", background: "#050406" }}>
        <img src={IMG.card} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
        <div aria-hidden="true" style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(0,0,0,0.15) 0%, rgba(0,0,0,0) 35%, rgba(0,0,0,0.85) 100%)" }} />
        <div style={{ position: "relative", padding: 14, flex: 1, minWidth: 0, boxSizing: "border-box", display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 7, height: 28, padding: "0 11px", borderRadius: 999, background: C.bg, boxShadow: `inset 0 0 0 1px ${C.line}`, fontSize: 13, fontWeight: 600, color: C.green }}>
              <Live /> {isTrial ? "Пробный период" : "Подписка активна"}
            </span>
            {limit ? (
              <span style={{ display: "inline-flex", alignItems: "center", height: 28, padding: "0 11px", borderRadius: 999, background: C.bg, boxShadow: `inset 0 0 0 1px ${C.line}`, fontSize: 13, fontWeight: 600 }}>
                {used} из {limit} {plural(limit, "устройства", "устройств", "устройств")}
              </span>
            ) : null}
          </div>
          <div style={{ marginTop: "auto" }}>
            <div className="opn-fit-title" style={{ fontWeight: 700, letterSpacing: "-0.035em", lineHeight: 1.1 }}>до {dateRu(sub?.until)}</div>
            <div style={{ fontSize: 13, color: C.muted, marginTop: 4 }}>
              {opn.servers ? `${opn.servers} ${plural(opn.servers, "сервер", "сервера", "серверов")} · ` : ""}работает на мобильной сети
            </div>
          </div>
        </div>
      </Card>

      </Col>
      <Col>
      <Btn onClick={() => navigate("/subscription")}>Моя подписка и установка →</Btn>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        {sub?.key?.no_renew ? null : <Btn kind="dark" h={50} icon="renew" onClick={() => navigate("/subscription/extend")}>Продлить</Btn>}
        <Btn kind="dark" h={50} icon="chat" onClick={() => navigate("/support")} style={sub?.key?.no_renew ? { gridColumn: "1 / -1" } : undefined}>Поддержка</Btn>
      </div>

      {r.enabled ? <ChancesCard opn={opn} onClick={() => navigate("/prizes")} prizeTitle={prize?.title} prizeLine={[prize ? `${shortTitle(prize.title)} — ${(prize.when || "").replace(/^При/, "при")}` : "", second ? `${shortTitle(second.title)} — ${second.date ? dateRu(second.date, false) : second.when || ""}` : ""].filter(Boolean).join(" · ")} /> : null}

      {opn.club.enabled ? (
        <Card onClick={() => void joinClub()} className="opn-fit-l3" style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 14px" }}>
          <span style={{ width: 28, height: 40, flex: "none", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Icon name="lock" size={22} />
          </span>
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: "block", fontSize: 15, fontWeight: 600 }}>{opn.club.title}</span>
            {opn.club.line ? <span style={{ display: "block", fontSize: 12, color: C.dim }}>{opn.club.line}</span> : null}
          </span>
          <span style={{ fontSize: 15, fontWeight: 600, whiteSpace: "nowrap" }}>{opn.club.can_join ? (joining ? "…" : "Войти ›") : "Для подписчиков"}</span>
        </Card>
      ) : null}
      </Col>
      </Cols>
    </Screen>
    <Toast text={toast} />
    <TabBar />
    </>
  );
}

export const shortTitle = (t: string) => t.replace(/^Porsche\s+/i, "").replace(/\s+GTS$/i, "").replace(/\s+17\s+Pro\s+Max$/i, "");

export function ChancesCard({ opn, onClick, prizeTitle, prizeLine }: { opn: OpnInfo; onClick?: () => void; prizeTitle?: string; prizeLine?: string }) {
  const r = opn.raffle;
  const last = r.last;
  return (
    <Card onClick={onClick} className="opn-chances" style={{ padding: 16 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <div style={{ fontSize: 15, fontWeight: 600 }}>Твои шансы{prizeTitle ? ` на ${shortTitle(prizeTitle)}` : ""}</div>
        {r.mult > 1 ? <Badge>Бонус {fmtMult(r.mult)}</Badge> : null}
      </div>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginTop: 6 }}>
        <span className="opn-chances-n" style={{ fontSize: 64, fontWeight: 600, letterSpacing: "-0.05em", lineHeight: 1 }}>{r.count}</span>
        <span style={{ fontSize: 17, color: C.muted, fontWeight: 500 }}>{plural(r.count, "номер", "номера", "номеров")}</span>
      </div>
      {last ? (
        <div className="opn-fit-l2" style={{ fontSize: 13, color: C.muted, marginTop: 8 }}>
          {last.base} (тариф{last.months ? ` ${last.months}${nb}мес` : ""}){last.mult > 1 ? ` × ${String(last.mult).replace(".", ",")} (бонус)` : ""} = {last.count} {plural(last.count, "номер", "номера", "номеров")}
        </div>
      ) : r.count === 0 ? <div style={{ fontSize: 13, color: C.muted, marginTop: 8 }}>Номера приходят с каждой оплатой и за оплаты друзей</div> : null}
      {prizeLine ? <div className="opn-fit-l1" style={{ fontSize: 12, color: C.faint, marginTop: 8 }}>{prizeLine}</div> : null}
    </Card>
  );
}
