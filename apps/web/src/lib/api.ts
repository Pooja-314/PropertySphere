'use client';
import type { ApiErrorBody } from '@propertysphere/shared';

// `||` not `??`: an unset CI variable injects '' and would turn every request into a relative URL on the static host.
export const API_URL = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1').replace(/\/+$/, '');

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown, public requestId?: string) { super(message); }
}

export interface Session { accessToken: string; refreshToken: string; user: { id: string; name: string; email: string; role: string } }
const KEY = 'ps.session';
// shortcut: refresh token lives in localStorage (static hosting, no BFF); move to an httpOnly cookie via a same-site API domain in production.
export const session = {
  get(): Session | null { if (typeof window === 'undefined') return null; try { return JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { return null; } },
  set(s: Session | null) { if (s) localStorage.setItem(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY); window.dispatchEvent(new Event('ps-session')); },
};

let refreshing: Promise<boolean> | null = null;
async function refresh(): Promise<boolean> {
  const s = session.get();
  if (!s) return false;
  refreshing ??= fetch(`${API_URL}/auth/refresh`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ refreshToken: s.refreshToken }) })
    .then(async (r) => {
      if (!r.ok) { session.set(null); return false; }
      const t = await r.json();
      const me = await fetch(`${API_URL}/auth/me`, { headers: { authorization: `Bearer ${t.accessToken}` } }).then((x) => x.json());
      session.set({ ...t, user: me });
      return true;
    })
    .finally(() => { refreshing = null; });
  return refreshing;
}

export async function api<T = any>(path: string, init: RequestInit & { json?: unknown; retry?: boolean } = {}): Promise<T> {
  const { json, retry = true, ...rest } = init;
  const s = session.get();
  const headers = new Headers(rest.headers);
  if (json !== undefined) headers.set('content-type', 'application/json');
  if (s) headers.set('authorization', `Bearer ${s.accessToken}`);
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { ...rest, headers, body: json !== undefined ? JSON.stringify(json) : rest.body });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Cannot reach the server. The API may be waking up (free hosting) — retry in a few seconds.');
  }
  if (res.status === 401 && s && retry && (await refresh())) return api<T>(path, { ...init, retry: false });
  if (res.status === 204) return undefined as T;
  const ct = res.headers.get('content-type') ?? '';
  if (!ct.includes('json')) {
    if (!res.ok) throw new ApiError(res.status, 'HTTP', `Request failed (${res.status})`);
    return (await res.blob()) as T;
  }
  const body = await res.json();
  if (!res.ok) {
    const e = (body as ApiErrorBody).error ?? { code: 'HTTP', message: 'Request failed' };
    throw new ApiError(res.status, e.code, e.message, e.details, e.requestId);
  }
  return body as T;
}

export const fmtMoney = (n: unknown) => `₹${Number(n ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
export const fmtDate = (d: unknown) => (d ? new Date(String(d)).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
export const fmtDateTime = (d: unknown) => (d ? new Date(String(d)).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
export const newIdempotencyKey = () => (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, '');
