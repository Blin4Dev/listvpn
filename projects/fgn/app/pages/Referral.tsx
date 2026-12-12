// FGN: «Реферальная программа» (переопределение src/app/pages/Referral.tsx), макеты 53 и 54 («Мои заявки»).
// Заголовок 31/700 по центру в две строки, три карточки (радиус 16, отступы 16): баланс + «Вывести деньги»,
// активные друзья + чипы + «Пригласить друга», «Заработано всего» зелёным; ниже три тёмные кнопки 54.
import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useSmartBack } from "../utils/navigation";
import { SBP_PHONE_RE, appFetch, fetchWithdrawals, formatSbpPhone, openTgLink, requestWithdraw, type WithdrawMethod, type Withdrawal } from "../utils/api";
import { formatDateRu } from "../utils/date";
import { copyText } from "../components/SubLinkBox";
import { BRAND_NAME } from "../utils/brand";
import { loadReferral, patchReferral, peekReferral, type RefSlug, type ReferralData } from "../utils/referral";
import { C, FgnHeader, FgnIcon, FgnPage, FgnSheet, fgnButton, fgnInput } from "../components/fgn";

const MUTED = "#9B9BA4";
const LABEL = "#6E6E78";
const CARD_BG = "#141416";
const CARD_BORDER = "#2A2A30";
const TEXT = "#F4F4F5";
const GREEN = "#3EE08A";
const RED = "#FF6B6B";
const BTN = "#F3F3F4";

type Sheet = null | "withdraw" | "requests" | "free" | "gift" | "slug" | "links";

/** «1 120 ₽»: группы по 3 цифры неразрывным пробелом (ru-RU не группирует 4 знака) */
const rub = (n: number) => `${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ")} ₽`;
const pct = (n: number) => `${n % 1 ? n.toFixed(1).replace(".", ",") : Math.round(n)}%`;

function plural(n: number, one: string, few: string, many: string) {
  const a = n % 10, b = n % 100;
  if (a === 1 && b !== 11) return one;
  if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return few;
  return many;
}

const card: React.CSSProperties = {
  borderRadius: 16,
  border: `1px solid ${CARD_BORDER}`,
  background: CARD_BG,
  boxSizing: "border-box",
  flexShrink: 0,
};
const label: React.CSSProperties = { fontSize: 12, lineHeight: "16px", color: MUTED };
const big: React.CSSProperties = {
  marginTop: 3.5,
  fontSize: 38,
  fontWeight: 700,
  lineHeight: "40px",
  letterSpacing: "-0.01em",
  whiteSpace: "nowrap",
  fontVariantNumeric: "tabular-nums",
};
const lightBtn: React.CSSProperties = { ...fgnButton, height: 52, background: BTN, fontSize: 16, fontWeight: 500, letterSpacing: 0 };
const darkBtn: React.CSSProperties = {
  ...fgnButton,
  height: 54,
  borderRadius: 16,
  background: CARD_BG,
  border: `1px solid ${CARD_BORDER}`,
  color: TEXT,
  fontSize: 16,
  fontWeight: 500,
  letterSpacing: 0,
  boxSizing: "border-box",
};

/** заглушка на месте цифры, пока грузятся данные */
function Sk({ w, h }: { w: number; h: number }) {
  return (
    <span
      aria-hidden
      className="blin-skeleton"
      style={{ display: "inline-block", width: w, maxWidth: "100%", height: Math.round(h * 0.72), borderRadius: 8, verticalAlign: "middle" }}
    />
  );
}

/** строка «Заработано всего … 6 340 ₽»: 32 по высоте, 14.5 */
function Row({ name, value }: { name: string; value: React.ReactNode }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, height: 32, fontSize: 14.5, whiteSpace: "nowrap" }}>
      <span style={{ color: MUTED }}>{name}</span>
      <span style={{ color: TEXT, fontVariantNumeric: "tabular-nums" }}>{value}</span>
    </div>
  );
}

/** иконка «копировать» 15×15, как в макете */
function CopyIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 15 15" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ display: "block", flexShrink: 0 }}>
      <path d="M3.25 10.25h-.5a2 2 0 0 1-2-2v-5.5a2 2 0 0 1 2-2h5.5a2 2 0 0 1 2 2v.5" />
      <rect x="4.75" y="4.75" width="9.5" height="9.5" rx="2" />
    </svg>
  );
}

