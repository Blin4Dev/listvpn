// OPN: сброс ключа — через заявку в поддержку (логика: src/app/components/KeyResetFlow.tsx), вид — шторка OPN.
import KeyResetFlow, { type KeyResetUI } from "./KeyResetFlow";
import { Btn, C, Sheet } from "./opn";
import { useTgBack } from "./noir";

const UI: KeyResetUI = {
  Sheet: ({ title, onClose, children }) => <Sheet title={title} onClose={onClose}>{children}</Sheet>,
  Button: ({ primary, disabled, onClick, children }) => <Btn kind={primary ? "white" : "dark"} h={primary ? 54 : 50} disabled={disabled} onClick={onClick}>{children}</Btn>,
  muted: C.muted, text: C.text, danger: C.redText, ok: C.green,
  field: { background: C.card2, border: "1px solid rgba(255,255,255,0.08)", borderRadius: 18, color: C.text },
  textStyle: { fontSize: 14, color: C.muted },
};

export default function ReissueKey({ onClose, onDone }: { onClose: () => void; onDone?: () => void }) {
  useTgBack(onClose);
  return <KeyResetFlow ui={UI} onClose={onClose} onDone={onDone} />;
}
