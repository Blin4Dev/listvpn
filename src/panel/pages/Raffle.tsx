import React, { useCallback, useEffect, useState } from 'react';
import { Download, Hash, RefreshCw, Save, Ticket, Trophy, Users } from 'lucide-react';
import { PageHead, Panel, Spinner, Stat, Toggle } from '../components/ui';
import { apiFetch, apiFetchRaw, parseApiErr } from '../lib/api';
import { fmtInt } from '../lib/format';
import type { ToastType } from '../lib/types';

// OPN: розыгрыш (номера за оплаты, бонус за продление), призы, закрытый клуб, число серверов

type Toast = (t: string, m: string, ty: ToastType) => void;
type Prize = { title: string; subtitle?: string; when?: string; image?: string; goal?: number; date?: string };
type Leader = { user_id: number; telegram_id: number | null; username: string | null; first_name: string | null; count: number; active: boolean };
type Data = {
  enabled: boolean;
  coupons: Record<string, number>; plan_mult: Record<string, number>; streak: number[]; grace_days: number; friend: number;
  prizes: Prize[]; club_chat_id: string; club_title: string; club_line: string; servers: number | null;
  stats: { participants: number; active_participants: number; numbers: number; entries: number; club_members: number };
  top: Leader[];
};

const MONTHS = [1, 3, 6, 12];
const inputCls = 'w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-white/30';
const label = 'mb-1 block text-xs text-white/50';

