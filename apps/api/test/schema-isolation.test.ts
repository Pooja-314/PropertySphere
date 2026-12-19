import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import pg from 'pg';

// Proves runtime queries (Prisma models, $queryRaw, worker jobs) go to the `?schema=` schema, never `public`.
const SCHEMA = 'ps_isolation_test';
const raw = new URL(process.env.DATABASE_URL!);
const HOME = raw.searchParams.get('schema') ?? 'public'; // the suite's normal schema must stay untouched
raw.searchParams.delete('schema');
const base = raw.toString();
const withSchema = (s: string) => { const u = new URL(base); u.searchParams.set('schema', s); return u.toString(); };
const admin = new pg.Client({ connectionString: base });
const migrations = path.resolve(__dirname, '../../../prisma/migrations');

describe('schema isolation', () => {
  let iso: typeof import('../src/lib/prisma');
  beforeAll(async () => {
    await admin.connect();
    await admin.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE; CREATE SCHEMA ${SCHEMA}`);
    // Apply the real migration history into the isolated schema (same SQL `prisma migrate deploy` runs).
    for (const dir of fs.readdirSync(migrations).filter((d) => /^\d/.test(d)).sort()) {
      await admin.query(`SET search_path TO ${SCHEMA}; ${fs.readFileSync(path.join(migrations, dir, 'migration.sql'), 'utf8')}; SET search_path TO public`);
    }
    vi.resetModules();
    vi.stubEnv('DATABASE_URL', withSchema(SCHEMA));
    iso = await import('../src/lib/prisma');
  });
  afterAll(async () => {
    await iso?.prisma.$disconnect();
    vi.unstubAllEnvs();
    await admin.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
    await admin.end();
  });

  it('parses the schema from DATABASE_URL', () => expect(iso.dbSchema).toBe(SCHEMA));

  it('writes Prisma model rows and raw SQL into the isolated schema only', async () => {
    const before = Number((await admin.query(`SELECT count(*) FROM "${HOME}"."Job"`)).rows[0].count);
    const job = await iso.prisma.job.create({ data: { type: 'isolation.check' } });
    const [raw] = await iso.prisma.$queryRaw<Array<{ s: string }>>`SELECT current_schema()::text AS s`;
    expect(raw.s).toBe(SCHEMA);
    expect((await admin.query(`SELECT count(*) FROM ${SCHEMA}."Job" WHERE id = $1`, [job.id])).rows[0].count).toBe('1');
    expect(Number((await admin.query(`SELECT count(*) FROM "${HOME}"."Job"`)).rows[0].count)).toBe(before);
  });

  it('readiness ping fails when the schema is not migrated', async () => {
    await iso.db.ping();
    await admin.query(`ALTER TABLE ${SCHEMA}."Job" RENAME TO "JobGone"`);
    await expect(iso.db.ping()).rejects.toThrow();
    await admin.query(`ALTER TABLE ${SCHEMA}."JobGone" RENAME TO "Job"`);
  });

  it('rejects unsafe schema names', async () => {
    vi.resetModules();
    vi.stubEnv('DATABASE_URL', withSchema('x;drop'));
    await expect(import('../src/lib/prisma')).rejects.toThrow(/lowercase SQL identifier/);
    vi.stubEnv('DATABASE_URL', withSchema(SCHEMA));
  });
});
