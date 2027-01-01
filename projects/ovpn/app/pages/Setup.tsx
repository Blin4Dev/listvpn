import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { fetchAppLink, openDeepLink, tgWebApp } from "../utils/api";
import { APP_META, appsFor, detectDeviceKind, installUrl, type AppKind, type DeviceKind } from "../utils/apps";
import { useSmartBack } from "../utils/navigation";
import { useTgBack } from "../components/noir";
import { useAppError } from "../components/ErrorModal";
import { copyText } from "../components/SubLinkBox";
import { Btn, C, Card, H1, IMG, Icon, Live, Muted, Screen, Seg, Sheet, Toast, plural } from "../components/opn";
import { RegionSteps } from "../components/SetupSheet";
import { useOpnData } from "../components/opnData";

// OEV: П4 «Подключение за 30 секунд» — устройство, система, приложение, ключ в 1 клик

type Kind = "phone" | "pc" | "tv";
const KINDS: { id: Kind; label: string }[] = [
  { id: "phone", label: "Телефон" },
  { id: "pc", label: "Компьютер" },
  { id: "tv", label: "Телевизор" },
];
const OS: Record<Kind, { id: DeviceKind; label: string; hint?: string }[]> = {
  phone: [{ id: "ios", label: "iPhone", hint: "телефон Apple" }, { id: "android", label: "Другой телефон", hint: "Samsung, Xiaomi и др." }],
  pc: [{ id: "windows", label: "Windows" }, { id: "macos", label: "Mac" }, { id: "linux", label: "Linux" }],
  tv: [{ id: "android_tv", label: "Android TV", hint: "и приставки Google TV" }],
};
const kindOf = (d: DeviceKind): Kind => (d === "android_tv" ? "tv" : d === "ios" || d === "android" ? "phone" : "pc");
const storeName = (d: DeviceKind) => (d === "ios" || d === "macos" ? "App Store" : d === "android" || d === "android_tv" ? "Google Play" : "Скачать");

function openExternal(url: string) {
  const wa = tgWebApp();
  if (wa?.openLink) wa.openLink(url);
  else window.open(url, "_blank", "noopener,noreferrer");
}

