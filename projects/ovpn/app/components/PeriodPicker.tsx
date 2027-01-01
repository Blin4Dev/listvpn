import React from "react";
import type { TariffPeriod, TariffsResponse } from "../utils/api";
import { C, money, nb } from "./opn";
import { fullPrice, estimateTotal } from "./opnData";

/** выбор тарифа (срока) плитками: цена — за выбранное число устройств, со скидкой, в ₽ или ⭐ */
export default function PeriodPicker({ tariffs, periods, months, devices, percent, stars, onChange }: {
  tariffs?: TariffsResponse; periods: TariffPeriod[]; months: number; devices: number; percent: number; stars: boolean; onChange: (m: number) => void;
}) {
  return (
    <div role="group" aria-label="Срок подписки" style={{ display: "grid", gridTemplateColumns: `repeat(${Math.max(1, periods.length)}, minmax(0, 1fr))`, gap: 8, marginTop: 14 }}>
      {periods.map((p) => {
        const on = p.months === months;
        const price = estimateTotal(fullPrice(tariffs, p, devices, stars), percent);
        return (
          <button key={p.months} type="button" className="opn-press" aria-pressed={on} onClick={() => onChange(p.months)}
            style={{ appearance: "none", border: 0, cursor: "pointer", textAlign: "left", padding: "12px 10px", borderRadius: 18, fontFamily: C.font, color: C.text, minWidth: 0,
              background: on ? "#160507" : C.card2, boxShadow: `inset 0 0 0 1px ${on ? C.red : C.line}` }}>
            <div style={{ fontSize: 17, fontWeight: 600, whiteSpace: "nowrap" }}>{p.months}{nb}мес</div>
            <div style={{ fontSize: 13, color: on ? C.text : C.dim, marginTop: 8, whiteSpace: "nowrap" }}>{stars ? `${price}${nb}⭐` : money(price)}</div>
          </button>
        );
      })}
    </div>
  );
}
