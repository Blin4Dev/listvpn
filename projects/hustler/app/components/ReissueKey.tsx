// Hustler: сброс ключа — через заявку в поддержку (логика: src/app/components/KeyResetFlow.tsx).
import KeyResetFlow, { type KeyResetUI } from "./KeyResetFlow";
import { NoirButton, NoirSheet } from "./noir";
import { O } from "./hustler";

const UI: KeyResetUI = {
  Sheet: ({ title, onClose, children }) => <NoirSheet title={title} onClose={onClose}>{children}</NoirSheet>,
  Button: ({ primary, disabled, onClick, children }) => <NoirButton primary={primary} disabled={disabled} onClick={onClick}>{children}</NoirButton>,
  muted: O.muted, text: O.text, danger: O.danger || O.red, ok: O.green,
  field: { background: "rgba(255,255,255,0.06)", border: `1px solid ${O.border}`, borderRadius: 16 },
};

export default function ReissueKey({ onClose, onDone }: { onClose: () => void; onDone?: () => void }) {
  return <KeyResetFlow ui={UI} onClose={onClose} onDone={onDone} />;
}
