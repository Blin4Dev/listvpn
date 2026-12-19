import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Film, RefreshCw, Repeat, Save, Send, Trash2, Upload } from 'lucide-react';
import { PageHead, Panel, Spinner, Stat, Toggle } from '../components/ui';
import { apiFetch, apiUpload, parseApiErr } from '../lib/api';
import { fmtInt } from '../lib/format';
import type { ToastType } from '../lib/types';

// OPN: воронка после созвона 15 декабря — 18 автосообщений бота, кружки, проверка на себе, сообщение о сбое

type Toast = (t: string, m: string, ty: ToastType) => void;
type Step = {
  id: string; stage: string; title: string; when: string; cond: string; circle: boolean; media: string | null;
  enabled: boolean; text: string; default_text: string; custom: boolean; buttons: string[]; sent: number;
  manual: boolean; by_bot: boolean;
};
type Media = { key: string; title: string; kind: string; has: boolean; size: number; updated_at: string | null };
type Data = {
  available: boolean; enabled: boolean; since: string | null; cabinet: boolean; steps: Step[]; media: Media[];
  autopay: { enabled: number; saved: number; charged: number; failed: number } | null; placeholders: string[];
};

const inputCls = 'w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-white/30';
const TG_KEY = 'funnel_test_tg';

export const FunnelPage: React.FC<{ onToast: Toast; readOnly?: boolean }> = ({ onToast, readOnly }) => {
  const [data, setData] = useState<Data | null>(null);
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const [tg, setTg] = useState(() => { try { return localStorage.getItem(TG_KEY) || ''; } catch { return ''; } });
  const [hours, setHours] = useState(24);

  const apply = (d: Data) => { setData(d); setTexts(Object.fromEntries(d.steps.map((s) => [s.id, s.text]))); };
  const load = useCallback(async () => {
    try { apply(await apiFetch('/panel/funnel')); } catch (e) { onToast('Ошибка', parseApiErr(e, 'Не удалось загрузить воронку'), 'error'); }
  }, [onToast]);
  useEffect(() => { void load(); }, [load]);

  const stages = useMemo(() => {
    const out: { stage: string; steps: Step[] }[] = [];
    for (const s of data?.steps || []) {
      const g = out.find((x) => x.stage === s.stage);
      if (g) g.steps.push(s); else out.push({ stage: s.stage, steps: [s] });
    }
    return out;
  }, [data]);
  const media = useMemo(() => Object.fromEntries((data?.media || []).map((m) => [m.key, m])), [data]);

  if (!data) return <div className="flex justify-center py-20"><Spinner /></div>;

  const put = async (body: Record<string, unknown>, ok = 'Сохранено') => {
    if (readOnly) return;
    try { apply(await apiFetch('/panel/funnel', { method: 'PUT', body: JSON.stringify(body) })); onToast(ok, 'Воронка обновлена', 'success'); }
    catch (e) { onToast('Ошибка', parseApiErr(e, 'Не удалось сохранить'), 'error'); }
  };
  const dirty = data.steps.filter((s) => (texts[s.id] ?? s.text) !== s.text);
  const saveTexts = () => put({ steps: Object.fromEntries(dirty.map((s) => [s.id, { text: texts[s.id] }])) }, 'Тексты сохранены');

  const upload = async (key: string, file?: File | null) => {
    if (!file || readOnly) return;
    if (file.size > 50 * 1024 * 1024) { onToast('Ошибка', 'Файл до 50 МБ', 'error'); return; }
    setBusy(`m:${key}`);
    try { apply(await apiUpload(`/panel/funnel/media/${key}`, file)); onToast('Загружено', file.name, 'success'); }
    catch (e) { onToast('Ошибка', parseApiErr(e, 'Не удалось загрузить'), 'error'); }
    finally { setBusy(''); }
  };
  const removeMedia = async (key: string) => {
    if (readOnly || !window.confirm('Удалить видео? Шаг уйдёт текстом.')) return;
    try { apply(await apiFetch(`/panel/funnel/media/${key}`, { method: 'DELETE' })); } catch (e) { onToast('Ошибка', parseApiErr(e), 'error'); }
  };
  const test = async (step: string) => {
    const id = Number(tg.trim());
    if (!id) { onToast('Telegram ID', 'Впишите свой Telegram ID вверху страницы', 'error'); return; }
    try { localStorage.setItem(TG_KEY, String(id)); } catch { /* */ }
    setBusy(`t:${step}`);
    try {
      await apiFetch('/panel/funnel/test', { method: 'POST', body: JSON.stringify({ step, telegram_id: id }) });
      onToast('Отправлено', `Шаг ${step} — проверьте бота`, 'success');
    } catch (e) { onToast('Ошибка', parseApiErr(e, 'Не отправилось'), 'error'); }
    finally { setBusy(''); }
  };
  const incident = async () => {
    if (readOnly) return;
    if (!window.confirm(`Добавить +${hours} ч ВСЕМ активным подпискам и разослать сообщение о сбое?`)) return;
    try {
      const r = await apiFetch('/panel/funnel/incident', { method: 'POST', body: JSON.stringify({ hours }) });
      onToast('Запущено', r.message || 'В фоне', 'success');
    } catch (e) { onToast('Ошибка', parseApiErr(e), 'error'); }
  };
  const totalSent = data.steps.reduce((a, s) => a + s.sent, 0);

  return (
    <div className="space-y-6">
      <PageHead title="Воронка" sub="Автосообщения бота после созвона 15 декабря: дожим, подключение, рефералы, удержание и возврат">
        <button onClick={() => void load()} className="inline-flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"><RefreshCw size={16} />Обновить</button>
      </PageHead>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat title="Отправлено сообщений" value={fmtInt(totalSent)} icon={Send} sub={data.since ? `с ${new Date(data.since).toLocaleDateString('ru-RU')}` : 'воронка ещё не включалась'} />
        <Stat title="Кружков и видео" value={`${data.media.filter((m) => m.has).length} из ${data.media.length}`} icon={Film} sub="без кружка шаг уходит текстом" />
        {data.autopay ? <Stat title="Автопродление" value={fmtInt(data.autopay.enabled)} icon={Repeat} sub={`карта сохранена: ${fmtInt(data.autopay.saved)}`} /> : null}
        {data.autopay ? <Stat title="Автосписания" value={fmtInt(data.autopay.charged)} icon={CheckCircle2} sub={`не прошло: ${fmtInt(data.autopay.failed)}`} /> : null}
      </div>

      <Panel title="Воронка" right={<Toggle on={data.enabled} onChange={() => void put({ enabled: !data.enabled }, data.enabled ? 'Выключено' : 'Включено')} />}>
        <div className="grid gap-3 text-sm text-white/70 lg:grid-cols-2">
          <p>Шлёт только тем, кто пришёл в бота после первого включения — старую базу не поднимает. Заменяет у проекта обычный онбординг, «не подключил», подарок вернувшимся и напоминание за 3 дня.</p>
          <p>{data.cabinet ? 'Кнопки сообщений открывают кабинет в боте (продление, ключ, поддержка, рефералы).' : 'Кабинет в боте у проекта выключен — кнопки сообщений не сработают. Включите feature bot_cabinet.'}</p>
        </div>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <label className="w-56"><span className="mb-1 block text-xs text-white/50">Ваш Telegram ID — для «Прислать себе»</span>
            <input className={inputCls} inputMode="numeric" placeholder="123456789" value={tg} onChange={(e) => setTg(e.target.value.replace(/\D/g, ''))} />
          </label>
          <span className="pb-2 text-xs text-white/40">Подстановки: {data.placeholders.join(' ')}</span>
        </div>
      </Panel>

      <Panel title="Кружки и видео" right={<span className="text-xs text-white/40">mp4 (H.264), кружок — квадратный, до 1 минуты</span>}>
        <div className="grid gap-2 lg:grid-cols-2">
          {data.media.map((m) => (
            <div key={m.key} className="flex items-center gap-3 rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2">
              <Film size={18} className={m.has ? 'text-emerald-400' : 'text-white/30'} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm text-white">{m.title}</div>
                <div className="text-xs text-white/40">{m.has ? `${(m.size / 1024 / 1024).toFixed(1)} МБ · ${m.updated_at ? new Date(m.updated_at).toLocaleString('ru-RU') : ''}` : 'не загружено'}</div>
              </div>
              {!readOnly && (
                <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs text-white hover:bg-white/15">
                  {busy === `m:${m.key}` ? <Spinner size={14} /> : <Upload size={14} />}{m.has ? 'Заменить' : 'Загрузить'}
                  <input type="file" accept="video/mp4" className="hidden" onChange={(e) => { void upload(m.key, e.target.files?.[0]); e.target.value = ''; }} />
                </label>
              )}
              {m.has && !readOnly && <button onClick={() => void removeMedia(m.key)} className="rounded-lg p-1.5 text-white/40 hover:bg-white/10 hover:text-white"><Trash2 size={14} /></button>}
            </div>
          ))}
        </div>
      </Panel>

      {stages.map((g) => (
        <Panel key={g.stage} title={g.stage}>
          <div className="space-y-3">
            {g.steps.map((s) => {
              const m = s.media ? media[s.media] : null;
              return (
                <div key={s.id} className={`rounded-2xl border border-white/5 bg-white/[0.03] p-4 ${s.enabled ? '' : 'opacity-60'}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-white/10 px-2 py-0.5 font-mono text-xs text-white/80">{s.id}</span>
                    <span className="text-sm font-semibold text-white">{s.title}</span>
                    {s.circle && <span className={`rounded-md px-2 py-0.5 text-xs ${m?.has ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'}`}>{m?.has ? 'кружок загружен' : 'кружка нет — уйдёт текстом'}</span>}
                    <span className="ml-auto text-xs text-white/40">отправлено: {fmtInt(s.sent)}</span>
                    {!s.by_bot && !s.manual && <Toggle on={s.enabled} onChange={() => void put({ steps: { [s.id]: { enabled: !s.enabled } } })} />}
                  </div>
                  <div className="mt-1 text-xs text-white/50">{s.when} · {s.cond}</div>
                  <textarea className={`${inputCls} mt-3 min-h-[96px] font-mono text-xs`} disabled={readOnly} value={texts[s.id] ?? s.text}
                    onChange={(e) => setTexts({ ...texts, [s.id]: e.target.value })} />
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {s.buttons.map((b) => <span key={b} className="rounded-lg border border-white/10 px-2 py-1 text-xs text-white/70">{b}</span>)}
                    <span className="flex-1" />
                    {(s.custom || (texts[s.id] ?? s.text) !== s.default_text) && !readOnly && (
                      <button onClick={() => setTexts({ ...texts, [s.id]: s.default_text })} className="text-xs text-white/50 hover:text-white">текст по умолчанию</button>
                    )}
                    <button onClick={() => void test(s.id)} className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs text-white hover:bg-white/15">
                      {busy === `t:${s.id}` ? <Spinner size={14} /> : <Send size={14} />}Прислать себе
                    </button>
                  </div>
                  {s.id === 'l2' && !readOnly && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-amber-500/10 p-3">
                      <AlertTriangle size={16} className="text-amber-300" />
                      <span className="text-xs text-amber-100">Сбой: всем активным +</span>
                      <input className="w-16 rounded-lg border border-white/10 bg-black/30 px-2 py-1 text-xs text-white" inputMode="numeric" value={hours}
                        onChange={(e) => setHours(Math.max(1, Math.min(168, Number(e.target.value.replace(/\D/g, '')) || 1)))} />
                      <span className="text-xs text-amber-100">ч и это сообщение</span>
                      <button onClick={() => void incident()} className="ml-auto rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-semibold text-black">Сообщить о сбое</button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Panel>
      ))}

      {!readOnly && dirty.length > 0 && (
        <div className="sticky bottom-4 flex justify-end">
          <button onClick={() => void saveTexts()} className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-black shadow-lg">
            <Save size={16} />Сохранить тексты ({dirty.length})
          </button>
        </div>
      )}
    </div>
  );
};
