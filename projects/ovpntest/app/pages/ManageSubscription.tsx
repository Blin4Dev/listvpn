import React, { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import QRCode from "qrcode";
import { fetchAppLink, fetchTraffic, formatBytesRu, openTgLink, type TrafficInfo } from "../utils/api";
import { useTgBack } from "../components/noir";
import { copyText } from "../components/SubLinkBox";
import ReissueKey from "../components/ReissueKey";
import { Btn, C, Card, Col, Cols, H1, IMG, Icon, Muted, Row, Screen, Sheet, TabBar, Toast, dateRu, plural } from "../components/opn";
import { refreshOpn, useOpnData } from "../components/opnData";

// OPN: П7 «Подписка» — срок, трафик/устройства/серверы, ключ, QR, установка, устройства, сброс по заявке

function useSubLink(on = true) {
  const [link, setLink] = useState("");
  const [err, setErr] = useState("");
  useEffect(() => {
    if (!on) return;
    fetchAppLink("other").then((r) => setLink(r.link)).catch((e) => setErr(e instanceof Error ? e.message : "Не удалось получить ключ"));
  }, [on]);
  return { link, err };
}

const HOWTO = [
  "Скопируй ключ кнопкой ниже.",
  "Открой Happ, INCY или Koala Clash.",
  "Нажми «+» и выбери «Вставить из буфера».",
  "Включи VPN, выбрав нужный сервер.",
];

export default function ManageSubscription() {
  const navigate = useNavigate();
  const location = useLocation();
  const { opn, sub, subLoaded, devices, active, isTrial } = useOpnData();
  const [sheet, setSheet] = useState<null | "qr" | "howto" | "reissue">(null);
  const [toast, setToast] = useState("");
  const [traffic, setTraffic] = useState<TrafficInfo | null>(null);
  const { link } = useSubLink(active);
  useTgBack(sheet ? undefined : () => navigate("/"));

  useEffect(() => { refreshOpn(); void fetchTraffic().then(setTraffic); }, []);
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    if (q.get("setup") === "1") navigate("/setup", { replace: true });
    else if (q.get("howto") === "1") setSheet("howto");
  }, [location.search, navigate]);

  const say = (t: string) => { setToast(t); window.setTimeout(() => setToast(""), 2000); };
  const copy = async () => { if (link && (await copyText(link))) say("Ключ скопирован"); };
  const share = () => {
    if (!link) return;
    openTgLink(`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent("Держи ключ OPN — добавь его в Happ или INCY")}`);
  };
  const limit = Number(devices?.limit || sub?.key?.devices_limit || 0);
  const used = Number(devices?.used || 0);
  const limited = !!traffic?.available && Number(traffic.limit_bytes || 0) > 0;
  const closeSheet = () => { setSheet(null); if (location.search) navigate("/subscription", { replace: true }); };

  return (
    <Screen tabs>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <H1 style={{ fontSize: 30 }}>Подписка</H1>
        <button type="button" className="opn-press" onClick={() => navigate("/support")}
          style={{ appearance: "none", border: 0, cursor: "pointer", height: 36, padding: "0 14px", borderRadius: 999, background: C.card, color: C.text, fontSize: 14, fontWeight: 600, fontFamily: C.font, display: "flex", alignItems: "center", gap: 6 }}>
          <Icon name="chat" size={16} />Поддержка
        </button>
      </div>

      {!subLoaded ? <div style={{ height: 220, borderRadius: 26, background: C.card }} /> : !active ? (
        <Card style={{ padding: 18 }}>
          <div style={{ fontSize: 20, fontWeight: 700 }}>{sub?.expired_key || sub?.until ? "Подписка закончилась" : "Подписки пока нет"}</div>
          <Muted style={{ marginTop: 6 }}>
            {sub?.delete_at ? `Ключ сохранится до ${dateRu(sub.delete_at)} — продли, и всё заработает как раньше.` : "Оформи подписку — ключ придёт сразу, подключение за 30 секунд."}
          </Muted>
          <div style={{ marginTop: 14 }}>
            <Btn onClick={() => navigate(sub?.expired_key || sub?.until ? "/subscription/extend" : "/opn/pay?months=6")}>{sub?.expired_key || sub?.until ? "Продлить" : "Оформить"}</Btn>
          </div>
        </Card>
      ) : (
        <Cols>
          <Col>
          <Card style={{ padding: 14 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <img src={IMG.logo} alt="" style={{ width: 54, height: 54, borderRadius: 14, objectFit: "cover", flex: "none" }} />
              <div>
                <div style={{ fontSize: 17, fontWeight: 600 }}>{isTrial ? "Пробный период" : "Подписка OPN"}</div>
                <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: C.green }}>
                  <span style={{ width: 6, height: 6, borderRadius: "50%", background: C.green }} />Активна до {dateRu(sub?.until)}
                </div>
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8, marginTop: 12 }}>
              {[
                { v: limited ? formatBytesRu(Number(traffic?.used_bytes || 0)) : "∞", k: limited ? `из ${formatBytesRu(Number(traffic?.limit_bytes || 0))}` : "трафик" },
                { v: limit ? `${used} / ${limit}` : "—", k: "устройства" },
                { v: opn.servers ? String(opn.servers) : "—", k: plural(opn.servers || 5, "сервер", "сервера", "серверов") },
              ].map((s, i) => (
                <div key={i} style={{ padding: "10px 12px", borderRadius: 16, background: C.card2 }}>
                  <div style={{ fontSize: 20, fontWeight: 600, letterSpacing: "-0.02em" }}>{s.v}</div>
                  <div style={{ fontSize: 12, color: C.dim }}>{s.k}</div>
                </div>
              ))}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: sub?.key?.no_renew ? "1fr 1fr" : "1fr 1fr 1fr", gap: 8, marginTop: 10 }}>
              {sub?.key?.no_renew ? null : <Btn h={46} onClick={() => navigate("/subscription/extend")} style={{ fontSize: 14 }}>Продлить</Btn>}
              <Btn kind="outline" h={46} disabled={!link} onClick={() => void copy()} style={{ fontSize: 14 }}>Скопировать</Btn>
              <Btn kind="dark" h={46} disabled={!link} onClick={() => setSheet("qr")} style={{ fontSize: 14, background: C.card2 }}>QR-код</Btn>
            </div>
          </Card>
          </Col>
          <Col>
          <Card style={{ padding: 0, overflow: "hidden" }}>
            <Row icon="download" title="Добавить в приложение" right="Happ · INCY" onClick={() => navigate("/setup")} />
            <Row icon="play" title="Как вставить ключ" right="текстом" onClick={() => setSheet("howto")} />
            <Row icon="phone" title="Управление устройствами" right={limit ? `${used} из ${limit}` : undefined} onClick={() => navigate("/subscription/devices")} />
            {devices?.can_buy ? <Row icon="phone" title="Добавить устройства" onClick={() => navigate("/subscription/increase")} /> : null}
            <Row icon="share" title="Поделиться с другом" right={limit ? `до ${limit} ${plural(limit, "устройства", "устройств", "устройств")}` : undefined} onClick={share} />
            <Row icon="renew" title="Перевыпустить ключ" right="по заявке" onClick={() => setSheet("reissue")} last />
          </Card>
          <Card style={{ padding: 0, overflow: "hidden" }}>
            <Row icon="doc" title="История платежей" onClick={() => navigate("/history")} last />
          </Card>
          </Col>
        </Cols>
      )}

      {sheet === "qr" ? <QrSheet link={link} onClose={closeSheet} onCopy={() => void copy()} /> : null}
      {sheet === "howto" ? (
        <Sheet title="Как вставить ключ" onClose={closeSheet}>
          <HowtoInner onClose={closeSheet} />
          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 16 }}>
            <Btn disabled={!link} onClick={() => void copy()}>Скопировать ключ</Btn>
            <Btn kind="dark" h={50} onClick={() => navigate("/support")} style={{ background: C.card2 }}>Не получилось — в поддержку</Btn>
          </div>
        </Sheet>
      ) : null}
      {sheet === "reissue" ? <ReissueKey onClose={closeSheet} onDone={() => refreshOpn()} /> : null}
      <Toast text={toast} />
      {sheet ? null : <TabBar />}
    </Screen>
  );
}

