// OEV: общие данные нового дизайна — розыгрыш, тарифы, подписка, пользователь. Кэш в памяти на всё приложение.
import { useEffect, useState } from "react";
import {
  appFetch, createPayment, fetchConfig, fetchQuote, fetchMe, fetchTariffs, openPayUrl, openStarsInvoice,
  PLAN_PACK_DEVICES, periodTotalRub, type AppUser, type PayMethodInfo, type PaymentMethod, type PaymentQuote, type TariffPeriod, type TariffsResponse,
} from "../utils/api";
import type { PendingPayment } from "./PaymentSheet";

export type Prize = { title: string; subtitle?: string; when?: string; image?: string; goal?: number; date?: string };
export type OpnInfo = {
  raffle: {
    enabled: boolean; count: number; participants: number; streak: number; mult: number; next_mult: number;
    levels: number[]; grace_days: number; last: { months?: number; base: number; mult: number; count: number } | null;
    coupons: Record<string, number>; plan_mult: Record<string, number>; friend: number; prizes: Prize[];
  };
  club: { enabled: boolean; title: string; line: string; can_join: boolean; invited: boolean };
  servers: number;
  trial_channel: boolean;
  channel_url: string;
};
export type SubInfo = {
  status?: string;
  until?: string | null;
  key?: { id?: number; devices_limit?: number; days_left?: number | null; no_renew?: boolean; type?: string } | null;
  expired_key?: { expiry_date?: string | null } | null;
  delete_at?: string | null;
};
export type Devices = { used?: number; limit?: number; can_buy?: boolean };
export type Autopay = {
  available: boolean; enabled: boolean; method: { type: string; title: string } | null;
  months?: number | null; devices?: number | null; next_charge_at?: string | null; amount?: number | null;
  fails?: number; last_error?: string | null;
};

export const FALLBACK_OPN: OpnInfo = {
  raffle: { enabled: false, count: 0, participants: 0, streak: 0, mult: 1, next_mult: 1, levels: [1, 1.5, 2], grace_days: 3, last: null,
    coupons: { 1: 1, 3: 3, 6: 8, 12: 20 }, plan_mult: { 6: 1.5, 12: 2 }, friend: 2, prizes: [] },
  club: { enabled: false, title: "Закрытый клуб OEV TIME", line: "", can_join: false, invited: false },
  servers: 0, trial_channel: false, channel_url: "",
};

type Store = { opn?: OpnInfo; tariffs?: TariffsResponse; me?: AppUser | null; sub?: SubInfo | null; devices?: Devices | null; cfg?: Record<string, unknown>; autopay?: Autopay | null };
const store: Store = {};
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());
const inflight: Partial<Record<keyof Store, Promise<unknown>>> = {};

function load<K extends keyof Store>(k: K, fn: () => Promise<Store[K]>, force = false): Promise<unknown> {
  if (!force && (k in store || inflight[k])) return inflight[k] || Promise.resolve();
  const p = fn().then((v) => { store[k] = v; }).catch(() => { if (!(k in store)) store[k] = undefined; }).finally(() => { delete inflight[k]; emit(); });
  inflight[k] = p;
  return p;
}

export function refreshOpn(force = true) {
  void load("opn", () => appFetch<OpnInfo>("/opn"), force);
  void load("sub", () => appFetch<SubInfo>("/subscription"), force);
  void load("me", () => fetchMe(), force);
  void load("devices", () => appFetch<Devices>("/devices"), force);
  void load("autopay", () => appFetch<Autopay>("/autopay"), force);
}

/** переключатель автопродления (профиль, оплата, продление) */
export async function setAutopay(enabled: boolean): Promise<Autopay> {
  const res = await appFetch<Autopay>("/autopay", { method: "POST", body: JSON.stringify({ enabled }) });
  store.autopay = res;
  emit();
  return res;
}

/** всё нужное экранам OEV; свежие данные подтягиваются при первом входе на экран */
export function useOpnData() {
  const [, tick] = useState(0);
  useEffect(() => {
    const f = () => tick((n) => n + 1);
    listeners.add(f);
    void load("opn", () => appFetch<OpnInfo>("/opn"));
    void load("tariffs", () => fetchTariffs());
    void load("me", () => fetchMe());
    void load("sub", () => appFetch<SubInfo>("/subscription"));
    void load("devices", () => appFetch<Devices>("/devices"));
    void load("cfg", () => fetchConfig());
    void load("autopay", () => appFetch<Autopay>("/autopay"));
    return () => { listeners.delete(f); };
  }, []);
  const sub = store.sub;
  const active = !!sub?.until && new Date(sub.until).getTime() > Date.now() && sub.status !== "expired";
  return {
    opn: store.opn || FALLBACK_OPN,
    opnLoaded: "opn" in store,
    tariffs: store.tariffs,
    me: store.me,
    sub,
    subLoaded: "sub" in store,
    devices: store.devices,
    cfg: store.cfg,
    autopay: store.autopay && store.autopay.available ? store.autopay : null,
    active,
    isTrial: sub?.key?.type === "trial" || sub?.status === "trial",
  };
}

