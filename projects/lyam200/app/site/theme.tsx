// ЛЯМ200 VPN: тема сайта — светлая, под логотип: крем, коричневый металл, дорожки платы с узлами. Шрифт Manrope,
// справа на главной — логотип в карточке.
import React from "react";
import { CIRCUIT_BOLD } from "../components/lyamArt";
import { ArtPill, BASE_C, BASE_T, BASE_VARS } from "./themeBase";

export * from "./themeBase";

const FONT = "'Manrope', system-ui, sans-serif";

export const C = {
  ...BASE_C,
  font: FONT,
  display: FONT,
  text: "#3B2412",
  green: "#8A5322",      // акцент для текста
  greenDeep: "#7F4D1E",
  ok: "#4A7A3C",
  cardBg: "#FFFAF5",
  iconBg: "#F3E0CD",
  btn: "#7F4D1E",
  btnSoft: "#7F4D1E",
  btnText: "#FFF6EC",
  warn: "#A8610C",
  danger: "#B8382C",
};

export const VARS: Record<string, string> = {
  ...BASE_VARS,
  "--fs-page": "#FBEDE0",
  "--fs-deepest": "#F6E1CE",
  "--fs-deep": "#F8E8D9",
  "--fs-raise": "#F3E0CD",
  "--fs-raise2": "#F6E6D6",
  "--fs-line": "#E3C7AB",
  "--fs-mut2": "#7D5E45",
  "--fs-mut3": "#94755A",
  "--fs-light": "#3B2412",
  "--fs-text2": "#4A2F1A",
  "--fs-card-lo": "#FDF3EA",
  "--fs-card": "#FFFAF5",
  "--fs-mut-rgb": "92, 64, 42",
  "--fs-on-light": "#3B2412",
  "--fs-acc-rgb": "138, 83, 34",
  "--fs-acc-hi": "#C68C50",
  "--fs-acc-soft": "rgba(138, 83, 34, .12)",
  "--fs-acc-tint": "#F8E6D4",
  "--fs-ok-rgb": "74, 122, 60",
  "--fs-ok-bg": "#E6EFDD",
  "--fs-ok-bg2": "#D8E6CC",
  "--fs-ok-line": "#B4CDA3",
  "--fs-ok-text": "#355C29",
  "--fs-price-bg": "linear-gradient(135deg, #FFF8F1 0%, #F8E6D4 60%, #F1D5BA 100%)",
  "--fs-cta-bg": "#7F4D1E",
  "--fs-primary": "linear-gradient(118deg, #6E4318 0%, #85511F 100%)",
  "--fs-on-primary": "#FFF6EC",
  "--fs-primary-soft": "#7F4D1E",
  "--fs-primary-login": "#7F4D1E",
  "--fs-ink": "#3B2412",
  "--fs-ink-rgb": "107, 65, 23",
  "--fs-soft1": "#4A2F1A",
  "--fs-line3": "#EBD3BB",
  "--fs-float": "#FFFAF5",
  "--fs-chat": "rgba(255,250,245,.92)",
  "--fs-bub": "#F6E6D6",
  "--fs-chatbar": "#FFF6EC",
  "--fs-bad-bg": "#F8E3DC",
  "--fs-bad-line": "#E3B4A6",
  "--fs-bad-ic": "#F1CFC4",
  "--fs-bad-text": "#9A2F22",
  "--fs-note-bg": "#F9EBD0",
  "--fs-note-line": "#E3C68F",
  "--fs-note-ic": "#F1DBB0",
  "--fs-note-text": "#7A500C",
  "--fs-me-time": "rgba(255,246,236,.7)",
  "--fs-login-shadow": "0 30px 70px -20px rgba(107,65,23,.35)",
  "--fs-err": "#B8382C",
  "--fs-hover": "#F3E0CD",
};

export const T = {
  ...BASE_T,
  name: "ЛЯМ200 VPN",
  homeTitle: "ЛЯМ200 VPN — быстрый и надёжный VPN",
  heroEyebrow: "ЛЯМ200 · VPN-сервис",
  heroTitle: "Надёжный VPN на каждый день",
  heroLead: "Подключение в один клик, быстрые серверы и защита трафика — на телефоне, компьютере и телевизоре.",
  whyEyebrow: "Почему ЛЯМ200",
  whyTitle: ["Всё, что нужно от VPN,", "и ничего лишнего"],
  planName: "ЛЯМ200 · VPN",
  tariffEyebrow: "ЛЯМ200 · Подписка",
  shareText: "Быстрый и надёжный VPN — ЛЯМ200 VPN",
};

