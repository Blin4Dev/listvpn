import React, { useEffect, useRef, useState } from 'react';
import { Download, Gift, Plus, Send, Shuffle, Ticket, Trash2, Users } from 'lucide-react';
import { Stat, Toggle } from '../components/ui';
import { apiFetch, apiFetchRaw, parseApiErr } from '../lib/api';
import { fmtInt } from '../lib/format';
import type { ToastType } from '../lib/types';

// Конкурс с билетами (feature contest_tickets): правила, призы, нарезчики, участники, розыгрыш и выдача.
type Person = { user_id: number; username: string | null; first_name: string | null; telegram_id: number | null };
type Rules = {
  by_months: Record<string, number>; first_purchase: boolean; friend: number; both_extra: boolean;
  views_per_ticket: number; one_prize: boolean; public: boolean; media_url: string;
};
type Prize = { from: number; to: number; title: string; months: number };
type Winner = Person & { place: number; ticket: number; prize: string; months: number; status: 'pending' | 'granting' | 'done'; notified_at: string | null };
export type TicketsData = {
  phase: 'off' | 'soon' | 'running' | 'ended' | 'drawn';
  rules: Rules; prizes: Prize[]; totals: { tickets: number; participants: number };
  leaderboard: (Person & { tickets: number; own: number; friends: number; extra: number })[];
  extra: (Person & { id: number; kind: 'video' | 'manual'; count: number; link: string | null; views: number | null; note: string | null })[];
  winners: Winner[]; draw: { hash: string; seed: string; tickets: number; at: string } | null;
};

const MONTHS = ['1', '3', '6', '12'];
const num = (v: string) => Math.max(0, Math.floor(Number(v.replace(/\D/g, '')) || 0));

