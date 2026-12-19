import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { describe, expect, it } from 'vitest';
import { api } from './helpers';

// Guards documentation drift: every documented path/method must be routed by the API (no "Route not found").
const spec = YAML.parse(fs.readFileSync(path.resolve(__dirname, '../../../docs/api/openapi.yaml'), 'utf8'));
const uuid = '00000000-0000-4000-8000-000000000000';
const cases = Object.entries<any>(spec.paths).flatMap(([p, ops]) => Object.keys(ops).filter((m) => ['get', 'post', 'put', 'patch', 'delete'].includes(m)).map((m) => [m, p] as const));

describe('OpenAPI spec is in sync with routes', () => {
  it.each(cases)('%s %s is implemented', async (method, p) => {
    const url = '/api/v1' + p.replace(/\{[^}]+\}/g, uuid);
    const res = await (api() as any)[method](url).send({});
    expect(res.body?.error?.message).not.toBe('Route not found');
  });
  it('serves the spec and Swagger UI', async () => {
    expect((await api().get('/api/v1/openapi.json')).body.openapi).toBe('3.0.3');
    expect((await api().get('/docs/')).status).toBe(200);
  });
});
