// «Как вставить ключ»: шаги + кнопка «Скопировать ключ» (сам ключ не показываем)
import React, { useEffect, useState } from "react";
import { C, FgnIcon, FgnSheet, fgnButton } from "./fgn";
import { copyText } from "./SubLinkBox";
import { fetchAppLink } from "../utils/api";

const STEPS = [
  "Скопируйте ключ кнопкой ниже.",
  "Откройте Happ, INCY или Koala Clash.",
  "Нажмите «+» и выберите «Вставить из буфера».",
  "Включите VPN, предварительно выбрав нужный сервер.",
];

const ghostBtn: React.CSSProperties = { ...fgnButton, height: 52, borderRadius: 16, background: "rgba(255,255,255,0.06)", border: "1px solid #2A2A30", color: "#FFFFFF", fontSize: 16, letterSpacing: 0, gap: 8 };
const mainBtn: React.CSSProperties = { ...fgnButton, height: 52, borderRadius: 16, background: "#F3F3F4", fontSize: 16, letterSpacing: 0, gap: 8 };

export default function KeyHowtoSheet({ onClose, onAdd }: { onClose: () => void; onAdd: () => void }) {
  const [link, setLink] = useState("");
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let alive = true;
    fetchAppLink("other")
      .then((r) => { if (alive) setLink(r.link); })
      .catch((e) => { if (alive) setErr(e instanceof Error ? e.message : "Не удалось получить ключ"); });
    return () => { alive = false; };
  }, []);
  const copy = async () => {
    if (!link) return;
    if (await copyText(link)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  };
  return (
    <FgnSheet title="Как вставить ключ" onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 4 }}>
        {STEPS.map((s, i) => (
          <div key={i} style={{ fontSize: 14, lineHeight: "20px", color: C.muted }}>
            <span style={{ color: C.text, fontWeight: 600 }}>{i + 1}.</span> {s}
          </div>
        ))}
      </div>
      {/* открывает «Куда добавить» (выбор устройства и приложения) */}
      <button type="button" className="blin-press" style={{ ...ghostBtn, marginTop: 20 }} onClick={onAdd}>
        <FgnIcon name="download" size={18} stroke={2} /> Добавить ключ в приложение
      </button>
      <button type="button" className="blin-press" disabled={!link} style={{ ...mainBtn, marginTop: 10, opacity: link ? 1 : 0.6 }} onClick={() => void copy()}>
        <FgnIcon name={copied ? "check" : "copy"} size={18} stroke={2} /> {copied ? "Скопировано" : link ? "Скопировать ключ" : "Получаем ключ…"}
      </button>
      {err ? <div style={{ marginTop: 10, fontSize: 13, color: C.danger, textAlign: "center" }}>{err}</div> : null}
    </FgnSheet>
  );
}
