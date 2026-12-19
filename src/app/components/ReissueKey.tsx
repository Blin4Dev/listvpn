// Сброс ключа — через заявку в поддержку (логика: components/KeyResetFlow.tsx).
import KeyResetFlow, { type KeyResetUI } from "./KeyResetFlow";
import { N, NoirButton, NoirSheet } from "./noir";

const UI: KeyResetUI = {
  Sheet: ({ title, onClose, children }) => <NoirSheet title={title} onClose={onClose}>{children}</NoirSheet>,
  Button: ({ primary, disabled, onClick, children }) => <NoirButton primary={primary} disabled={disabled} onClick={onClick}>{children}</NoirButton>,
  muted: N.muted, text: N.text, danger: N.red, ok: "#22C55E",
  field: { background: "rgba(255,255,255,0.05)", border: `1px solid ${N.cardBorder}`, borderRadius: 16 },
};

export default function ReissueKey({ onClose, onDone }: { onClose: () => void; onDone?: () => void }) {
  return <KeyResetFlow ui={UI} onClose={onClose} onDone={onDone} />;
}
