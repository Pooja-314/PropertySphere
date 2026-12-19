import { Router } from 'express';
import { z } from 'zod';
import { prisma, type Tx } from '../lib/prisma';
import { authenticate } from '../lib/auth';
import { idParam, money, pageQuery, paged, parse, requireRole, user } from '../lib/http';
import { assertLeaseAccess, assertManagesProperty, leaseScope } from '../lib/access';
import { assertTransition } from '../lib/state';
import { audit } from '../lib/audit';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors';
import { notify } from '../integrations/notify';
import { esign } from '../integrations/esign';
import { addMonths, buildSchedule, round2, utcDate } from '../lib/rent';
import { bustSearch } from '../lib/cache';

export const leasesRouter = Router();
leasesRouter.use(authenticate);

const leaseInclude = {
  unit: { include: { property: { select: { id: true, name: true, city: true, area: true } } } },
  tenant: { select: { id: true, name: true, email: true } },
  occupants: true,
  deposit: { include: { deductions: true } },
  schedules: { orderBy: { periodStart: 'asc' as const } },
} as const;

leasesRouter.get('/', async (req, res) => {
  const u = user(req);
  if (u.role === 'FACILITY_MANAGER') throw forbidden();
  const q = parse(pageQuery.extend({ status: z.enum(['DRAFT', 'PENDING_SIGNATURE', 'SIGNED', 'ACTIVE', 'EXPIRED', 'TERMINATED', 'RENEWED']).optional() }), req.query);
  const where = { ...leaseScope(u), ...(q.status ? { status: q.status } : {}) };
  const [items, total] = await Promise.all([
    prisma.lease.findMany({ where, include: { unit: leaseInclude.unit, tenant: leaseInclude.tenant, deposit: true }, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.lease.count({ where }),
  ]);
  res.json(paged(items, total, q.page, q.pageSize));
});

leasesRouter.get('/:id', async (req, res) => {
  const { id } = parse(idParam, req.params);
  await assertLeaseAccess(user(req), id);
  const lease = await prisma.lease.findUniqueOrThrow({ where: { id }, include: { ...leaseInclude, payments: { orderBy: { createdAt: 'desc' } }, documents: { select: { id: true, filename: true, category: true, createdAt: true } } } });
  const history = await prisma.auditLog.findMany({ where: { entity: 'Lease', entityId: id }, orderBy: { createdAt: 'asc' } });
  res.json({ ...lease, history });
});

leasesRouter.patch('/:id', requireRole('OWNER', 'BROKER', 'ADMIN'), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const lease = await assertLeaseAccess(user(req), id, 'manage');
  if (lease.status !== 'DRAFT') throw conflict('Only DRAFT leases can be edited', 'LEASE_LOCKED');
  const body = parse(z.object({ startDate: z.coerce.date(), endDate: z.coerce.date(), monthlyRent: money, depositAmount: z.coerce.number().min(0), dueDay: z.number().int().min(1).max(28) }).partial(), req.body);
  const start = body.startDate ?? lease.startDate, end = body.endDate ?? lease.endDate;
  if (end <= start) throw badRequest('endDate must be after startDate');
  const after = await prisma.lease.update({ where: { id }, data: body });
  await audit(prisma, { actorId: user(req).id, entity: 'Lease', entityId: id, action: 'edit-draft', before: lease, after, requestId: req.id as string });
  res.json(after);
});

/** Owner approval + contract step: approves terms and sends a SANDBOX e-signature envelope to the tenant. */
leasesRouter.post('/:id/approve', requireRole('OWNER', 'ADMIN'), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const u = user(req);
  const lease = await prisma.lease.findUnique({ where: { id }, include: { unit: true, tenant: true } });
  if (!lease) throw notFound('Lease');
  await assertManagesProperty(u, lease.unit.propertyId, { ownerOnly: true });
  assertTransition('lease', lease.status, 'PENDING_SIGNATURE');
  const env = await esign.createEnvelope(lease.id, lease.tenant.email);
  const after = await prisma.$transaction(async (tx) => {
    const r = await tx.lease.update({ where: { id }, data: { status: 'PENDING_SIGNATURE', ownerApprovedAt: new Date(), esignEnvelopeId: env.envelopeId } });
    await notify(tx, lease.tenantId, 'lease.signature', 'Lease ready to sign', 'Your lease is ready for (sandbox) e-signature');
    await audit(tx, { actorId: u.id, entity: 'Lease', entityId: id, action: 'approve+send-signature', after: { envelopeId: env.envelopeId, mode: esign.mode }, requestId: req.id as string });
    return r;
  });
  res.json({ ...after, esign: { ...env, mode: esign.mode, legallyBinding: false } });
});

