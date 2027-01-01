// Зимнее оформление поверх приложения: снег + украшения в стиле проекта.
// Включается в админке (Настройки → Проект → «Зимнее оформление»), см. utils/winter.ts.
// Слой не ловит нажатия (pointer-events: none) и лежит ниже окон (шторки/модалки — zIndex 40+).
import React, { useEffect, useRef } from "react";
import { PROJECT_ID } from "../utils/brand";
import { useWinter } from "../utils/winter";

type FlakeKind = "comic" | "soft" | "dot" | "crystal";
type Look = {
  kind: FlakeKind;
  count: number; // снежинок на 400×800
  size: [number, number];
  speed: [number, number]; // px/с
  wind: number; // px/с вбок
  colors: string[]; // цвет снежинки (первый — основной)
  tintShare?: number; // доля снежинок вторым+ цветом
  ink?: string; // обводка (комикс)
  glow?: string; // свечение кристаллов
  decor?: "icicles" | "garland" | "frost" | "streetfrost" | null;
};

// у каждого проекта свой снег — по его теме
const LOOKS: Record<string, Look> = {
  // Готэм: «комиксные» хлопья с чернильной обводкой и сосульки сверху
  gotham: { kind: "comic", count: 46, size: [2.2, 5.2], speed: [34, 74], wind: 8, colors: ["#FFFFFF", "#DCE3FF"], tintShare: 0.25, ink: "#0B0B16", decor: "icicles" },
  // нуар-улица ночью: косой снег на ветру, часть хлопьев в тёплом свете фонаря, иней по углам
  noir: { kind: "soft", count: 70, size: [1.2, 3.6], speed: [55, 115], wind: 38, colors: ["#FFFFFF", "#FFD39A"], tintShare: 0.22, decor: "streetfrost" },
  // OEV: строгий минимализм — белые точки, изредка красные, без украшений
  oev: { kind: "dot", count: 40, size: [1.1, 2.6], speed: [18, 42], wind: 5, colors: ["#FFFFFF", "#FF3B30"], tintShare: 0.14, decor: null },
  // ЛЯМ200 (светлая тема): медные кристаллы-снежинки
  frost: { kind: "crystal", count: 26, size: [4.5, 9.5], speed: [22, 48], wind: 6, colors: ["#C99A68", "#E2BE96"], tintShare: 0.35, glow: "rgba(255,250,245,0.9)", decor: null },
  // FGN: минимализм — светящиеся точки, как частицы фона (немного зелёных)
  fgn: { kind: "dot", count: 40, size: [1.1, 2.6], speed: [18, 42], wind: 5, colors: ["#FFFFFF", "#5BF29A"], tintShare: 0.18, decor: null },
};

export function winterLook(pid: string = PROJECT_ID): Look {
  if (pid === "fgn") return LOOKS.fgn;
  if (pid === "hustler") return LOOKS.noir;
  if (pid === "ovpn" || pid === "ovpntest") return LOOKS.oev;
  if (pid === "lyam200" || pid === "lyam") return LOOKS.frost;
  return LOOKS.gotham; // batman, rvpn и общий дизайн
}

type Flake = { x: number; y: number; r: number; vy: number; vx: number; ph: number; c: string; rot: number; vr: number };

