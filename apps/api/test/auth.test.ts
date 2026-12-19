import { beforeAll, describe, expect, it } from 'vitest';
import { api, resetDb } from './helpers';

describe('authentication', () => {
  beforeAll(resetDb);
  const creds = { email: 'Riya@Example.com', password: 'Secure123', name: 'Riya Sharma', role: 'PROSPECTIVE_TENANT' };
  let refresh = '';

  it('registers, normalises email and never returns the hash', async () => {
    const r = await api().post('/api/v1/auth/register').send(creds).expect(201);
    expect(r.body.user.email).toBe('riya@example.com');
    expect(r.body.user.passwordHash).toBeUndefined();
    expect(r.body.accessToken).toBeTruthy();
  });
  it('rejects duplicate email, weak passwords and privileged self-registration', async () => {
    await api().post('/api/v1/auth/register').send(creds).expect(409);
    await api().post('/api/v1/auth/register').send({ ...creds, email: 'x@y.com', password: 'short' }).expect(422);
    await api().post('/api/v1/auth/register').send({ ...creds, email: 'adm@y.com', role: 'ADMIN' }).expect(422);
    await api().post('/api/v1/auth/register').send({ ...creds, email: 'at@y.com', role: 'ACTIVE_TENANT' }).expect(422);
  });
  it('logs in with a generic error for bad credentials', async () => {
    const bad = await api().post('/api/v1/auth/login').send({ email: creds.email, password: 'Wrong1234' }).expect(401);
    const unknown = await api().post('/api/v1/auth/login').send({ email: 'nobody@x.com', password: 'Wrong1234' }).expect(401);
    expect(bad.body.error.message).toBe(unknown.body.error.message);
    const ok = await api().post('/api/v1/auth/login').send({ email: creds.email, password: creds.password }).expect(200);
    refresh = ok.body.refreshToken;
  });
  it('rotates refresh tokens and revokes the family on reuse', async () => {
    const r1 = await api().post('/api/v1/auth/refresh').send({ refreshToken: refresh }).expect(200);
    expect(r1.body.refreshToken).not.toBe(refresh);
    await api().post('/api/v1/auth/refresh').send({ refreshToken: refresh }).expect(401); // reuse of rotated token
    await api().post('/api/v1/auth/refresh').send({ refreshToken: r1.body.refreshToken }).expect(401); // family revoked
  });
  it('logout revokes the refresh token', async () => {
    const ok = await api().post('/api/v1/auth/login').send({ email: creds.email, password: creds.password });
    await api().post('/api/v1/auth/logout').send({ refreshToken: ok.body.refreshToken }).expect(204);
    await api().post('/api/v1/auth/refresh').send({ refreshToken: ok.body.refreshToken }).expect(401);
  });
  it('protects routes and rejects forged tokens', async () => {
    await api().get('/api/v1/auth/me').expect(401);
    await api().get('/api/v1/auth/me').set('Authorization', 'Bearer abc.def.ghi').expect(401);
    const fake = Buffer.from('{"alg":"none"}').toString('base64url') + '.' + Buffer.from('{"sub":"x","role":"ADMIN"}').toString('base64url') + '.';
    await api().get('/api/v1/admin/users').set('Authorization', `Bearer ${fake}`).expect(401);
  });
  it('returns request IDs, security headers and safe 404s', async () => {
    const r = await api().get('/api/v1/nope').set('x-request-id', 'trace-12345678').expect(404);
    expect(r.headers['x-request-id']).toBe('trace-12345678');
    expect(r.body.error.requestId).toBe('trace-12345678');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['x-powered-by']).toBeUndefined();
  });
  it('rejects malformed JSON safely', async () => {
    const r = await api().post('/api/v1/auth/login').set('content-type', 'application/json').send('{bad').expect(400);
    expect(JSON.stringify(r.body)).not.toMatch(/at .*\.ts/);
  });
});
