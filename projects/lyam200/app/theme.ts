import type { CSSProperties } from "react";

// ЛЯМ200: токены общих экранов — светлая тема под логотип (крем + коричневый)
export const T = {
  bg: "#FBEDE0",
  bgOuter: "#FBEDE0",
  surface: "#FFFAF5",
  surfaceRaised: "#F6E6D6",
  surfaceHover: "#F0DBC6",
  border: "#EBD3BB",
  borderStrong: "#DDBD9C",
  orange: "#7F4D1E",
  orangeBright: "#9A5B22",
  orangeDeep: "#6B4117",
  orangeSoft: "rgba(127, 77, 30, 0.12)",
  orangeGlow: "rgba(127, 77, 30, 0.3)",
  text: "#3B2412",
  textMuted: "#7D5E45",
  textDim: "#94755A",
  danger: "#B8382C",
  dangerSoft: "rgba(184, 56, 44, 0.1)",
  success: "#4A7A3C",
  successSoft: "rgba(74, 122, 60, 0.12)",
  info: "#9A5B22",
  infoSoft: "rgba(154, 91, 34, 0.14)",
  font: "'Manrope', system-ui, sans-serif",
  width: 402,
  radius: { sm: 12, md: 16, lg: 20, xl: 26, pill: 999 },
} as const;

export const btnReset: CSSProperties = {
  boxSizing: "border-box",
  WebkitTapHighlightColor: "transparent",
  touchAction: "manipulation",
  outline: "none",
  appearance: "none",
  WebkitAppearance: "none",
  fontFamily: T.font,
};

// оболочка страницы под макет 402px
export function pageFrame(extra?: CSSProperties): CSSProperties {
  return {
    position: "relative",
    boxSizing: "border-box",
    width: T.width,
    height: "100%",
    minHeight: "100%",
    margin: "0 auto",
    background: T.bg,
    fontFamily: T.font,
    overflow: "hidden",
    flexShrink: 0,
    color: T.text,
    WebkitFontSmoothing: "antialiased",
    ...extra,
  };
}

export function pageOuter(extra?: CSSProperties): CSSProperties {
  return {
    display: "flex",
    justifyContent: "center",
    alignItems: "stretch",
    width: "100%",
    height: "100%",
    background: T.bg,
    fontFamily: T.font,
    ...extra,
  };
}