export function Logo({ onClick }: { dot?: boolean; onClick?: (e: React.MouseEvent) => void }) {
  return (
    <a href="/" onClick={onClick} className="fs-logo ly" aria-label="ЛЯМ200 VPN">
      <img src="/assets/home-logo.png" alt="" />
      <span>
        ЛЯМ200<b>VPN</b>
      </span>
    </a>
  );
}

export function HeroArt() {
  return (
    <div className="fs-orb ly">
      <div className="fs-ring" style={{ width: 400, height: 400, borderColor: "rgba(138,83,34,.18)" }} />
      <div className="fs-ring" style={{ width: 490, height: 490, borderColor: "rgba(138,83,34,.1)" }} />
      <div className="ly-glow" />
      <div className="ly-card">
        <img src="/assets/logo.png" alt="" />
      </div>
      <ArtPill pos="p1" icon="shield" color="#8A5322">Защищённое подключение</ArtPill>
      <ArtPill pos="p2" icon="devices" color="#4A7A3C">Все устройства в одной подписке</ArtPill>
    </div>
  );
}

/** дорожки из логотипа по углам первого экрана */
export function Backdrop() {
  return <div className="ly-sky" aria-hidden />;
}

export const THEME_CSS = `
@font-face{font-family:'Manrope';font-style:normal;font-weight:200 800;font-display:swap;src:url(/assets/manrope-cyrillic-wght-normal.woff2) format('woff2');unicode-range:U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116}
@font-face{font-family:'Manrope';font-style:normal;font-weight:200 800;font-display:swap;src:url(/assets/manrope-latin-wght-normal.woff2) format('woff2');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}

.fs-logo.ly { gap: 10px; font-size: 15px; font-weight: 800; letter-spacing: .06em; }
.fs-logo.ly img { width: 30px; height: 30px; object-fit: contain; }
.fs-logo.ly b { margin-left: 6px; color: #A8692F; font-weight: 800; }
.fs-foot .fs-logo.ly img { width: 24px; height: 24px; }

.ly-sky { position: absolute; left: 0; right: 0; top: 0; height: 900px; z-index: 0; pointer-events: none; opacity: .6;
  background: ${CIRCUIT_BOLD}; -webkit-mask-image: linear-gradient(to bottom, #000 70%, transparent); mask-image: linear-gradient(to bottom, #000 70%, transparent); }

.fs-h1, .fs-h2 { letter-spacing: -.02em; font-weight: 800; }
.fs-eyebrow::before { background: #A8692F; }

.fs-orb.ly { height: 460px; }
.ly-glow { position: absolute; width: 380px; height: 380px; border-radius: 50%;
  background: radial-gradient(circle, rgba(198,140,80,.45) 0%, rgba(198,140,80,.12) 45%, transparent 70%); filter: blur(6px); }
.ly-card { position: relative; width: 270px; height: 270px; border-radius: 36px; overflow: hidden;
  border: 1px solid #E3C7AB; box-shadow: 0 30px 70px -20px rgba(107,65,23,.45), 0 0 0 8px rgba(138,83,34,.07); background: #FBEDE0; }
.ly-card img { width: 100%; height: 100%; object-fit: cover; display: block; }
.fs-orb.ly .fs-pill.p1 { left: 0; top: 14%; }
.fs-orb.ly .fs-pill.p2 { right: -2%; bottom: 16%; }
.fs-pill { background: rgba(255,250,245,.96); border-color: #E3C7AB; color: #3B2412; box-shadow: 0 8px 24px -8px rgba(107,65,23,.35); }

.fs-card { border-color: #EBD3BB; }
:root { color-scheme: light; }
.fs-btn.white:hover, .fs-cbtn:not(.dark):hover:not(:disabled), .fs-try:hover:not(:disabled) { filter: brightness(1.12); opacity: 1; }
@media (max-width: 860px) {
  .fs-orb.ly { height: 400px; }
  .ly-card { width: 210px; height: 210px; border-radius: 28px; }
  .ly-glow { width: 300px; height: 300px; }
}
`;