export default function Referral() {
  const goBack = useSmartBack("/");
  const navigate = useNavigate();
  // сразу последние известные данные (кэш), свежие — фоном
  const [data, setData] = useState<ReferralData | null>(() => peekReferral());
  const [sheet, setSheet] = useState<Sheet>(null);
  const [copied, setCopied] = useState(false);

  const load = async (force = true) => {
    try {
      setData(await loadReferral(force));
    } catch {
      setData((d) => d || { partner_balance: 0, referrals_count: 0, active_count: 0, earned_total: 0, earned_month: 0 });
    }
  };
  useEffect(() => { void load(); }, []);

  const balance = Number(data?.partner_balance || 0);
  const earnedTotal = Number(data?.earned_total || 0);
  const earnedMonth = Number(data?.earned_month || 0);
  const active = Number(data?.active_count || 0);
  const invited = Number(data?.referrals_count || 0);
  const friends = Array.isArray(data?.friends) ? data!.friends! : [];
  const link = data?.link || "";
  const level = data?.level;
  const slugs: RefSlug[] = Array.isArray(data?.slugs) ? data!.slugs! : [];
  const slugMax = Number(data?.slug_max || 5);
  // ответ сервера после добавления/удаления: обновить список, основную ссылку и кэш
  const applySlugs = (r: { slug?: string | null; slugs?: RefSlug[]; link?: string | null }) => {
    const patch: Partial<ReferralData> = { slug: r.slug ?? null, slugs: r.slugs || [], ...(r.link ? { link: r.link } : {}) };
    patchReferral(patch);
    setData((d) => ({ ...(d || {}), ...patch }));
  };

  // кнопка с иконкой «копировать»: копируем реф. ссылку; если буфер недоступен — открываем «поделиться»
  const invite = async () => {
    if (!link) return;
    if (await copyText(link)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
      return;
    }
    const text = `Пользуюсь ${BRAND_NAME} — подключайся по моей ссылке`;
    openTgLink(`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`);
  };

  const fade = (i: number): React.CSSProperties => ({ animation: `fgnFade 0.35s ease ${0.04 * i}s both` });
  const v = (node: React.ReactNode, w: number, h = 20) => (data ? node : <Sk w={w} h={h} />);

  return (
    <FgnPage>
      <FgnHeader title="" onBack={goBack} btnStyle={{ background: CARD_BG, borderColor: CARD_BORDER }} />

      <div style={{ marginTop: 24, flexShrink: 0, textAlign: "center", fontSize: 31, fontWeight: 700, lineHeight: "36px", letterSpacing: "-0.015em", color: TEXT }}>
        Реферальная
        <br />
        программа
      </div>
      <div style={{ marginTop: 8, flexShrink: 0, minHeight: 20, textAlign: "center", fontSize: 14, lineHeight: "20px", color: MUTED }}>
        {level ? `Ваш уровень ${level.name}, ${pct(level.rate)}` : data ? " " : <Sk w={170} h={16} />}
      </div>

      {/* баланс */}
      <div style={{ ...card, ...fade(0), marginTop: 16, padding: "16px 16px 0" }}>
        <div style={label}>Доступно к выводу</div>
        <div style={{ ...big, color: TEXT }}>{v(rub(balance), 150, 40)}</div>
        <Row name="Заработано всего" value={v(rub(earnedTotal), 60, 18)} />
        <Row name="За этот месяц" value={v(`${earnedMonth >= 0 ? "+" : "−"}${rub(Math.abs(earnedMonth))}`, 60, 18)} />
        <button type="button" className="blin-press" onClick={() => setSheet("withdraw")} style={{ ...lightBtn, marginTop: 12.5 }}>
          Вывести деньги
        </button>
        <button
          type="button"
          onClick={() => setSheet("requests")}
          style={{
            appearance: "none",
            display: "block",
            width: "100%",
            margin: 0,
            padding: "11.5px 0 17.5px",
            background: "transparent",
            border: "none",
            fontFamily: C.font,
            fontSize: 14,
            lineHeight: "20px",
            color: MUTED,
            textAlign: "center",
            cursor: "pointer",
          }}
        >
          Мои заявки
        </button>
      </div>

      {/* друзья */}
      <div style={{ ...card, ...fade(1), marginTop: 12, padding: "16px 16px 15px" }}>
        <div style={label}>Активных друзей</div>
        <div style={{ ...big, color: TEXT }}>{v(active, 60, 40)}</div>
        <div style={{ fontSize: 14.5, lineHeight: "20px", color: MUTED }}>
          {v(<>из {invited} {plural(invited, "приглашённого", "приглашённых", "приглашённых")}</>, 130, 16)}
        </div>
        {friends.length ? (
          <div style={{ marginTop: 12.5, display: "flex", flexWrap: "wrap", rowGap: 8, columnGap: 7 }}>
            {friends.map((f, i) => (
              <span
                key={i}
                style={{
                  height: 26,
                  padding: "0 13px",
                  borderRadius: 13,
                  border: `1px solid ${CARD_BORDER}`,
                  boxSizing: "border-box",
                  display: "inline-flex",
                  alignItems: "center",
                  fontSize: 12,
                  lineHeight: "16px",
                  color: MUTED,
                  whiteSpace: "nowrap",
                  maxWidth: "100%",
                  overflow: "hidden",
                }}
              >
                {f.name}&nbsp;·&nbsp;<span style={{ color: f.active ? TEXT : MUTED }}>{f.active ? "активен" : "ждёт"}</span>
              </span>
            ))}
          </div>
        ) : null}
        <button
          type="button"
          className="blin-press"
          onClick={() => void invite()}
          disabled={!link}
          style={{ ...lightBtn, marginTop: 16, borderRadius: 16, gap: 10, opacity: link ? 1 : 0.4 }}
        >
          {copied ? <FgnIcon name="check" size={15} stroke={2} /> : <CopyIcon />}
          {copied ? "Ссылка скопирована" : "Пригласить друга"}
        </button>
        {data?.custom_slug_enabled ? (
          <button type="button" className="blin-press"
            onClick={() => setSheet(slugs.length ? "links" : "slug")}
            style={{ ...darkBtn, marginTop: 8, height: 52, background: "transparent", gap: 10 }}>
            <FgnIcon name="link" size={16} stroke={2} />
            {slugs.length ? <>Мои ссылки <span style={{ color: MUTED }}>{slugs.length}/{slugMax}</span></> : "Получить уникальную ссылку"}
          </button>
        ) : null}
      </div>

      {/* своя ссылка через go.fgn.media: откуда переходят (TikTok, YouTube …) */}
      {data?.slug_domain ? <SourcesCard slugCount={slugs.length} /> : null}

      {/* заработано */}
      <div style={{ ...card, ...fade(2), marginTop: 12, padding: "16px 16px 16.5px" }}>
        <div style={label}>Заработано всего</div>
        <div style={{ ...big, color: GREEN }}>{v(rub(earnedTotal), 150, 40)}</div>
        <div style={{ fontSize: 14.5, lineHeight: "20px", color: MUTED }}>за всё время</div>
      </div>

      <div style={{ ...fade(3), display: "flex", flexDirection: "column", gap: 8, marginTop: 12, flexShrink: 0 }}>
        <button type="button" className="blin-press" onClick={() => navigate("/referral/levels")} style={darkBtn}>Уровни и награды</button>
        <button type="button" className="blin-press" onClick={() => setSheet("free")} style={darkBtn}>Получить подписку бесплатно</button>
        <button type="button" className="blin-press" onClick={() => setSheet("gift")} style={darkBtn}>Подарить подписку другу</button>
      </div>

      {sheet === "slug" && (
        <SlugSheet
          count={slugs.length}
          max={slugMax}
          bot={data?.bot_username || ""}
          domain={data?.slug_domain || ""}
          onClose={() => setSheet(slugs.length ? "links" : null)}
          onSaved={applySlugs}
        />
      )}
      {sheet === "links" && (
        <LinksSheet
          slugs={slugs}
          max={slugMax}
          onClose={() => setSheet(null)}
          onAdd={() => setSheet("slug")}
          onChanged={applySlugs}
        />
      )}
      {sheet === "withdraw" && (
        <WithdrawSheet
          balance={balance}
          min={Number(data?.min_withdraw || 2000)}
          onClose={() => setSheet(null)}
          onDone={(b) => { setData((d) => (d ? { ...d, partner_balance: b } : d)); patchReferral({ partner_balance: b }); void load(); }}
        />
      )}
      {sheet === "requests" && <RequestsSheet onClose={() => setSheet(null)} />}
      {sheet === "free" && data && (
        <FreeSheet data={data} onClose={() => setSheet(null)} onClaimed={() => void load()} onOpenSub={() => navigate("/subscription")} />
      )}
      {sheet === "gift" && data && <GiftSheet data={data} onClose={() => setSheet(null)} onCreated={() => void load()} onBuy={() => navigate("/gift/buy")} />}
    </FgnPage>
  );
}