function HowtoInner({ onClose }: { onClose: () => void }) {
  useTgBack(onClose);
  return (
    <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 12 }}>
      {HOWTO.map((s, i) => (
        <li key={i} style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
          <span style={{ flex: "none", width: 28, height: 28, borderRadius: "50%", background: C.card3, fontSize: 14, fontWeight: 600, display: "flex", alignItems: "center", justifyContent: "center" }}>{i + 1}</span>
          <span style={{ fontSize: 15, paddingTop: 3 }}>{s}</span>
        </li>
      ))}
    </ol>
  );
}

function QrSheet({ link, onClose, onCopy }: { link: string; onClose: () => void; onCopy: () => void }) {
  useTgBack(onClose);
  const [svg, setSvg] = useState("");
  useEffect(() => {
    if (!link) return;
    QRCode.toString(link, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#000000", light: "#FFFFFF" } }).then(setSvg).catch(() => setSvg(""));
  }, [link]);
  return (
    <Sheet title="QR-код подписки" onClose={onClose}>
      <Muted>Отсканируй код в приложении на другом устройстве — подписка добавится сама.</Muted>
      <div style={{ display: "flex", justifyContent: "center", padding: "16px 0" }}>
        <div style={{ width: 240, height: 240, borderRadius: 22, overflow: "hidden", background: "#fff", padding: 10, boxSizing: "border-box" }}>
          {svg ? <div style={{ width: "100%", height: "100%" }} dangerouslySetInnerHTML={{ __html: svg.replace("<svg", '<svg width="100%" height="100%"') }} /> : null}
        </div>
      </div>
      <Btn onClick={onCopy}>Скопировать ключ</Btn>
    </Sheet>
  );
}
