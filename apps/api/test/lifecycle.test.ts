import { beforeEach, describe, expect, it } from 'vitest';
import { activeLease, api, futureDate, mkListing, mkUser, resetDb, signedLease, type TUser } from './helpers';
import { prisma } from '../src/lib/prisma';
import { activateLease } from '../src/modules/leases';

describe('rental lifecycle engine', () => {
  let owner: TUser, tenant: TUser, tenant2: TUser;
  beforeEach(async () => {
    await resetDb();
    owner = await mkUser('OWNER'); tenant = await mkUser('PROSPECTIVE_TENANT'); tenant2 = await mkUser('PROSPECTIVE_TENANT');
  });

  it('runs listing -> inquiry -> visit -> application -> approval -> lease -> activation end to end', async () => {
    const { unit, listing } = await mkListing(owner);
    const inq = await api().post('/api/v1/inquiries').set(tenant.auth).send({ listingId: listing.id, message: 'Is parking included?' }).expect(201);
    expect((await prisma.unit.findUnique({ where: { id: unit.id } }))!.status).toBe('AVAILABLE'); // inquiry is not a reservation
    await api().post(`/api/v1/inquiries/${inq.body.id}/respond`).set(owner.auth).send({ response: 'Yes, one covered slot.' }).expect(200);

    const slot = new Date(Date.now() + 3 * 864e5); slot.setUTCHours(11, 0, 0, 0);
    const v = await api().post('/api/v1/visits').set(tenant.auth).send({ listingId: listing.id, scheduledAt: slot.toISOString() }).expect(201);
    await api().post(`/api/v1/visits/${v.body.id}/status`).set(owner.auth).send({ status: 'CONFIRMED' }).expect(200);
    const v2 = await api().post('/api/v1/visits').set(tenant2.auth).send({ listingId: listing.id, scheduledAt: slot.toISOString() });
    expect(v2.status).toBe(409); // slot taken

    const { leaseId, applicationId } = await signedLease(owner, tenant, unit.id);
    const app = await prisma.application.findUniqueOrThrow({ where: { id: applicationId } });
    expect(app.status).toBe('APPROVED');
    // Approval reserves but never occupies; the tenant is still prospective.
    expect((await prisma.unit.findUnique({ where: { id: unit.id } }))!.status).toBe('RESERVED');
    expect((await prisma.user.findUnique({ where: { id: tenant.id } }))!.role).toBe('PROSPECTIVE_TENANT');

    const act = await api().post(`/api/v1/leases/${leaseId}/activate`).set(owner.auth).send({}).expect(200);
    expect(act.body.status).toBe('ACTIVE');
    const lease = await prisma.lease.findUniqueOrThrow({ where: { id: leaseId }, include: { schedules: true, deposit: true } });
    expect(lease.schedules).toHaveLength(12);
    expect(Number(lease.deposit!.amount)).toBe(50000);
    expect((await prisma.unit.findUnique({ where: { id: unit.id } }))!.status).toBe('OCCUPIED');
    expect((await prisma.user.findUnique({ where: { id: tenant.id } }))!.role).toBe('ACTIVE_TENANT');
    expect((await prisma.listing.findUnique({ where: { id: listing.id } }))!.status).toBe('ARCHIVED');
    const audit = await prisma.auditLog.findMany({ where: { entityId: leaseId } });
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(['generate-draft', 'approve+send-signature', 'signed', 'activate']));
  });

  it('prevents duplicate applications, including concurrent double-submits', async () => {
    const { unit } = await mkListing(owner);
    const body = { unitId: unit.id, monthlyIncome: 90000, moveInDate: futureDate(5) };
    const results = await Promise.all([1, 2, 3].map(() => api().post('/api/v1/applications').set(tenant.auth).send(body)));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(await prisma.application.count({ where: { unitId: unit.id, applicantId: tenant.id } })).toBe(1);
    // After withdrawing, re-applying is allowed.
    const id = results.find((r) => r.status === 201)!.body.id;
    await api().post(`/api/v1/applications/${id}/withdraw`).set(tenant.auth).expect(200);
    await api().post('/api/v1/applications').set(tenant.auth).send(body).expect(201);
  });

  it('allows only one approval per unit', async () => {
    const { unit } = await mkListing(owner);
    const a1 = await api().post('/api/v1/applications').set(tenant.auth).send({ unitId: unit.id, monthlyIncome: 1, moveInDate: futureDate(5) });
    const a2 = await api().post('/api/v1/applications').set(tenant2.auth).send({ unitId: unit.id, monthlyIncome: 1, moveInDate: futureDate(5) });
    for (const a of [a1, a2]) await api().post(`/api/v1/applications/${a.body.id}/review`).set(owner.auth).send({ status: 'UNDER_REVIEW' });
    const [r1, r2] = await Promise.all([a1, a2].map((a) => api().post(`/api/v1/applications/${a.body.id}/review`).set(owner.auth).send({ status: 'APPROVED' })));
    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    expect(await prisma.lease.count({ where: { unitId: unit.id } })).toBe(1);
  });

  it('requires owner approval and signature before activation', async () => {
    const { unit } = await mkListing(owner);
    const a = await api().post('/api/v1/applications').set(tenant.auth).send({ unitId: unit.id, monthlyIncome: 1, moveInDate: futureDate(5) });
    await api().post(`/api/v1/applications/${a.body.id}/review`).set(owner.auth).send({ status: 'UNDER_REVIEW' });
    const ap = await api().post(`/api/v1/applications/${a.body.id}/review`).set(owner.auth).send({ status: 'APPROVED' });
    const id = ap.body.lease.id;
    expect((await api().post(`/api/v1/leases/${id}/activate`).set(owner.auth).send({})).body.error.code).toBe('INVALID_TRANSITION');
    await api().post(`/api/v1/leases/${id}/approve`).set(owner.auth).send({}).expect(200);
    await api().post(`/api/v1/leases/${id}/activate`).set(owner.auth).send({}).expect(409);
    await api().post(`/api/v1/leases/${id}/sign`).set(owner.auth).send({ consent: true }).expect(403); // only tenant signs
    await api().post(`/api/v1/leases/${id}/sign`).set(tenant.auth).send({ consent: true }).expect(200);
    await api().post(`/api/v1/leases/${id}/activate`).set(owner.auth).send({}).expect(200);
    await api().post(`/api/v1/leases/${id}/activate`).set(owner.auth).send({}).expect(409); // idempotent rejection
  });

  it('serialises concurrent activation: exactly one lease activates', async () => {
    const { unit } = await mkListing(owner);
    const { leaseId } = await signedLease(owner, tenant, unit.id);
    const results = await Promise.allSettled([activateLease(leaseId, owner.id), activateLease(leaseId, owner.id), activateLease(leaseId, owner.id)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await prisma.rentSchedule.count({ where: { leaseId } })).toBe(12);
  });

  it('database rejects overlapping ACTIVE leases even if application code is bypassed', async () => {
    const { unit } = await mkListing(owner);
    const { leaseId } = await activeLease(owner, tenant, unit.id);
    const l = await prisma.lease.findUniqueOrThrow({ where: { id: leaseId } });
    await expect(prisma.lease.create({ data: { unitId: unit.id, tenantId: tenant2.id, startDate: l.startDate, endDate: l.endDate, monthlyRent: 1, depositAmount: 0, status: 'ACTIVE' } })).rejects.toThrow();
  });

  it('renews: successor starts the day after, deposit carries over, old lease marked RENEWED', async () => {
    const { unit } = await mkListing(owner);
    const { leaseId } = await activeLease(owner, tenant, unit.id);
    const r = await api().post(`/api/v1/leases/${leaseId}/renew`).set(owner.auth).send({ months: 6, monthlyRent: 26500 }).expect(201);
    await api().post(`/api/v1/leases/${leaseId}/renew`).set(owner.auth).send({}).expect(409);
    const old = await prisma.lease.findUniqueOrThrow({ where: { id: leaseId } });
    expect(new Date(r.body.startDate).getTime() - old.endDate.getTime()).toBe(864e5);
    await api().post(`/api/v1/leases/${r.body.id}/approve`).set(owner.auth).send({}).expect(200);
    await api().post(`/api/v1/leases/${r.body.id}/sign`).set(tenant.auth).send({ consent: true }).expect(200);
    await api().post(`/api/v1/leases/${r.body.id}/activate`).set(owner.auth).send({}).expect(200);
    expect((await prisma.lease.findUniqueOrThrow({ where: { id: leaseId } })).status).toBe('RENEWED');
    expect((await prisma.deposit.findFirstOrThrow({ where: { leaseId: r.body.id } })).amount.toString()).toBe('50000');
    expect(await prisma.rentSchedule.count({ where: { leaseId: r.body.id } })).toBe(6);
  });

  it('terminates: frees the unit, cancels future unpaid rent, downgrades the tenant', async () => {
    const { unit } = await mkListing(owner);
    const { leaseId } = await activeLease(owner, tenant, unit.id);
    await api().post(`/api/v1/leases/${leaseId}/terminate`).set(owner.auth).send({ note: 'Mutual agreement', effectiveDate: futureDate(40) }).expect(200);
    expect((await prisma.unit.findUnique({ where: { id: unit.id } }))!.status).toBe('AVAILABLE');
    expect(await prisma.rentSchedule.count({ where: { leaseId, status: 'CANCELLED' } })).toBeGreaterThanOrEqual(10);
    expect((await prisma.user.findUnique({ where: { id: tenant.id } }))!.role).toBe('PROSPECTIVE_TENANT');
    await api().post(`/api/v1/leases/${leaseId}/terminate`).set(owner.auth).send({ note: 'again' }).expect(409);
  });

  it('does not allow publishing a listing for an occupied unit or manual status override', async () => {
    const { unit } = await mkListing(owner);
    await activeLease(owner, tenant, unit.id);
    const l = await api().post('/api/v1/listings').set(owner.auth).send({ unitId: unit.id, title: 'Relisting the same unit', price: 1000 }).expect(201);
    expect((await api().post(`/api/v1/listings/${l.body.id}/status`).set(owner.auth).send({ status: 'PUBLISHED' })).body.error.code).toBe('UNIT_UNAVAILABLE');
    expect((await api().patch(`/api/v1/units/${unit.id}`).set(owner.auth).send({ status: 'AVAILABLE' })).body.error.code).toBe('UNIT_LOCKED');
  });
});