// ── общее для листов ──
const SHEET_DIM = "rgba(0, 0, 0, 0.65)"; // макет 54
const sheetText: React.CSSProperties = { marginTop: 16, fontSize: 14.5, lineHeight: "21px", color: MUTED };
const sheetErr: React.CSSProperties = { marginTop: 10, fontSize: 13.5, lineHeight: "18px", color: RED };
// листы «Подписка бесплатно» / «Подарить подписку» (макеты 62/63): текст 14.5/22 на 17 ниже шапки,
// кнопка-пилюля на 18 ниже текста (светлая 52, тёмная 54)
const rewardText: React.CSSProperties = { ...sheetText, marginTop: 17, lineHeight: "22px" };
const rewardBtns: React.CSSProperties = { marginTop: 18, display: "flex", flexDirection: "column", gap: 8 };
const fieldLabel: React.CSSProperties = { fontSize: 12, lineHeight: "16px", color: MUTED, margin: "16px 0 8px" };

function SheetBtn({ children, onClick, disabled, dark, pill }: { children: React.ReactNode; onClick: () => void; disabled?: boolean; dark?: boolean; pill?: boolean }) {
  return (
    <button
      type="button"
      className="blin-press"
      onClick={onClick}
      disabled={disabled}
      style={{
        ...(dark ? darkBtn : { ...lightBtn, borderRadius: 16 }),
        ...(pill ? { borderRadius: 999 } : null),
        gap: 8,
        opacity: disabled ? 0.45 : 1,
        cursor: disabled ? "default" : "pointer",
      }}
    >
      {children}
    </button>
  );
}

