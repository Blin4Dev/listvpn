import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { openTgLink } from "../utils/api";
import { loadReferral, peekReferral, type ReferralData } from "../utils/referral";
import { useTgBack } from "../components/noir";
import { Badge, Btn, C, Card, Col, Cols, H1, Muted, Row, Screen, TabBar, dateRu, plural } from "../components/opn";
import { useOpnData } from "../components/opnData";
import AutopayRow from "../components/AutopayRow";

// OPN: П9 «Профиль» — реферальный баланс, пригласить друга (+купоны), продление, поддержка

export default function Profile() {
  const navigate = useNavigate();
  useTgBack(() => navigate("/"));
  const { opn, sub, active, autopay } = useOpnData();
  const [data, setData] = useState<ReferralData | null>(() => peekReferral());
  useEffect(() => { void loadReferral(true).then(setData).catch(() => { /* кэш */ }); }, []);

  const balance = Number(data?.partner_balance || 0);
  const link = data?.link || "";
  const rate = data?.level ? Math.round(Number(data.level.rate) * (Number(data.level.rate) <= 1 ? 100 : 1)) : 0;
  const lvlNum = data?.levels && data.level ? Math.max(1, data.levels.findIndex((l) => l.key === data.level!.key) + 1) : 1;
  const friend = opn.raffle.enabled ? opn.raffle.friend : 0;
  const text = "Подключайся к OPN — быстрый интернет без тормозов";
  const send = () => { if (link) openTgLink(`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`); };
  return (
    <Screen tabs>
      <H1 style={{ fontSize: 30 }}>Профиль</H1>

      <Cols>
      <Col>
      <Card style={{ padding: 16 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <span style={{ fontSize: 13, color: C.muted }}>Реферальный баланс</span>
          {rate ? <Badge tone="dark">Уровень {lvlNum} · {rate}%</Badge> : null}
        </div>
        <div style={{ fontSize: 52, fontWeight: 600, letterSpacing: "-0.04em", lineHeight: 1.15, marginTop: 4 }}>
          {Math.round(balance).toLocaleString("ru-RU")}<span style={{ fontSize: 34, color: C.dim, marginLeft: 6 }}>₽</span>
        </div>
        <Muted style={{ marginTop: 4 }}>С оплат приглашённых друзей. Вывести на карту или списать бонусами при продлении.</Muted>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 14 }}>
          <Btn h={48} onClick={() => navigate("/referral")} style={{ fontSize: 15 }}>Вывести</Btn>
          <Btn kind="dark" h={48} onClick={() => navigate("/referral/levels")} style={{ fontSize: 15, background: C.card2 }}>Уровни и награды</Btn>
        </div>
      </Card>
      <Card style={{ padding: 16 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <span style={{ fontSize: 17, fontWeight: 600 }}>Пригласи друга</span>
          {friend ? <Badge>+{friend} {plural(friend, "купон", "купона", "купонов")}</Badge> : null}
        </div>
        <Muted style={{ marginTop: 4 }}>
          Друг попробует OPN бесплатно. {friend ? `Тебе — +${friend} ${plural(friend, "купон", "купона", "купонов")} за его оплату и процент` : "Тебе — процент"} на реферальный баланс.
        </Muted>
        <div style={{ marginTop: 12 }}>
          <Btn kind="dark" h={46} icon="send" disabled={!link} onClick={send} style={{ fontSize: 15, background: C.card2 }}>Отправить другу</Btn>
        </div>
        {friend ? <Muted style={{ textAlign: "center", fontSize: 12, color: C.faint, marginTop: 10 }}>Купоны — только за оплату друга</Muted> : null}
      </Card>

      </Col>
      <Col>
      <Card style={{ padding: 0, overflow: "hidden" }}>
        {autopay && active ? <AutopayRow until={sub?.until} pad="12px 14px" /> : null}
        <div style={{ display: autopay && active ? "none" : "flex", alignItems: "center", gap: 12, padding: "12px 14px", borderBottom: `1px solid ${C.line}` }}>
          <span style={{ flex: 1 }}>
            <span style={{ display: "block", fontSize: 15, fontWeight: 600 }}>Продление</span>
            <span style={{ display: "block", fontSize: 12, color: C.dim }}>
              {active ? `Вручную — сами не спишем · до ${dateRu(sub?.until)}` : "Подписки сейчас нет"}
            </span>
          </span>
          <button type="button" className="opn-press" onClick={() => navigate(active ? "/subscription/extend" : "/")}
            style={{ appearance: "none", border: 0, cursor: "pointer", height: 32, padding: "0 12px", borderRadius: 999, background: C.text, color: "#000", fontSize: 13, fontWeight: 600, fontFamily: C.font }}>
            {active ? "Продлить" : "Оформить"}
          </button>
        </div>
        {active ? <Row icon="info" title="Что будет, если не продлить" onClick={() => navigate("/subscription/auto")} /> : null}
        <Row icon="gift" title="Промокод или подарок" onClick={() => navigate("/promocode")} />
        <Row icon="chat" title="Написать в поддержку" onClick={() => navigate("/support")} />
        <Row icon="user" title="Аккаунт и документы" onClick={() => navigate("/settings")} last />
      </Card>
      </Col>
      </Cols>
      <TabBar />
    </Screen>
  );
}
