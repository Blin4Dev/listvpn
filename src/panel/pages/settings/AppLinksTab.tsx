import React, { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { Spinner } from '../../components/ui';
import { apiFetch, parseApiErr } from '../../lib/api';
import type { ToastType } from '../../lib/types';

type Links = { incy_ios: string; incy_android: string; happ_ios: string; happ_android: string };

const ROWS: { app: string; fields: { key: keyof Links; label: string; ph: string }[] }[] = [
  { app: 'Incy', fields: [
    { key: 'incy_ios', label: 'iPhone / iPad', ph: 'https://apps.apple.com/ru/app/incy/id6756943388' },
    { key: 'incy_android', label: 'Android', ph: 'https://play.google.com/store/apps/details?id=llc.itdev.incy' },
  ] },
  { app: 'Happ', fields: [
    { key: 'happ_ios', label: 'iPhone / iPad', ph: 'https://apps.apple.com/ru/app/happ-proxy-utility-plus/id6746188973' },
    { key: 'happ_android', label: 'Android', ph: 'https://play.google.com/store/apps/details?id=com.happproxy&hl=ru' },
  ] },
];

// ссылки на скачивание приложений для телефонов — общие для всех проектов
export const AppLinksSettingsTab: React.FC<{ onToast: (t: string, m: string, ty: ToastType) => void }> = ({ onToast }) => {
  const [v, setV] = useState<Links | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    apiFetch('/panel/settings/app-links').then(setV).catch((e) => onToast('Ошибка', parseApiErr(e, 'Не удалось загрузить'), 'error'));
  }, []);
  if (!v) return <div style={{ padding: 40, display: 'flex', justifyContent: 'center' }}><Spinner /></div>;
  const save = async () => {
    setBusy(true);
    try {
      setV(await apiFetch('/panel/settings/app-links', { method: 'PUT', body: JSON.stringify(v) }));
      onToast('Сохранено', 'Ссылки применены во всех проектах', 'success');
    } catch (e) { onToast('Ошибка', parseApiErr(e, 'Не удалось сохранить'), 'error'); }
    finally { setBusy(false); }
  };
  return (
    <div className="card" style={{ padding: 24 }}>
      <h3 className="h-sec mb-1">Ссылки на приложения</h3>
      <div className="sub mb-4" style={{ fontSize: 13 }}>
        Куда ведёт кнопка «Скачать» в инструкции по подключению — сразу во всех проектах, без пересборки.
        Пустое поле — ссылка по умолчанию (серым).
      </div>
      <div className="flex flex-col gap-5">
        {ROWS.map((r) => (
          <div key={r.app}>
            <div style={{ fontWeight: 500, marginBottom: 8 }}>{r.app}</div>
            <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
              {r.fields.map((f) => (
                <div key={f.key}>
                  <label className="field-label">{f.label}</label>
                  <input className="input mono" value={v[f.key]} placeholder={f.ph} onChange={(e) => setV({ ...v, [f.key]: e.target.value.trim() })} />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <button className="btn solid mt-5" disabled={busy} onClick={() => void save()}>
        {busy ? <Spinner size={16} /> : <Save size={16} />} Сохранить
      </button>
    </div>
  );
};
