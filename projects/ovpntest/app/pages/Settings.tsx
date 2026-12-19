import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTgBack } from "../components/noir";
import { C, Card, Muted, Row, Screen, TitleBar } from "../components/opn";
import { useSmartBack } from "../utils/navigation";
import { fetchMe, isTelegram, openTgLink, type AppUser } from "../utils/api";
import { tgUser } from "../utils/telegram";
import { APP_VERSION, BRAND_NAME, CHANNEL_URL } from "../utils/brand";

// OPN: «Аккаунт и документы» (из Профиля)

const label: React.CSSProperties = { fontSize: 13, color: C.dim, padding: "14px 4px 6px" };

export default function Settings() {
  const navigate = useNavigate();
  const goBack = useSmartBack("/profile");
  useTgBack(goBack);
  const [user, setUser] = useState<AppUser | null>(null);
  useEffect(() => { void fetchMe().then(setUser); }, []);

  const tg = tgUser();
  const inTg = isTelegram();
  const avatarUrl = tg?.photo_url || "";
  const tgName = [tg?.first_name, tg?.last_name].filter(Boolean).join(" ").trim();
  const primaryName = inTg
    ? (tgName || (user?.username ? `@${user.username}` : "Пользователь"))
    : (user?.email || (user?.username ? `@${user.username}` : "Пользователь"));
  const initial = (tgName || user?.username || user?.email || "O").trim().charAt(0).toUpperCase();
  const secondary = [user?.username && inTg && primaryName !== `@${user.username}` ? `@${user.username}` : "", user?.id != null ? `ID ${user.id}` : ""].filter(Boolean).join(" · ");

  return (
    <Screen narrow>
      <TitleBar title="Аккаунт и документы" onBack={goBack} />

      <Card style={{ display: "flex", alignItems: "center", gap: 14, padding: 16, marginTop: 8 }}>
        <div style={{ width: 56, height: 56, flex: "none", borderRadius: "50%", overflow: "hidden", background: C.card2,
          display: "flex", alignItems: "center", justifyContent: "center", fontSize: 22, fontWeight: 700 }}>
          {avatarUrl ? <img src={avatarUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} onError={(e) => { e.currentTarget.style.display = "none"; }} /> : initial}
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 18, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{primaryName}</div>
          {secondary ? <div style={{ fontSize: 13, color: C.dim }}>{secondary}</div> : null}
        </div>
      </Card>

      <div style={label}>Аккаунт</div>
      <Card style={{ padding: 0, overflow: "hidden" }}>
        <Row icon="doc" title="История платежей" sub="Платежи и операции" onClick={() => navigate("/history")} />
        <Row icon="lock" title="Безопасность" sub="Способы входа и привязки" onClick={() => navigate("/security")} last />
      </Card>

      <div style={label}>Поддержка и документы</div>
      <Card style={{ padding: 0, overflow: "hidden" }}>
        <Row icon="chat" title="Поддержка" sub="Ответим в чате" onClick={() => navigate("/support")} />
        <Row icon="doc" title="Договор оферты" onClick={() => navigate("/legal/offer")} />
        <Row icon="shield" title="Политика конфиденциальности" onClick={() => navigate("/legal/privacy")} last={!CHANNEL_URL} />
        {CHANNEL_URL ? <Row icon="send" title="Наш канал" onClick={() => openTgLink(CHANNEL_URL)} last /> : null}
      </Card>

      <Muted style={{ textAlign: "center", color: C.faint, paddingTop: 20 }}>{BRAND_NAME}, версия {APP_VERSION}</Muted>
    </Screen>
  );
}
