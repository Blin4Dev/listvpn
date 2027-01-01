// FGN: сброс ключа — через заявку в поддержку (логика: src/app/components/KeyResetFlow.tsx).
import type { CSSProperties } from "react";
import KeyResetFlow, { type KeyResetUI } from "./KeyResetFlow";
import { C, FgnSheet, fgnButton } from "./fgn";

const secondary: CSSProperties = { ...fgnButton, background: "transparent", color: C.text, border: `1px solid ${C.cardBorder}` };

const UI: KeyResetUI = {
  Sheet: ({ title, onClose, children }) => <FgnSheet title={title} onClose={onClose}>{children}</FgnSheet>,
  Button: ({ primary, disabled, onClick, children }) => (
    <button type="button" className="blin-press" disabled={disabled} onClick={onClick}
      style={{ ...(primary ? fgnButton : secondary), opacity: disabled ? 0.5 : 1, cursor: disabled ? "default" : "pointer" }}>
      {children}
    </button>
  ),
  muted: "#9B9BA4", text: C.text, danger: C.danger, ok: C.green,
  field: { background: C.cardBg, border: `1px solid ${C.cardBorder}`, borderRadius: 16 },
  textStyle: { fontSize: 14.5 },
};

export default function ReissueKey({ onClose, onDone }: { onClose: () => void; onDone?: () => void }) {
  return <KeyResetFlow ui={UI} onClose={onClose} onDone={onDone} />;
}
