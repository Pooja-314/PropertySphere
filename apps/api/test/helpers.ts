import request from 'supertest';
import bcrypt from 'bcryptjs';
import type { Role } from '@prisma/client';
import { createApp } from '../src/app';
import { prisma, dbSchema, Prisma } from '../src/lib/prisma';
import { signAccess } from '../src/lib/auth';

export const app = createApp();
export const api = () => request(app);

/** Refuses to wipe anything but a local `*_test` database; cleanup must never reach a shared or production DB. */
export function assertSafeTestDb(url = process.env.DATABASE_URL ?? '', env = process.env.NODE_ENV) {
  const u = new URL(url);
  const db = u.pathname.slice(1);
  if (env !== 'test' || !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) || !/_test$/.test(db))
    throw new Error(`Refusing test cleanup: requires NODE_ENV=test and a local *_test database (got ${u.hostname}/${db})`);
}

// Truncates only PropertySphere's own tables (Prisma models) in the configured schema; other apps may share the database/schema.
export async function resetDb() {
  assertSafeTestDb();
  const tables = await prisma.$queryRaw<Array<{ tablename: string }>>`SELECT tablename::text AS tablename FROM pg_tables WHERE schemaname = ${dbSchema} AND tablename = ANY(${Object.values(Prisma.ModelName)})`;
  if (!tables.some((t) => t.tablename === 'Job')) throw new Error(`Schema "${dbSchema}" is not migrated (no "Job" table); run prisma migrate deploy against the test database`);
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${dbSchema}"."${t.tablename}"`).join(',')} CASCADE`);
}

const hash = bcrypt.hashSync('Password1', 4);
let n = 0;
export async function mkUser(role: Role, name = role.toLowerCase()) {
  const u = await prisma.user.create({ data: { email: `${name}${++n}@test.local`, name, role, passwordHash: hash } });
  return { ...u, token: signAccess(u), auth: { Authorization: `Bearer ${signAccess(u)}` } };
}
export type TUser = Awaited<ReturnType<typeof mkUser>>;
export const authOf = (u: { id: string; role: Role; email: string }) => ({ Authorization: `Bearer ${signAccess(u)}` });

/** Owner + property + unit + published listing via the real API. */
export async function mkListing(owner: TUser, opts: { lat?: number; lng?: number; rent?: number; city?: string; amenities?: string[]; bedrooms?: number } = {}) {
  const p = await api().post('/api/v1/properties').set(owner.auth).send({ name: 'Sunrise Residency', type: 'APARTMENT', addressLine: '12 MG Road', city: opts.city ?? 'Chandigarh', area: 'Sector 17', latitude: opts.lat ?? 30.7398, longitude: opts.lng ?? 76.7827, amenities: opts.amenities ?? ['parking', 'lift'], marketValue: 9000000 });
  if (p.status !== 201) throw new Error(JSON.stringify(p.body));
  const u = await api().post(`/api/v1/properties/${p.body.id}/units`).set(owner.auth).send({ label: `A-${++n}`, bedrooms: opts.bedrooms ?? 2, bathrooms: 2, areaSqft: 1100, monthlyRent: opts.rent ?? 25000, deposit: 50000 });
  if (u.status !== 201) throw new Error(JSON.stringify(u.body));
  const l = await api().post('/api/v1/listings').set(owner.auth).send({ unitId: u.body.id, title: '2BHK near Sector 17 market', price: opts.rent ?? 25000 });
  const pub = await api().post(`/api/v1/listings/${l.body.id}/status`).set(owner.auth).send({ status: 'PUBLISHED' });
  if (pub.status !== 200) throw new Error(JSON.stringify(pub.body));
  return { property: p.body, unit: u.body, listing: pub.body };
}

const day = 864e5;
export const futureDate = (days: number) => new Date(Date.now() + days * day).toISOString().slice(0, 10);

/** Drives an application through approval, owner approval and signature; returns the SIGNED lease id. */
export async function signedLease(owner: TUser, tenant: TUser, unitId: string, moveIn = futureDate(10)) {
  const a = await api().post('/api/v1/applications').set(tenant.auth).send({ unitId, monthlyIncome: 120000, moveInDate: moveIn });
  if (a.status !== 201) throw new Error(JSON.stringify(a.body));
  await api().post(`/api/v1/applications/${a.body.id}/review`).set(owner.auth).send({ status: 'UNDER_REVIEW' });
  const ap = await api().post(`/api/v1/applications/${a.body.id}/review`).set(owner.auth).send({ status: 'APPROVED' });
  const leaseId = ap.body.lease.id;
  await api().post(`/api/v1/leases/${leaseId}/approve`).set(owner.auth).send({});
  await api().post(`/api/v1/leases/${leaseId}/sign`).set(tenant.auth).send({ consent: true });
  return { applicationId: a.body.id as string, leaseId: leaseId as string };
}

export async function activeLease(owner: TUser, tenant: TUser, unitId: string) {
  const r = await signedLease(owner, tenant, unitId);
  const act = await api().post(`/api/v1/leases/${r.leaseId}/activate`).set(owner.auth).send({});
  if (act.status !== 200) throw new Error(JSON.stringify(act.body));
  return r;
}