// ── купоны ──
export function couponsFor(opn: OpnInfo, months: number) {
  return Number(opn.raffle.coupons[String(months)] ?? 0);
}
export function planMultFor(opn: OpnInfo, months: number) {
  return Number(opn.raffle.plan_mult[String(months)] ?? 1);
}
/** сколько номеров даст покупка: (купоны тарифа) × max(бонус за продление, бонус тарифа) */
export function couponsWithBonus(opn: OpnInfo, months: number, streakMult = opn.raffle.next_mult || 1) {
  const base = couponsFor(opn, months);
  const mult = Math.max(streakMult, planMultFor(opn, months));
  return { base, mult, count: Math.ceil(base * mult - 1e-9) };
}

// ── оплата ──
export const DEFAULT_METHODS: PayMethodInfo[] = [
  { id: "sbp", title: "СБП", enabled: true },
  { id: "card", title: "Карта РФ", enabled: true },
  { id: "tg_stars", title: "Telegram Stars", enabled: true },
];
export function payMethods(cfg?: Record<string, unknown>): PayMethodInfo[] {
  const list = Array.isArray(cfg?.payMethods) ? (cfg!.payMethods as PayMethodInfo[]) : DEFAULT_METHODS;
  return list.filter((m) => m.enabled !== false);
}
export function providerMin(cfg: Record<string, unknown> | undefined, m: PaymentMethod) {
  const pm = (cfg?.providerMin || {}) as Record<string, number>;
  return Number(pm[m] ?? (m === "card" ? 50 : 10));
}

export function packDevices(t?: TariffsResponse) {
  return Number(t?.min_devices || t?.pack_devices || PLAN_PACK_DEVICES || 3);
}

/** цена периода за выбранное число устройств: тариф + каждое устройство сверх пакета */
export function priceFor(t: TariffsResponse | undefined, p: TariffPeriod, devices: number) {
  return periodTotalRub(p, devices, t?.device_prices || [], Number(t?.extra_device_price || 0), 0, packDevices(t));
}

/** расчёт с сервера для выбранных срока, устройств и способа. fresh — ответ пришёл именно на текущий выбор:
 *  пока его нет, экран показывает свою цену (estimateTotal), а не сумму от прошлого выбора */
export function useOrderQuote(o: { ready: boolean; pack: number; months: number; method: PaymentMethod; devices: number; useBalance?: boolean }) {
  const key = [o.pack, o.months, o.method, o.devices, !!o.useBalance].join(":");
  const [tick, setTick] = useState(0);
  const [res, setRes] = useState<{ key: string; quote: PaymentQuote | null }>({ key: "", quote: null });
  useEffect(() => {
    if (!o.ready) return;
    let alive = true;
    void fetchQuote({ plan_devices: o.pack, months: o.months, method: o.method, extra_devices: Math.max(0, o.devices - o.pack), purpose: "subscription", use_referral_balance: !!o.useBalance })
      .then((q) => { if (alive) setRes((r) => ({ key, quote: q || (r.key === key ? r.quote : null) })); });
    return () => { alive = false; };
  }, [key, o.ready, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  return { quote: res.quote, fresh: res.key === key, refresh: () => setTick((t) => t + 1) };
}

/** своя цена, пока сервер считает: тариф + устройства − скидка − бонусы */
export function estimateTotal(full: number, percent = 0, bonus = 0) {
  const price = Math.round(full * (1 - Math.min(100, Math.max(0, percent)) / 100));
  return Math.max(0, price - Math.min(price, Math.max(0, bonus)));
}

/** полная цена периода в валюте способа оплаты: ₽ или ⭐ */
export function fullPrice(t: TariffsResponse | undefined, p: TariffPeriod, devices: number, stars: boolean) {
  if (!stars) return priceFor(t, p, devices);
  const extra = Math.max(0, devices - packDevices(t));
  return Number(p.stars || 0) + Number(p.stars_extra?.[extra] ?? 0);
}
/** создать платёж и открыть окно оплаты; вернуть данные для «Ожидаем оплату» */
export async function startPayment(opts: {
  months: number; devices: number; pack: number; method: PaymentMethod; useBalance?: boolean; returnTo?: string; autopay?: boolean; expected?: number;
}): Promise<PendingPayment> {
  const res = await createPayment({
    plan_devices: opts.pack,
    months: opts.months,
    method: opts.method,
    extra_devices: Math.max(0, opts.devices - opts.pack),
    purpose: "subscription",
    use_referral_balance: !!opts.useBalance && opts.method !== "tg_stars",
    expected_total: opts.expected,
    return_to: opts.returnTo || "/subscription?setup=1",
    ...(opts.autopay === undefined ? {} : { autopay: opts.autopay }),
  });
  const pending: PendingPayment = {
    paymentId: String(res.payment_id), provider: String(res.provider || ""), invoiceLink: res.invoice_link || undefined,
    purpose: "subscription", method: opts.method,
  };
  if (res.provider === "balance" || res.paid) return pending;
  if (res.provider === "tg_stars" && res.invoice_link) void openStarsInvoice(res.invoice_link);
  else if (res.pay_url) { openPayUrl(res.pay_url); pending.payUrl = res.pay_url; }
  return pending;
}
