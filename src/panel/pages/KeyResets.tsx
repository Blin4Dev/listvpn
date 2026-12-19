import React, { useEffect, useState } from 'react';
import { Check, KeyRound, RefreshCw, X } from 'lucide-react';
import { Spinner } from '../components/ui';
import { apiFetch, parseApiErr } from '../lib/api';
import type { ToastType } from '../lib/types';

type Item = {
  id: number; project_id: string; project_name: string; user_id: number; user_label: string; telegram_id: number | null;
  status: 'pending' | 'approved' | 'rejected'; reason: string; reject_reason?: string | null;
  created_at: string; decided_at?: string | null; decided_by?: string | null; subscription_status?: string | null;
};

const TABS: { id: 'pending' | 'approved' | 'rejected'; label: string }[] = [
  { id: 'pending', label: 'Новые' }, { id: 'approved', label: 'Одобрены' }, { id: 'rejected', label: 'Отклонены' },
];

const when = (iso?: string | null) => {
  if (!iso) return '';
  const d = new Date(/Z|\+/.test(iso) ? iso : `${iso}Z`);
  return d.toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

// заявки на сброс ключа: причина от человека → одобрить (ключ сбрасывается) или отказать с причиной
export const KeyResetsPage: React.FC<{ onToast: (t: string, m: string, ty: ToastType) => void; onOpenUser: (id: number) => void; onCount?: (n: number) => void }> = ({ onToast, onOpenUser, onCount }) => {
  const [tab, setTab] = useState<'pending' | 'approved' | 'rejected'>('pending');
  const [items, setItems] = useState<Item[] | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [rejecting, setRejecting] = useState<number | null>(null);
  const [rejectText, setRejectText] = useState('');

  const load = async () => {
    try {
      const r: any = await apiFetch(`/panel/key-resets?status=${tab}`);
      setItems(r.items || []);
      onCount?.(Number(r.pending || 0));
    } catch (e) { onToast('Ошибка', parseApiErr(e, 'Не удалось загрузить'), 'error'); setItems([]); }
  };
  useEffect(() => { setItems(null); void load(); }, [tab]);

  const approve = async (it: Item) => {
    if (!window.confirm(`Сбросить ключ ${it.user_label}? Старый ключ перестанет работать, устройства отвяжутся.`)) return;
    setBusy(it.id);
    try {
      await apiFetch(`/panel/key-resets/${it.id}/approve`, { method: 'POST', body: JSON.stringify({ project_id: it.project_id }) });
      onToast('Готово', 'Ключ сброшен, человеку пришло сообщение', 'success');
      await load();
    } catch (e) { onToast('Ошибка', parseApiErr(e, 'Не удалось'), 'error'); } finally { setBusy(null); }
  };
  const reject = async (it: Item) => {
    const reason = rejectText.trim();
    if (reason.length < 3) { onToast('Ошибка', 'Напишите причину отказа', 'error'); return; }
    setBusy(it.id);
    try {
      await apiFetch(`/panel/key-resets/${it.id}/reject`, { method: 'POST', body: JSON.stringify({ project_id: it.project_id, reason }) });
      onToast('Готово', 'Отказ отправлен человеку', 'success');
      setRejecting(null); setRejectText('');
      await load();
    } catch (e) { onToast('Ошибка', parseApiErr(e, 'Не удалось'), 'error'); } finally { setBusy(null); }
  };

  return (
    <div className="flex flex-col gap-4" style={{ maxWidth: 900 }}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="h-page flex items-center gap-2"><KeyRound size={20} /> Сброс ключей</h2>
        <button className="btn sm" onClick={() => { setItems(null); void load(); }}><RefreshCw size={14} /> Обновить</button>
      </div>
      <div className="flex gap-2">
        {TABS.map((t) => (
          <button key={t.id} className={`btn sm ${tab === t.id ? 'solid' : ''}`} onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
      </div>
      {items === null ? <div style={{ padding: 40, display: 'flex', justifyContent: 'center' }}><Spinner /></div>
        : items.length === 0 ? <div className="card sub" style={{ padding: 24 }}>{tab === 'pending' ? 'Новых заявок нет' : 'Пусто'}</div>
        : items.map((it) => (
          <div key={`${it.project_id}-${it.id}`} className="card" style={{ padding: 18, opacity: busy === it.id ? 0.6 : 1 }}>
            <div className="flex items-center gap-2 flex-wrap">
              <button className="btn sm" style={{ background: 'transparent', border: 'none', padding: 0, fontWeight: 600 }} onClick={() => onOpenUser(it.user_id)}>{it.user_label}</button>
              <span className="badge line">{it.project_name}</span>
              {it.subscription_status && it.subscription_status !== 'active' && it.subscription_status !== 'trial'
                ? <span className="badge line" style={{ color: '#f59e0b' }}>подписка: {it.subscription_status}</span> : null}
              <span className="sub" style={{ marginLeft: 'auto', fontSize: 12 }}>{when(it.created_at)}</span>
            </div>
            <div className="mt-3" style={{ fontSize: 14, lineHeight: '21px', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
              <span className="faint">Причина: </span>{it.reason}
            </div>
            {it.status === 'rejected' && (
              <div className="mt-2" style={{ fontSize: 13, color: '#ef4444' }}>Отказано{it.decided_by ? ` (${it.decided_by})` : ''}: {it.reject_reason}</div>
            )}
            {it.status === 'approved' && (
              <div className="mt-2" style={{ fontSize: 13, color: '#22c55e' }}>Ключ сброшен {when(it.decided_at)}{it.decided_by ? ` · ${it.decided_by}` : ''}</div>
            )}
            {it.status === 'pending' && (rejecting === it.id ? (
              <div className="mt-3 flex flex-col gap-2">
                <textarea className="input" rows={2} autoFocus value={rejectText} maxLength={1000} placeholder="Причина отказа — её увидит человек"
                  onChange={(e) => setRejectText(e.target.value)} style={{ resize: 'vertical' }} />
                <div className="flex gap-2">
                  <button className="btn sm danger" disabled={busy === it.id} onClick={() => void reject(it)}><X size={14} /> Отказать</button>
                  <button className="btn sm" onClick={() => { setRejecting(null); setRejectText(''); }}>Отмена</button>
                </div>
              </div>
            ) : (
              <div className="mt-3 flex gap-2">
                <button className="btn sm solid" disabled={busy === it.id} onClick={() => void approve(it)}><Check size={14} /> Разрешить сброс</button>
                <button className="btn sm" disabled={busy === it.id} onClick={() => { setRejecting(it.id); setRejectText(''); }}><X size={14} /> Отказать</button>
              </div>
            ))}
          </div>
        ))}
    </div>
  );
};