// ── вывод ──
function WithdrawSheet({ balance, min, onClose, onDone }: { balance: number; min: number; onClose: () => void; onDone: (b: number) => void }) {
  const [amount, setAmount] = useState(balance >= min ? String(Math.floor(balance)) : "");
  const [method, setMethod] = useState<WithdrawMethod>("usdt_ton");
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [bank, setBank] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [ok, setOk] = useState(false);

  const submit = async () => {
    setErr("");
    const amt = Number(amount);
    if (!amt || amt < min) { setErr(`Минимум ${min} ₽`); return; }
    if (amt > balance) { setErr("Недостаточно средств"); return; }
    let dest = "";
    if (method === "sbp") {
      if (!SBP_PHONE_RE.test(phone)) { setErr("Номер телефона — в формате +7 9xx xxx xx xx"); return; }
      if (bank.trim().length < 2) { setErr("Укажите название банка"); return; }
      dest = phone;
    } else {
      dest = address.trim();
      const okAddr = /^(UQ|EQ|0Q|kQ)[A-Za-z0-9_-]{46}$/.test(dest) || /\.ton$/i.test(dest) || /\.t\.me$/i.test(dest);
      if (!okAddr) { setErr("Неверный адрес. Нужен UQ…/EQ… или .ton / .t.me"); return; }
    }
    setBusy(true);
    try {
      const res = await requestWithdraw(amt, dest, method, bank.trim());
      setOk(true);
      onDone(res.partner_balance);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Не удалось создать заявку");
    } finally {
      setBusy(false);
    }
  };

  return (
    <FgnSheet title="Вывод средств" onClose={onClose} dim={SHEET_DIM}>
      {ok ? (
        <>
          <div style={sheetText}>Заявка создана. Деньги заморожены до решения администратора — статус можно посмотреть в «Моих заявках».</div>
          <div style={{ marginTop: 20 }}>
            <SheetBtn onClick={onClose}>Готово</SheetBtn>
          </div>
        </>
      ) : (
        <>
          <div style={sheetText}>
            {method === "sbp" ? "Выплата по СБП на номер телефона." : "Выплата в USDT в сети TON."} Минимум {rub(min)}, доступно {rub(Math.floor(balance))}.
          </div>
          <div style={fieldLabel}>Способ</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            {([["usdt_ton", "USDT (TON)"], ["sbp", "СБП"]] as const).map(([m, t]) => (
              <button
                key={m}
                type="button"
                className="blin-press"
                onClick={() => { setMethod(m); setErr(""); }}
                style={{
                  ...fgnInput, height: 46, borderRadius: 14, cursor: "pointer", textAlign: "center", fontSize: 15, fontWeight: 500,
                  border: `1px solid ${method === m ? "rgba(52,214,124,.55)" : CARD_BORDER}`,
                  background: method === m ? "rgba(52,214,124,.08)" : fgnInput.background,
                  color: method === m ? C.text : MUTED,
                }}
              >
                {t}
              </button>
            ))}
          </div>
          <div style={fieldLabel}>Сумма, ₽</div>
          <input
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ""))}
            placeholder={String(min)}
            inputMode="numeric"
            style={{ ...fgnInput, borderRadius: 16, border: `1px solid ${CARD_BORDER}`, fontSize: 16 }}
          />
          {method === "sbp" ? (
            <>
              <div style={fieldLabel}>Номер телефона</div>
              <input
                value={phone}
                onChange={(e) => setPhone(formatSbpPhone(e.target.value))}
                placeholder="+7 9xx xxx xx xx"
                inputMode="tel"
                autoComplete="tel"
                style={{ ...fgnInput, borderRadius: 16, border: `1px solid ${CARD_BORDER}`, fontSize: 16 }}
              />
              <div style={fieldLabel}>Банк</div>
              <input
                value={bank}
                onChange={(e) => setBank(e.target.value.slice(0, 60))}
                placeholder="Например: Сбербанк, Т-Банк"
                style={{ ...fgnInput, borderRadius: 16, border: `1px solid ${CARD_BORDER}`, fontSize: 16 }}
              />
            </>
          ) : (
            <>
              <div style={fieldLabel}>Адрес кошелька (UQ… / EQ… / .ton)</div>
              <input
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="UQ… или name.ton"
                style={{ ...fgnInput, borderRadius: 16, border: `1px solid ${CARD_BORDER}`, fontSize: 16 }}
              />
            </>
          )}
          {err ? <div style={sheetErr}>{err}</div> : null}
          <div style={{ marginTop: 20 }}>
            <SheetBtn disabled={busy || balance < min} onClick={() => void submit()}>
              {busy ? "Отправляем…" : balance < min ? `Нужно от ${rub(min)}` : "Запросить вывод"}
            </SheetBtn>
          </div>
        </>
      )}
    </FgnSheet>
  );
}

// ── мои заявки (макет 54): дата 14.5 + адрес 12 слева, сумма 16/600 справа ──
const W_STATUS: Record<string, [string, string]> = {
  pending: ["на рассмотрении", "#FFB23F"],
  approved: ["одобрена", "#7FB2FF"],
  rejected: ["отклонена", RED],
};

function shortAddr(a: string) {
  const s = (a || "").trim();
  return s.length > 22 ? `${s.slice(0, 6)}…${s.slice(-4)}` : s;
}

