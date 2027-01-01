import { getProjectId } from './project';


declare const importMeta: any | undefined;

export const rawEnv: any =
  (typeof importMeta !== 'undefined' && importMeta.env) ||
  (typeof (window as any) !== 'undefined' && (window as any).__ENV__) ||
  {};

export const BOT_USERNAME: string = rawEnv.VITE_BOT_USERNAME || rawEnv.REACT_APP_BOT_USERNAME || 'blinvpn_bot';

export function getPanelToken(): string {
  return typeof window !== 'undefined' ? localStorage.getItem('panel_token') || '' : '';
}

export function setPanelToken(token: string): void {
  if (typeof window !== 'undefined') localStorage.setItem('panel_token', token);
}

export function clearPanelToken(): void {
  if (typeof window !== 'undefined') localStorage.removeItem('panel_token');
}

// read-only: мутации с этой страницы не шлём (сервер и так откажет, тут яснее чем 403)
let writeGuard: string | null = null;
export function setWriteGuard(msg: string | null): void { writeGuard = msg; }

export async function apiFetch(path: string, options: RequestInit = {}): Promise<any> {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const method = String(options.method || 'GET').toUpperCase();
  if (writeGuard && method !== 'GET' && cleanPath.startsWith('/panel/')) {
    throw new Error(JSON.stringify({ detail: { message: writeGuard } }));
  }
  const url = `/api${cleanPath}`;
  const headers: any = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (cleanPath.startsWith('/panel')) {
    const token = getPanelToken();
    if (token) headers['Authorization'] = `Bearer ${token}`;
    // проект сети, открытый в панели (цены, пользователи, рассылки — по проекту)
    const project = getProjectId();
    if (project && !headers['X-Project']) headers['X-Project'] = project;
  }
  const res = await fetch(url, { ...options, headers });
  if (!res.ok) {
    if (res.status === 401) {
      clearPanelToken();
      // сессия кончилась: снять push чужого аккаунта
      const done = () => window.location.reload();
      try {
        if ('serviceWorker' in navigator) {
          navigator.serviceWorker.getRegistration('/')
            .then((r) => (r ? r.pushManager.getSubscription() : null))
            .then((s) => (s ? s.unsubscribe() : false))
            .catch(() => false)
            .finally(done);
        } else done();
      } catch { done(); }
    }
    const text = await res.text();
    throw new Error(text || `Request failed with status ${res.status}`);
  }
  try { return await res.json(); } catch { return null; }
}

/** GET панели без разбора JSON (файлы: CSV и т.п.) — нужен доступ к заголовкам ответа */
export async function apiFetchRaw(path: string): Promise<Response> {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const headers: Record<string, string> = {};
  const token = getPanelToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const project = getProjectId();
  if (project) headers['X-Project'] = project;
  const res = await fetch(`/api${cleanPath}`, { headers });
  if (!res.ok) throw new Error((await res.text()) || `Request failed with status ${res.status}`);
  return res;
}

/** PUT файла как есть (тело — сам файл): кружки и видео воронки */
export async function apiUpload(path: string, file: Blob): Promise<any> {
  if (writeGuard) throw new Error(JSON.stringify({ detail: { message: writeGuard } }));
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const headers: Record<string, string> = { 'Content-Type': file.type || 'video/mp4' };
  const token = getPanelToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const project = getProjectId();
  if (project) headers['X-Project'] = project;
  const res = await fetch(`/api${cleanPath}`, { method: 'PUT', headers, body: file });
  const text = await res.text();
  if (!res.ok) throw new Error(text || `Request failed with status ${res.status}`);
  return text ? JSON.parse(text) : null;
}

export const parseApiErr = (e: any, fb: string) => {
  try {
    const p = JSON.parse(e?.message || '');
    if (p?.detail?.message) return p.detail.message;
    if (p?.error) return p.error;
    if (typeof p?.detail === 'string') return p.detail;
    if (Array.isArray(p?.detail) && p.detail[0]) {
      const d = p.detail[0];
      const loc = Array.isArray(d.loc) ? d.loc.filter((x: any) => x !== 'body').join('.') : '';
      return [loc, d.msg].filter(Boolean).join(': ') || fb;
    }
    return fb;
  } catch { return fb; }
};

export const copyToClipboard = async (text: string) => {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    try {
      const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); document.body.removeChild(ta); return ok;
    } catch { return false; }
  }
};

export const parseErr = (e: unknown): string => {
  const msg = e instanceof Error ? e.message : String(e);
  try {
    const j = JSON.parse(msg);
    const d = j.detail;
    if (d && typeof d === 'object') return d.message || j.error || msg;
    return d || j.error || msg;
  } catch { return msg; }
};

// merge-предупреждение из 409, иначе null
export const mergeInfo = (e: unknown): { message: string; merge: any } | null => {
  const msg = e instanceof Error ? e.message : String(e);
  try {
    const j = JSON.parse(msg);
    if (j?.detail?.merge) return { message: j.detail.message, merge: j.detail.merge };
  } catch { /* не JSON */ }
  return null;
};