export async function markSigned(tx: Tx, leaseId: string, actorId: string | undefined, requestId?: string) {
  const lease = await tx.lease.findUniqueOrThrow({ where: { id: leaseId } });
  if (lease.status === 'SIGNED') return lease; // idempotent for webhook redelivery
  assertTransition('lease', lease.status, 'SIGNED');
  const r = await tx.lease.update({ where: { id: leaseId }, data: { status: 'SIGNED', signedAt: new Date() } });
  await audit(tx, { actorId, entity: 'Lease', entityId: leaseId, action: 'signed', after: { mode: 'sandbox' }, requestId });
  return r;
}

leasesRouter.post('/:id/sign', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const u = user(req);
  const lease = await prisma.lease.findUnique({ where: { id } });
  if (!lease) throw notFound('Lease');
  if (lease.tenantId !== u.id) throw forbidden('Only the tenant on the lease can sign');
  const { consent } = parse(z.object({ consent: z.literal(true) }), req.body);
  void consent;
  res.json(await prisma.$transaction((tx) => markSigned(tx, id, u.id, req.id as string)));
});

/**
 * Activation: the critical section. Locks the unit row, re-checks overlap, then creates rent schedule and deposit.
 * The lease_no_overlap exclusion constraint is the final guarantee if any code path skips the lock.
 */
export async function activateLease(leaseId: string, actorId: string, requestId?: string) {
  return prisma.$transaction(async (tx) => {
    const lease = await tx.lease.findUniqueOrThrow({ where: { id: leaseId } });
    if (lease.status === 'ACTIVE') throw conflict('Lease is already active', 'ALREADY_ACTIVE');
    assertTransition('lease', lease.status, 'ACTIVE');
    if (!lease.ownerApprovedAt || !lease.signedAt) throw conflict('Lease requires owner approval and tenant signature before activation', 'LEASE_NOT_READY');
    const [unit] = await tx.$queryRaw<Array<{ status: string }>>`SELECT status FROM "Unit" WHERE id = ${lease.unitId} FOR UPDATE`;
    const renewal = !!lease.renewedFromId;
    if (!renewal && unit.status !== 'RESERVED') throw conflict(`Unit is ${unit.status}; cannot activate`, 'UNIT_UNAVAILABLE');
    const overlap = await tx.lease.findFirst({ where: { unitId: lease.unitId, status: 'ACTIVE', id: { not: lease.id }, startDate: { lte: lease.endDate }, endDate: { gte: lease.startDate } } });
    if (overlap) throw conflict('Unit already has an overlapping active lease', 'LEASE_OVERLAP');

    const active = await tx.lease.update({ where: { id: leaseId }, data: { status: 'ACTIVE', activatedAt: new Date() } });
    await tx.unit.update({ where: { id: lease.unitId }, data: { status: 'OCCUPIED', version: { increment: 1 } } });
    const periods = buildSchedule(lease.startDate, lease.endDate, Number(lease.monthlyRent), lease.dueDay);
    await tx.rentSchedule.createMany({ data: periods.map((p) => ({ leaseId, ...p })) });
    if (renewal) {
      await tx.lease.update({ where: { id: lease.renewedFromId! }, data: { status: 'RENEWED' } });
      // The security deposit carries over to the renewed lease.
      await tx.deposit.updateMany({ where: { leaseId: lease.renewedFromId! }, data: { leaseId } });
    } else {
      await tx.deposit.create({ data: { leaseId, amount: lease.depositAmount } });
    }
    await tx.user.update({ where: { id: lease.tenantId }, data: { role: 'ACTIVE_TENANT' } });
    await tx.listing.updateMany({ where: { unitId: lease.unitId, status: { in: ['PUBLISHED', 'DRAFT'] } }, data: { status: 'ARCHIVED' } });
    await notify(tx, lease.tenantId, 'lease.active', 'Lease activated', `Your lease starting ${lease.startDate.toISOString().slice(0, 10)} is active`);
    await audit(tx, { actorId, entity: 'Lease', entityId: leaseId, action: 'activate', after: { periods: periods.length }, requestId });
    return active;
  }, { isolationLevel: 'ReadCommitted', timeout: 15000 });
}