function RequestsSheet({ onClose }: { onClose: () => void }) {
  const [items, setItems] = useState<Withdrawal[] | null>(null);
  useEffect(() => { void fetchWithdrawals().then((r) => setItems(r.items || [])).catch(() => setItems([])); }, []);
  return (
    <FgnSheet title="Мои заявки" onClose={onClose} dim={SHEET_DIM}>
      {items === null ? (
        <div style={{ ...sheetText, marginTop: 18 }}>Загрузка…</div>
      ) : items.length === 0 ? (
        <div style={{ ...sheetText, marginTop: 18 }}>Заявок на вывод пока не было.</div>
      ) : (
        <div style={{ marginTop: 6.5 }}>
          {items.map((w, i) => {
            const st = W_STATUS[w.status];
            return (
              <div
                key={w.id}
                style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: "12px 0", borderTop: i ? `1px solid ${CARD_BORDER}` : "none" }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 14.5, lineHeight: "20px", color: MUTED }}>{w.created_at ? `${formatDateRu(w.created_at)} г.` : "—"}</div>
                  <div style={{ marginTop: 7, fontSize: 12, lineHeight: "16px", color: LABEL, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {w.method === "sbp" ? `СБП · ${w.bank || ""} · ${w.address}` : shortAddr(w.address)}
                    {st ? <span style={{ color: st[1] }}> · {st[0]}</span> : null}
                  </div>
                </div>
                <div style={{ fontSize: 16, fontWeight: 600, lineHeight: "20px", color: TEXT, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
                  {rub(Number(w.amount))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </FgnSheet>
  );
}

// ── бесплатная подписка ──
function FreeSheet({ data, onClose, onClaimed, onOpenSub }: { data: ReferralData; onClose: () => void; onClaimed: () => void; onOpenSub: () => void }) {
  const st = data.rewards?.self;
  const active = Number(data.active_count || 0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<string | null>(null);

  const claim = async () => {
    setBusy(true);
    setErr("");
    try {
      const r = await appFetch<{ expires_at?: string }>("/referral/claim", { method: "POST" });
      setDone(r.expires_at || "");
      onClaimed();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Не удалось получить подписку");
    } finally {
      setBusy(false);
    }
  };

  let text: string;
  if (done !== null) text = `Готово! Подписка с белыми списками продлена${done ? ` до ${formatDateRu(done)}` : ""}.`;
  else if (!st?.eligible) text = `Нужно ${st?.need_active || 5} активных друзей — сейчас ${active}. Пригласите ещё ${Math.max(0, (st?.need_active || 5) - active)}, и месяц подписки (ВПН + обход) будет бесплатным.`;
  else if (!st.available) text = `В этом месяце бесплатную подписку уже получали. Следующая — ${st.next_at ? formatDateRu(st.next_at) : "через месяц"}.`;
  else text = `У вас ${active} ${plural(active, "активный друг", "активных друга", "активных друзей")}. Месяц подписки (ВПН + обход) можно забрать бесплатно.`;

  return (
    <FgnSheet title="Подписка бесплатно" onClose={onClose} dim={SHEET_DIM}>
      <div style={rewardText}>{text}</div>
      {err ? <div style={sheetErr}>{err}</div> : null}
      <div style={rewardBtns}>
        {done !== null ? (
          <SheetBtn pill onClick={() => { onClose(); onOpenSub(); }}>К подписке</SheetBtn>
        ) : st?.eligible && st.available ? (
          <SheetBtn pill dark disabled={busy} onClick={() => void claim()}>{busy ? "Забираем…" : "Забрать"}</SheetBtn>
        ) : (
          <SheetBtn pill dark onClick={onClose}>Понятно</SheetBtn>
        )}
      </div>
    </FgnSheet>
  );
}

// ── подарки ──
function GiftSheet({ data, onClose, onCreated, onBuy }: { data: ReferralData; onClose: () => void; onCreated: () => void; onBuy: () => void }) {
  const g = data.rewards?.gifts;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [code, setCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const bot = (data.link || "").split("?")[0];

  const create = async () => {
    setBusy(true);
    setErr("");
    try {
      const r = await appFetch<{ code: string }>("/referral/gift", { method: "POST" });
      setCode(r.code);
      onCreated();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Не удалось создать подарок");
    } finally {
      setBusy(false);
    }
  };
  const giftText = (c: string) => `Дарю тебе месяц ${BRAND_NAME} (ВПН + обход)! Открой ${bot || "бота"} → «Подарки» и введи код ${c}`;
  const send = (c: string) => openTgLink(`https://t.me/share/url?url=${encodeURIComponent(bot)}&text=${encodeURIComponent(giftText(c))}`);

  if (code) {
    return (
      <FgnSheet title="Подарок готов" onClose={onClose} dim={SHEET_DIM}>
        <div style={sheetText}>Отправьте код другу — он введёт его в разделе «Подарки» и получит месяц подписки с белыми списками.</div>
        <div
          style={{
            ...card,
            marginTop: 16,
            height: 64,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 24,
            fontWeight: 600,
            letterSpacing: "0.08em",
            color: TEXT,
            background: "#0B0B0C",
            userSelect: "all",
            WebkitUserSelect: "all",
          }}
        >
          {code}
        </div>
        <div style={{ marginTop: 20, display: "flex", flexDirection: "column", gap: 8 }}>
          <SheetBtn onClick={() => send(code)}>Отправить другу</SheetBtn>
          <SheetBtn dark onClick={() => { void copyText(code).then((ok) => ok && setCopied(true)); }}>
            {copied ? <FgnIcon name="check" size={16} stroke={2} /> : <CopyIcon />}
            {copied ? "Скопировано" : "Скопировать код"}
          </SheetBtn>
        </div>
      </FgnSheet>
    );
  }

  const items = g?.items || [];
  const canCreate = !!g && g.per_month > 0 && g.left > 0;
  return (
    <FgnSheet title="Подарить подписку" onClose={onClose} dim={SHEET_DIM}>
      <div style={rewardText}>
        {!g || g.per_month <= 0
          ? `Подарки открываются с уровня Spreader — нужно 30 активных друзей, у вас ${Number(data.active_count || 0)}.`
          : g.left > 0
            ? `Можно подарить другу месяц подписки (ВПН + обход). Осталось в этом месяце: ${g.left} из ${g.per_month}.`
            : `Подарки на этот месяц закончились. Новые — ${g.next_at ? formatDateRu(g.next_at) : "через месяц"}.`}
      </div>
      {err ? <div style={sheetErr}>{err}</div> : null}
      <div style={rewardBtns}>
        {canCreate ? (
          <>
            <SheetBtn pill disabled={busy} onClick={() => void create()}>{busy ? "Создаём…" : "Создать подарок"}</SheetBtn>
            <SheetBtn pill dark onClick={onBuy}>Купить ещё подарок</SheetBtn>
          </>
        ) : (
          <SheetBtn pill onClick={onBuy}>
            <FgnIcon name="gift" size={15} stroke={2.4} />
            Купить подарок
          </SheetBtn>
        )}
      </div>
      {items.length ? (
        <div style={{ marginTop: 20 }}>
          <div style={{ fontSize: 12, fontWeight: 600, lineHeight: "16px", letterSpacing: "0.1em", textTransform: "uppercase", color: LABEL, marginBottom: 4 }}>Ваши подарки</div>
          {items.map((it, i) => (
            <div key={it.code} style={{ display: "flex", alignItems: "center", gap: 10, height: 48, borderTop: i ? `1px solid ${CARD_BORDER}` : "none" }}>
              <span style={{ flex: 1, fontSize: 15, color: TEXT, letterSpacing: "0.04em" }}>{it.code}</span>
              {it.status === "redeemed" ? (
                <span style={{ fontSize: 14, color: GREEN }}>активирован</span>
              ) : (
                <button
                  type="button"
                  onClick={() => send(it.code)}
                  style={{ appearance: "none", margin: 0, padding: "10px 0 10px 12px", background: "transparent", border: "none", fontFamily: C.font, color: MUTED, fontSize: 14, cursor: "pointer" }}
                >
                  отправить
                </button>
              )}
            </div>
          ))}
        </div>
      ) : null}
    </FgnSheet>
  );
}


/** «Получить уникальную ссылку»: человек вводит слово — t.me/<бот>?start=<слово>; свободна → «Продолжить» */
type SlugsReply = { slug?: string | null; slugs?: RefSlug[]; link?: string | null; added?: string; added_link?: string };

function SlugSheet({ count, max, bot, domain, onClose, onSaved }: {
  count: number; max: number; bot: string; domain: string; onClose: () => void; onSaved: (r: SlugsReply) => void;
}) {
  const [slug, setSlug] = useState("");
  const [state, setState] = useState<{ kind: "idle" | "checking" | "ok" | "bad"; msg?: string }>({ kind: "idle" });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const v = slug.trim();
  const full = count >= max;

  useEffect(() => {
    if (!v) { setState({ kind: "idle" }); return; }
    if (!/^[A-Za-z0-9_-]{3,32}$/.test(v)) {
      setState({ kind: "bad", msg: v.length < 3 ? "Минимум 3 символа" : "Только латиница, цифры, _ и -" });
      return;
    }
    setState({ kind: "checking" });
    let alive = true;
    const t = window.setTimeout(async () => {
      try {
        const r = await appFetch<{ available: boolean; message?: string | null }>(`/referral/slug/check?slug=${encodeURIComponent(v)}`);
        if (alive) setState(r.available ? { kind: "ok", msg: "Ссылка свободна" } : { kind: "bad", msg: r.message || "Ссылка занята" });
      } catch {
        if (alive) setState({ kind: "bad", msg: "Не удалось проверить — попробуйте ещё раз" });
      }
    }, 400);
    return () => { alive = false; window.clearTimeout(t); };
  }, [v]);

  const save = async () => {
    if (state.kind !== "ok" || busy || full) return;
    setBusy(true);
    try {
      const r = await appFetch<SlugsReply>("/referral/slug", { method: "POST", body: JSON.stringify({ slug: v }) });
      onSaved(r);
      setDone(r.added_link || r.link || "");
    } catch (e) {
      setState({ kind: "bad", msg: e instanceof Error ? e.message : "Не удалось сохранить" });
    } finally {
      setBusy(false);
    }
  };

  const prefix = domain ? `${domain}/` : `t.me/${bot || "бот"}?start=`;
  if (done) {
    return (
      <FgnSheet title="Ссылка готова" onClose={onClose}>
        <div style={{ fontSize: 14, lineHeight: "20px", color: MUTED }}>Все, кто перейдёт по ней, станут вашими рефералами. Статистика по каждой ссылке — в «Мои ссылки».</div>
        <div style={{ ...card, marginTop: 16, padding: "14px 16px", fontSize: 15, color: TEXT, wordBreak: "break-all" }}>{done.replace(/^https:\/\//, "")}</div>
        <button type="button" className="blin-press" style={{ ...lightBtn, marginTop: 16, borderRadius: 16, gap: 10 }}
          onClick={async () => { if (await copyText(done)) { setCopied(true); window.setTimeout(() => setCopied(false), 1600); } }}>
          {copied ? <FgnIcon name="check" size={15} stroke={2} /> : <CopyIcon />} {copied ? "Скопировано" : "Скопировать ссылку"}
        </button>
      </FgnSheet>
    );
  }
  return (
    <FgnSheet title={count ? "Новая ссылка" : "Уникальная ссылка"} onClose={onClose}>
      <div style={{ fontSize: 14, lineHeight: "20px", color: MUTED }}>
        {count
          ? `Можно завести до ${max} ссылок — например, отдельную для каждой соцсети. Все работают одинаково.`
          : "Придумайте свою реферальную ссылку. Она закрепится за вами — друзья, перешедшие по ней, станут вашими рефералами."}
      </div>
      <div style={{ ...card, marginTop: 16, display: "flex", alignItems: "center", padding: "0 14px", height: 54,
        borderColor: state.kind === "ok" ? GREEN : state.kind === "bad" ? RED : CARD_BORDER }}>
        <span style={{ fontSize: 15, color: LABEL, whiteSpace: "nowrap" }}>{prefix}</span>
        <input
          value={slug}
          autoFocus
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          maxLength={32}
          placeholder="ваше-слово"
          onChange={(e) => setSlug(e.target.value.replace(/\s+/g, ""))}
          onKeyDown={(e) => { if (e.key === "Enter") void save(); }}
          style={{ ...fgnInput, flex: 1, minWidth: 0, height: 52, padding: 0, border: "none", background: "transparent", fontSize: 15, color: TEXT }}
        />
      </div>
      <div style={{ minHeight: 20, marginTop: 8, fontSize: 13, lineHeight: "18px",
        color: full ? RED : state.kind === "ok" ? GREEN : state.kind === "bad" ? RED : LABEL }}>
        {full ? `Уже ${max} из ${max} — удалите одну, чтобы добавить новую`
          : state.kind === "checking" ? "Проверяем…" : state.msg || "Латиница, цифры, _ и -, от 3 до 32 символов"}
      </div>
      <button type="button" className="blin-press" disabled={state.kind !== "ok" || busy || full} onClick={() => void save()}
        style={{ ...lightBtn, marginTop: 12, borderRadius: 16, opacity: state.kind === "ok" && !busy && !full ? 1 : 0.4 }}>
        {busy ? "Сохраняем…" : "Создать ссылку"}
      </button>
    </FgnSheet>
  );
}

/** «Мои ссылки»: до 5 своих ссылок, у каждой — переходы / пришли / купили, копировать, сделать основной, удалить */
function LinksSheet({ slugs, max, onClose, onAdd, onChanged }: {
  slugs: RefSlug[]; max: number; onClose: () => void; onAdd: () => void; onChanged: (r: SlugsReply) => void;
}) {
  const [copied, setCopied] = useState("");
  const [open, setOpen] = useState<string>(slugs.length === 1 ? slugs[0].slug : "");
  const [ask, setAsk] = useState("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const act = async (slug: string, path: string, method: string) => {
    setBusy(slug); setErr("");
    try {
      onChanged(await appFetch<SlugsReply>(path, { method }));
      setAsk("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Не получилось");
    } finally {
      setBusy("");
    }
  };
  const small: React.CSSProperties = {
    appearance: "none", height: 34, padding: "0 12px", borderRadius: 10, border: `1px solid ${CARD_BORDER}`,
    background: "transparent", color: TEXT, fontFamily: C.font, fontSize: 13, display: "inline-flex", alignItems: "center",
    gap: 6, cursor: "pointer", whiteSpace: "nowrap",
  };
  return (
    <FgnSheet title="Мои ссылки" onClose={onClose}>
      <div style={{ fontSize: 14, lineHeight: "20px", color: MUTED }}>
        {slugs.length} из {max}. Основную копирует кнопка «Пригласить друга».
      </div>
      <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 10 }}>
        {slugs.map((s) => (
          <div key={s.slug} style={{ ...card, padding: "13px 14px 12px", opacity: busy === s.slug ? 0.5 : 1 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ flex: 1, minWidth: 0, fontSize: 15, color: TEXT, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {s.link.replace(/^https:\/\//, "")}
              </span>
              {s.main ? <span style={{ fontSize: 11.5, color: GREEN, border: `1px solid ${GREEN}55`, borderRadius: 8, padding: "2px 7px", flex: "none" }}>основная</span> : null}
            </div>
            <button type="button" onClick={() => setOpen(open === s.slug ? "" : s.slug)}
              style={{ appearance: "none", border: "none", background: "transparent", padding: 0, marginTop: 4, display: "flex", alignItems: "center", gap: 6,
                width: "100%", textAlign: "left", fontFamily: C.font, fontSize: 12.5, color: MUTED, fontVariantNumeric: "tabular-nums", cursor: "pointer" }}>
              <span style={{ flex: 1 }}>
                {s.clicks} {plural(s.clicks, "переход", "перехода", "переходов")} · {s.joined} пришли · <span style={{ color: s.paid ? GREEN : MUTED }}>{s.paid} купили</span>
              </span>
              <span style={{ color: TEXT, whiteSpace: "nowrap" }}>Откуда</span>
              <span style={{ display: "inline-flex", transform: open === s.slug ? "rotate(180deg)" : "none", transition: "transform .2s", color: TEXT }}>
                <FgnIcon name="chevron-down" size={14} stroke={2} />
              </span>
            </button>
            {open === s.slug ? <SlugSources rows={s.sources || []} /> : null}
            {ask === s.slug ? (
              <div style={{ marginTop: 10, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span style={{ fontSize: 13, color: RED, flex: 1, minWidth: 150 }}>Удалить? Ссылка перестанет работать.</span>
                <button type="button" style={{ ...small, borderColor: RED, color: RED }} onClick={() => void act(s.slug, `/referral/slug/${encodeURIComponent(s.slug)}`, "DELETE")}>Удалить</button>
                <button type="button" style={small} onClick={() => setAsk("")}>Отмена</button>
              </div>
            ) : (
              <div style={{ marginTop: 10, display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button type="button" style={small} onClick={async () => { if (await copyText(s.link)) { setCopied(s.slug); window.setTimeout(() => setCopied(""), 1500); } }}>
                  {copied === s.slug ? <FgnIcon name="check" size={13} stroke={2} /> : <CopyIcon />} {copied === s.slug ? "Скопировано" : "Копировать"}
                </button>
                {!s.main ? (
                  <button type="button" style={small} onClick={() => void act(s.slug, `/referral/slug/${encodeURIComponent(s.slug)}/main`, "POST")}>Сделать основной</button>
                ) : null}
                <button type="button" aria-label="Удалить" style={{ ...small, marginLeft: "auto", color: MUTED, padding: "0 10px" }} onClick={() => setAsk(s.slug)}>
                  <FgnIcon name="trash" size={15} stroke={1.8} />
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
      {err ? <div style={{ marginTop: 10, fontSize: 13, color: RED }}>{err}</div> : null}
      <button type="button" className="blin-press" disabled={slugs.length >= max} onClick={onAdd}
        style={{ ...lightBtn, marginTop: 14, borderRadius: 16, gap: 8, opacity: slugs.length >= max ? 0.4 : 1 }}>
        {slugs.length >= max ? `Максимум ${max} ссылок` : "Добавить ссылку"}
      </button>
    </FgnSheet>
  );
}


type SourceRow = { source: string; label: string; clicks: number; joined: number; paid: number };

/** источники одной ссылки — раскрывается в «Мои ссылки» */
function SlugSources({ rows }: { rows: SourceRow[] }) {
  if (!rows.length) {
    return <div style={{ marginTop: 10, fontSize: 13, color: LABEL }}>По этой ссылке пока не переходили.</div>;
  }
  const num: React.CSSProperties = { width: 58, textAlign: "right", fontVariantNumeric: "tabular-nums", flex: "none" };
  return (
    <div style={{ marginTop: 10, borderTop: `1px solid ${CARD_BORDER}` }}>
      <div style={{ display: "flex", fontSize: 11.5, color: LABEL, padding: "8px 0 2px" }}>
        <span style={{ flex: 1 }}>Источник</span><span style={num}>Переходы</span><span style={num}>Пришли</span><span style={num}>Купили</span>
      </div>
      {rows.map((r) => (
        <div key={r.source} style={{ display: "flex", alignItems: "center", height: 30, fontSize: 14, color: TEXT }}>
          <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.label}</span>
          <span style={{ ...num, color: MUTED }}>{r.clicks}</span>
          <span style={num}>{r.joined}</span>
          <span style={{ ...num, color: r.paid ? GREEN : MUTED }}>{r.paid}</span>
        </div>
      ))}
    </div>
  );
}

/** «Откуда переходят»: переходы по своей ссылке по источникам → пришли в бота → купили */
function SourcesCard({ slugCount = 0 }: { slugCount?: number }) {
  const [rows, setRows] = useState<SourceRow[] | null>(null);
  useEffect(() => {
    appFetch<{ items: SourceRow[] }>("/referral/sources").then((r) => setRows(r.items || [])).catch(() => setRows([]));
  }, []);
  const num: React.CSSProperties = { width: 62, textAlign: "right", fontVariantNumeric: "tabular-nums", flex: "none" };
  return (
    <div style={{ ...card, marginTop: 12, padding: "16px 16px 10px" }}>
      <div style={label}>Откуда переходят{slugCount > 1 ? " · все ссылки" : ""}</div>
      {rows === null ? (
        <div style={{ fontSize: 14, color: MUTED, padding: "8px 0 6px" }}>Загружаем…</div>
      ) : rows.length === 0 ? (
        <div style={{ fontSize: 14, lineHeight: "20px", color: MUTED, padding: "6px 0 6px" }}>
          Пока никто не переходил. Источник определяется сам — TikTok, Instagram, YouTube и другие.
        </div>
      ) : (
        <>
          <div style={{ display: "flex", fontSize: 12, color: LABEL, padding: "6px 0 4px" }}>
            <span style={{ flex: 1 }} /><span style={num}>Переходы</span><span style={num}>Пришли</span><span style={num}>Купили</span>
          </div>
          {rows.map((r) => (
            <div key={r.source} style={{ display: "flex", alignItems: "center", height: 34, fontSize: 15, color: TEXT, borderTop: `1px solid ${CARD_BORDER}` }}>
              <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.label}</span>
              <span style={{ ...num, color: MUTED }}>{r.clicks}</span>
              <span style={num}>{r.joined}</span>
              <span style={{ ...num, color: r.paid ? GREEN : MUTED }}>{r.paid}</span>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
