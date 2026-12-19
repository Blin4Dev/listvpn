import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { appFetch, openTgLink } from "../utils/api";
import { markHomeIntroPlayed, signalHomeIntroReady } from "../utils/homeIntro";
import { useTgBack } from "../components/noir";
import {
  Badge, Btn, C, Card, Col, Cols, Icon, IMG, Live, Logo, Muted, Screen, TabBar, Toast, dateRu, fmtMult, money, nb, plural, prizeImage, rise,
} from "../components/opn";
import { couponsWithBonus, packDevices, useOpnData, type OpnInfo } from "../components/opnData";

// OPN: главная — П1 (нет подписки: тарифы и купоны) и П6 (подписка активна: карта, шансы, клуб)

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

/** П1: продающий экран — тарифы с купонами, розыгрыш, пробник */
function HomeBuy() {
  const navigate = useNavigate();
  const { opn, tariffs, me, cfg } = useOpnData();
  const pack = packDevices(tariffs);
  const periods = useMemo(() => {
    const all = [...(tariffs?.periods || [])].filter((p) => Number(p.price) > 0).sort((a, b) => b.months - a.months);
    const main = all.filter((p) => [12, 6, 1].includes(p.months));
    return main.length === 3 ? main : all.slice(0, 4);
  }, [tariffs]);
  const [months, setMonths] = useState<number | null>(null);
  const sel = periods.find((p) => p.months === months) || periods.find((p) => p.months === 6) || periods[0];
  const trialOk = me?.trial_available !== false && cfg?.trialEnabled !== false;
  const trialDays = Number(cfg?.trialDays || 3);
  const prize = opn.raffle.enabled ? opn.raffle.prizes[0] : undefined;
  const second = opn.raffle.enabled ? opn.raffle.prizes[1] : undefined;
  const bonus = sel ? couponsWithBonus(opn, sel.months, 1) : null;
  const servers = opn.servers;

  return (
    <Screen>
      <Header right={opn.raffle.enabled ? (
        <button type="button" className="opn-press" onClick={() => navigate("/opn/calc")}
          style={{ appearance: "none", border: 0, cursor: "pointer", height: 32, padding: "0 12px", borderRadius: 999, background: C.card, color: C.text, fontSize: 13, fontWeight: 500, fontFamily: C.font }}>
          Как считаются купоны?
        </button>
      ) : null} />

      <Cols center>
      <Col>
      <div className="opn-rise" style={{ display: "flex", justifyContent: "center", marginTop: 6 }}>
        <div className="opn-hero-logo" style={{ overflow: "hidden", boxShadow: "0 30px 80px rgba(255,69,58,0.12)" }}>
          <img src={IMG.logo} alt="" className="opn-float" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        </div>
      </div>
      {servers > 0 ? (
        <div className="opn-rise" style={{ ...rise(60), display: "flex", alignItems: "center", justifyContent: "center", gap: 7, fontSize: 13, fontWeight: 500, color: C.green }}>
          <Live /> {servers} {plural(servers, "сервер", "сервера", "серверов")} онлайн
        </div>
      ) : null}
      <div className="opn-rise opn-hero-title" style={{ ...rise(100), textAlign: "center", fontSize: "clamp(28px, 8.6vw, 40px)", fontWeight: 700, letterSpacing: "-0.035em", lineHeight: 1.08 }}>
        Быстрый интернет.<br /><span style={{ color: C.dim }}>Без тормозов.</span>
      </div>
      <Muted className="opn-hero-sub" style={{ textAlign: "center", fontSize: 15, color: C.muted }}>
        YouTube, Instagram и сайты на {pack} {plural(pack, "устройство", "устройства", "устройств")}.<br />Работает даже на мобильной сети.
      </Muted>
      </Col>
      <Col>

      {periods.length ? (
        <div className="opn-rise" style={{ ...rise(160), display: "grid", gridTemplateColumns: `repeat(${periods.length}, minmax(0, 1fr))`, gap: 8, marginTop: 6 }}>
          {periods.map((p) => {
            const on = sel?.months === p.months;
            const c = couponsWithBonus(opn, p.months, 1);
            const best = p.months === 12;
            return (
              <button key={p.months} type="button" className="opn-press" onClick={() => setMonths(p.months)}
                style={{ appearance: "none", border: 0, cursor: "pointer", textAlign: "left", padding: "12px 12px 10px", borderRadius: 20, fontFamily: C.font, color: C.text,
                  background: on ? C.card2 : C.card, boxShadow: on ? `inset 0 0 0 2px ${C.text}` : "none" }}>
                <div style={{ fontSize: "clamp(22px, 7vw, 28px)", fontWeight: 600, letterSpacing: "-0.03em", lineHeight: 1 }}>{p.months}<span style={{ fontSize: 13, color: C.muted, fontWeight: 500 }}>{nb}мес</span></div>
                <div style={{ fontSize: 15, fontWeight: 600, marginTop: 12 }}>{money(p.price)}</div>
                <div style={{ fontSize: 12, color: C.dim }}>{money(p.price / p.months)}/мес</div>
                {opn.raffle.enabled && c.base > 0 ? (
                  <div style={{ fontSize: 12, fontWeight: 600, marginTop: 2, color: best ? C.redText : C.text }}>
                    {c.base} {plural(c.base, "купон", "купона", "купонов")}
                  </div>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : <div style={{ height: 120, borderRadius: 20, background: C.card }} />}
      {opn.raffle.enabled && bonus && bonus.mult > 1 ? (
        <Muted style={{ textAlign: "center", fontSize: 12, color: C.dim }}>Популярный · бонус {fmtMult(bonus.mult)} сразу</Muted>
      ) : null}

      {prize ? (
        <Card onClick={() => navigate("/prizes")} className="opn-rise" style={{ ...rise(220), position: "relative", overflow: "hidden", padding: "14px 16px", minHeight: 72 }}>
          <img src={prizeImage(prize.image)} alt="" style={{ position: "absolute", right: -20, top: 0, height: "100%", width: "62%", objectFit: "cover", opacity: 0.9,
            WebkitMaskImage: "linear-gradient(90deg, transparent 0%, #000 45%)", maskImage: "linear-gradient(90deg, transparent 0%, #000 45%)" }} />
          <div style={{ position: "relative", maxWidth: "70%" }}>
            <div style={{ fontSize: 15, fontWeight: 600 }}>Розыгрыш {prize.title.replace(/\s+GTS$/, "")}</div>
            {prize.when ? <div style={{ fontSize: 12, color: C.muted }}>{prize.when}</div> : null}
            {second ? <div style={{ fontSize: 12, color: C.muted }}>{second.title}{second.date ? ` · ${dateRu(second.date, false)}` : ""}</div> : null}
          </div>
        </Card>
      ) : null}

      <div className="opn-cta">
        {trialOk ? <Btn kind="gray" onClick={() => navigate("/opn/trial")}>Попробовать {trialDays} {plural(trialDays, "день", "дня", "дней")} бесплатно</Btn> : null}
        {sel ? (
          <Btn kind={trialOk ? "outline" : "white"} onClick={() => navigate(`/opn/pay?months=${sel.months}`)}>
            {trialOk ? "Купить сразу" : d_label(me?.subscription_until)} · {money(sel.price)} за {sel.months}{nb}мес
          </Btn>
        ) : null}
      </div>
      {trialOk && opn.trial_channel ? <Muted style={{ textAlign: "center", fontSize: 12, color: C.faint }}>Пробник — за подписку на канал OPN, без карты.</Muted> : null}
      <button type="button" onClick={() => navigate("/support")} style={{ appearance: "none", border: 0, background: "transparent", color: C.dim, fontSize: 13, fontFamily: C.font, cursor: "pointer", padding: 8 }}>
        Поддержка
      </button>
      </Col>
      </Cols>
    </Screen>
  );
}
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
    <Screen tabs>
      <Header />
      <Cols>
      <Col>
      <Card className="opn-rise opn-hero-card" style={{ padding: 0, overflow: "hidden", position: "relative", minHeight: 300, background: "#0c0c0d" }}>
        <img src={IMG.card} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
        <div aria-hidden="true" style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(0,0,0,0.15) 0%, rgba(0,0,0,0) 35%, rgba(0,0,0,0.85) 100%)" }} />
        <div style={{ position: "relative", padding: 16, minHeight: 300, boxSizing: "border-box", display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 7, height: 28, padding: "0 11px", borderRadius: 999, background: "rgba(0,0,0,0.55)", WebkitBackdropFilter: "blur(10px)", backdropFilter: "blur(10px)", fontSize: 13, fontWeight: 600, color: C.green }}>
              <Live /> {isTrial ? "Пробный период" : "Подписка активна"}
            </span>
            {limit ? (
              <span style={{ display: "inline-flex", alignItems: "center", height: 28, padding: "0 11px", borderRadius: 999, background: "rgba(0,0,0,0.55)", WebkitBackdropFilter: "blur(10px)", backdropFilter: "blur(10px)", fontSize: 13, fontWeight: 600 }}>
                {used} из {limit} {plural(limit, "устройства", "устройств", "устройств")}
              </span>
            ) : null}
          </div>
          <div style={{ marginTop: "auto" }}>
            <div style={{ fontSize: 32, fontWeight: 700, letterSpacing: "-0.035em", lineHeight: 1.1 }}>до {dateRu(sub?.until)}</div>
            <div style={{ fontSize: 13, color: C.muted, marginTop: 4 }}>
              {opn.servers ? `${opn.servers} ${plural(opn.servers, "сервер", "сервера", "серверов")} · ` : ""}работает на мобильной сети
            </div>
          </div>
        </div>
      </Card>

      </Col>
      <Col>
      <Btn onClick={() => navigate("/subscription")} style={{ marginTop: 4 }}>Моя подписка и установка →</Btn>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        {sub?.key?.no_renew ? null : <Btn kind="dark" h={50} icon="renew" onClick={() => navigate("/subscription/extend")}>Продлить</Btn>}
        <Btn kind="dark" h={50} icon="chat" onClick={() => navigate("/support")} style={sub?.key?.no_renew ? { gridColumn: "1 / -1" } : undefined}>Поддержка</Btn>
      </div>

      {r.enabled ? <ChancesCard opn={opn} onClick={() => navigate("/prizes")} prizeTitle={prize?.title} prizeLine={[prize ? `${shortTitle(prize.title)} — ${(prize.when || "").replace(/^При/, "при")}` : "", second ? `${shortTitle(second.title)} — ${second.date ? dateRu(second.date, false) : second.when || ""}` : ""].filter(Boolean).join(" · ")} /> : null}

      {opn.club.enabled ? (
        <Card onClick={() => void joinClub()} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 14px" }}>
          <span style={{ width: 40, height: 40, flex: "none", borderRadius: 12, background: C.card2, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Icon name="lock" size={18} />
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
      <Toast text={toast} />
      <TabBar />
    </Screen>
  );
}

export const shortTitle = (t: string) => t.replace(/^Porsche\s+/i, "").replace(/\s+GTS$/i, "").replace(/\s+17\s+Pro\s+Max$/i, "");

export function ChancesCard({ opn, onClick, prizeTitle, prizeLine }: { opn: OpnInfo; onClick?: () => void; prizeTitle?: string; prizeLine?: string }) {
  const r = opn.raffle;
  const last = r.last;
  return (
    <Card onClick={onClick} style={{ padding: 16 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <div style={{ fontSize: 15, fontWeight: 600 }}>Твои шансы{prizeTitle ? ` на ${shortTitle(prizeTitle)}` : ""}</div>
        {r.mult > 1 ? <Badge>Бонус {fmtMult(r.mult)}</Badge> : null}
      </div>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginTop: 6 }}>
        <span style={{ fontSize: 64, fontWeight: 600, letterSpacing: "-0.05em", lineHeight: 1 }}>{r.count}</span>
        <span style={{ fontSize: 17, color: C.muted, fontWeight: 500 }}>{plural(r.count, "номер", "номера", "номеров")}</span>
      </div>
      {last ? (
        <div style={{ fontSize: 13, color: C.muted, marginTop: 8 }}>
          {last.base} (тариф{last.months ? ` ${last.months}${nb}мес` : ""}){last.mult > 1 ? ` × ${String(last.mult).replace(".", ",")} (бонус)` : ""} = {last.count} {plural(last.count, "номер", "номера", "номеров")}
        </div>
      ) : r.count === 0 ? <div style={{ fontSize: 13, color: C.muted, marginTop: 8 }}>Номера приходят с каждой оплатой и за оплаты друзей</div> : null}
      {prizeLine ? <div style={{ fontSize: 12, color: C.faint, marginTop: 8 }}>{prizeLine}</div> : null}
    </Card>
  );
}