export default function Setup() {
  const navigate = useNavigate();
  const goBack = useSmartBack("/");
  const [region, setRegion] = useState(false); // «Нет приложения в русском App Store?» — как сменить регион
  useTgBack(region ? () => setRegion(false) : goBack);
  const { showError } = useAppError();
  const { opn } = useOpnData();
  const [device, setDevice] = useState<DeviceKind>(() => detectDeviceKind());
  const kind = kindOf(device);
  const apps = appsFor(device).filter((a): a is Exclude<AppKind, "other"> => a !== "other");
  const [app, setApp] = useState<Exclude<AppKind, "other">>(apps.includes("happ") ? "happ" : apps[0]);
  useEffect(() => { if (!apps.includes(app)) setApp(apps.includes("happ") ? "happ" : apps[0]); }, [device]); // eslint-disable-line react-hooks/exhaustive-deps
  const [toast, setToast] = useState("");
  const [busy, setBusy] = useState(false);
  const title = APP_META[app].title.replace("Incy", "INCY");
  const store = installUrl(app, device);

  const add = async () => {
    if (busy) return;
    setBusy(true);
    try {
      openDeepLink(await fetchAppLink(app));
    } catch (e) {
      showError(e instanceof Error ? e.message : "Не получилось получить ключ");
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    try {
      const r = await fetchAppLink("other");
      if (await copyText(r.link)) {
        setToast("Ключ скопирован");
        window.setTimeout(() => setToast(""), 2000);
      }
    } catch (e) {
      showError(e instanceof Error ? e.message : "Не получилось получить ключ");
    }
  };

  return (
    <Screen narrow>
      <Card style={{ padding: 0, height: 108, position: "relative", overflow: "hidden" }}>
        <img src={IMG.router} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
        <div style={{ position: "relative", display: "flex", justifyContent: "space-between", padding: 10, gap: 8 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 7, height: 28, padding: "0 10px", borderRadius: 999, background: C.bg, fontSize: 13, fontWeight: 600, color: C.green }}>
            <Live /> Ключ готов{opn.servers ? ` · ${opn.servers} ${plural(opn.servers, "сервер", "сервера", "серверов")}` : ""}
          </span>
          <button type="button" onClick={() => navigate("/", { replace: true })}
            style={{ appearance: "none", border: 0, cursor: "pointer", height: 28, padding: "0 10px", borderRadius: 999, background: C.bg, color: C.text, fontSize: 13, fontWeight: 600, fontFamily: C.font }}>
            В кабинет →
          </button>
        </div>
      </Card>
      <H1 style={{ fontSize: 26, marginTop: 8 }}>Подключение за 30 секунд</H1>
      <Muted style={{ fontSize: 15 }}>{opn.raffle.enabled && opn.raffle.count > 0 ? "Твои номера уже в реестре розыгрыша. " : ""}Где будешь пользоваться?</Muted>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8, marginTop: 4 }}>
        {KINDS.map((k) => {
          const on = k.id === kind;
          return (
            <button key={k.id} type="button" className="opn-press" onClick={() => setDevice(OS[k.id][0].id)}
              style={{ appearance: "none", border: 0, cursor: "pointer", height: 70, borderRadius: 18, fontFamily: C.font, fontSize: 13, fontWeight: 600,
                background: on ? "#160507" : C.card, color: on ? C.text : C.muted, boxShadow: `inset 0 0 0 ${on ? 1.5 : 1}px ${on ? C.red : C.line}`,
                display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 6 }}>
              <Icon name={k.id} size={24} />
              {k.label}
            </button>
          );
        })}
      </div>
      {OS[kind].length > 1 ? (
        <Seg items={OS[kind].map((o) => ({ id: o.id, label: o.label, hint: o.hint }))} value={device} onChange={setDevice} h={44} />
      ) : null}

      <Card style={{ padding: 14 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
          <span style={{ fontSize: 14, color: C.muted }}>Приложение</span>
          <div style={{ minWidth: 150 }}>
            <Seg items={apps.map((a) => ({ id: a, label: APP_META[a].title.replace("Incy", "INCY").replace("Koala Clash", "Koala") }))} value={app} onChange={setApp} h={30} />
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 0 10px" }}>
          <span style={{ width: 24, height: 24, flex: "none", borderRadius: "50%", background: C.card2, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 600 }}>1</span>
          <span style={{ flex: 1, fontSize: 15, fontWeight: 500 }}>Скачай {title}{store ? ` ${storeName(device) === "Скачать" ? "" : `в ${storeName(device)}`}` : ""}</span>
          {store ? (
            <button type="button" className="opn-press" onClick={() => openExternal(store)}
              style={{ appearance: "none", border: 0, cursor: "pointer", height: 34, padding: "0 12px", borderRadius: 999, background: C.card2, color: C.text, fontSize: 13, fontWeight: 600, fontFamily: C.font, whiteSpace: "nowrap" }}>
              {storeName(device)}
            </button>
          ) : null}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "4px 0 12px" }}>
          <span style={{ width: 24, height: 24, flex: "none", borderRadius: "50%", background: C.card2, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 600 }}>2</span>
          <span style={{ flex: 1, fontSize: 15, fontWeight: 500 }}>Добавь ключ — он подставится сам</span>
        </div>
        <Btn disabled={busy} onClick={() => void add()}>Добавить ключ в {title} (1 клик)</Btn>
      </Card>

      <Card style={{ display: "flex", alignItems: "center", gap: 12, padding: 14 }}>
        <span style={{ flex: 1 }}>
          <span style={{ display: "block", fontSize: 15, fontWeight: 600 }}>Не добавилось?</span>
          <span style={{ display: "block", fontSize: 13, color: C.dim }}>Скопируй ключ и вставь вручную</span>
        </span>
        <div style={{ width: 160 }}><Btn kind="outline" h={42} onClick={() => void copy()} style={{ fontSize: 14 }}>Скопировать ключ</Btn></div>
      </Card>
      <Card onClick={() => (device === "ios" ? setRegion(true) : navigate("/subscription?howto=1"))} style={{ padding: 14, display: "flex", alignItems: "center", gap: 10 }}>
        <span style={{ flex: 1 }}>
          <span style={{ display: "block", fontSize: 15, fontWeight: 600 }}>{device === "ios" ? "Нет приложения в русском App Store?" : "Не получается?"}</span>
          <span style={{ display: "block", fontSize: 13, color: C.dim }}>{device === "ios" ? "Как сменить регион на США" : "Инструкция текстом, потом поддержка"}</span>
        </span>
        <span style={{ color: C.faint }}>›</span>
      </Card>
      <Btn kind="ghost" h={48} onClick={() => navigate("/", { replace: true })} style={{ color: C.text, marginTop: 10 }}>Всё подключил → Перейти в кабинет</Btn>
      {region ? (
        <Sheet title="Регион App Store" onClose={() => setRegion(false)}>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}><RegionSteps /></div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 16 }}>
            {store ? <Btn onClick={() => openExternal(store)}>Скачать {title} в App Store</Btn> : null}
            <Btn kind="dark" h={50} onClick={() => navigate("/support")} style={{ background: C.card2 }}>Не получилось — в поддержку</Btn>
          </div>
        </Sheet>
      ) : null}
      <Toast text={toast} />
    </Screen>
  );
}