leasesRouter.post('/:id/activate', requireRole('OWNER', 'ADMIN'), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const u = user(req);
  const lease = await prisma.lease.findUnique({ where: { id }, include: { unit: true } });
  if (!lease) throw notFound('Lease');
  await assertManagesProperty(u, lease.unit.propertyId, { ownerOnly: true });
  const r = await activateLease(id, u.id, req.id as string);
  bustSearch();
  res.json(r);
});

leasesRouter.post('/:id/renew', requireRole('OWNER', 'BROKER', 'ADMIN'), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const u = user(req);
  const lease = await assertLeaseAccess(u, id, 'manage');
  if (lease.status !== 'ACTIVE') throw conflict('Only ACTIVE leases can be renewed', 'INVALID_TRANSITION');
  const body = parse(z.object({ months: z.number().int().min(1).max(60).default(12), monthlyRent: money.optional() }), req.body);
  if (await prisma.lease.findUnique({ where: { renewedFromId: id } })) throw conflict('A renewal already exists for this lease', 'DUPLICATE');
  const start = new Date(utcDate(lease.endDate).getTime() + 864e5);
  const renewal = await prisma.$transaction(async (tx) => {
    const r = await tx.lease.create({ data: { unitId: lease.unitId, tenantId: lease.tenantId, renewedFromId: id, startDate: start, endDate: new Date(addMonths(start, body.months).getTime() - 864e5), monthlyRent: body.monthlyRent ?? lease.monthlyRent, depositAmount: lease.depositAmount, dueDay: lease.dueDay } });
    await audit(tx, { actorId: u.id, entity: 'Lease', entityId: r.id, action: 'renewal-draft', after: { renewedFromId: id }, requestId: req.id as string });
    return r;
  });
  res.status(201).json(renewal);
});

leasesRouter.post('/:id/terminate', requireRole('OWNER', 'ADMIN'), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const u = user(req);
  const lease = await prisma.lease.findUnique({ where: { id }, include: { unit: true } });
  if (!lease) throw notFound('Lease');
  await assertManagesProperty(u, lease.unit.propertyId, { ownerOnly: true });
  assertTransition('lease', lease.status, 'TERMINATED');
  const { effectiveDate, note } = parse(z.object({ effectiveDate: z.coerce.date().optional(), note: z.string().trim().min(3).max(1000) }), req.body);
  const eff = utcDate(effectiveDate ?? new Date());
  const r = await prisma.$transaction(async (tx) => {
    const t = await tx.lease.update({ where: { id }, data: { status: 'TERMINATED', terminatedAt: eff, terminationNote: note } });
    // Unpaid periods starting after the effective date are cancelled; earlier arrears remain collectible.
    await tx.rentSchedule.updateMany({ where: { leaseId: id, periodStart: { gt: eff }, status: { in: ['DUE', 'OVERDUE'] }, paidAmount: 0 }, data: { status: 'CANCELLED' } });
    const stillOccupied = await tx.lease.count({ where: { unitId: lease.unitId, status: 'ACTIVE', id: { not: id } } });
    if (!stillOccupied) await tx.unit.update({ where: { id: lease.unitId }, data: { status: 'AVAILABLE', version: { increment: 1 } } });
    const otherActive = await tx.lease.count({ where: { tenantId: lease.tenantId, status: 'ACTIVE' } });
    if (!otherActive) await tx.user.update({ where: { id: lease.tenantId }, data: { role: 'PROSPECTIVE_TENANT' } });
    await notify(tx, lease.tenantId, 'lease.terminated', 'Lease terminated', note);
    await audit(tx, { actorId: u.id, entity: 'Lease', entityId: id, action: `terminate:${lease.status}`, after: { effectiveDate: eff, note }, requestId: req.id as string });
    return t;
  });
  bustSearch();
  res.json(r);
});

