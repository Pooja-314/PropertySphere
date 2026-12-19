import { afterEach, describe, expect, it, vi } from 'vitest';

const PROD = 'https://propertysphere-api-gulm.onrender.com/api/v1';
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
const load = async (env: string | undefined) => { vi.resetModules(); vi.stubEnv('NEXT_PUBLIC_API_URL', env as string); return import('@/lib/api'); };

describe('production API URL resolution', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); localStorage.clear(); });

  it('sends listings and login requests to the absolute API URL, never the static host', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json({ data: [] }));
    const { api } = await load(PROD);
    await api('/listings/search?featured=true&pageSize=6');
    await api('/auth/login', { method: 'POST', json: { email: 'a@b.c', password: 'x' } });
    expect(fetchSpy.mock.calls.map((c) => c[0])).toEqual([`${PROD}/listings/search?featured=true&pageSize=6`, `${PROD}/auth/login`]);
    expect(fetchSpy.mock.calls[1][1]?.method).toBe('POST');
  });

  it('strips a trailing slash so /api/v1 is not doubled or split', async () => {
    expect((await load(`${PROD}/`)).API_URL).toBe(PROD);
  });

  it('falls back to localhost when the build variable is empty (CI sets "" for unset vars)', async () => {
    expect((await load('')).API_URL).toBe('http://localhost:4000/api/v1');
  });

  it('token refresh also uses the absolute API URL', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('{}', { status: 401, headers: { 'content-type': 'application/json' } }))
      .mockResolvedValueOnce(json({ accessToken: 'a2', refreshToken: 'r2' }))
      .mockResolvedValueOnce(json({ id: '1', name: 'N', email: 'e', role: 'OWNER' }))
      .mockResolvedValueOnce(json({ ok: true }));
    const { api, session } = await load(PROD);
    session.set({ accessToken: 'a', refreshToken: 'r', user: { id: '1', name: 'N', email: 'e', role: 'OWNER' } });
    await api('/dashboard');
    expect(fetchSpy.mock.calls.map((c) => c[0])).toEqual([`${PROD}/dashboard`, `${PROD}/auth/refresh`, `${PROD}/auth/me`, `${PROD}/dashboard`]);
  });
});
