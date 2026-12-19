import { beforeAll, describe, expect, it } from 'vitest';
import bcrypt from 'bcryptjs';
import { api, authOf, resetDb } from './helpers';
import { prisma } from '../src/lib/prisma';
import { seedDemoData } from '../src/seed-demo-data';
import { reconcile } from '../src/modules/payments';

const tables = ['user', 'property', 'unit', 'listing', 'application', 'siteVisit', 'inquiry', 'lease', 'rentSchedule', 'payment', 'deposit', 'maintenanceRequest', 'document', 'notification', 'auditLog'] as const;
const snapshot = async () => Object.fromEntries(await Promise.all(tables.map(async (t) => [t, await (prisma as any)[t].count()])));

describe('demo data seeder', () => {
  let admin: { id: string; passwordHash: string };
  beforeAll(async () => {
    await resetDb();
    // A pre-existing (customised, deactivated) demo user must survive untouched.
    admin = await prisma.user.create({ data: { email: 'admin@propertysphere.demo', name: 'Prod Admin', role: 'ADMIN', isActive: false, passwordHash: bcrypt.hashSync('Changed123', 4) } });
    await seedDemoData(prisma);
  });

  it('preserves existing users exactly', async () => {
    expect(await prisma.user.findUniqueOrThrow({ where: { id: admin.id } })).toMatchObject({ name: 'Prod Admin', isActive: false, role: 'ADMIN', passwordHash: admin.passwordHash });
    expect(await prisma.user.count({ where: { email: { endsWith: '@propertysphere.demo' } } })).toBe(7);
  });

  it('is idempotent: a second run creates nothing and changes nothing', async () => {
    const before = await snapshot();
    expect(await seedDemoData(prisma)).toEqual({});
    expect(await snapshot()).toEqual(before);
  });

  it('creates a consistent lifecycle with a reconciled ledger', async () => {
    const leases = await prisma.lease.findMany({ include: { unit: true, schedules: true, deposit: true } });
    expect(new Set(leases.map((l) => l.status))).toEqual(new Set(['ACTIVE', 'PENDING_SIGNATURE', 'DRAFT', 'EXPIRED', 'TERMINATED']));
    for (const l of leases.filter((x) => x.status === 'ACTIVE')) {
      expect(l.unit.status).toBe('OCCUPIED');
      expect(l.deposit).not.toBeNull();
      expect(l.schedules.length).toBeGreaterThan(0);
    }
    for (const l of leases.filter((x) => ['PENDING_SIGNATURE', 'DRAFT'].includes(x.status))) expect(l.unit.status).toBe('RESERVED');
    expect(await prisma.rentSchedule.count({ where: { status: 'OVERDUE' } })).toBeGreaterThan(0);
    expect((await reconcile()).mismatches).toEqual([]);
    expect(await prisma.listing.count({ where: { status: 'PUBLISHED', featured: true } })).toBeGreaterThan(0);
    expect(await prisma.listing.count({ where: { status: 'DRAFT' } })).toBeGreaterThan(0);
    for (const s of ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']) expect(await prisma.maintenanceRequest.count({ where: { status: s as any } })).toBeGreaterThan(0);
  });

  it('feeds role dashboards and passes API id validation', async () => {
    const owner = await prisma.user.findUniqueOrThrow({ where: { email: 'owner@propertysphere.demo' } });
    const d = await api().get('/api/v1/dashboard').set(authOf(owner)).expect(200);
    expect(d.body.properties).toBeGreaterThan(0);
    expect(d.body.overdueCount).toBeGreaterThan(0);
    const tenant = await prisma.user.findUniqueOrThrow({ where: { email: 'tenant@propertysphere.demo' } });
    const lease = await prisma.lease.findFirstOrThrow({ where: { tenantId: tenant.id, status: 'ACTIVE' } });
    await api().get(`/api/v1/leases/${lease.id}`).set(authOf(tenant)).expect(200);
    const fm = await prisma.user.findUniqueOrThrow({ where: { email: 'facility@propertysphere.demo' } });
    expect((await api().get('/api/v1/maintenance').set(authOf(fm)).expect(200)).body.data.length).toBeGreaterThan(0);
    const doc = await prisma.document.findFirstOrThrow({ where: { category: 'LEASE_CONTRACT' } });
    await api().get(`/api/v1/documents/${doc.id}/download`).set(authOf(tenant)).expect(200);
  });
});
