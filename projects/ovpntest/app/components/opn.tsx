// OPN: дизайн-кит нового мини-приложения (прототип «OPN Mini App»): чёрный фон, карточки #1C1C1E,
// белые «таблетки», нижнее меню Главная / Подписка / Призы / Профиль.
import React, { useEffect, type CSSProperties, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";

export const C = {
  font: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'SF Pro Text', 'Inter Tight', 'Segoe UI', Roboto, sans-serif",
  bg: "#000000",
  card: "#1C1C1E",
  card2: "#2C2C2E",
  card3: "#3A3A3C",
  seg: "#636366",
  text: "#F5F5F7",
  muted: "#AEAEB2",
  dim: "#98989D",
  faint: "#8E8E93",
  red: "#FF453A",
  redText: "#FF6961",
  redSoft: "rgba(255,69,58,0.18)",
  green: "#30D158",
  line: "rgba(255,255,255,0.08)",
  glass: "rgba(28,28,30,0.72)",
};

export const IMG = {
  card: "/assets/opn-card.jpg",
  logo: "/assets/opn-logo.jpg",
  panamera: "/assets/opn-panamera.jpg",
  iphone: "/assets/opn-iphone.jpg",
  router: "/assets/opn-router.jpg",
};
export const prizeImage = (key?: string) => (key && key.startsWith("http") ? key : (IMG as Record<string, string>)[key || ""] || IMG.panamera);

// анимации прототипа — один раз на страницу
const CSS = `
.opn-press{transition:transform .2s cubic-bezier(.2,.9,.3,1.2)}
.opn-press:active{transform:scale(.97)}
.opn-rise{animation:opnRise .9s cubic-bezier(.16,1,.3,1) both}
.opn-live{animation:opnLive 2s ease-out infinite}
.opn-float{animation:opnFloat 7s ease-in-out infinite alternate}
@keyframes opnRise{from{opacity:.2;transform:translateY(22px)}to{opacity:1;transform:none}}
@keyframes opnLive{0%{transform:scale(1);opacity:.7}100%{transform:scale(3.2);opacity:0}}
@keyframes opnFloat{from{transform:scale(1.34) translateY(-2%) rotate(-1.2deg)}to{transform:scale(1.4) translateY(1%) rotate(1.2deg)}}
@keyframes opnSheet{from{transform:translateY(40px);opacity:0}to{transform:none;opacity:1}}
/* ── адаптация: телефон < 600, планшет 600–1023, компьютер ≥ 1024 ── */
.opn-wrap{width:100%;max-width:560px;margin:0 auto}
.opn-cols,.opn-col{display:flex;flex-direction:column;gap:8px;min-width:0}
.opn-tab{flex-direction:column}
.opn-x{display:none}
@media (hover:hover){.opn-press:hover{filter:brightness(1.12)}.opn-tab:hover{color:#F5F5F7!important}}
@media (min-width:600px){
  .opn-wrap{padding-left:24px!important;padding-right:24px!important}
  .opn-sheet{justify-content:center!important;align-items:center;padding:32px 16px}
  .opn-sheet-panel{width:100%;max-width:520px;border-radius:32px!important;padding-bottom:22px!important}
  .opn-sp{padding:32px 16px;box-sizing:border-box}
  .opn-sp-img{position:fixed!important;inset:0;height:auto!important}
  .opn-sp-img img{opacity:.45!important;filter:blur(2px)}
  .opn-sp-panel{flex:none!important;width:100%;max-width:520px;margin:auto!important;border-radius:32px!important;padding-bottom:22px!important;box-shadow:0 40px 120px rgba(0,0,0,.6)}
  .opn-handle{display:none!important}
  .opn-cta{margin:6px 0 0;padding-left:0;padding-right:0}
  .opn-x{display:flex!important}
  .opn-sp-panel,.opn-sheet-panel{padding-top:50px!important}
}
@media (min-width:1024px){
  .opn-wrap{max-width:1080px;padding-left:32px!important;padding-right:32px!important}
  .opn-wrap.opn-narrow{max-width:640px}
  .opn-wrap.opn-with-tabs{padding-top:96px!important;padding-bottom:40px!important}
  .opn-cols{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,1fr);gap:16px;align-items:start}
  .opn-cols.opn-center{align-items:center;min-height:calc(100% - 40px)}
  .opn-tabbar{top:16px!important;bottom:auto!important;height:52px!important;max-width:560px!important}
  .opn-tab{flex-direction:row!important;gap:8px!important;font-size:14px!important}
}
/* закреплённые кнопки покупки */
.opn-cta{position:sticky;bottom:0;z-index:5;margin:6px -16px 0;padding:10px 16px calc(10px + max(env(safe-area-inset-bottom, 0px), var(--blin-tg-pad-bottom, 0px)));background:linear-gradient(180deg,rgba(0,0,0,0) 0%,#000 22%);display:flex;flex-direction:column;gap:10px}
.opn-hero-logo{width:188px;height:188px;border-radius:44px}
@media (max-height:760px){
  .opn-hero-logo{width:120px!important;height:120px!important;border-radius:30px!important}
  .opn-hero-title{font-size:28px!important}
  .opn-hero-sub{font-size:13px!important}
  .opn-hero-card,.opn-hero-card>div{min-height:220px!important}
}
@media (max-height:600px){
  .opn-hero-logo{width:84px!important;height:84px!important;border-radius:22px!important}
}
@media (max-width:359px){
  .opn-wrap{padding-left:12px!important;padding-right:12px!important}
}
@media (prefers-reduced-motion:reduce){.opn-rise,.opn-live,.opn-float{animation:none!important}}
`;
let cssDone = false;
export function useOpnCss() {
  useEffect(() => {
    if (cssDone) return;
    cssDone = true;
    const el = document.createElement("style");
    el.textContent = CSS;
    document.head.appendChild(el);
  }, []);
}

export const rise = (ms = 0): CSSProperties => ({ animationDelay: `${ms}ms` });
export const nb = "\u00A0";
export const money = (n: number) => `${Math.round(n).toLocaleString("ru-RU").replace(/\u202F|\u00A0| /g, nb)}${nb}₽`;
export const plural = (n: number, one: string, few: string, many: string) => {
  const a = Math.abs(n) % 10, b = Math.abs(n) % 100;
  return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many;
};
export const monthsLabel = (m: number) => `${m}${nb}мес`;
export const fmtMult = (x: number) => `×${(Math.round(x * 10) / 10).toFixed(1)}`;
const MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
export const dateRu = (iso?: string | null, year = true) => {
  if (!iso) return "";
  const d = new Date(/Z$|[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getDate()}${nb}${MONTHS[d.getMonth()]}${year ? `${nb}${d.getFullYear()}` : ""}`;
};

// ── иконки прототипа (viewBox 18) ──
const P: Record<string, ReactNode> = {
  renew: <path d="M14.5 9a5.5 5.5 0 11-1.6-3.9M15 3v3.2h-3.2" />,
  chat: <path d="M3 8.5a6 5 0 1112 0 6 5 0 01-8.6 4.5L3 14.5l.9-2.9A4.6 4.6 0 013 8.5z" />,
  lock: <><rect x="4" y="8" width="10" height="7" rx="2" /><path d="M6.2 8V6a2.8 2.8 0 015.6 0v2" /></>,
  home: <path d="M3 8.2L9 3l6 5.2V15h-4v-4H7v4H3z" />,
  sub: <><rect x="2.5" y="4" width="13" height="10" rx="2" /><path d="M2.5 7.5h13M5.5 11h3" /></>,
  gift: <><rect x="3" y="7" width="12" height="8" rx="1.5" /><path d="M2.5 7h13M9 7v8M9 7C7.5 7 5.5 6.5 5.5 4.8 5.5 3 8 3 9 7zM9 7c1.5 0 3.5-.5 3.5-2.2C12.5 3 10 3 9 7z" /></>,
  user: <><circle cx="9" cy="6.2" r="3" /><path d="M3.2 15.2c.6-3 2.9-4.4 5.8-4.4s5.2 1.4 5.8 4.4" /></>,
  download: <path d="M9 3v8M5.5 7.5L9 11l3.5-3.5M3.5 14.5h11" />,
  play: <><circle cx="9" cy="9" r="6.5" /><path d="M7.5 6.5l4 2.5-4 2.5z" /></>,
  phone: <><rect x="5" y="2.5" width="8" height="13" rx="2" /><path d="M8 13h2" /></>,
  share: <path d="M9 11.5V3M6 5.8L9 3l3 2.8M4 9.5V13a1.5 1.5 0 001.5 1.5h7A1.5 1.5 0 0014 13V9.5" />,
  send: <><path d="M15.5 2.5L2.5 8l5 1.8L9.3 15z" /><path d="M7.5 9.8L15.5 2.5" /></>,
  story: <><circle cx="9" cy="9" r="6.5" strokeDasharray="3 2" /><path d="M9 6.2v5.6M6.2 9h5.6" /></>,
  chevron: <path d="M7 4l5 5-5 5" />,
  back: <path d="M11 4L6 9l5 5" />,
  copy: <><rect x="6" y="6" width="9" height="9" rx="2" /><path d="M12 6V4.5A1.5 1.5 0 0010.5 3h-6A1.5 1.5 0 003 4.5v6A1.5 1.5 0 004.5 12H6" /></>,
  check: <path d="M3.5 9.5l3.5 3.5 7.5-8" />,
  wallet: <><rect x="2.5" y="4.5" width="13" height="10" rx="2" /><path d="M12 9.5h1.5M2.5 7.5h13" /></>,
  info: <><circle cx="9" cy="9" r="6.5" /><path d="M9 8.5v4M9 5.8v.2" /></>,
  doc: <><path d="M5 2.5h5.5L14 6v9.5H5z" /><path d="M10.5 2.5V6H14M7.5 9.5h4M7.5 12h4" /></>,
  shield: <path d="M9 2.5l5.5 2v4.2c0 3.4-2.3 5.8-5.5 6.8-3.2-1-5.5-3.4-5.5-6.8V4.5z" />,
  close: <path d="M4.5 4.5l9 9M13.5 4.5l-9 9" />,
};
// иконки устройств (viewBox 24)
export const KIND_ICONS: Record<string, string> = {
  phone: "M8 2.5h8a1.5 1.5 0 011.5 1.5v16a1.5 1.5 0 01-1.5 1.5H8A1.5 1.5 0 016.5 20V4A1.5 1.5 0 018 2.5zM10.5 18.5h3",
  pc: "M3.5 5h17v11h-17zM2 19.5h20M9 16v3.5M15 16v3.5",
  tv: "M3 5.5h18v12H3zM8 21h8M12 17.5V21",
};

export function Icon({ name, size = 18, color = "currentColor", sw = 1.7 }: { name: keyof typeof P | string; size?: number; color?: string; sw?: number }) {
  return (
    <svg viewBox="0 0 18 18" aria-hidden="true" style={{ width: size, height: size, flex: "none", fill: "none", stroke: color, strokeWidth: sw, strokeLinecap: "round", strokeLinejoin: "round" }}>
      {P[name as string] || null}
    </svg>
  );
}

export function Logo({ size = 24, label = true }: { size?: number; label?: boolean }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 17, fontWeight: 600, letterSpacing: "0.01em" }}>
      <svg viewBox="0 0 24 24" aria-hidden="true" style={{ width: size, height: size }}>
        <path d="M12 2.2l8.2 4.7v10.2L12 21.8l-8.2-4.7V6.9z" fill="none" stroke="#E5E5EA" strokeWidth="2.6" strokeLinejoin="round" />
        <path d="M12 7.8l3.6 2.1v4.2L12 16.2l-3.6-2.1V9.9z" fill="none" stroke={C.red} strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
      {label ? "OPN" : null}
    </div>
  );
}

/** страница: чёрный фон, отступы прототипа; tabs — место под нижнее меню */
export function Screen({ children, tabs = false, narrow = false, style }: { children: ReactNode; tabs?: boolean; narrow?: boolean; style?: CSSProperties }) {
  useOpnCss();
  return (
    <div className="blin-scroll opn-scroll" style={{ height: "100%", overflowY: "auto", background: C.bg, color: C.text, fontFamily: C.font, fontSize: 15, lineHeight: 1.4, WebkitFontSmoothing: "antialiased" }}>
      <div className={`opn-wrap${narrow ? " opn-narrow" : ""}${tabs ? " opn-with-tabs" : ""}`} style={{ boxSizing: "border-box", padding: `calc(12px + var(--blin-tg-pad-top, 0px) / var(--blin-scale, 1)) 16px ${tabs ? "calc(100px + max(env(safe-area-inset-bottom, 0px), var(--blin-tg-pad-bottom, 0px) / var(--blin-scale, 1)))" : "calc(24px + max(env(safe-area-inset-bottom, 0px), var(--blin-tg-pad-bottom, 0px) / var(--blin-scale, 1)))"}`, display: "flex", flexDirection: "column", gap: 8, ...style }}>
        {children}
      </div>
    </div>
  );
}

const TABS = [
  { path: "/", label: "Главная", icon: "home" },
  { path: "/subscription", label: "Подписка", icon: "sub" },
  { path: "/prizes", label: "Призы", icon: "gift" },
  { path: "/profile", label: "Профиль", icon: "user" },
];

/** нижнее меню (стекло, как в прототипе) */
export function TabBar() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  return (
    <nav aria-label="Разделы" className="opn-tabbar" style={{
      position: "fixed", left: 16, right: 16, bottom: "calc(12px + max(env(safe-area-inset-bottom, 0px), var(--blin-tg-pad-bottom, 0px) / var(--blin-scale, 1)))", height: 64, zIndex: 20,
      maxWidth: 420, margin: "0 auto", boxSizing: "border-box", display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", padding: 5,
      borderRadius: 999, background: "rgba(44,44,46,0.78)", WebkitBackdropFilter: "blur(24px) saturate(1.6)", backdropFilter: "blur(24px) saturate(1.6)",
      boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.08)", fontFamily: C.font,
    }}>
      {TABS.map((t) => {
        const on = t.path === "/" ? pathname === "/" : pathname.startsWith(t.path);
        return (
          <button key={t.path} type="button" className="opn-tab" aria-current={on ? "page" : undefined} onClick={() => { if (!on) navigate(t.path); }}
            style={{ appearance: "none", border: 0, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 2,
              borderRadius: 999, background: on ? "rgba(255,255,255,0.14)" : "transparent", fontSize: 12, fontWeight: 600, fontFamily: C.font,
              color: on ? C.text : C.dim }}>
            <Icon name={t.icon} size={20} />
            {t.label}
          </button>
        );
      })}
    </nav>
  );
}

type BtnKind = "white" | "dark" | "outline" | "gray" | "ghost";
export function Btn({ children, kind = "white", onClick, disabled, h = 54, style, icon }: {
  children: ReactNode; kind?: BtnKind; onClick?: () => void; disabled?: boolean; h?: number; style?: CSSProperties; icon?: string;
}) {
  const look: Record<BtnKind, CSSProperties> = {
    white: { background: C.text, color: "#000" },
    gray: { background: "#E5E5EA", color: "#000" },
    dark: { background: C.card, color: C.text },
    outline: { background: "transparent", color: C.text, boxShadow: `inset 0 0 0 2px ${C.text}` },
    ghost: { background: "transparent", color: C.dim },
  };
  return (
    <button type="button" className="opn-press" disabled={disabled} onClick={onClick}
      style={{ appearance: "none", border: 0, cursor: disabled ? "default" : "pointer", width: "100%", height: h, borderRadius: 999,
        display: "flex", alignItems: "center", justifyContent: "center", gap: 8, fontFamily: C.font, fontSize: h >= 54 ? 16 : 15,
        fontWeight: 600, letterSpacing: "-0.02em", whiteSpace: "nowrap", opacity: disabled ? 0.45 : 1, ...look[kind], ...style }}>
      {icon ? <Icon name={icon} /> : null}
      {children}
    </button>
  );
}

export function Card({ children, style, onClick, className }: { children: ReactNode; style?: CSSProperties; onClick?: () => void; className?: string }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag type={onClick ? "button" : undefined} className={`${onClick ? "opn-press " : ""}${className || ""}`} onClick={onClick}
      style={{ appearance: "none", border: 0, textAlign: "left", width: "100%", boxSizing: "border-box", display: "block", color: "inherit", fontFamily: "inherit",
        cursor: onClick ? "pointer" : "default", padding: "14px 16px", borderRadius: 26, background: C.card, ...style }}>
      {children}
    </Tag>
  );
}

export function Badge({ children, tone = "red", style }: { children: ReactNode; tone?: "red" | "dark" | "green" | "light"; style?: CSSProperties }) {
  const t = { red: { background: C.redSoft, color: C.redText }, dark: { background: C.card2, color: C.text }, green: { background: "rgba(48,209,88,0.16)", color: C.green }, light: { background: C.text, color: "#000" } }[tone];
  return <span style={{ display: "inline-flex", alignItems: "center", height: 24, padding: "0 9px", borderRadius: 999, fontSize: 12, fontWeight: 600, whiteSpace: "nowrap", ...t, ...style }}>{children}</span>;
}

/** зелёная «живая» точка */
export function Live({ color = C.green }: { color?: string }) {
  return (
    <span style={{ position: "relative", width: 6, height: 6, flex: "none" }}>
      <span className="opn-live" style={{ position: "absolute", inset: 0, borderRadius: "50%", background: color }} />
      <span style={{ position: "absolute", inset: 0, borderRadius: "50%", background: color }} />
    </span>
  );
}

/** сегменты (как «Телефон / Компьютер / ТВ», «1 мес / 6 мес») */
export function Seg<T extends string | number>({ items, value, onChange, h = 40 }: { items: { id: T; label: ReactNode; hint?: string }[]; value: T; onChange: (v: T) => void; h?: number }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))`, gap: 4, padding: 4, borderRadius: 14, background: C.card2 }}>
      {items.map((it) => {
        const on = it.id === value;
        return (
          <button key={String(it.id)} type="button" onClick={() => onChange(it.id)}
            style={{ appearance: "none", border: 0, cursor: "pointer", minHeight: h, borderRadius: 10, padding: "4px 6px", fontFamily: C.font, fontSize: 13, fontWeight: 600,
              background: on ? C.seg : "transparent", color: on ? "#fff" : C.muted, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", lineHeight: 1.2 }}>
            {it.label}
            {it.hint ? <span style={{ fontSize: 11, fontWeight: 500, color: on ? "#E5E5EA" : C.faint }}>{it.hint}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

export function Switch({ on, onChange, disabled }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} disabled={disabled} onClick={() => onChange(!on)}
      style={{ appearance: "none", border: 0, cursor: disabled ? "default" : "pointer", width: 51, height: 31, borderRadius: 999, padding: 2, flex: "none",
        background: on ? C.green : "#48484A", transition: "background-color .2s", opacity: disabled ? 0.5 : 1 }}>
      <span style={{ display: "block", width: 27, height: 27, borderRadius: "50%", background: "#fff", transform: `translateX(${on ? 20 : 0}px)`, transition: "transform .2s", boxShadow: "0 2px 6px rgba(0,0,0,.3)" }} />
    </button>
  );
}

/** строка списка (как в «Подписке»): иконка в плашке, название, справа подпись и › */
export function Row({ icon, title, right, onClick, last, sub }: { icon: string; title: ReactNode; right?: ReactNode; onClick?: () => void; last?: boolean; sub?: ReactNode }) {
  return (
    <button type="button" className="opn-press" onClick={onClick}
      style={{ appearance: "none", border: 0, background: "transparent", color: "inherit", cursor: onClick ? "pointer" : "default", width: "100%",
        display: "flex", alignItems: "center", gap: 12, padding: "12px 14px", textAlign: "left", fontFamily: C.font,
        borderBottom: last ? "none" : `1px solid ${C.line}` }}>
      <span style={{ width: 30, height: 30, flex: "none", borderRadius: 9, background: C.card2, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <Icon name={icon} size={16} />
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", fontSize: 15, fontWeight: 600, letterSpacing: "-0.015em" }}>{title}</span>
        {sub ? <span style={{ display: "block", fontSize: 12, color: C.dim, marginTop: 1 }}>{sub}</span> : null}
      </span>
      {right != null ? <span style={{ fontSize: 13, color: C.dim, whiteSpace: "nowrap" }}>{right}</span> : null}
      {onClick ? <Icon name="chevron" size={14} color={C.faint} /> : null}
    </button>
  );
}

function useEsc(onClose: () => void) {
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [onClose]);
}
function CloseX({ onClose }: { onClose: () => void }) {
  return (
    <button type="button" aria-label="Закрыть" className="opn-x opn-press" onClick={onClose}
      style={{ position: "absolute", top: 14, right: 14, width: 32, height: 32, borderRadius: "50%", border: 0, background: C.card3, color: C.text, cursor: "pointer", alignItems: "center", justifyContent: "center", zIndex: 1 }}>
      <Icon name="close" size={14} />
    </button>
  );
}

/** экран-«шторка» прототипа: картинка сверху, панель снизу с ручкой; закрыть — тап по верху или «назад» */
export function SheetPage({ image, children, onClose, imageHeight = 260 }: { image?: string; children: ReactNode; onClose: () => void; imageHeight?: number }) {
  useOpnCss();
  useEsc(onClose);
  return (
    <div className="opn-sp blin-scroll" style={{ height: "100%", overflowY: "auto", background: C.bg, color: C.text, fontFamily: C.font, fontSize: 15, lineHeight: 1.4, display: "flex", flexDirection: "column" }}>
      <button type="button" aria-label="Закрыть" onClick={onClose} className="opn-sp-img"
        style={{ appearance: "none", border: 0, padding: 0, background: "transparent", position: "relative", height: imageHeight, flex: "none", cursor: "pointer", overflow: "hidden" }}>
        {image ? <img src={image} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", opacity: 0.7 }} /> : null}
        <span aria-hidden="true" style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(0,0,0,0.2) 0%, rgba(0,0,0,0) 40%, #000 100%)" }} />
      </button>
      <div className="opn-sp-panel" style={{ marginTop: -36, flex: 1, position: "relative", borderRadius: "32px 32px 0 0", background: C.card, padding: "10px 16px calc(22px + max(env(safe-area-inset-bottom, 0px), var(--blin-tg-pad-bottom, 0px) / var(--blin-scale, 1)))", animation: "opnSheet .45s cubic-bezier(.16,1,.3,1) both" }}>
        <div aria-hidden="true" className="opn-handle" style={{ width: 36, height: 5, borderRadius: 999, background: "#48484A", margin: "0 auto 14px" }} />
        <CloseX onClose={onClose} />
        {children}
      </div>
    </div>
  );
}

export function H1({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return <div style={{ fontSize: 30, fontWeight: 700, letterSpacing: "-0.03em", lineHeight: 1.1, ...style }}>{children}</div>;
}
export function H2({ children, right, style }: { children: ReactNode; right?: ReactNode; style?: CSSProperties }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, ...style }}>
      <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: "-0.025em", lineHeight: 1.15 }}>{children}</div>
      {right}
    </div>
  );
}
export function Muted({ children, style, className }: { children: ReactNode; style?: CSSProperties; className?: string }) {
  return <div className={className} style={{ fontSize: 13, lineHeight: 1.4, color: C.muted, ...style }}>{children}</div>;
}

/** строка «название — значение» внутри карточки (оплата, продление) */
export function KV({ k, v, last, vColor }: { k: ReactNode; v: ReactNode; last?: boolean; vColor?: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "12px 0", borderBottom: last ? "none" : `1px solid ${C.line}` }}>
      <span style={{ fontSize: 14, color: C.muted }}>{k}</span>
      <span style={{ fontSize: 14, fontWeight: 600, color: vColor || C.text, textAlign: "right" }}>{v}</span>
    </div>
  );
}

export function Toast({ text }: { text: string }) {
  if (!text) return null;
  return (
    <div style={{ position: "fixed", left: 16, right: 16, bottom: "calc(96px + max(env(safe-area-inset-bottom, 0px), var(--blin-tg-pad-bottom, 0px) / var(--blin-scale, 1)))", zIndex: 50, display: "flex", justifyContent: "center", pointerEvents: "none" }}>
      <div style={{ padding: "10px 16px", borderRadius: 999, background: "rgba(44,44,46,0.95)", color: C.text, fontSize: 14, fontWeight: 600, fontFamily: C.font, boxShadow: "0 8px 30px rgba(0,0,0,.4)" }}>{text}</div>
    </div>
  );
}

/** нижняя шторка поверх экрана (QR, инструкция, сброс ключа) */
export function Sheet({ title, onClose, children }: { title?: ReactNode; onClose: () => void; children: ReactNode }) {
  useOpnCss();
  useEsc(onClose);
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, []);
  return (
    <div role="dialog" aria-modal="true" className="opn-sheet" style={{ position: "fixed", inset: 0, zIndex: 60, display: "flex", flexDirection: "column", justifyContent: "flex-end", fontFamily: C.font, color: C.text }}>
      <button type="button" aria-label="Закрыть" onClick={onClose} style={{ position: "absolute", inset: 0, border: 0, padding: 0, background: "rgba(0,0,0,0.6)", cursor: "pointer" }} />
      <div className="opn-sheet-panel" style={{ position: "relative", maxHeight: "88vh", overflowY: "auto", borderRadius: "32px 32px 0 0", background: C.card, padding: "10px 16px calc(22px + max(env(safe-area-inset-bottom, 0px), var(--blin-tg-pad-bottom, 0px) / var(--blin-scale, 1)))", animation: "opnSheet .4s cubic-bezier(.16,1,.3,1) both", fontSize: 15, lineHeight: 1.4 }}>
        <div aria-hidden="true" className="opn-handle" style={{ width: 36, height: 5, borderRadius: 999, background: "#48484A", margin: "0 auto 14px" }} />
        <CloseX onClose={onClose} />
        {title ? <div style={{ fontSize: 24, fontWeight: 700, letterSpacing: "-0.025em", marginBottom: 8 }}>{title}</div> : null}
        {children}
      </div>
    </div>
  );
}

/** две колонки на компьютере (≥ 1024), одна — на телефоне и планшете */
export function Cols({ children, center }: { children: ReactNode; center?: boolean }) {
  return <div className={`opn-cols${center ? " opn-center" : ""}`}>{children}</div>;
}
export function Col({ children }: { children: ReactNode }) {
  return <div className="opn-col">{children}</div>;
}

/** круглая «назад» (на компьютере и в браузере; в Telegram есть системная) */
export function BackBtn({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" aria-label="Назад" className="opn-press" onClick={onClick}
      style={{ appearance: "none", border: 0, cursor: "pointer", width: 36, height: 36, flex: "none", borderRadius: "50%", background: C.card, color: C.text,
        display: "flex", alignItems: "center", justifyContent: "center" }}>
      <Icon name="back" size={18} />
    </button>
  );
}

/** шапка экрана без нижнего меню: «назад» + заголовок */
export function TitleBar({ title, onBack, right }: { title: ReactNode; onBack: () => void; right?: ReactNode }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 40 }}>
      <BackBtn onClick={onBack} />
      <div style={{ flex: 1, minWidth: 0, fontSize: 24, fontWeight: 700, letterSpacing: "-0.025em", lineHeight: 1.15 }}>{title}</div>
      {right}
    </div>
  );
}

export const PAD_TOP = "var(--blin-tg-pad-top, 0px) / var(--blin-scale, 1)";
export const PAD_BOTTOM = "max(env(safe-area-inset-bottom, 0px), var(--blin-tg-pad-bottom, 0px) / var(--blin-scale, 1))";