export const ContestTickets: React.FC<{
  data: TicketsData; readOnly?: boolean; onToast: (t: string, m: string, ty: ToastType) => void; onOpenUser?: (id: number) => void; reload: () => Promise<void>;
}> = ({ data, readOnly, onToast, onOpenUser, reload }) => {
  const [rules, setRules] = useState<Rules>(data.rules);
  const [prizes, setPrizes] = useState<Prize[]>(data.prizes);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'video' | 'manual'>('video');
  const [form, setForm] = useState({ user: '', link: '', views: '', count: '1', note: '' });
  const dirtyR = useRef(false), dirtyP = useRef(false);
  // автообновление страницы не затирает несохранённые правки
  useEffect(() => { if (!dirtyR.current) setRules(data.rules); if (!dirtyP.current) setPrizes(data.prizes); }, [data]);

  const drawn = data.winners.length > 0;
  const locked = !!readOnly || drawn || busy;
  const editR = (p: Partial<Rules>) => { dirtyR.current = true; setRules((r) => ({ ...r, ...p })); };
  const editP = (i: number, p: Partial<Prize>) => { dirtyP.current = true; setPrizes((a) => a.map((x, k) => (k === i ? { ...x, ...p } : x))); };

  const run = async (path: string, method: string, body: unknown, ok: string | ((r: any) => string)) => {
    setBusy(true);
    try {
      const r = await apiFetch(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
      onToast('Конкурс', typeof ok === 'string' ? ok : ok(r), r?.failed?.length ? 'error' : 'success');
      return true;
    } catch (e) { onToast('Ошибка', parseApiErr(e, 'Не получилось'), 'error'); return false; } finally { setBusy(false); }
  };
  const act = async (...a: Parameters<typeof run>) => { if (await run(...a)) await reload(); };

  const saveRules = async () => { if (await run('/panel/contest', 'PUT', { rules }, 'Правила сохранены, билеты пересчитаны')) { dirtyR.current = false; await reload(); } };
  const savePrizes = async () => { if (await run('/panel/contest', 'PUT', { prizes }, 'Призы сохранены')) { dirtyP.current = false; await reload(); } };
  const addTicket = async () => {
    const body = mode === 'video' ? { user: form.user, link: form.link, views: num(form.views) } : { user: form.user, count: num(form.count), note: form.note };
    if (await run('/panel/contest/tickets', 'POST', body, (r) => `${r.user}: ${r.updated ? 'просмотры обновлены' : 'записано'}, билетов ${r.count}. Всего у человека: ${r.total}`)) {
      setForm({ user: '', link: '', views: '', count: '1', note: '' }); await reload();
    }
  };
  const registry = async () => {
    try {
      const blob = await (await apiFetchRaw('/panel/contest/registry')).blob();
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'konkurs-bilety.csv'; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (e) { onToast('Ошибка', parseApiErr(e, 'Не удалось скачать'), 'error'); }
  };

  const who = (p: Person) => (
    <button className="link" style={{ background: 'none', border: 'none', padding: 0, color: 'inherit', cursor: 'pointer', textAlign: 'left' }} onClick={() => onOpenUser?.(p.user_id)}>
      {p.username ? `@${p.username}` : p.first_name || `id${p.user_id}`}
    </button>
  );
  const flag = (label: string, hint: string, k: 'first_purchase' | 'both_extra' | 'one_prize' | 'public') => (
    <div className="flex items-center gap-3" key={k}>
      <Toggle on={rules[k]} onChange={() => { if (!locked) editR({ [k]: !rules[k] }); }} />
      <div><div style={{ fontSize: 14 }}>{label}</div><div className="faint" style={{ fontSize: 12 }}>{hint}</div></div>
    </div>
  );
  const toGrant = data.winners.filter((w) => w.months && w.status === 'pending').length;
  const toWrite = data.winners.filter((w) => !w.notified_at).length;
  const canReset = drawn && data.winners.every((w) => w.status === 'pending' && !w.notified_at);

  return (
    <>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Stat title="Билетов" value={fmtInt(data.totals.tickets)} icon={Ticket} sub="возвращённые оплаты не считаются" />
        <Stat title="Людей с билетами" value={fmtInt(data.totals.participants)} icon={Users} />
      </div>

      <div className="card" style={{ padding: 24 }}>
        <h3 className="h-sec">Итоги</h3>
        {!drawn ? (
          <>
            <div className="faint mt-2" style={{ fontSize: 13 }}>
              {data.phase === 'ended' || data.phase === 'off'
                ? 'Система случайно выберет победителей по билетам: чем больше билетов, тем выше шанс.'
                : 'Выбрать победителей можно после даты конца или когда конкурс выключен.'}
            </div>
            <div className="flex flex-wrap gap-2 mt-4">
              {!readOnly && <button className="btn solid" disabled={locked || !['ended', 'off'].includes(data.phase) || !data.totals.tickets}
                onClick={() => { if (confirm(`Выбрать победителей?\n\nУчаствуют ${fmtInt(data.totals.tickets)} билетов. Люди сразу увидят итоги в приложении, если конкурс включён.`)) void act('/panel/contest/draw', 'POST', null, (r) => `Победителей: ${r.winners}`); }}><Shuffle size={15} /> Выбрать победителей</button>}
              <button className="btn" disabled={!data.totals.tickets} onClick={() => void registry()}><Download size={15} /> Реестр билетов</button>
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-wrap gap-2 mt-3">
              {!readOnly && <button className="btn solid" disabled={busy || !toGrant}
                onClick={() => { if (confirm(`Начислить подписки победителям?\n\nПодписок: ${toGrant}. Начислятся сразу, отменить это нельзя. Бот никому не напишет.`)) void act('/panel/contest/deliver', 'POST', null, (r) => `Подписок начислено: ${r.granted}${r.failed.length ? `. Проверьте места: ${r.failed.join(', ')}` : ''}`); }}><Gift size={15} /> Начислить подписки</button>}
              {!readOnly && <button className="btn" disabled={busy || !toWrite}
                onClick={() => { if (confirm(`Написать победителям в бота?\n\nСообщение получат: ${toWrite}. Отменить отправку нельзя.`)) void act('/panel/contest/message', 'POST', null, (r) => `Написали: ${r.notified}${r.skipped ? `, не дошло: ${r.skipped}` : ''}`); }}><Send size={15} /> Написать победителям</button>}
              <button className="btn" onClick={() => void registry()}><Download size={15} /> Реестр билетов</button>
              {!readOnly && canReset && <button className="btn danger" disabled={busy} onClick={() => { if (confirm('Сбросить итоги? Победителей можно будет выбрать заново.')) void act('/panel/contest/draw', 'DELETE', null, 'Итоги сброшены'); }}>Сбросить итоги</button>}
            </div>
            <div style={{ overflowX: 'auto', marginTop: 16 }}><table className="tbl">
              <thead><tr><th>Место</th><th>Победитель</th><th>Билет</th><th>Приз</th><th>Статус</th><th /></tr></thead>
              <tbody>{data.winners.map((w) => (
                <tr key={w.place}>
                  <td style={{ fontWeight: 600 }}>{w.place}</td><td>{who(w)}<div className="mono faint" style={{ fontSize: 12 }}>{w.telegram_id ?? '—'}</div></td><td className="muted">{w.ticket}</td><td style={{ minWidth: 180 }}>{w.prize}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <span className={`badge ${w.status === 'done' ? 'solid' : 'line'}`}>{w.status === 'done' ? 'Выдано' : w.status === 'granting' ? 'Проверьте вручную' : 'Не выдано'}</span>
                    {w.notified_at ? <span className="faint" style={{ marginLeft: 8, fontSize: 12 }}>написали</span> : null}
                  </td>
                  <td>{!readOnly && w.status !== 'done' ? <div className="flex flex-col gap-2" style={{ alignItems: 'flex-end', whiteSpace: 'nowrap' }}>
                    {!w.months || w.status === 'granting' ? <button className="btn sm" disabled={busy} onClick={() => { if (confirm(`Отметить, что приз за ${w.place} место передан?`)) void act(`/panel/contest/winners/${w.place}/done`, 'POST', null, 'Отмечено'); }}>Приз передан</button> : null}
                    {w.status === 'pending' ? <button className="btn sm" disabled={busy} onClick={() => { if (confirm(`Выбрать другого победителя на ${w.place} место?\n\nНынешний потеряет приз.`)) void act(`/panel/contest/winners/${w.place}/redraw`, 'POST', null, 'Выбран другой победитель'); }}>Выбрать другого</button> : null}
                  </div> : null}</td>
                </tr>))}</tbody>
            </table></div>
            {data.draw ? <div className="faint mt-3" style={{ fontSize: 12, overflowWrap: 'anywhere' }}>
              Проверка: SHA-256 реестра {data.draw.hash}, ключ {data.draw.seed}. Номер билета = sha256("реестр:ключ:попытка") mod {data.draw.tickets} + 1.
            </div> : null}
          </>
        )}
      </div>

      <div className="card" style={{ padding: 24 }}>
        <h3 className="h-sec">Правила</h3>
        <label className="field-label mt-4" style={{ display: 'block' }}>Билетов за свою оплату, по сроку</label>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {MONTHS.map((m) => <label key={m} className="faint" style={{ fontSize: 12 }}>{m} мес.
            <input className="input" inputMode="numeric" disabled={locked} value={rules.by_months[m]} onChange={(e) => editR({ by_months: { ...rules.by_months, [m]: num(e.target.value) } })} /></label>)}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-4">
          <div><label className="field-label">Пригласившему за оплату друга</label><input className="input" inputMode="numeric" disabled={locked} value={rules.friend} onChange={(e) => editR({ friend: num(e.target.value) })} /></div>
          <div><label className="field-label">Просмотров на 1 билет</label><input className="input" inputMode="numeric" disabled={locked} value={rules.views_per_ticket} onChange={(e) => editR({ views_per_ticket: num(e.target.value) })} /></div>
          <div><label className="field-label">Подробности для нарезчиков</label><input className="input" disabled={locked} value={rules.media_url} placeholder="@канал или https://…" onChange={(e) => editR({ media_url: e.target.value })} /></div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-5">
          {flag('Билет за первую покупку', 'Выключено: билет только за продление или если человека пригласили', 'first_purchase')}
          {flag('Другу ещё билет сверх своего', 'Выключено: за оплату друга у вас +1 и у него +1 за оплату', 'both_extra')}
          {flag('Один человек — одно место', 'Второй раз того же человека не выбираем', 'one_prize')}
          {flag('Показывать людям', 'Экран «Конкурс» в приложении и кнопка в боте', 'public')}
        </div>
        {!readOnly && !drawn ? <div className="flex items-center gap-3 mt-5"><button className="btn solid" disabled={busy || !dirtyR.current} onClick={() => void saveRules()}>Сохранить правила</button>
          <span className="faint" style={{ fontSize: 12 }}>Билеты за все оплаты с даты старта пересчитаются по новым правилам.</span></div> : null}
      </div>

      <div className="card" style={{ padding: 24 }}>
        <h3 className="h-sec">Призы</h3>
        <div className="faint mt-2" style={{ fontSize: 12 }}>«Подписка, мес.»: 0 — приз передаёте сами, больше нуля — подписка начислится кнопкой в итогах.</div>
        <div className="flex flex-col gap-2 mt-4">
          {prizes.map((p, i) => (
            <div key={i} className="flex flex-wrap gap-2" style={{ alignItems: 'flex-end' }}>
              <label className="faint" style={{ fontSize: 12, flex: '0 0 64px', minWidth: 0 }}>{i ? '' : 'С места'}<input className="input" aria-label="С места" inputMode="numeric" disabled={locked} value={p.from} onChange={(e) => editP(i, { from: num(e.target.value) })} /></label>
              <label className="faint" style={{ fontSize: 12, flex: '0 0 64px', minWidth: 0 }}>{i ? '' : 'По место'}<input className="input" aria-label="По место" inputMode="numeric" disabled={locked} value={p.to} onChange={(e) => editP(i, { to: num(e.target.value) })} /></label>
              <label className="faint" style={{ fontSize: 12, flex: '1 1 220px', minWidth: 0 }}>{i ? '' : 'Приз'}<input className="input" aria-label="Приз" disabled={locked} value={p.title} onChange={(e) => editP(i, { title: e.target.value })} /></label>
              <label className="faint" style={{ fontSize: 12, flex: '0 0 64px', minWidth: 0 }}>{i ? '' : 'Мес.'}<input className="input" aria-label="Подписка, месяцев" inputMode="numeric" disabled={locked} value={p.months} onChange={(e) => editP(i, { months: num(e.target.value) })} /></label>
              <button className="btn sm danger" aria-label="Удалить приз" disabled={locked} onClick={() => { dirtyP.current = true; setPrizes((a) => a.filter((_, k) => k !== i)); }}><Trash2 size={14} /></button>
            </div>))}
        </div>
        {!readOnly && !drawn ? <div className="flex gap-2 mt-4">
          <button className="btn" disabled={busy} onClick={() => { dirtyP.current = true; setPrizes((a) => { const n = (a[a.length - 1]?.to || 0) + 1; return [...a, { from: n, to: n, title: '', months: 0 }]; }); }}><Plus size={15} /> Добавить приз</button>
          <button className="btn solid" disabled={busy || !dirtyP.current} onClick={() => void savePrizes()}>Сохранить призы</button>
        </div> : null}
      </div>

      <div className="card" style={{ padding: 24 }}>
        <h3 className="h-sec">Нарезчики и ручные билеты</h3>
        {!readOnly && !drawn ? <>
          <div className="flex gap-2 mt-4">
            <button className={`btn sm ${mode === 'video' ? 'solid' : ''}`} onClick={() => setMode('video')}>Видео</button>
            <button className={`btn sm ${mode === 'manual' ? 'solid' : ''}`} onClick={() => setMode('manual')}>Вручную</button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mt-3" style={{ alignItems: 'end' }}>
            <div><label className="field-label">Кому</label><input className="input" value={form.user} placeholder="@username или Telegram ID" onChange={(e) => setForm({ ...form, user: e.target.value })} /></div>
            {mode === 'video' ? <>
              <div><label className="field-label">Ссылка на видео</label><input className="input" value={form.link} placeholder="https://…" onChange={(e) => setForm({ ...form, link: e.target.value })} /></div>
              <div><label className="field-label">Просмотров</label><input className="input" inputMode="numeric" value={form.views} placeholder="120000" onChange={(e) => setForm({ ...form, views: e.target.value })} /></div>
            </> : <>
              <div><label className="field-label">Билетов</label><input className="input" inputMode="numeric" value={form.count} onChange={(e) => setForm({ ...form, count: e.target.value })} /></div>
              <div><label className="field-label">За что</label><input className="input" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></div>
            </>}
            <button className="btn solid" disabled={busy || !form.user.trim() || (mode === 'video' ? !form.link.trim() || !form.views : !num(form.count))} onClick={() => void addTicket()}>
              {mode === 'video' && form.views ? `Записать: ${fmtInt(Math.floor(num(form.views) / Math.max(1, data.rules.views_per_ticket)))} бил.` : 'Записать'}</button>
          </div>
          <div className="faint mt-2" style={{ fontSize: 12 }}>Просмотры выросли — введите ту же ссылку с новым числом, билеты обновятся.</div>
        </> : null}
        {data.extra.length ? <div style={{ overflowX: 'auto', marginTop: 16 }}><table className="tbl">
          <thead><tr><th>Кому</th><th>Видео / за что</th><th>Просмотров</th><th>Билетов</th><th /></tr></thead>
          <tbody>{data.extra.map((x) => <tr key={x.id}><td>{who(x)}</td>
            <td style={{ maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x.link ? <a href={x.link} target="_blank" rel="noreferrer">{x.link.replace('https://', '')}</a> : x.note || 'вручную'}</td>
            <td className="muted">{x.views == null ? '—' : fmtInt(x.views)}</td><td style={{ fontWeight: 600 }}>{x.count}</td>
            <td style={{ textAlign: 'right' }}>{!locked ? <button className="btn sm danger" aria-label="Удалить" onClick={() => { if (confirm('Удалить эту запись вместе с билетами?')) void act(`/panel/contest/tickets/${x.id}`, 'DELETE', null, 'Удалено'); }}><Trash2 size={14} /></button> : null}</td></tr>)}</tbody>
        </table></div> : <div className="sub mt-4">Записей пока нет</div>}
      </div>

      <div className="tbl-wrap">
        <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)' }}><h3 className="h-sec flex items-center gap-2"><Ticket size={16} /> У кого больше билетов</h3></div>
        {data.leaderboard.length ? <div style={{ overflowX: 'auto', maxHeight: 460 }}><table className="tbl">
          <thead><tr><th>Пользователь</th><th>Telegram ID</th><th>За оплаты</th><th>За друзей</th><th>Видео и вручную</th><th>Всего</th></tr></thead>
          <tbody>{data.leaderboard.map((x) => <tr key={x.user_id}><td>{who(x)}</td><td className="mono muted">{x.telegram_id ?? '—'}</td><td className="muted">{x.own}</td><td className="muted">{x.friends}</td><td className="muted">{x.extra}</td><td style={{ fontWeight: 600 }}>{x.tickets}</td></tr>)}</tbody>
        </table></div> : <div className="sub" style={{ padding: 24, textAlign: 'center' }}>Билетов пока нет</div>}
      </div>
    </>
  );
};
