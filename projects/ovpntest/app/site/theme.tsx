// OEV: тема сайта — строгая: чёрный фон, белый текст, красный акцент (как в мини-приложении),
// логотип — белый и красный шестиугольники, за первым экраном — красные лучи.
import React from "react";
import { Mark } from "../components/opn";
import { BASE_C, BASE_T, BASE_VARS } from "./themeBase";

export * from "./themeBase";

const FONT = "'Manrope', system-ui, sans-serif";

export const C = {
  ...BASE_C,
  font: FONT,
  display: FONT,          // Manrope
  text: "#FFFFFF",
  green: "#FF4A43",      // акцент для текста
  greenDeep: "#FF0000",
  ok: "#FFFFFF",
  cardBg: "#0D0C0F",
  iconBg: "#17161A",
  danger: "#FF4A43",
};

export const VARS: Record<string, string> = {
  ...BASE_VARS,
  "--fs-page": "#050406",
  "--fs-deepest": "#030203",
  "--fs-deep": "#08070A",
  "--fs-card-lo": "#0A090C",
  "--fs-card": "#0D0C0F",
  "--fs-raise": "#17161A",
  "--fs-raise2": "#131216",
  "--fs-line": "#2A292F",
  "--fs-mut-rgb": "179, 178, 184",
  "--fs-mut2": "#A3A2A9",
  "--fs-mut3": "#82818A",
  "--fs-light": "#FFFFFF",
  "--fs-on-light": "#000000",
  "--fs-text2": "#E4E3E8",
  "--fs-acc-rgb": "255, 0, 0",
  "--fs-acc-hi": "#FF4A43",
  "--fs-acc-soft": "rgba(255, 0, 0, .16)",
  "--fs-acc-tint": "#160507",
  "--fs-ok-rgb": "255, 255, 255",
  "--fs-ok-bg": "#131216",
  "--fs-ok-bg2": "#17161A",
  "--fs-ok-line": "#3A3940",
  "--fs-ok-text": "#FFFFFF",
  "--fs-price-bg": "linear-gradient(135deg, #1A0507 0%, #0D0C0F 55%, #08070A 100%)",
  "--fs-primary": "#FF0000",
  "--fs-on-primary": "#FFFFFF",
  "--fs-primary-soft": "#FF0000",
  "--fs-primary-login": "#FF0000",
};

export const T = {
  ...BASE_T,
  name: "OEV",
  homeTitle: "OEV — сильный VPN для свободного интернета",
  heroEyebrow: "OEV · VPN-сервис",
  heroTitle: "Сильный VPN для свободного интернета",
  heroLead: "Выходите в сеть без ограничений: подключение в один клик, быстрые серверы и все устройства в одной подписке.",
  whyEyebrow: "Почему OEV",
  whyTitle: ["Ничего лишнего —", "только скорость"],
  planName: "OEV · VPN",
  tariffEyebrow: "OEV · Подписка",
  shareText: "Сильный и быстрый VPN — OEV",
};

export function Logo({ onClick }: { dot?: boolean; onClick?: (e: React.MouseEvent) => void }) {
  return (
    <a href="/" onClick={onClick} className="fs-logo ov" aria-label="OEV">
      <Mark size={30} />
      <span>OEV</span>
    </a>
  );
}

export function HeroArt() {
  return (
    <div className="fs-orb ov">
      <div className="ov-glow" />
      <div className="ov-frame">
        <Mark size="100%" word glow />
      </div>
    </div>
  );
}

/** красные лучи за первым экраном, растворяется в фоне */
export function Backdrop() {
  return <div className="ov-arena" aria-hidden />;
}

export const THEME_CSS = `
@font-face{font-family:'Manrope';font-style:normal;font-weight:200 800;font-display:swap;src:url(/assets/manrope-cyrillic-wght-normal.woff2) format('woff2');unicode-range:U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116}
@font-face{font-family:'Manrope';font-style:normal;font-weight:200 800;font-display:swap;src:url(/assets/manrope-latin-wght-normal.woff2) format('woff2');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}

.fs-logo.ov { display: inline-flex; align-items: center; gap: 10px; font-weight: 800; font-size: 20px; letter-spacing: .02em; color: #FFFFFF; }

.ov-arena { position: absolute; left: 0; right: 0; top: 0; height: 860px; z-index: 0; pointer-events: none;
  background: linear-gradient(to bottom, rgba(5,4,6,.78) 0%, rgba(5,4,6,.7) 45%, rgba(5,4,6,.95) 85%, #050406 100%),
              #050406 url(/assets/home-bg-poster.jpg) center 30% / cover no-repeat; }

/* заголовки */
.fs-h1, .fs-h2 { font-weight: 700; letter-spacing: -.02em; color: #FFFFFF; }
.fs-h1 { font-size: 46px; line-height: 1.06; }
.fs-lead { color: rgba(228,227,232,.8); }
.fs-eyebrow { color: rgba(255,255,255,.75); }
.fs-eyebrow::before { background: #FF0000; }

.fs-orb.ov { height: 470px; }
.ov-glow { position: absolute; width: 400px; height: 400px; border-radius: 50%;
  background: radial-gradient(circle, rgba(255,0,0,.34) 0%, rgba(255,0,0,.08) 45%, transparent 70%); filter: blur(6px); }
.ov-frame { position: relative; height: 340px; display: flex; justify-content: center; }
.fs-orb.ov .fs-pill.p1 { left: 0; top: 12%; }
.fs-orb.ov .fs-pill.p2 { right: 0; bottom: 14%; }
.fs-pill { background: rgba(13,12,15,.94); border-color: #2A292F; color: #FFFFFF; }

.fs-card { border-color: #212025; }
.fs-btn.white:hover, .fs-cbtn:not(.dark):hover:not(:disabled), .fs-try:hover:not(:disabled) { filter: brightness(1.12); opacity: 1; }
@media (max-width: 860px) {
  .fs-h1 { font-size: 34px; }
  .fs-orb.ov { height: 400px; }
  .ov-frame { height: 260px; }
  .ov-glow { width: 320px; height: 320px; }
  .ov-arena { height: 1000px; }
}
`;
