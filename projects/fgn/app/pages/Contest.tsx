// FGN: «Конкурс» — мои билеты, срок, призы, как получить билеты, победители. Всё настраивается в панели → Конкурс.
import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { fetchContest, type ContestPrize, type ContestView } from "../utils/api";
import { useSmartBack } from "../utils/navigation";
import { C, FgnHeader, FgnIcon, FgnPage, fgnButton } from "../components/fgn";

const box: React.CSSProperties = {
  marginTop: 12, padding: "16px 17px", borderRadius: 23, border: "1px solid #2A2A30", background: C.cardBg, boxSizing: "border-box", flexShrink: 0,
};
const h2: React.CSSProperties = { marginTop: 26, fontSize: 18, fontWeight: 600, letterSpacing: "-0.01em", flexShrink: 0 };

const plural = (n: number, one: string, few: string, many: string) => {
  const a = n % 10, b = n % 100;
  return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many;
};
const tickets = (n: number) => `${n.toLocaleString("ru-RU")} ${plural(n, "билет", "билета", "билетов")}`;
const dateRu = (iso: string) => new Date(iso).toLocaleString("ru-RU", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

function left(iso: string, now: number): string {
  const s = Math.max(0, Math.floor((new Date(iso).getTime() - now) / 1000));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d} ${plural(d, "день", "дня", "дней")} ${h} ч`;
  return h > 0 ? `${h} ч ${m} мин` : `${Math.max(1, m)} мин`;
}

const places = (p: ContestPrize) => (p.from === p.to ? `${p.from}` : `${p.from}–${p.to}`);

function status(c: ContestView, now: number): string {
  if (c.phase === "soon" && c.start_at) return `Начнётся ${dateRu(c.start_at)}`;
  if (c.phase === "running") return c.end_at ? `До конца ${left(c.end_at, now)}` : "Конкурс идёт";
  if (c.phase === "ended") return "Конкурс завершён, скоро выберем победителей";
  return "Победители выбраны";
}

function howTo(c: ContestView): { icon: string; title: string; text: string }[] {
  const r = c.rules;
  const own = Object.values(r.by_months);
  const same = own.every((x) => x === own[0]);
  const byMonths = same
    ? `${tickets(own[0] || 0)} за каждую оплату`
    : Object.entries(r.by_months).filter(([, n]) => n > 0).map(([m, n]) => `${m} мес. — ${n}`).join(", ") + " (билетов за оплату)";
  const out = [];
  if (own.some((x) => x > 0)) out.push({ icon: "bag", title: r.first_purchase ? "Оформите или продлите подписку" : "Продлите подписку", text: byMonths });
  if (r.friend > 0) {
    out.push({
      icon: "users", title: "Пригласите друга",
      text: `Друг оформил или продлил подписку — вам ${tickets(r.friend)}${r.both_extra ? `, и ему ещё ${tickets(r.friend)} сверх своих` : ", и ему билет за оплату"}`,
    });
  }
  out.push({ icon: "bolt", title: "Снимайте видео", text: `Нарезчикам: 1 билет за каждые ${r.views_per_ticket.toLocaleString("ru-RU")} просмотров` });
  return out;
}

export default function Contest() {
  const navigate = useNavigate();
  const goBack = useSmartBack("/");
  const [data, setData] = useState<ContestView | null | undefined>(undefined);
  const [error, setError] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const load = () => {
    setError(false);
    fetchContest().then(setData).catch(() => setError(true));
  };
  useEffect(load, []);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(t);
  }, []);

  if (!data) {
    return (
      <FgnPage>
        <FgnHeader title="Конкурс" onBack={goBack} />
        <div style={{ margin: "auto 0", textAlign: "center", fontSize: 15, lineHeight: 1.4, color: C.muted }}>
          {error ? "Не удалось загрузить конкурс." : data === null ? "Сейчас конкурса нет." : "Загрузка…"}
          {error ? <button type="button" className="blin-press" onClick={load} style={{ ...fgnButton, marginTop: 16 }}>Повторить</button> : null}
        </div>
      </FgnPage>
    );
  }

  const { my, won } = data;
  const split = [["за оплаты", my.payment], ["за друзей", my.friend], ["за видео", my.video], ["начислено", my.manual]].filter(([, n]) => Number(n) > 0);
  const live = data.phase === "running" || data.phase === "soon";

  return (
    <FgnPage>
      <FgnHeader title="Конкурс" onBack={goBack} />

      <div style={{ marginTop: 20, fontSize: 24, fontWeight: 600, lineHeight: 1.2, letterSpacing: "-0.015em", flexShrink: 0, overflowWrap: "anywhere" }}>{data.title}</div>
      <div style={{ marginTop: 6, fontSize: 14.5, lineHeight: "20px", color: C.muted, flexShrink: 0 }}>
        {status(data, now)}
        {data.phase === "running" && data.end_at ? <><br />{dateRu(data.end_at)}</> : null}
      </div>

      {won.map((w) => (
        <div key={w.place} style={{ ...box, borderColor: C.green }}>
          <div style={{ fontSize: 14.5, color: C.green }}>Вы заняли {w.place} место</div>
          <div style={{ marginTop: 4, fontSize: 20, fontWeight: 600, lineHeight: 1.25 }}>{w.prize}</div>
          <div style={{ marginTop: 6, fontSize: 14.5, lineHeight: "20px", color: C.muted }}>
            {w.status === "done" ? (w.months ? "Подписка уже начислена." : "Приз передан.") : w.months ? "Скоро начислим подписку." : "Напишите в поддержку, чтобы получить приз."}
          </div>
          {!w.months && w.status !== "done" ? <button type="button" className="blin-press" onClick={() => navigate("/support")} style={{ ...fgnButton, marginTop: 14 }}>Написать в поддержку</button> : null}
        </div>
      ))}

      <div style={{ ...box, display: "flex", alignItems: "center", gap: 16 }}>
        <span style={{ fontSize: 44, fontWeight: 700, lineHeight: 1, letterSpacing: "-0.03em", color: my.total ? C.green : C.text }}>{my.total.toLocaleString("ru-RU")}</span>
        <span style={{ minWidth: 0 }}>
          <span style={{ display: "block", fontSize: 16.5, fontWeight: 500 }}>{plural(my.total, "ваш билет", "ваших билета", "ваших билетов")}</span>
          <span style={{ display: "block", marginTop: 2, fontSize: 14, lineHeight: "19px", color: C.muted }}>
            {split.length ? split.map(([t, n]) => `${n} ${t}`).join(" · ") : live ? "Чем больше билетов, тем выше шанс" : "Вы не участвовали"}
          </span>
        </span>
      </div>
      <div style={{ marginTop: 10, fontSize: 14, color: C.muted, flexShrink: 0 }}>
        Участников: {data.participants.toLocaleString("ru-RU")} · всего {tickets(data.tickets)}
      </div>

      {live ? (
        <>
          <button type="button" className="blin-press" onClick={() => navigate("/tariffs")} style={{ ...fgnButton, marginTop: 16, flexShrink: 0 }}>Продлить или купить подписку</button>
          <button type="button" className="blin-press" onClick={() => navigate("/referral")}
            style={{ ...fgnButton, marginTop: 10, flexShrink: 0, background: C.cardBg, color: C.text, border: "1px solid #2A2A30" }}>Пригласить друга</button>
        </>
      ) : null}

      {data.winners.length ? (
        <>
          <div style={h2}>Победители</div>
          <div style={{ ...box, padding: "4px 17px" }}>
            {data.winners.map((w, i) => (
              <div key={w.place} style={{ display: "flex", gap: 12, padding: "11px 0", borderTop: i ? "1px solid #2A2A30" : "none", fontSize: 14.5, lineHeight: "20px" }}>
                <span style={{ width: 24, flexShrink: 0, color: C.muted }}>{w.place}</span>
                <span style={{ flex: 1, minWidth: 0 }}>{w.prize}</span>
                <span style={{ flexShrink: 0, color: w.me ? C.green : C.text }}>{w.me ? "Вы" : w.name}</span>
              </div>
            ))}
          </div>
        </>
      ) : data.prizes.length ? (
        <>
          <div style={h2}>Призы</div>
          <div style={{ ...box, padding: "4px 17px" }}>
            {data.prizes.map((p, i) => (
              <div key={p.from} style={{ display: "flex", gap: 14, padding: "12px 0", borderTop: i ? "1px solid #2A2A30" : "none", fontSize: 15.5, lineHeight: "21px" }}>
                <span style={{ width: 50, flexShrink: 0, fontWeight: 600, color: p.from <= 3 ? C.green : C.muted, whiteSpace: "nowrap" }}>{places(p)}</span>
                <span style={{ minWidth: 0 }}>{p.title}</span>
              </div>
            ))}
          </div>
        </>
      ) : null}

      {live ? (
        <>
          <div style={h2}>Как получить билеты</div>
          {howTo(data).map((x) => (
            <div key={x.title} style={{ ...box, display: "flex", gap: 14 }}>
              <FgnIcon name={x.icon} size={22} style={{ marginTop: 1, color: C.green }} />
              <span style={{ minWidth: 0 }}>
                <span style={{ display: "block", fontSize: 16, fontWeight: 500 }}>{x.title}</span>
                <span style={{ display: "block", marginTop: 3, fontSize: 14.5, lineHeight: "20px", color: C.muted }}>{x.text}</span>
                {x.icon === "bolt" && data.rules.media_url ? (
                  <a href={data.rules.media_url} target="_blank" rel="noreferrer" style={{ display: "inline-block", marginTop: 8, fontSize: 14.5, color: C.green }}>Подробности для нарезчиков</a>
                ) : null}
              </span>
            </div>
          ))}
          {data.rules.one_prize ? <div style={{ marginTop: 12, fontSize: 14, lineHeight: "20px", color: C.muted, flexShrink: 0 }}>Один человек может выиграть одно место.</div> : null}
        </>
      ) : null}

      {data.draw ? (
        <div style={{ marginTop: 18, fontSize: 12, lineHeight: "17px", color: C.muted, overflowWrap: "anywhere", flexShrink: 0 }}>
          Проверка розыгрыша. Билетов: {data.draw.tickets}. SHA-256 реестра: {data.draw.hash}. Ключ: {data.draw.seed}.
        </div>
      ) : null}
    </FgnPage>
  );
}