export const RafflePage: React.FC<{ onToast: Toast; onOpenUser?: (id: number) => void; readOnly?: boolean }> = ({ onToast, onOpenUser, readOnly }) => {
  const [data, setData] = useState<Data | null>(null);
  const [form, setForm] = useState<Data | null>(null);
  const [prizesText, setPrizesText] = useState('');
  const [streakText, setStreakText] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const d: Data = await apiFetch('/panel/raffle');
      setData(d); setForm(d); setPrizesText(JSON.stringify(d.prizes, null, 2)); setStreakText(d.streak.join(', '));
    } catch (e) { onToast('Ошибка', parseApiErr(e, 'Не удалось загрузить розыгрыш'), 'error'); }
  }, [onToast]);
  useEffect(() => { void load(); }, [load]);

  if (!data || !form) return <div className="flex justify-center py-20"><Spinner /></div>;
  const set = (patch: Partial<Data>) => setForm({ ...form, ...patch });

  const save = async (patch?: Partial<Data>) => {
    if (readOnly || busy) return;
    let prizes: Prize[];
    try {
      prizes = JSON.parse(prizesText || '[]');
      if (!Array.isArray(prizes)) throw new Error();
    } catch { onToast('Ошибка', 'Призы — неверный JSON (нужен список)', 'error'); return; }
    const body = { ...form, ...patch, prizes };
    setBusy(true);
    try {
      await apiFetch('/panel/raffle', { method: 'PUT', body: JSON.stringify({
        enabled: body.enabled, coupons: body.coupons, plan_mult: body.plan_mult, streak: body.streak, grace_days: body.grace_days,
        friend: body.friend, prizes: body.prizes, club_chat_id: body.club_chat_id, club_title: body.club_title, club_line: body.club_line,
        servers: body.servers ?? 0,
      }) });
      onToast('Сохранено', 'Настройки розыгрыша обновлены', 'success');
      await load();
    } catch (e) { onToast('Ошибка', parseApiErr(e, 'Не удалось сохранить'), 'error'); } finally { setBusy(false); }
  };

  const download = async (all: boolean) => {
    try {
      const res = await apiFetchRaw(`/panel/raffle/registry?all=${all ? 1 : 0}`);
      const blob = await res.blob();
      const sha = res.headers.get('X-Registry-SHA256') || '';
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `raffle-registry-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
      if (sha) {
        try { await navigator.clipboard.writeText(sha); } catch { /* */ }
        onToast('Реестр скачан', `SHA-256: ${sha.slice(0, 16)}… (скопирован)`, 'success');
      }
    } catch (e) { onToast('Ошибка', parseApiErr(e, 'Не удалось скачать реестр'), 'error'); }
  };

  const num = (v: string, d = 0) => { const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) ? n : d; };
  const who = (l: Leader) => (l.username ? `@${l.username}` : l.first_name || (l.telegram_id ? `tg ${l.telegram_id}` : `#${l.user_id}`));

  return (
    <div className="space-y-6">
      <PageHead title="Розыгрыш" sub="Номера за оплаты: купоны тарифа × бонус за продление без пауз; за оплату друга — купоны пригласившему">
        <button onClick={() => void load()} className="inline-flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"><RefreshCw size={16} />Обновить</button>
      </PageHead>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat title="Участников" value={fmtInt(data.stats.participants)} icon={Users} sub={`с активной подпиской: ${fmtInt(data.stats.active_participants)}`} />
        <Stat title="Номеров выдано" value={fmtInt(data.stats.numbers)} icon={Hash} />
        <Stat title="Начислений" value={fmtInt(data.stats.entries)} icon={Ticket} sub="оплаты и друзья" />
        <Stat title="В клубе" value={fmtInt(data.stats.club_members)} icon={Trophy} sub="выдано приглашений" />
      </div>

      <Panel title="Розыгрыш" right={<Toggle on={form.enabled} onChange={() => { if (!readOnly) void save({ enabled: !form.enabled }); }} />}>
        <div className="grid gap-5 lg:grid-cols-2">
          <div>
            <div className="mb-2 text-sm font-medium text-white">Купоны за тариф</div>
            <div className="grid grid-cols-4 gap-2">
              {MONTHS.map((m) => (
                <label key={m}><span className={label}>{m} мес</span>
                  <input className={inputCls} disabled={readOnly} inputMode="numeric" value={form.coupons[String(m)] ?? 0}
                    onChange={(e) => set({ coupons: { ...form.coupons, [String(m)]: Math.max(0, Math.round(num(e.target.value))) } })} />
                </label>
              ))}
            </div>
            <div className="mb-2 mt-4 text-sm font-medium text-white">Бонус тарифа сразу (×)</div>
            <div className="grid grid-cols-4 gap-2">
              {MONTHS.map((m) => (
                <label key={m}><span className={label}>{m} мес</span>
                  <input className={inputCls} disabled={readOnly} inputMode="decimal" value={form.plan_mult[String(m)] ?? 1}
                    onChange={(e) => set({ plan_mult: { ...form.plan_mult, [String(m)]: num(e.target.value, 1) } })} />
                </label>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-2 text-sm font-medium text-white">Бонус за продление без пауз (×) — 1-й, 2-й, 3-й+ месяц</div>
            <input className={inputCls} disabled={readOnly} value={streakText} placeholder="1, 1.5, 2"
              onChange={(e) => { setStreakText(e.target.value); set({ streak: e.target.value.split(/[;\s]+|,\s+/).filter(Boolean).map((x) => num(x, 1)) }); }} />
            <div className="mt-4 grid grid-cols-2 gap-2">
              <label><span className={label}>Можно опоздать с продлением, дней</span>
                <input className={inputCls} disabled={readOnly} inputMode="numeric" value={form.grace_days} onChange={(e) => set({ grace_days: Math.max(0, Math.round(num(e.target.value))) })} />
              </label>
              <label><span className={label}>Купонов за оплатившего друга</span>
                <input className={inputCls} disabled={readOnly} inputMode="numeric" value={form.friend} onChange={(e) => set({ friend: Math.max(0, Math.round(num(e.target.value))) })} />
              </label>
            </div>
            <p className="mt-3 text-xs text-white/40">Итог: ⌈(купоны тарифа) × max(бонус за продление, бонус тарифа)⌉. Пробник номеров не даёт.</p>
          </div>
        </div>
      </Panel>

      <Panel title="Призы" right={<span className="text-xs text-white/40">image: panamera | iphone | card | ссылка https://…</span>}>
        <textarea className={`${inputCls} min-h-[180px] font-mono text-xs`} disabled={readOnly} value={prizesText} onChange={(e) => setPrizesText(e.target.value)} />
        <p className="mt-2 text-xs text-white/40">Поля: title, subtitle, when (подпись), goal (цель по участникам — полоска прогресса), date (ISO — обратный отсчёт).</p>
      </Panel>

      <Panel title="Закрытый клуб и экран">
        <div className="grid gap-3 lg:grid-cols-4">
          <label><span className={label}>ID чата клуба (бот — админ)</span>
            <input className={inputCls} disabled={readOnly} placeholder="-100…" value={form.club_chat_id} onChange={(e) => set({ club_chat_id: e.target.value.trim() })} />
          </label>
          <label><span className={label}>Название</span>
            <input className={inputCls} disabled={readOnly} value={form.club_title} onChange={(e) => set({ club_title: e.target.value })} />
          </label>
          <label><span className={label}>Подпись</span>
            <input className={inputCls} disabled={readOnly} value={form.club_line} onChange={(e) => set({ club_line: e.target.value })} />
          </label>
          <label><span className={label}>Серверов (пусто — считать по нодам)</span>
            <input className={inputCls} disabled={readOnly} inputMode="numeric" value={form.servers ? form.servers : ''} onChange={(e) => set({ servers: e.target.value.trim() ? Math.max(0, Math.round(num(e.target.value))) : null })} />
          </label>
        </div>
        <p className="mt-2 text-xs text-white/40">Вход в клуб — одноразовая ссылка на 1 час, только с активной оплаченной подпиской. Закончилась подписка — бот убирает из чата (проверка раз в 10 минут).</p>
      </Panel>

      {!readOnly && (
        <div className="flex justify-end">
          <button disabled={busy} onClick={() => void save()} className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-black disabled:opacity-50">
            {busy ? <Spinner size={16} /> : <Save size={16} />}Сохранить
          </button>
        </div>
      )}

      <Panel title="Реестр участников" right={
        <div className="flex gap-2">
          <button onClick={() => void download(false)} className="inline-flex items-center gap-2 rounded-xl bg-white/10 px-3 py-1.5 text-xs text-white hover:bg-white/15"><Download size={14} />Активные</button>
          <button onClick={() => void download(true)} className="inline-flex items-center gap-2 rounded-xl bg-white/5 px-3 py-1.5 text-xs text-white/70 hover:bg-white/10"><Download size={14} />Все</button>
        </div>
      }>
        <p className="mb-3 text-xs text-white/40">CSV с диапазонами номеров; SHA-256 файла приходит вместе с ним — его публикуют за час до эфира.</p>
        {data.top.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-white/40"><th className="py-2 pr-3">#</th><th className="py-2 pr-3">Пользователь</th><th className="py-2 pr-3">Номеров</th><th className="py-2">Подписка</th></tr></thead>
              <tbody>
                {data.top.map((l, i) => (
                  <tr key={l.user_id} className="border-t border-white/5">
                    <td className="py-2 pr-3 text-white/40">{i + 1}</td>
                    <td className="py-2 pr-3"><button className="text-white hover:underline" onClick={() => onOpenUser?.(l.user_id)}>{who(l)}</button></td>
                    <td className="py-2 pr-3 font-semibold text-white">{fmtInt(l.count)}</td>
                    <td className={`py-2 ${l.active ? 'text-emerald-400' : 'text-white/40'}`}>{l.active ? 'активна' : 'нет'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div className="py-6 text-center text-sm text-white/40">Пока никто не получил номеров</div>}
      </Panel>
    </div>
  );
};
