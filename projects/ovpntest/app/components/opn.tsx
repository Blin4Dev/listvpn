// OEV: дизайн-кит мини-приложения под логотип (белый и красный шестиугольники на чёрном).
// Правила: чёрный фон, тонкие линии вместо заливок, мягкие скругления (кнопки — «таблетки», карточки — 22), красный — только акцент,
// главная кнопка — белая, иконки — ovpnIcons.ts.
import React, { useEffect, type CSSProperties, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ICONS, ICON_ALIAS } from "./ovpnIcons";

export const C = {
  font: "'Manrope', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  bg: "#050406",
  card: "#0D0C0F",
  card2: "#17161A",
  card3: "#212025",
  seg: "#2C2B31",
  text: "#FFFFFF",
  muted: "#B3B2B8",
  dim: "#94939B",
  faint: "#82818A",
  red: "#FF0000",
  redText: "#FF4A43",
  redSoft: "rgba(255,0,0,0.14)",
  green: "#FFFFFF", // «всё хорошо» — белый: в палитре логотипа зелёного нет
  line: "rgba(255,255,255,0.12)",
  glass: "#0D0C0F",
};
/** скругления: карточки и блоки; кнопки, метки и переключатели — PILL */
export const R = 22;
export const PILL = 999;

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
.opn-press{transition:opacity .15s ease,background-color .15s ease}
.opn-press:active{opacity:.7}
.opn-press:focus-visible,.opn-tab:focus-visible{outline:2px solid #FF0000;outline-offset:2px}
.opn-rise{animation:opnRise .45s ease-out both}
.opn-live{animation:opnLive 2s ease-in-out infinite}
@keyframes opnRise{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
@keyframes opnLive{0%,100%{opacity:1}50%{opacity:.35}}
@keyframes opnSheet{from{transform:translateY(20px);opacity:0}to{transform:none;opacity:1}}
/* ── адаптация: телефон < 600, планшет 600–1023, компьютер ≥ 1024 ── */
.opn-wrap{width:100%;max-width:560px;margin:0 auto}
.opn-cols,.opn-col{display:flex;flex-direction:column;gap:8px;min-width:0}
.opn-tab{flex-direction:column;position:relative}
.opn-x{display:none}
@media (hover:hover){.opn-press:hover{filter:brightness(1.12)}.opn-tab:hover{color:#FFF!important}}
@media (min-width:600px){
  .opn-wrap{padding-left:24px!important;padding-right:24px!important}
  .opn-sheet{justify-content:center!important;align-items:center;padding:32px 16px}
  .opn-sheet-panel{width:100%;max-width:520px;border-radius:28px!important;padding-bottom:22px!important}
  .opn-sp{padding:32px 16px;box-sizing:border-box}
  .opn-sp-img{position:fixed!important;inset:0;height:auto!important}
  .opn-sp-img img{opacity:.45!important;filter:blur(2px)}
  .opn-sp-panel{flex:none!important;width:100%;max-width:520px;margin:auto!important;border-radius:28px!important;padding-bottom:22px!important;box-shadow:0 40px 120px rgba(0,0,0,.6)}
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
  .opn-tabbar{top:16px!important;bottom:auto!important;max-width:560px!important}
  .opn-tab{flex-direction:row!important;gap:8px!important;font-size:14px!important}
}
/* закреплённые кнопки покупки */
.opn-cta{position:sticky;bottom:0;z-index:5;margin:6px -16px 0;padding:10px 16px calc(10px + max(env(safe-area-inset-bottom, 0px), var(--blin-tg-pad-bottom, 0px)));background:linear-gradient(180deg,rgba(5,4,6,0) 0%,#050406 22%);display:flex;flex-direction:column;gap:10px}
@media (max-height:760px){
  .opn-hero-title{font-size:28px!important}
  .opn-hero-sub{font-size:13px!important}
  .opn-hero-card,.opn-hero-card>div{min-height:220px!important}
}
@media (max-width:359px){
  .opn-wrap{padding-left:12px!important;padding-right:12px!important}
}
/* ── экран без прокрутки (главная): картинка забирает только свободную высоту, остальное всегда видно ──
   размеры считаются от самого экрана (container), а не от окна: шапка Telegram уже вычтена */
.opn-fitbox{container-type:size;container-name:fit;box-sizing:border-box;padding-top:calc(var(--blin-tg-pad-top, 0px) / var(--blin-scale, 1))}
.opn-wrap.opn-fit{min-height:100%;padding:10px 16px calc(12px + max(env(safe-area-inset-bottom, 0px), var(--blin-tg-pad-bottom, 0px) / var(--blin-scale, 1)))!important}
.opn-wrap.opn-fit.opn-with-tabs{padding-bottom:calc(88px + max(env(safe-area-inset-bottom, 0px), var(--blin-tg-pad-bottom, 0px) / var(--blin-scale, 1)))!important}
.opn-fit>.opn-cols{flex:1 1 auto}
.opn-fit>.opn-cols>.opn-col:first-child{flex:1 1 auto}
.opn-fit-img{position:relative;flex:1 1 0;min-height:56px;max-height:340px}
.opn-fit-img>svg{position:absolute;inset:6% 0;width:100%;height:88%;overflow:visible}
.opn-fit-card{position:relative;flex:1 1 0;min-height:132px;max-height:460px;display:flex;flex-direction:column}
.opn-fit .opn-cta{position:static;margin:0;padding:0;background:none;gap:8px}
.opn-fit-title{font-size:34px}
@container fit (max-height:780px){
  .opn-fit-title{font-size:27px!important}
  .opn-fit-sub{font-size:13px!important;line-height:1.3!important}
  .opn-fit-l1{display:none!important}
  .opn-fit .opn-btn{height:48px!important}
  .opn-fit .opn-chances-n{font-size:40px!important}
  .opn-fit .opn-chances{padding:12px 14px!important}
}
@container fit (max-height:600px){
  .opn-fit-title{font-size:24px!important}
  .opn-fit-l2{display:none!important}
  .opn-fit .opn-btn{height:46px!important}
  .opn-fit .opn-plan{padding:9px 11px 8px!important}
  .opn-fit .opn-plan-price{margin-top:6px!important}
}
@container fit (max-height:560px){.opn-fit-sub{display:none!important}}
@media (max-height:700px){.opn-kv{padding:8px 0!important}}
@container fit (max-height:500px){
  .opn-fit-l3{display:none!important}
  .opn-fit .opn-btn{height:42px!important}
}
/* компьютер и телефон боком — две колонки */
@container fit (min-width:1024px) or ((min-width:600px) and (max-height:560px)){
  .opn-wrap.opn-fit{max-width:1080px}
  .opn-fit>.opn-cols{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:20px;align-items:center;min-height:0}
  .opn-fit>.opn-cols>.opn-col:first-child{align-self:stretch;justify-content:center}
}
@container fit (min-width:1024px){
  .opn-wrap.opn-fit.opn-with-tabs{padding-top:96px!important;padding-bottom:24px!important}
  .opn-fit-title{font-size:44px!important}
}
@media (prefers-reduced-motion:reduce){.opn-rise,.opn-live{animation:none!important}}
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

// ── иконки: общий набор ovpnIcons.ts (прямые линии, сетка 24) ──
export function Icon({ name, size = 18, color = "currentColor", sw = 1.6 }: { name: string; size?: number; color?: string; sw?: number }) {
  const inner = ICONS[ICON_ALIAS[name] || name];
  if (!inner) return null;
  // толщина линии одинаковая при любом размере: на мелких иконках не тоньше 1,2 px
  const w = Math.max(sw, (1.2 * 24) / size);
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" style={{ width: size, height: size, flex: "none", fill: "none", stroke: color, strokeWidth: w, strokeLinecap: "round", strokeLinejoin: "round" }}
      dangerouslySetInnerHTML={{ __html: inner }} />
  );
}

// ── логотип: координаты сняты с исходного файла ──
const MARK_OUT = "M211.5 0 423 128V375L211.5 503 0 375V128ZM211.5 43 37 149V354L211.5 460 386 354V149Z";
const MARK_IN = "M211.5 131 313.5 192V312L211.5 373 110 312V192ZM211.5 163.5 136 208.5V295.5L211.5 340.5 287 295.5V208.5Z";
const WORD = "M73 523C112 523 140 549 140 584.500S112 646 73 646 6 620 6 584.500 34 523 73 523ZM73 550C53 550 39 564 39 584.500S53 620 73 620 107 605 107 584.500 93 550 73 550ZM161 527H258V555H194V571.500H249V598.500H194V615H258V643H161ZM272 527H308L341.500 603 375 527H411L359 643H324Z";

/** знак: белый и красный шестиугольники; glow — красное свечение (крупный знак), word — с подписью OEV снизу */
export function Mark({ size = 24, glow = false, word = false, style }: { size?: number | string; glow?: boolean; word?: boolean; style?: CSSProperties }) {
  return (
    <svg viewBox={word ? "0 0 423 646" : "0 0 423 503"} aria-hidden="true" style={{ height: size, width: "auto", display: "block", flex: "none", overflow: "visible", ...style }}>
      <g style={glow ? { filter: "drop-shadow(0 0 9px rgba(255,0,0,.75)) drop-shadow(0 0 30px rgba(255,0,0,.42))" } : undefined}>
        {glow ? <path d="M211.500 4 419 130V373L211.500 499 4 373V130Z" fill="#070405" /> : null}
        <path d={MARK_OUT} fill="#fff" fillRule="evenodd" />
        <path d={MARK_IN} fill="#FF0000" fillRule="evenodd" />
      </g>
      {word ? <path d={WORD} fill="#fff" fillRule="evenodd" /> : null}
    </svg>
  );
}

export function Logo({ size = 28, label = true }: { size?: number; label?: boolean }) {
  return (
    <div role="img" aria-label="OEV" style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <Mark size={size} />
      {label ? <svg viewBox="6 523 405 123" aria-hidden="true" style={{ height: Math.round(size * 0.5), width: "auto", display: "block" }}><path d={WORD} fill="#fff" fillRule="evenodd" /></svg> : null}
    </div>
  );
}

/** красный луч по диагонали — фон первого экрана, как на логотипе */
export function Beam({ style }: { style?: CSSProperties }) {
  return (
    <div aria-hidden="true" style={{ position: "absolute", pointerEvents: "none", width: 460, height: 150, transform: "rotate(-41deg)", ...style }}>
      <div style={{ position: "absolute", inset: 0, background: "radial-gradient(50% 50% at 50% 50%, rgba(255,0,0,.42), rgba(255,0,0,.12) 46%, transparent 72%)" }} />
      <div style={{ position: "absolute", left: 0, right: 0, top: "50%", height: 1, background: "linear-gradient(90deg, transparent, #FF1E0F 35%, #FF5A3C 50%, #FF1E0F 65%, transparent)" }} />
    </div>
  );
}

/** страница: чёрный фон, отступы прототипа; tabs — место под нижнее меню */
export function Screen({ children, tabs = false, narrow = false, fit = false, backdrop, style }: { children: ReactNode; tabs?: boolean; narrow?: boolean; fit?: boolean; backdrop?: ReactNode; style?: CSSProperties }) {
  useOpnCss();
  return (
    <div className={`blin-scroll opn-scroll${fit ? " opn-fitbox" : ""}`} style={{ position: "relative", height: "100%", overflowY: "auto", overflowX: "hidden", background: C.bg, color: C.text, fontFamily: C.font, fontSize: 15, lineHeight: 1.4, WebkitFontSmoothing: "antialiased" }}>
      {backdrop ? <div aria-hidden="true" style={{ position: "absolute", inset: 0, overflow: "hidden", pointerEvents: "none" }}>{backdrop}</div> : null}
      <div className={`opn-wrap${narrow ? " opn-narrow" : ""}${tabs ? " opn-with-tabs" : ""}${fit ? " opn-fit" : ""}`} style={{ position: "relative", boxSizing: "border-box", padding: `calc(12px + var(--blin-tg-pad-top, 0px) / var(--blin-scale, 1)) 16px ${tabs ? "calc(100px + max(env(safe-area-inset-bottom, 0px), var(--blin-tg-pad-bottom, 0px) / var(--blin-scale, 1)))" : "calc(24px + max(env(safe-area-inset-bottom, 0px), var(--blin-tg-pad-bottom, 0px) / var(--blin-scale, 1)))"}`, display: "flex", flexDirection: "column", gap: 8, ...style }}>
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

/** нижнее меню: плавающая скруглённая панель, активный раздел подсвечен */
export function TabBar() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  return (
    <nav aria-label="Разделы" className="opn-tabbar" style={{
      position: "fixed", left: 16, right: 16, bottom: "calc(12px + max(env(safe-area-inset-bottom, 0px), var(--blin-tg-pad-bottom, 0px) / var(--blin-scale, 1)))", zIndex: 20,
      maxWidth: 420, margin: "0 auto", boxSizing: "border-box", padding: 5, borderRadius: PILL, background: C.glass, boxShadow: `inset 0 0 0 1px ${C.line}`, fontFamily: C.font,
    }}>
      <div style={{ height: 54, display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))" }}>
      {TABS.map((t) => {
        const on = t.path === "/" ? pathname === "/" : pathname.startsWith(t.path);
        return (
          <button key={t.path} type="button" className="opn-tab" aria-current={on ? "page" : undefined} onClick={() => { if (!on) navigate(t.path); }}
            style={{ appearance: "none", border: 0, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 3, padding: 0,
              borderRadius: PILL, background: on ? C.card3 : "transparent", fontSize: 11, fontWeight: 600, fontFamily: C.font,
              color: on ? C.text : C.dim }}>
            <Icon name={t.icon} size={20} color={on ? C.redText : "currentColor"} />
            {t.label}
          </button>
        );
      })}
      </div>
    </nav>
  );
}

type BtnKind = "white" | "dark" | "outline" | "gray" | "ghost";
export function Btn({ children, kind = "white", onClick, disabled, h = 54, style, icon }: {
  children: ReactNode; kind?: BtnKind; onClick?: () => void; disabled?: boolean; h?: number; style?: CSSProperties; icon?: string;
}) {
  const look: Record<BtnKind, CSSProperties> = {
    white: { background: C.text, color: "#000" },
    gray: { background: "#E4E3E8", color: "#000" },
    dark: { background: C.card, color: C.text, boxShadow: `inset 0 0 0 1px ${C.line}` },
    outline: { background: "transparent", color: C.text, boxShadow: `inset 0 0 0 1px ${C.text}` },
    ghost: { background: "transparent", color: C.dim },
  };
  return (
    <button type="button" className="opn-press opn-btn" disabled={disabled} onClick={onClick}
      style={{ appearance: "none", border: 0, cursor: disabled ? "default" : "pointer", width: "100%", height: h, borderRadius: PILL,
        display: "flex", alignItems: "center", justifyContent: "center", gap: 8, fontFamily: C.font, fontSize: h >= 54 ? 16 : 15,
        fontWeight: 700, letterSpacing: "-0.01em", whiteSpace: "nowrap", opacity: disabled ? 0.45 : 1, ...look[kind], ...style }}>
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
        cursor: onClick ? "pointer" : "default", padding: "14px 16px", borderRadius: R, background: C.card, boxShadow: `inset 0 0 0 1px ${C.line}`, ...style }}>
      {children}
    </Tag>
  );
}

export function Badge({ children, tone = "red", style }: { children: ReactNode; tone?: "red" | "dark" | "green" | "light"; style?: CSSProperties }) {
  const t = { red: { background: C.redSoft, color: C.redText }, dark: { background: C.card2, color: C.text }, green: { background: C.card2, color: C.text }, light: { background: C.text, color: "#000" } }[tone];
  return <span style={{ display: "inline-flex", alignItems: "center", height: 24, padding: "0 10px", borderRadius: PILL, fontSize: 12, fontWeight: 600, whiteSpace: "nowrap", ...t, ...style }}>{children}</span>;
}

/** отметка «работает»: маленькая белая точка */
export function Live({ color = C.text }: { color?: string }) {
  return <span className="opn-live" aria-hidden="true" style={{ width: 7, height: 7, flex: "none", background: color, borderRadius: "50%" }} />;
}

/** сегменты (как «Телефон / Компьютер / ТВ», «1 мес / 6 мес») */
export function Seg<T extends string | number>({ items, value, onChange, h = 40 }: { items: { id: T; label: ReactNode; hint?: string }[]; value: T; onChange: (v: T) => void; h?: number }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))`, gap: 4, padding: 4, borderRadius: 18, background: "transparent", boxShadow: `inset 0 0 0 1px ${C.line}` }}>
      {items.map((it) => {
        const on = it.id === value;
        return (
          <button key={String(it.id)} type="button" onClick={() => onChange(it.id)}
            style={{ appearance: "none", border: 0, cursor: "pointer", minHeight: h, borderRadius: 14, padding: "4px 6px", fontFamily: C.font, fontSize: 13, fontWeight: 600,
              background: on ? C.text : "transparent", color: on ? "#000" : C.muted, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", lineHeight: 1.2 }}>
            {it.label}
            {it.hint ? <span style={{ fontSize: 11, fontWeight: 500, color: on ? "#3A3940" : C.faint }}>{it.hint}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

export function Switch({ on, onChange, disabled }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} disabled={disabled} onClick={() => onChange(!on)}
      style={{ appearance: "none", border: 0, cursor: disabled ? "default" : "pointer", width: 48, height: 26, borderRadius: PILL, padding: 3, flex: "none",
        background: on ? C.red : "#3A3940", transition: "background-color .2s", opacity: disabled ? 0.5 : 1 }}>
      <span style={{ display: "block", width: 20, height: 20, borderRadius: "50%", background: "#fff", transform: `translateX(${on ? 22 : 0}px)`, transition: "transform .15s" }} />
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
      <span style={{ width: 24, height: 30, flex: "none", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <Icon name={icon} size={20} />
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
        style={{ appearance: "none", border: 0, padding: 0, background: "transparent", position: "relative", flex: `0 1 ${imageHeight}px`, minHeight: 56, cursor: "pointer", overflow: "hidden" }}>
        {image ? <img src={image} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", opacity: 0.9 }} /> : null}
        <span aria-hidden="true" style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(0,0,0,0.2) 0%, rgba(5,4,6,0) 55%, rgba(5,4,6,.8) 100%)" }} />
      </button>
      <div className="opn-sp-panel" style={{ flex: "1 0 auto", position: "relative", marginTop: -28, borderRadius: "28px 28px 0 0", background: C.card, borderTop: `1px solid ${C.line}`, padding: "10px 16px calc(22px + max(env(safe-area-inset-bottom, 0px), var(--blin-tg-pad-bottom, 0px) / var(--blin-scale, 1)))", animation: "opnSheet .45s cubic-bezier(.16,1,.3,1) both" }}>
        <div aria-hidden="true" className="opn-handle" style={{ width: 36, height: 4, borderRadius: PILL, background: "#55545C", margin: "0 auto 16px" }} />
        <CloseX onClose={onClose} />
        {children}
      </div>
    </div>
  );
}

export function H1({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return <div style={{ fontSize: 30, fontWeight: 700, letterSpacing: "-0.02em", lineHeight: 1.1, ...style }}>{children}</div>;
}
export function H2({ children, right, style }: { children: ReactNode; right?: ReactNode; style?: CSSProperties }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, ...style }}>
      <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: "-0.015em", lineHeight: 1.15 }}>{children}</div>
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
    <div className="opn-kv" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "12px 0", borderBottom: last ? "none" : `1px solid ${C.line}` }}>
      <span style={{ fontSize: 14, color: C.muted }}>{k}</span>
      <span style={{ fontSize: 14, fontWeight: 600, color: vColor || C.text, textAlign: "right" }}>{v}</span>
    </div>
  );
}

export function Toast({ text }: { text: string }) {
  if (!text) return null;
  return (
    <div style={{ position: "fixed", left: 16, right: 16, bottom: "calc(96px + max(env(safe-area-inset-bottom, 0px), var(--blin-tg-pad-bottom, 0px) / var(--blin-scale, 1)))", zIndex: 50, display: "flex", justifyContent: "center", pointerEvents: "none" }}>
      <div style={{ padding: "10px 18px", borderRadius: PILL, background: C.text, color: "#000", fontSize: 14, fontWeight: 600, fontFamily: C.font, }}>{text}</div>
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
      <div className="opn-sheet-panel" style={{ position: "relative", maxHeight: "88vh", overflowY: "auto", borderRadius: "28px 28px 0 0", background: C.card, borderTop: `1px solid ${C.line}`, padding: "10px 16px calc(22px + max(env(safe-area-inset-bottom, 0px), var(--blin-tg-pad-bottom, 0px) / var(--blin-scale, 1)))", animation: "opnSheet .4s cubic-bezier(.16,1,.3,1) both", fontSize: 15, lineHeight: 1.4 }}>
        <div aria-hidden="true" className="opn-handle" style={{ width: 36, height: 4, borderRadius: PILL, background: "#55545C", margin: "0 auto 16px" }} />
        <CloseX onClose={onClose} />
        {title ? <div style={{ fontSize: 24, fontWeight: 700, letterSpacing: "-0.015em", marginBottom: 8 }}>{title}</div> : null}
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

/** «− 3 +»: число устройств */
export function Stepper({ value, min, max, onChange, size = 36 }: { value: number; min: number; max: number; onChange: (n: number) => void; size?: number }) {
  const btn = (label: string, text: string, off: boolean, to: number) => (
    <button type="button" aria-label={label} className="opn-press" disabled={off} onClick={() => onChange(to)}
      style={{ appearance: "none", border: 0, padding: 0, cursor: off ? "default" : "pointer", width: size, height: size, borderRadius: "50%", background: "transparent", boxShadow: `inset 0 0 0 1px ${off ? C.line : "rgba(255,255,255,.34)"}`,
        color: off ? C.faint : C.text, opacity: off ? 0.6 : 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <Icon name={text} size={16} />
    </button>
  );
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 10, flex: "none" }}>
      {btn("Меньше устройств", "minus", value <= min, Math.max(min, value - 1))}
      <span aria-live="polite" style={{ fontSize: 18, fontWeight: 600, minWidth: 24, textAlign: "center" }}>{value}</span>
      {btn("Больше устройств", "plus", value >= max, Math.min(max, value + 1))}
    </span>
  );
}

/** круглая «назад» (на компьютере и в браузере; в Telegram есть системная) */
export function BackBtn({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" aria-label="Назад" className="opn-press" onClick={onClick}
      style={{ appearance: "none", border: 0, cursor: "pointer", width: 36, height: 36, flex: "none", borderRadius: "50%", background: "transparent", boxShadow: `inset 0 0 0 1px ${C.line}`, color: C.text,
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
      <div style={{ flex: 1, minWidth: 0, fontSize: 24, fontWeight: 700, letterSpacing: "-0.015em", lineHeight: 1.15 }}>{title}</div>
      {right}
    </div>
  );
}

export const PAD_TOP = "var(--blin-tg-pad-top, 0px) / var(--blin-scale, 1)";
export const PAD_BOTTOM = "max(env(safe-area-inset-bottom, 0px), var(--blin-tg-pad-bottom, 0px) / var(--blin-scale, 1))";
