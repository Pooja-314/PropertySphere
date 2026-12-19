import { beforeEach, describe, expect, it, afterEach } from 'vitest';
import { activeLease, api, mkListing, mkUser, resetDb, type TUser } from './helpers';
import { prisma } from '../src/lib/prisma';
import { sign } from '../src/integrations/signature';
import { sandboxGateway, setPaymentGateway } from '../src/integrations/payment';

describe('payments, deposits and reconciliation', () => {
  let owner: TUser, tenant: TUser, leaseId: string, scheduleId: string;
  beforeEach(async () => {
    await resetDb();
    owner = await mkUser('OWNER'); tenant = await mkUser('PROSPECTIVE_TENANT');
    const { unit } = await mkListing(owner);
    ({ leaseId } = await activeLease(owner, tenant, unit.id));
    tenant = { ...tenant, role: 'ACTIVE_TENANT' } as TUser;
    scheduleId = (await prisma.rentSchedule.findFirstOrThrow({ where: { leaseId }, orderBy: { periodStart: 'asc' } })).id;
  });
  afterEach(() => setPaymentGateway(sandboxGateway));
  const pay = (key: string, amount: number, who = tenant) => api().post('/api/v1/payments').set(who.auth).set('Idempotency-Key', key).send({ scheduleId, amount });

  it('requires an idempotency key', async () => {
    await api().post('/api/v1/payments').set(tenant.auth).send({ scheduleId, amount: 100 }).expect(400);
  });
  it('replays the same result for the same key and never double-credits', async () => {
    const r1 = await pay('key-aaaaaaaa', 10000).expect(201);
    const r2 = await pay('key-aaaaaaaa', 10000).expect(200);
    expect(r2.headers['idempotent-replayed']).toBe('true');
    expect(r2.body.id).toBe(r1.body.id);
    const s = await prisma.rentSchedule.findUniqueOrThrow({ where: { id: scheduleId } });
    expect(Number(s.paidAmount)).toBe(10000);
    expect(s.status).toBe('PARTIAL');
  });
  it('handles concurrent duplicate submissions with one charge', async () => {
    const rs = await Promise.all([1, 2, 3, 4].map(() => pay('key-concurrent1', 5000)));
    expect(rs.every((r) => r.status === 201 || r.status === 200)).toBe(true);
    expect(await prisma.payment.count({ where: { idempotencyKey: 'key-concurrent1' } })).toBe(1);
    expect(Number((await prisma.rentSchedule.findUniqueOrThrow({ where: { id: scheduleId } })).paidAmount)).toBe(5000);
  });
  it('rejects key reuse with a different body, overpayment and non-tenant payers', async () => {
    await pay('key-bbbbbbbb', 1000).expect(201);
    expect((await pay('key-bbbbbbbb', 2000)).body.error.code).toBe('IDEMPOTENCY_MISMATCH');
    expect((await pay('key-cccccccc', 999999)).body.error.code).toBe('OVERPAYMENT');
    await pay('key-dddddddd', 100, owner).expect(403);
  });
  it('marks the schedule PAID when fully settled', async () => {
    await pay('key-full0001', 25000).expect(201);
    expect((await prisma.rentSchedule.findUniqueOrThrow({ where: { id: scheduleId } })).status).toBe('PAID');
    await pay('key-full0002', 1).expect(409);
  });
  it('records declines without crediting', async () => {
    const r = await pay('key-decline1', 100.13).expect(201);
    expect(r.body.status).toBe('FAILED');
    expect(Number((await prisma.rentSchedule.findUniqueOrThrow({ where: { id: scheduleId } })).paidAmount)).toBe(0);
  });
  it('leaves payment PENDING on provider outage, then settles once via signed webhook', async () => {
    setPaymentGateway({ name: 'down', charge: async () => { throw new Error('ECONNRESET'); } });
    const r = await pay('key-outage01', 2500).expect(502);
    const paymentId = r.body.error.details.paymentId;
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } })).status).toBe('PENDING');
    const body = JSON.stringify({ id: 'evt_1', type: 'payment.succeeded', data: { paymentId, providerRef: 'sbx_hook' } });
    await api().post('/api/v1/webhooks/payments').set('content-type', 'application/json').set('x-signature', 't=1,v1=00').send(body).expect(401);
    await api().post('/api/v1/webhooks/payments').set('content-type', 'application/json').set('x-signature', sign('test-payment-webhook-secret', body)).send(body).expect(200);
    const dup = await api().post('/api/v1/webhooks/payments').set('content-type', 'application/json').set('x-signature', sign('test-payment-webhook-secret', body)).send(body).expect(200);
    expect(dup.body.duplicate).toBe(true);
    expect(Number((await prisma.rentSchedule.findUniqueOrThrow({ where: { id: scheduleId } })).paidAmount)).toBe(2500);
  });
  it('reconciliation detects and repairs a ledger mismatch', async () => {
    await pay('key-recon001', 4000).expect(201);
    const admin = await mkUser('ADMIN');
    await prisma.$executeRaw`UPDATE "RentSchedule" SET "paidAmount" = 9000 WHERE id = ${scheduleId}`;
    const rec = await api().get('/api/v1/payments/reconciliation').set(owner.auth).expect(200);
    expect(rec.body.mismatches).toEqual([expect.objectContaining({ scheduleId, recorded: 9000, fromPayments: 4000 })]);
    await api().post(`/api/v1/payments/reconciliation/${scheduleId}/repair`).set(admin.auth).expect(200);
    expect((await api().get('/api/v1/payments/reconciliation').set(owner.auth)).body.ok).toBe(true);
  });
  it('deposit: deductions capped by balance, refund only after lease ends', async () => {
    const dep = await prisma.deposit.findFirstOrThrow({ where: { leaseId } });
    await api().post(`/api/v1/deposits/${dep.id}/deductions`).set(owner.auth).send({ amount: 5000, reason: 'Wall repaint' }).expect(201);
    expect((await api().post(`/api/v1/deposits/${dep.id}/deductions`).set(owner.auth).send({ amount: 46000, reason: 'Too much' })).body.error.code).toBe('DEPOSIT_INSUFFICIENT');
    expect((await api().post(`/api/v1/deposits/${dep.id}/refund`).set(owner.auth).send({ amount: 1000 })).body.error.code).toBe('LEASE_ACTIVE');
    await api().post(`/api/v1/deposits/${dep.id}/deductions`).set(tenant.auth).send({ amount: 1, reason: 'self' }).expect(403);
    await api().post(`/api/v1/leases/${leaseId}/terminate`).set(owner.auth).send({ note: 'Move out' }).expect(200);
    const r = await api().post(`/api/v1/deposits/${dep.id}/refund`).set(owner.auth).send({ amount: 45000 }).expect(200);
    expect(r.body.status).toBe('REFUNDED');
    expect(r.body.balance).toBe(0);
    const hist = await api().get(`/api/v1/deposits/${dep.id}/history`).set(owner.auth).expect(200);
    expect(hist.body.map((h: any) => h.action)).toEqual(['deduct', 'refund']);
  });
});