leasesRouter.post('/:id/occupants', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const u = user(req);
  const lease = await assertLeaseAccess(u, id);
  if (!['DRAFT', 'PENDING_SIGNATURE', 'SIGNED', 'ACTIVE'].includes(lease.status)) throw conflict('Lease is closed', 'LEASE_LOCKED');
  const body = parse(z.object({ name: z.string().trim().min(2).max(100), relation: z.string().trim().min(2).max(40) }), req.body);
  res.status(201).json(await prisma.occupant.create({ data: { ...body, leaseId: id } }));
});

leasesRouter.delete('/:id/occupants/:occupantId', async (req, res) => {
  const { id, occupantId } = parse(z.object({ id: z.string().uuid(), occupantId: z.string().uuid() }), req.params);
  await assertLeaseAccess(user(req), id);
  const { count } = await prisma.occupant.deleteMany({ where: { id: occupantId, leaseId: id } });
  if (!count) throw notFound('Occupant');
  res.status(204).end();
});

// ---------- Rent ----------
export const rentRouter = Router();
rentRouter.use(authenticate);

rentRouter.get('/', async (req, res) => {
  const u = user(req);
  const q = parse(pageQuery.extend({ leaseId: z.string().uuid().optional(), status: z.enum(['DUE', 'PARTIAL', 'PAID', 'OVERDUE', 'CANCELLED']).optional() }), req.query);
  const where = { lease: leaseScope(u), ...(q.leaseId ? { leaseId: q.leaseId } : {}), ...(q.status ? { status: q.status } : {}) };
  const [items, total] = await Promise.all([
    prisma.rentSchedule.findMany({ where, include: { lease: { select: { id: true, tenant: { select: { name: true } }, unit: { select: { label: true, property: { select: { name: true } } } } } } }, orderBy: { dueDate: 'asc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.rentSchedule.count({ where }),
  ]);
  res.json(paged(items, total, q.page, q.pageSize));
});

rentRouter.get('/summary', async (req, res) => {
  const rows = await prisma.rentSchedule.findMany({ where: { lease: leaseScope(user(req)), status: { not: 'CANCELLED' } }, select: { amount: true, paidAmount: true, status: true, dueDate: true } });
  const today = utcDate(new Date());
  const s = { billed: 0, collected: 0, outstanding: 0, overdue: 0, overdueCount: 0, dueNext30: 0 };
  for (const r of rows) {
    const amt = Number(r.amount), paid = Number(r.paidAmount), open = amt - paid;
    if (r.dueDate <= today) s.billed += amt;
    s.collected += paid;
    if (r.dueDate <= today) s.outstanding += open;
    if (r.status === 'OVERDUE') { s.overdue += open; s.overdueCount++; }
    if (r.dueDate > today && r.dueDate <= new Date(today.getTime() + 30 * 864e5)) s.dueNext30 += open;
  }
  res.json(Object.fromEntries(Object.entries(s).map(([k, v]) => [k, round2(v)])));
});

// ---------- Deposits ----------
export const depositsRouter = Router();
depositsRouter.use(authenticate);

const depositView = (d: any) => {
  const deducted = d.deductions.reduce((s: number, x: any) => s + Number(x.amount), 0);
  return { ...d, deducted: round2(deducted), balance: round2(Number(d.amount) - Number(d.refundedAmount) - deducted) };
};

depositsRouter.get('/', async (req, res) => {
  const rows = await prisma.deposit.findMany({ where: { lease: leaseScope(user(req)) }, include: { deductions: true, lease: { select: { id: true, status: true, tenant: { select: { name: true } }, unit: { select: { label: true, property: { select: { name: true } } } } } } }, orderBy: { receivedAt: 'desc' } });
  res.json({ data: rows.map(depositView) });
});

async function managedDeposit(req: any) {
  const { id } = parse(idParam, req.params);
  const d = await prisma.deposit.findUnique({ where: { id } });
  if (!d) throw notFound('Deposit');
  const lease = await assertLeaseAccess(user(req), d.leaseId, 'manage');
  if (user(req).role === 'BROKER') throw forbidden('Only owners can settle deposits');
  return { d, lease };
}

depositsRouter.post('/:id/deductions', async (req, res) => {
  const { d } = await managedDeposit(req);
  const body = parse(z.object({ amount: money, reason: z.string().trim().min(3).max(500) }), req.body);
  const out = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Deposit" WHERE id = ${d.id} FOR UPDATE`;
    const cur = depositView(await tx.deposit.findUniqueOrThrow({ where: { id: d.id }, include: { deductions: true } }));
    if (body.amount > cur.balance) throw conflict(`Deduction exceeds remaining deposit balance (${cur.balance})`, 'DEPOSIT_INSUFFICIENT');
    await tx.depositDeduction.create({ data: { depositId: d.id, ...body } });
    await audit(tx, { actorId: user(req).id, entity: 'Deposit', entityId: d.id, action: 'deduct', after: body, requestId: req.id as string });
    return depositView(await tx.deposit.findUniqueOrThrow({ where: { id: d.id }, include: { deductions: true } }));
  });
  res.status(201).json(out);
});

depositsRouter.post('/:id/refund', async (req, res) => {
  const { d, lease } = await managedDeposit(req);
  if (['ACTIVE', 'DRAFT', 'PENDING_SIGNATURE', 'SIGNED'].includes(lease.status)) throw conflict('Deposit can be refunded only after the lease ends', 'LEASE_ACTIVE');
  const { amount } = parse(z.object({ amount: money }), req.body);
  const out = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Deposit" WHERE id = ${d.id} FOR UPDATE`;
    const cur = depositView(await tx.deposit.findUniqueOrThrow({ where: { id: d.id }, include: { deductions: true } }));
    if (amount > cur.balance) throw conflict(`Refund exceeds remaining deposit balance (${cur.balance})`, 'DEPOSIT_INSUFFICIENT');
    const refunded = round2(Number(cur.refundedAmount) + amount);
    const settled = round2(cur.balance - amount) === 0;
    await tx.deposit.update({ where: { id: d.id }, data: { refundedAmount: refunded, status: settled ? 'REFUNDED' : 'PARTIALLY_REFUNDED', settledAt: settled ? new Date() : null } });
    await notify(tx, lease.tenantId, 'deposit.refund', 'Deposit refund recorded', `Refund of ${amount} recorded`);
    await audit(tx, { actorId: user(req).id, entity: 'Deposit', entityId: d.id, action: 'refund', after: { amount }, requestId: req.id as string });
    return depositView(await tx.deposit.findUniqueOrThrow({ where: { id: d.id }, include: { deductions: true } }));
  });
  res.json(out);
});

depositsRouter.get('/:id/history', async (req, res) => {
  const { d } = await managedDeposit(req);
  res.json(await prisma.auditLog.findMany({ where: { entity: 'Deposit', entityId: d.id }, orderBy: { createdAt: 'asc' } }));
});
