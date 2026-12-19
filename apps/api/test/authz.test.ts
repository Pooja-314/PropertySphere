import { beforeAll, describe, expect, it } from 'vitest';
import { activeLease, api, mkListing, mkUser, resetDb, type TUser } from './helpers';
import { prisma } from '../src/lib/prisma';

describe('authorization (RBAC + resource level)', () => {
  let owner: TUser, other: TUser, tenant: TUser, stranger: TUser, broker: TUser, fm: TUser, admin: TUser;
  let propertyId: string, unitId: string, leaseId: string, docId: string;
  beforeAll(async () => {
    await resetDb();
    [owner, other, tenant, stranger, broker, fm, admin] = await Promise.all([mkUser('OWNER'), mkUser('OWNER'), mkUser('PROSPECTIVE_TENANT'), mkUser('PROSPECTIVE_TENANT'), mkUser('BROKER'), mkUser('FACILITY_MANAGER'), mkUser('ADMIN')]);
    const l = await mkListing(owner);
    propertyId = l.property.id; unitId = l.unit.id;
    ({ leaseId } = await activeLease(owner, tenant, unitId));
    const up = await api().post('/api/v1/documents').set(owner.auth).field('category', 'LEASE_CONTRACT').field('leaseId', leaseId).attach('file', Buffer.from('%PDF-1.4 lease'), { filename: 'lease.pdf', contentType: 'application/pdf' });
    expect(up.status).toBe(201);
    docId = up.body.id;
  });

  it('blocks IDOR on another owner\'s property', async () => {
    await api().get(`/api/v1/properties/${propertyId}`).set(other.auth).expect(403);
    await api().patch(`/api/v1/properties/${propertyId}`).set(other.auth).send({ name: 'Hijacked' }).expect(403);
    await api().post(`/api/v1/properties/${propertyId}/units`).set(other.auth).send({ label: 'X', bedrooms: 1, bathrooms: 1, areaSqft: 100, monthlyRent: 1, deposit: 0 }).expect(403);
    const list = await api().get('/api/v1/properties').set(other.auth).expect(200);
    expect(list.body.data).toHaveLength(0);
  });
  it('lets assigned brokers manage but not approve or activate leases', async () => {
    await api().get(`/api/v1/properties/${propertyId}`).set(broker.auth).expect(403);
    await api().put(`/api/v1/properties/${propertyId}/broker`).set(owner.auth).send({ brokerId: broker.id }).expect(200);
    await api().get(`/api/v1/properties/${propertyId}`).set(broker.auth).expect(200);
    await api().put(`/api/v1/properties/${propertyId}/broker`).set(broker.auth).send({ brokerId: null }).expect(403);
    await api().post(`/api/v1/leases/${leaseId}/terminate`).set(broker.auth).send({ note: 'nope' }).expect(403);
  });
  it('isolates tenants from each other\'s leases, rent and payments', async () => {
    await api().get(`/api/v1/leases/${leaseId}`).set(tenant.auth).expect(200);
    await api().get(`/api/v1/leases/${leaseId}`).set(stranger.auth).expect(403);
    expect((await api().get('/api/v1/rent').set(stranger.auth)).body.data).toHaveLength(0);
    expect((await api().get('/api/v1/leases').set(stranger.auth)).body.data).toHaveLength(0);
    await api().get('/api/v1/leases').set(fm.auth).expect(403);
  });
  it('protects documents: party access only, 404 for outsiders, audited denial', async () => {
    const tenantNow = { ...tenant, role: 'ACTIVE_TENANT' as const };
    const { authOf } = await import('./helpers');
    const ok = await api().get(`/api/v1/documents/${docId}/download`).set(authOf(tenantNow)).expect(200);
    expect(ok.headers['content-disposition']).toContain('lease.pdf');
    await api().get(`/api/v1/documents/${docId}/download`).set(stranger.auth).expect(404);
    await api().get(`/api/v1/documents/${docId}/download`).set(other.auth).expect(404);
    await api().get(`/api/v1/documents/${docId}/download`).set(admin.auth).expect(200);
    expect(await prisma.auditLog.count({ where: { entityId: docId, action: 'download-denied' } })).toBe(2);
    const listing = await api().get('/api/v1/documents').query({ leaseId }).set(stranger.auth);
    expect(listing.status).toBe(403);
    expect(JSON.stringify((await api().get('/api/v1/documents').query({ leaseId }).set(owner.auth)).body)).not.toContain('storageKey');
  });
  it('rejects spoofed uploads and uploads to unrelated records', async () => {
    await api().post('/api/v1/documents').set(owner.auth).field('category', 'OTHER').field('propertyId', propertyId).attach('file', Buffer.from('MZ\x90\x00binary'), { filename: 'x.pdf', contentType: 'application/pdf' }).expect(400);
    await api().post('/api/v1/documents').set(other.auth).field('category', 'OTHER').field('propertyId', propertyId).attach('file', Buffer.from('%PDF-1.4'), { filename: 'x.pdf', contentType: 'application/pdf' }).expect(403);
  });
  it('enforces role gates on admin, verification and maintenance flows', async () => {
    await api().get('/api/v1/admin/users').set(owner.auth).expect(403);
    await api().post(`/api/v1/properties/${propertyId}/verify`).set(owner.auth).send({ decision: 'VERIFIED' }).expect(403);
    await api().post(`/api/v1/properties/${propertyId}/verify`).set(admin.auth).send({ decision: 'VERIFIED' }).expect(200);
    await api().post('/api/v1/properties').set(tenant.auth).send({}).expect(403);
    await api().post('/api/v1/maintenance').set(stranger.auth).send({ unitId, title: 'Leak', description: 'Kitchen tap leaking' }).expect(403);
  });
});
