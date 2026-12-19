import React from "react";
import { useNavigate } from "react-router-dom";
import { useSmartBack } from "../utils/navigation";
import { useTgBack } from "../components/noir";
import { Btn, C, H1, IMG, KV, Muted, SheetPage, dateRu, fmtMult } from "../components/opn";
import { useOpnData } from "../components/opnData";

// OPN: П11 «Если не продлить» — что пропадёт и что напишет бот за 3 дня до конца

export default function IfNotRenew() {
  const navigate = useNavigate();
  const goBack = useSmartBack("/profile");
  useTgBack(goBack);
  const { opn, sub, autopay } = useOpnData();
  const r = opn.raffle;
  const bonus = r.enabled && r.mult > 1;

  return (
    <SheetPage image={IMG.panamera} onClose={goBack} imageHeight={200}>
      <H1 style={{ fontSize: 26 }}>Если не продлить</H1>
      <Muted style={{ marginTop: 6 }}>
        {autopay
          ? "Отдельной кнопки отмены нет: автопродление выключается переключателем в Профиле. Оплаченный срок работает до конца."
          : "Сами мы ничего не списываем: подписка просто закончится в срок. Оплаченный срок работает до конца."}
      </Muted>
      <div style={{ marginTop: 14, padding: "0 14px", borderRadius: 18, background: C.card2 }}>
        <KV k="Доступ" v={sub?.until ? `до ${dateRu(sub.until)}` : "—"} />
        {autopay ? <KV k="Автопродление" v={autopay.enabled && autopay.method ? `спишем ${autopay.next_charge_at ? dateRu(autopay.next_charge_at) : "накануне"}` : autopay.enabled ? "включится при оплате" : "выключено"} /> : null}
        <KV k="После срока" v="ключ хранится 7 дней" />
        {r.enabled ? <KV k="Бонус за продление" v={bonus ? `сбросится до ${fmtMult(r.levels[0] || 1)}` : "начнётся заново"} vColor={bonus ? C.redText : undefined} /> : null}
        {r.enabled && r.count ? <KV k="Номера в розыгрыше" v="выбывают" vColor={C.redText} /> : null}
        {opn.club.enabled ? <KV k={opn.club.title.replace(/^Закрытый клуб\s*/i, "Клуб ")} v="закроется" vColor={C.redText} last /> : null}
      </div>
      <Muted style={{ fontSize: 12, fontWeight: 600, margin: "14px 0 6px" }}>Бот напомнит сообщением за 3 дня до конца:</Muted>
      <div style={{ padding: 14, borderRadius: 18, background: C.card2, fontSize: 14, lineHeight: 1.45 }}>
        Через 3 дня заканчивается подписка OPN. {autopay?.enabled && autopay.method
          ? `Автопродление включено — спишем ${autopay.next_charge_at ? dateRu(autopay.next_charge_at) : "накануне"}.`
          : "Автопродление выключено — сами ничего не спишем."}
        {bonus ? ` Если не продлить, бонус ${fmtMult(r.mult)} сбросится до ${fmtMult(r.levels[0] || 1)}.` : ""}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 16 }}>
        <Btn onClick={() => navigate("/subscription/extend", { replace: true })}>Продлить сейчас</Btn>
        <Btn kind="ghost" h={44} onClick={goBack} style={{ color: C.muted }}>Вернуться в профиль</Btn>
      </div>
    </SheetPage>
  );
}
