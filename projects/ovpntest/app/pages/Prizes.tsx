import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTgBack } from "../components/noir";
import { C, Card, Col, Cols, H1, Muted, Screen, TabBar, dateRu, fmtMult, plural, prizeImage } from "../components/opn";
import { refreshOpn, useOpnData, type Prize } from "../components/opnData";

// OPN: П8 «Призы» — карточки призов, обратный отсчёт, лестница бонуса за продление

function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), ms); return () => window.clearInterval(id); }, [ms]);
  return now;
}
const pad = (n: number) => String(n).padStart(2, "0");
function countdown(iso: string, now: number) {
  const left = new Date(iso).getTime() - now;
  if (!(left > 0)) return "";
  const d = Math.floor(left / 86_400_000);
  const h = Math.floor((left % 86_400_000) / 3_600_000);
  const m = Math.floor((left % 3_600_000) / 60_000);
  const s = Math.floor((left % 60_000) / 1000);
  return `через ${d ? `${d}${"\u00A0"}д ` : ""}${pad(h)}:${pad(m)}:${pad(s)}`;
}

const pill: React.CSSProperties = { display: "inline-flex", alignItems: "center", height: 28, padding: "0 11px", borderRadius: 999, fontSize: 13, fontWeight: 600 };

export default function Prizes() {
  const navigate = useNavigate();
  useTgBack(() => navigate("/"));
  const { opn } = useOpnData();
  const r = opn.raffle;
  const now = useNow();
  useEffect(() => { refreshOpn(); }, []);
  const [big, ...rest] = r.prizes;
  const idx = r.streak > 0 ? Math.min(r.streak, r.levels.length) - 1 : -1;

  return (
    <Screen tabs>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
        <H1 style={{ fontSize: 30 }}>Призы</H1>
        <span style={{ fontSize: 13, color: C.dim }}>Твоих номеров: {r.count}</span>
      </div>

      {!r.enabled ? (
        <Card style={{ padding: 18 }}><Muted>Розыгрыш скоро стартует — следи за каналом OPN.</Muted></Card>
      ) : null}

      <Cols>
      <Col>
      {big ? (
        <Card style={{ padding: 0, overflow: "hidden", position: "relative", height: 260 }}>
          <img src={prizeImage(big.image)} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
          <div aria-hidden="true" style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(0,0,0,0) 45%, rgba(0,0,0,0.85) 100%)" }} />
          <div style={{ position: "relative", height: "100%", padding: 16, boxSizing: "border-box", display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
              <span style={{ ...pill, background: "rgba(0,0,0,0.55)" }}>{big.when || (big.date ? countdown(big.date, now) : "")}</span>
              <button type="button" className="opn-press" onClick={() => navigate("/opn/calc")}
                style={{ ...pill, appearance: "none", border: 0, cursor: "pointer", background: C.text, color: "#000", fontFamily: C.font }}>Калькулятор ›</button>
            </div>
            <div style={{ marginTop: "auto" }}>
              <div style={{ fontSize: 28, fontWeight: 700, letterSpacing: "-0.03em" }}>{big.title}</div>
              {big.subtitle ? <div style={{ fontSize: 13, color: C.muted }}>{big.subtitle}</div> : null}
              {big.goal ? <Progress now={r.participants} goal={big.goal} /> : null}
            </div>
          </div>
        </Card>
      ) : null}

      </Col>
      <Col>
      {rest.map((p, i) => <SmallPrize key={i} p={p} now={now} />)}

      {r.enabled ? (
        <Card style={{ padding: 14 }}>
          <div style={{ fontSize: 16, fontWeight: 600 }}>Бонус за продление без пауз</div>
          <Muted style={{ marginTop: 2 }}>
            Растёт, пока подписка без перерыва{r.grace_days ? ` (можно опоздать на ${r.grace_days} ${plural(r.grace_days, "день", "дня", "дней")})` : ""}. Номера копятся до розыгрыша.
          </Muted>
          <div style={{ display: "grid", gridTemplateColumns: `repeat(${r.levels.length}, minmax(0, 1fr))`, gap: 8, marginTop: 12 }}>
            {r.levels.map((x, i) => {
              const on = i === idx;
              const label = i === r.levels.length - 1 && i > 0 ? `${i + 1}+ мес` : `${i + 1}-й мес`;
              return (
                <div key={i} style={{ padding: "10px 6px", borderRadius: 16, textAlign: "center", background: on ? C.card2 : "rgba(255,255,255,0.04)", boxShadow: on ? `inset 0 0 0 2px ${C.text}` : "none" }}>
                  <div style={{ fontSize: 12, color: on ? C.text : C.dim, fontWeight: on ? 600 : 400 }}>{on ? `${label.replace(" мес", "")} · Ты` : label}</div>
                  <div style={{ fontSize: 26, fontWeight: 600, color: on ? C.red : C.text, letterSpacing: "-0.02em" }}>{fmtMult(x)}</div>
                  <div style={{ fontSize: 12, color: C.dim }}>{i === 0 ? "старт" : x >= 2 && Number.isInteger(x) ? "вдвое" : `+${Math.round((x - 1) * 100)}%`}</div>
                </div>
              );
            })}
          </div>
        </Card>
      ) : null}
      </Col>
      </Cols>
      <TabBar />
    </Screen>
  );
}

function Progress({ now, goal }: { now: number; goal: number }) {
  const pct = Math.max(2, Math.min(100, (now / goal) * 100));
  return (
    <div style={{ marginTop: 10 }}>
      <div style={{ height: 4, borderRadius: 999, background: "rgba(255,255,255,0.2)", overflow: "hidden" }}>
        <div style={{ width: `${pct}%`, height: "100%", background: C.red, borderRadius: 999 }} />
      </div>
      <div style={{ fontSize: 12, color: C.muted, marginTop: 4 }}>
        {now.toLocaleString("ru-RU")} из {goal.toLocaleString("ru-RU")} {plural(goal, "участника", "участников", "участников")}
      </div>
    </div>
  );
}

function SmallPrize({ p, now }: { p: Prize; now: number }) {
  const cd = p.date ? countdown(p.date, now) : "";
  return (
    <Card style={{ padding: 16, position: "relative", overflow: "hidden", minHeight: 130, background: "linear-gradient(90deg, #1C1C1E 40%, #2a1414 100%)" }}>
      <img src={prizeImage(p.image)} alt="" style={{ position: "absolute", right: 0, top: 0, height: "100%", width: "45%", objectFit: "cover",
        WebkitMaskImage: "linear-gradient(90deg, transparent 0%, #000 40%)", maskImage: "linear-gradient(90deg, transparent 0%, #000 40%)" }} />
      <div style={{ position: "relative", maxWidth: "62%" }}>
        <div style={{ fontSize: 12, color: C.dim }}>{p.when || (p.date ? `Розыгрыш · ${dateRu(p.date, false)}` : "")}</div>
        <div style={{ fontSize: 20, fontWeight: 700, letterSpacing: "-0.02em" }}>{p.title}</div>
        {p.subtitle ? <div style={{ fontSize: 13, color: C.muted }}>{p.subtitle}</div> : null}
        {cd ? <span style={{ ...pill, marginTop: 12, background: "rgba(0,0,0,0.5)", fontVariantNumeric: "tabular-nums" }}>{cd}</span> : null}
      </div>
    </Card>
  );
}