function Snow({ look }: { look: Look }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0, h = 0, dpr = 1;
    let flakes: Flake[] = [];
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    const make = (top: boolean): Flake => {
      const r = rnd(look.size[0], look.size[1]);
      const k = (r - look.size[0]) / Math.max(0.01, look.size[1] - look.size[0]); // крупные ближе — быстрее
      const tinted = Math.random() < (look.tintShare || 0) && look.colors.length > 1;
      return {
        x: rnd(-20, w + 20), y: top ? rnd(-h * 0.15, -6) : rnd(0, h),
        r, vy: look.speed[0] + (look.speed[1] - look.speed[0]) * (0.35 + 0.65 * k) * rnd(0.85, 1.15),
        vx: look.wind * rnd(0.6, 1.3), ph: rnd(0, Math.PI * 2),
        c: tinted ? look.colors[1 + Math.floor(Math.random() * (look.colors.length - 1))] : look.colors[0],
        rot: rnd(0, Math.PI), vr: rnd(-0.6, 0.6),
      };
    };
    const resize = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = cv.clientWidth; h = cv.clientHeight;
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      const n = Math.round(look.count * (w * h) / (400 * 800) * (reduce ? 0.5 : 1));
      flakes = Array.from({ length: Math.max(12, n) }, () => make(false));
    };
    const crystal = (f: Flake) => {
      ctx.save();
      ctx.translate(f.x, f.y); ctx.rotate(f.rot);
      ctx.strokeStyle = f.c; ctx.lineWidth = Math.max(0.9, f.r / 6); ctx.lineCap = "round";
      ctx.shadowColor = look.glow || "rgba(190,220,255,0.8)"; ctx.shadowBlur = 6;
      for (let i = 0; i < 6; i++) {
        ctx.rotate(Math.PI / 3);
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -f.r);
        ctx.moveTo(0, -f.r * 0.55); ctx.lineTo(f.r * 0.28, -f.r * 0.78);
        ctx.moveTo(0, -f.r * 0.55); ctx.lineTo(-f.r * 0.28, -f.r * 0.78);
        ctx.stroke();
      }
      ctx.restore();
    };
    const draw = (f: Flake) => {
      if (look.kind === "crystal") return crystal(f);
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      if (look.kind === "comic") {
        ctx.fillStyle = f.c; ctx.fill();
        ctx.lineWidth = 1.3; ctx.strokeStyle = look.ink || "#000"; ctx.stroke();
        // блик как в комиксе
        ctx.beginPath(); ctx.arc(f.x - f.r * 0.35, f.y - f.r * 0.35, f.r * 0.28, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(255,255,255,0.95)"; ctx.fill();
      } else if (look.kind === "dot") {
        ctx.fillStyle = f.c; ctx.shadowColor = f.c; ctx.shadowBlur = 8 + f.r * 2; ctx.fill(); ctx.shadowBlur = 0;
      } else {
        const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r * 1.6);
        g.addColorStop(0, f.c); g.addColorStop(0.55, f.c + "CC"); g.addColorStop(1, f.c + "00");
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r * 1.6, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill();
      }
    };
    let raf = 0, last = 0, t = 0;
    const step = (now: number) => {
      const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
      last = now; t += dt;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        f.y += f.vy * dt;
        f.x += (f.vx + Math.sin(t * 1.3 + f.ph) * (look.kind === "soft" ? 10 : 16)) * dt;
        f.rot += f.vr * dt;
        if (f.y - f.r * 2 > h || f.x < -40 || f.x > w + 40) {
          flakes[i] = make(true);
          if (look.wind > 20) flakes[i].x = rnd(-w * 0.4, w); // ветер сносит вправо — подсыпаем слева
          continue;
        }
        draw(f);
      }
      raf = requestAnimationFrame(step);
    };
    const onVis = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) { last = 0; raf = requestAnimationFrame(step); }
    };
    resize();
    raf = requestAnimationFrame(step);
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [look]);
  return <canvas ref={ref} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />;
}

