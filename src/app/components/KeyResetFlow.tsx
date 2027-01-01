// Сброс ключа через заявку: человек пишет причину → поддержка в панели одобряет (ключ сбрасывается)
// или отказывает с причиной. Логика общая, вид — у каждого проекта свой (Sheet / Button / цвета передаёт
// обёртка ReissueKey проекта).
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { createKeyReset, fetchKeyReset, fetchSubscriptionLinkSafe, type KeyResetRequest } from "../utils/api";
import { copyText } from "./SubLinkBox";

export type KeyResetUI = {
  Sheet: (p: { title: string; onClose: () => void; children: ReactNode }) => JSX.Element;
  Button: (p: { primary?: boolean; disabled?: boolean; onClick?: () => void; children: ReactNode }) => JSX.Element;
  muted: string; // основной серый текст
  text: string; // светлый текст
  danger: string; // цвет отказа
  ok: string; // цвет «одобрено»
  field: CSSProperties; // поле ввода причины
  textStyle?: CSSProperties; // абзацы
};

const DAY = 86400_000;

const toDate = (iso: string) => new Date(/Z$|[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`);

function fmt(iso?: string | null): string {
  if (!iso) return "";
  try {
    return toDate(iso).toLocaleString("ru-RU", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

export default function KeyResetFlow({ ui, onClose, onDone }: { ui: KeyResetUI; onClose: () => void; onDone?: () => void }) {
  const { Sheet, Button } = ui;
  const [req, setReq] = useState<KeyResetRequest | null | undefined>(undefined); // undefined — грузим
  const [form, setForm] = useState(false); // показать форму поверх отказа/одобрения
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetchKeyReset().then(setReq).catch(() => setReq(null));
  }, []);

  // одобрили недавно — покажем новый ключ
  const freshApproved = !!req && req.status === "approved" && !form &&
    Date.now() - toDate(req.decided_at || req.created_at).getTime() < 3 * DAY;
  useEffect(() => {
    if (!freshApproved) return;
    onDone?.();
    void fetchSubscriptionLinkSafe().then((l) => setLink(l || ""));
  }, [freshApproved]);

  const p: CSSProperties = { fontSize: 15, lineHeight: "22px", color: ui.muted, margin: 0, ...ui.textStyle };
  const box: CSSProperties = { ...ui.field, padding: "12px 14px", fontSize: 14, lineHeight: "20px", whiteSpace: "pre-wrap", wordBreak: "break-word" };

  const send = async () => {
    const v = reason.trim();
    if (v.length < 5) { setErr("Опишите причину подробнее — хотя бы пару слов"); return; }
    setBusy(true); setErr("");
    try {
      const r = await createKeyReset(v);
      setReq(r); setForm(false); setReason("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Не удалось отправить заявку");
    } finally {
      setBusy(false);
    }
  };

  if (req === undefined) {
    return <Sheet title="Сбросить ключ" onClose={onClose}><div style={{ ...p, padding: "18px 0" }}>Загружаем…</div></Sheet>;
  }

  if (req && req.status === "pending" && !form) {
    return (
      <Sheet title="Заявка на рассмотрении" onClose={onClose}>
        <p style={{ ...p, marginTop: 14 }}>
          Поддержка проверит заявку и ответит здесь и в боте. Обычно это занимает немного времени.
        </p>
        <div style={{ ...p, fontSize: 13, marginTop: 16, marginBottom: 6 }}>Ваша причина · {fmt(req.created_at)}</div>
        <div style={{ ...box, color: ui.text }}>{req.reason}</div>
        <div style={{ marginTop: 20 }}><Button onClick={onClose}>Закрыть</Button></div>
      </Sheet>
    );
  }

  if (freshApproved) {
    return (
      <Sheet title="Ключ сброшен" onClose={onClose}>
        <p style={{ ...p, marginTop: 14 }}>
          <span style={{ color: ui.ok }}>Заявку одобрили.</span> Старый ключ больше не работает — скопируйте новый и добавьте его в приложение на своих устройствах.
        </p>
        {link ? <div style={{ ...box, marginTop: 14, color: ui.muted, userSelect: "all", WebkitUserSelect: "all" }}>{link}</div> : null}
        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 16 }}>
          <Button primary disabled={!link} onClick={() => { void copyText(link).then((ok) => ok && setCopied(true)); }}>
            {copied ? "Скопировано" : "Скопировать ключ"}
          </Button>
          <Button onClick={() => setForm(true)}>Новая заявка</Button>
        </div>
      </Sheet>
    );
  }

  // форма заявки (и сверху — отказ по прошлой, если был)
  const rejected = req && req.status === "rejected" ? req : null;
  return (
    <Sheet title="Сбросить ключ" onClose={() => { if (!busy) onClose(); }}>
      {rejected ? (
        <div style={{ ...box, marginTop: 14, borderColor: ui.danger }}>
          <div style={{ color: ui.danger, fontWeight: 600, marginBottom: 4 }}>Прошлую заявку отклонили</div>
          <div style={{ color: ui.text }}>{rejected.reject_reason || "Причина не указана"}</div>
        </div>
      ) : null}
      <p style={{ ...p, marginTop: 14 }}>
        Старый ключ перестанет работать, а все устройства отвяжутся — новый нужно будет заново добавить в приложение.
        Напишите, почему нужен сброс: заявку рассмотрит поддержка.
      </p>
      <textarea
        value={reason}
        maxLength={1000}
        rows={4}
        placeholder="Например: ключ попал к посторонним"
        onChange={(e) => { setReason(e.target.value); setErr(""); }}
        style={{ ...ui.field, marginTop: 14, width: "100%", boxSizing: "border-box", padding: "12px 14px", resize: "none",
          fontSize: 15, lineHeight: "21px", color: ui.text, fontFamily: "inherit", outline: "none" }}
      />
      {err ? <div style={{ marginTop: 8, fontSize: 13, lineHeight: "18px", color: ui.danger }}>{err}</div> : null}
      <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 16 }}>
        <Button primary disabled={busy || reason.trim().length < 5} onClick={() => void send()}>
          {busy ? "Отправляем…" : "Отправить заявку"}
        </Button>
        <Button disabled={busy} onClick={onClose}>Отмена</Button>
      </div>
    </Sheet>
  );
}
