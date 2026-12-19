// OPN: переключатель «Автопродление» — по умолчанию выключен, включает только человек.
// Включил без сохранённого способа — способ сохранится при следующей оплате картой, SberPay или СБП.
import React, { useState } from "react";
import { useAppError } from "./ErrorModal";
import { C, Switch, dateRu, money } from "./opn";
import { setAutopay, useOpnData } from "./opnData";

export function autopaySubtitle(a: NonNullable<ReturnType<typeof useOpnData>["autopay"]>, until?: string | null, method?: string) {
  if (method === "tg_stars") return "Для Telegram Stars автопродления нет";
  if (!a.enabled) return until ? `Выключено · закончится ${dateRu(until)}` : "Выключено · включаешь только ты";
  if (a.method) {
    const when = a.next_charge_at ? ` ${dateRu(a.next_charge_at)}` : "";
    const sum = a.amount ? ` ${money(a.amount)}` : "";
    return `Включено · спишем${sum}${when} · ${a.method.title}`;
  }
  return "Включено · способ сохранится при оплате картой, SberPay или СБП";
}

export default function AutopayRow({ until, method, last = false, pad = "12px 0" }: { until?: string | null; method?: string; last?: boolean; pad?: string }) {
  const { autopay } = useOpnData();
  const { showError } = useAppError();
  const [busy, setBusy] = useState(false);
  if (!autopay) return null;
  const toggle = async (on: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      await setAutopay(on);
    } catch (e) {
      showError(e instanceof Error ? e.message : "Не получилось");
    } finally {
      setBusy(false);
    }
  };
  const warn = autopay.enabled && (autopay.fails || 0) > 0;
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: pad, borderBottom: last ? "none" : `1px solid ${C.line}` }}>
      <span style={{ minWidth: 0 }}>
        <span style={{ display: "block", fontSize: 15, fontWeight: 600 }}>Автопродление</span>
        <span style={{ display: "block", fontSize: 12, color: warn ? C.redText : C.dim }}>
          {warn ? "Последнее списание не прошло — повторим через 12 часов" : autopaySubtitle(autopay, until, method)}
        </span>
      </span>
      <Switch on={autopay.enabled} disabled={busy || method === "tg_stars"} onChange={(v) => void toggle(v)} />
    </div>
  );
}
