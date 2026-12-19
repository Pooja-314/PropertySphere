// Regenerates postman/PropertySphere.postman_collection.json from docs/api/openapi.yaml (keeps both in sync).
import fs from 'node:fs';
import YAML from '../node_modules/yaml/dist/index.js';
const spec = YAML.parse(fs.readFileSync('docs/api/openapi.yaml', 'utf8'));
const folders = new Map();
for (const [p, ops] of Object.entries(spec.paths)) {
  for (const [method, op] of Object.entries(ops)) {
    if (!['get', 'post', 'put', 'patch', 'delete'].includes(method)) continue;
    const tag = op.tags?.[0] ?? 'Other';
    const example = op.requestBody?.content?.['application/json']?.example;
    const headers = [{ key: 'Content-Type', value: 'application/json' }];
    if (p === '/payments' && method === 'post') headers.push({ key: 'Idempotency-Key', value: '{{$guid}}' });
    const item = {
      name: `${method.toUpperCase()} ${p}`,
      request: {
        method: method.toUpperCase(), header: headers, description: op.summary,
        url: { raw: `{{baseUrl}}${p.replace(/\{([^}]+)\}/g, ':$1')}`, host: ['{{baseUrl}}'], path: p.replace(/\{([^}]+)\}/g, ':$1').split('/').filter(Boolean) },
        ...(op.security && op.security.length === 0 ? { auth: { type: 'noauth' } } : {}),
        ...(example ? { body: { mode: 'raw', raw: JSON.stringify(example, null, 2) } } : {}),
      },
      ...(p === '/auth/login' ? { event: [{ listen: 'test', script: { exec: ["const b = pm.response.json(); if (b.accessToken) { pm.collectionVariables.set('accessToken', b.accessToken); pm.collectionVariables.set('refreshToken', b.refreshToken); }", "pm.test('login ok', () => pm.response.to.have.status(200));"] } }] } : {}),
    };
    if (!folders.has(tag)) folders.set(tag, []);
    folders.get(tag).push(item);
  }
}
const collection = {
  info: { name: 'PropertySphere API', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json', description: spec.info.description },
  auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{accessToken}}', type: 'string' }] },
  variable: [{ key: 'baseUrl', value: 'http://localhost:4000/api/v1' }, { key: 'accessToken', value: '' }, { key: 'refreshToken', value: '' }],
  item: [...folders].map(([name, item]) => ({ name, item })),
};
fs.writeFileSync('postman/PropertySphere.postman_collection.json', JSON.stringify(collection, null, 2));
console.log(`postman: ${[...folders.values()].flat().length} requests in ${folders.size} folders`);