/** сосульки в комикс-стиле: белые с чернильной обводкой по нижнему краю */
function Icicles({ ink }: { ink: string }) {
  // повторяющийся кусок 120px: снежная шапка + сосульки разной длины (контур — только снизу, без швов между кусками)
  const edge = "M120 11C114 11 113 14 110 14C107 14 106 31 104 31C102 31 101 14 97 14C92 14 90 12 85 13C82 14 81 23 79 23C77 23 76 14 72 13C66 12 62 15 58 14C55 14 54 40 51.5 40C49 40 48 15 44 14C39 13 36 11 31 13C28 14 27 25 25 25C23 25 22 14 18 13C13 12 9 15 6 14C3 13 2 11 0 11";
  return (
    <svg aria-hidden width="100%" height="46" style={{ position: "absolute", top: 0, left: 0, display: "block" }}>
      <defs>
        <pattern id="wIcicle" width="120" height="46" patternUnits="userSpaceOnUse">
          <path d={`M0 -2H120V11${edge.slice(edge.indexOf("C"))}Z`} fill="#FFFFFF" />
          <path d={edge} fill="none" stroke={ink} strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M53 18L51.5 33M105.5 17L104.5 26M26 16L25.3 21" stroke="#B9CBFF" strokeWidth="1.5" strokeLinecap="round" />
        </pattern>
      </defs>
      <rect x="0" y="0" width="100%" height="46" fill="url(#wIcicle)" />
    </svg>
  );
}

/** гирлянда над экраном: провисающий провод и лампочки (красные / белые / золотые), мигают */
function Garland() {
  const colors = ["#FF3B3B", "#FFF4D6", "#FFC53D"];
  const bulbs: { x: number; y: number; c: string; d: number }[] = [];
  const span = 100, sag = 22;
  for (let i = 0; i < 4; i++) {
    for (let j = 1; j < 5; j++) {
      const tt = j / 5;
      bulbs.push({ x: i * span + tt * span, y: 6 + 4 * sag * tt * (1 - tt), c: colors[(i * 4 + j) % 3], d: ((i * 4 + j) % 5) * 0.35 });
    }
  }
  const wire = Array.from({ length: 4 }, (_, i) => `M${i * span} 6 Q${i * span + span / 2} ${6 + 2 * sag} ${(i + 1) * span} 6`).join(" ");
  return (
    <svg aria-hidden viewBox="0 0 400 40" preserveAspectRatio="none" width="100%" height="40" style={{ position: "absolute", top: 0, left: 0, display: "block", overflow: "visible" }}>
      <style>{`@keyframes wBulb{0%,100%{opacity:1}50%{opacity:.35}} .wb{animation:wBulb 1.8s ease-in-out infinite}`}</style>
      <path d={wire} fill="none" stroke="#1A1A1A" strokeWidth="1.6" />
      {bulbs.map((b, i) => (
        <g key={i} transform={`translate(${b.x} ${b.y})`}>
          <rect x="-1.6" y="-1" width="3.2" height="3" rx="0.6" fill="#2B2B2B" />
          <ellipse className="wb" style={{ animationDelay: `${b.d}s`, filter: `drop-shadow(0 0 4px ${b.c})` }} cx="0" cy="6" rx="3.6" ry="5" fill={b.c} />
        </g>
      ))}
    </svg>
  );
}

export default function WinterLayer() {
  const on = useWinter();
  if (!on) return null;
  const look = winterLook();
  return (
    <div aria-hidden data-winter style={{ position: "fixed", inset: 0, zIndex: 30, pointerEvents: "none", overflow: "hidden" }}>
      {look.decor === "frost" && (
        <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(196,222,255,0.22) 0%, rgba(196,222,255,0.06) 90px, transparent 170px), radial-gradient(120px 120px at 0 100%, rgba(196,222,255,0.16), transparent), radial-gradient(120px 120px at 100% 100%, rgba(196,222,255,0.16), transparent)" }} />
      )}
      {look.decor === "streetfrost" && (
        <div style={{ position: "absolute", inset: 0, background: "radial-gradient(160px 140px at 0 0, rgba(235,242,255,0.20), transparent 70%), radial-gradient(160px 140px at 100% 0, rgba(235,242,255,0.20), transparent 70%), radial-gradient(180px 150px at 0 100%, rgba(235,242,255,0.16), transparent 70%), radial-gradient(180px 150px at 100% 100%, rgba(235,242,255,0.16), transparent 70%)" }} />
      )}
      <Snow look={look} />
      {look.decor === "icicles" && <Icicles ink={look.ink || "#0B0B16"} />}
      {look.decor === "garland" && <Garland />}
    </div>
  );
}
