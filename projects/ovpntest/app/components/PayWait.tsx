// OPN: «Ожидаем оплату» → «Готово, номера в реестре». Опрашивает статус платежа.
import React, { useEffect, useState } from "react";
import { fetchPaymentStatus, markPaymentSeen, notifySubscriptionChanged, openPayUrl, openStarsInvoice } from "../utils/api";
import { Btn, C, H1, IMG, Muted, SheetPage, plural } from "./opn";
import { refreshOpn } from "./opnData";
import type { PendingPayment } from "./PaymentSheet";

export default function PayWait({ payment, coupons, onClose, onDone }: { payment: PendingPayment; coupons?: number; onClose: () => void; onDone: () => void }) {
  const [phase, setPhase] = useState<"pending" | "paid" | "failed">("pending");

  useEffect(() => {
    let alive = true;
    let timer = 0;
    const poll = async () => {
      try {
        const s = await fetchPaymentStatus(payment.paymentId);
        if (!alive) return;
        if (s.status === "paid") {
          setPhase("paid");
          void markPaymentSeen(payment.paymentId);
          notifySubscriptionChanged();
          refreshOpn();
          return;
        }
        if (s.status === "failed") { setPhase("failed"); return; }
      } catch { /* сеть — повторим */ }
      timer = window.setTimeout(poll, 2000);
    };
    void poll();
    return () => { alive = false; window.clearTimeout(timer); };
  }, [payment.paymentId]);

  const reopen = () => {
    if (payment.invoiceLink) void openStarsInvoice(payment.invoiceLink);
    else if (payment.payUrl) openPayUrl(payment.payUrl);
  };

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 40, overflowY: "auto", background: C.bg }}>
      <SheetPage image={IMG.card} onClose={phase === "paid" ? onDone : onClose} imageHeight={300}>
        {phase === "pending" ? (
          <>
            <H1>Ожидаем оплату</H1>
            <Muted style={{ marginTop: 8 }}>Заверши оплату в открывшемся окне — подписка включится сама, как только деньги дойдут. Обычно это несколько секунд.</Muted>
            <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 20 }}>
              {payment.payUrl || payment.invoiceLink ? <Btn onClick={reopen}>Открыть оплату снова</Btn> : null}
              <Btn kind="ghost" h={44} onClick={onClose}>Отмена</Btn>
            </div>
          </>
        ) : phase === "paid" ? (
          <>
            <H1>Готово, подписка активна</H1>
            <Muted style={{ marginTop: 8 }}>
              {coupons ? `+${coupons} ${plural(coupons, "номер", "номера", "номеров")} уже в реестре розыгрыша. ` : ""}Осталось добавить ключ в приложение — это 30 секунд.
            </Muted>
            <div style={{ marginTop: 20 }}><Btn onClick={onDone}>Подключить</Btn></div>
          </>
        ) : (
          <>
            <H1>Оплата не прошла</H1>
            <Muted style={{ marginTop: 8 }}>Деньги не списаны. Попробуй ещё раз или выбери другой способ.</Muted>
            <div style={{ marginTop: 20 }}><Btn onClick={onClose}>Попробовать снова</Btn></div>
          </>
        )}
      </SheetPage>
    </div>
  );
}
