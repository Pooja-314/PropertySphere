import crypto from 'node:crypto';
import { Router, raw } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate } from '../lib/auth';
import { idParam, money, pageQuery, paged, parse, requireRole, user } from '../lib/http';
import { assertLeaseAccess, leaseScope } from '../lib/access';
import { audit } from '../lib/audit';
import { AppError, badRequest, conflict, forbidden, unauthorized } from '../lib/errors';
import { paymentGateway } from '../integrations/payment';
import { verify } from '../integrations/signature';
import { config } from '../lib/config';
import { rentStatus, round2 } from '../lib/rent';
import { notify } from '../integrations/notify';
import { markSigned } from './leases';

export const paymentsRouter = Router();
export const webhooksRouter = Router();

const payBody = z.object({ scheduleId: z.string().uuid(), amount: money });

/**
 * Idempotent rent payment: the Idempotency-Key header is stored with a hash of the request.
 * Same key + same body -> original result replayed; same key + different body -> 409.
 */
paymentsRouter.post('/', authenticate, async (req, res) => {
  const u = user(req);
  const key = req.header('Idempotency-Key');
  if (!key || !/^[A-Za-z0-9_-]{8,100}$/.test(key)) throw badRequest('Idempotency-Key header (8-100 url-safe chars) is required');
  const body = parse(payBody, req.body);
  const requestHash = crypto.createHash('sha256').update(JSON.stringify({ u: u.id, ...body })).digest('hex');

  const existing = await prisma.payment.findUnique({ where: { idempotencyKey: key } });
  if (existing) {
    if (existing.requestHash !== requestHash) throw conflict('Idempotency-Key reused with a different request', 'IDEMPOTENCY_MISMATCH');
    return res.status(200).set('Idempotent-Replayed', 'true').json(existing);
  }
  const schedule = await prisma.rentSchedule.findUnique({ where: { id: body.scheduleId } });
  if (!schedule) throw badRequest('Unknown rent schedule');
  const lease = await assertLeaseAccess(u, schedule.leaseId);
  if (lease.tenantId !== u.id) throw forbidden('Only the tenant can pay rent for this lease');
  if (schedule.status === 'CANCELLED' || schedule.status === 'PAID') throw conflict(`Schedule is ${schedule.status}`, 'NOT_PAYABLE');
  const open = round2(Number(schedule.amount) - Number(schedule.paidAmount));
  if (body.amount > open) throw conflict(`Amount exceeds outstanding balance (${open})`, 'OVERPAYMENT');

  // 1) Record intent first (unique key blocks concurrent duplicates), 2) charge, 3) settle atomically.
  let payment;
  try {
    payment = await prisma.payment.create({ data: { leaseId: lease.id, scheduleId: schedule.id, payerId: u.id, amount: body.amount, idempotencyKey: key, requestHash } });
  } catch (e: any) {
    if (e?.code === 'P2002' || /unique/i.test(String(e?.message))) {
      const p = await prisma.payment.findUniqueOrThrow({ where: { idempotencyKey: key } });
      if (p.requestHash !== requestHash) throw conflict('Idempotency-Key reused with a different request', 'IDEMPOTENCY_MISMATCH');
      return res.status(200).set('Idempotent-Replayed', 'true').json(p);
    }
    throw e;
  }
  let charge;
  try {
    charge = await paymentGateway().charge({ amount: body.amount, idempotencyKey: key, description: `Rent ${schedule.periodStart.toISOString().slice(0, 7)}` });
  } catch {
    // Leave PENDING: the gateway may or may not have charged. Webhook/reconciliation resolves it; never blind-retry.
    throw new AppError(502, 'PAYMENT_PROVIDER_UNAVAILABLE', 'Payment provider unavailable; payment left PENDING for reconciliation', { paymentId: payment.id });
  }
  const settled = await settlePayment(payment.id, charge.status, charge.providerRef, charge.failureReason, req.id as string);
  res.status(201).json(settled);
});

/** Applies a gateway outcome exactly once (guarded by status = PENDING). Used by the API path and the webhook. */
export async function settlePayment(paymentId: string, status: 'SUCCEEDED' | 'FAILED', providerRef: string, failureReason?: string, requestId?: string) {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.payment.updateMany({ where: { id: paymentId, status: 'PENDING' }, data: { status, providerRef, failureReason } });
    const p = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
    if (count === 0) return p; // already settled: duplicate event, no double credit
    if (status === 'SUCCEEDED' && p.scheduleId) {
      const [s] = await tx.$queryRaw<Array<{ amount: string; paidAmount: string; dueDate: Date }>>`SELECT amount, "paidAmount", "dueDate" FROM "RentSchedule" WHERE id = ${p.scheduleId} FOR UPDATE`;
      const paid = round2(Number(s.paidAmount) + Number(p.amount));
      if (paid > Number(s.amount)) throw conflict('Payment would exceed scheduled amount', 'OVERPAYMENT');
      await tx.rentSchedule.update({ where: { id: p.scheduleId }, data: { paidAmount: paid, status: rentStatus(Number(s.amount), paid, s.dueDate) } });
      await notify(tx, p.payerId, 'payment.succeeded', 'Payment received', `Payment of ${p.amount} received`);
    }
    await audit(tx, { actorId: p.payerId, entity: 'Payment', entityId: p.id, action: `settle:${status}`, after: { providerRef }, requestId });
    return p;
  });
}

paymentsRouter.get('/', authenticate, async (req, res) => {
  const q = parse(pageQuery.extend({ leaseId: z.string().uuid().optional() }), req.query);
  const where = { lease: leaseScope(user(req)), ...(q.leaseId ? { leaseId: q.leaseId } : {}) };
  const [items, total] = await Promise.all([
    prisma.payment.findMany({ where, include: { schedule: { select: { periodStart: true } }, payer: { select: { name: true } } }, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.payment.count({ where }),
  ]);
  res.json(paged(items, total, q.page, q.pageSize));
});

/** Reconciliation: schedule.paidAmount must equal the sum of SUCCEEDED payments; also lists stale PENDING payments. */
export async function reconcile(leaseFilter: object = {}) {
  const schedules = await prisma.rentSchedule.findMany({ where: { lease: leaseFilter }, include: { payments: { where: { status: 'SUCCEEDED' }, select: { amount: true } } } });
  const mismatches = schedules
    .map((s) => ({ scheduleId: s.id, leaseId: s.leaseId, recorded: Number(s.paidAmount), fromPayments: round2(s.payments.reduce((a, p) => a + Number(p.amount), 0)) }))
    .filter((m) => m.recorded !== m.fromPayments);
  const stalePending = await prisma.payment.findMany({ where: { lease: leaseFilter, status: 'PENDING', createdAt: { lt: new Date(Date.now() - 15 * 60000) } }, select: { id: true, leaseId: true, amount: true, createdAt: true } });
  return { checkedSchedules: schedules.length, mismatches, stalePending, ok: mismatches.length === 0 && stalePending.length === 0 };
}

paymentsRouter.get('/reconciliation', authenticate, requireRole('OWNER', 'ADMIN'), async (req, res) => {
  res.json(await reconcile(leaseScope(user(req))));
});

paymentsRouter.post('/reconciliation/:id/repair', authenticate, requireRole('ADMIN'), async (req, res) => {
  const { id } = parse(idParam, req.params);
  // Recompute a schedule from its successful payments (the ledger is the source of truth).
  const out = await prisma.$transaction(async (tx) => {
    const s = await tx.rentSchedule.findUniqueOrThrow({ where: { id }, include: { payments: { where: { status: 'SUCCEEDED' } } } });
    const paid = round2(s.payments.reduce((a, p) => a + Number(p.amount), 0));
    const r = await tx.rentSchedule.update({ where: { id }, data: { paidAmount: paid, status: rentStatus(Number(s.amount), paid, s.dueDate) } });
    await audit(tx, { actorId: user(req).id, entity: 'RentSchedule', entityId: id, action: 'reconcile-repair', before: { paidAmount: s.paidAmount }, after: { paidAmount: paid }, requestId: req.id as string });
    return r;
  });
  res.json(out);
});

// ---------- Webhooks (signature-verified, deduplicated) ----------
webhooksRouter.use(raw({ type: '*/*', limit: '100kb' }));

const paymentEvent = z.object({ id: z.string().min(1).max(100), type: z.enum(['payment.succeeded', 'payment.failed']), data: z.object({ paymentId: z.string().uuid(), providerRef: z.string().max(100), reason: z.string().max(200).optional() }) });
const esignEvent = z.object({ id: z.string().min(1).max(100), type: z.literal('envelope.completed'), data: z.object({ envelopeId: z.string().max(100) }) });

async function firstDelivery(provider: string, eventId: string) {
  try { await prisma.webhookEvent.create({ data: { provider, eventId } }); return true; } catch { return false; }
}

webhooksRouter.post('/payments', async (req, res) => {
  const body = (req.body as Buffer)?.toString('utf8') ?? '';
  if (!verify(config.PAYMENT_WEBHOOK_SECRET, body, req.header('x-signature'))) throw unauthorized('Invalid webhook signature');
  const evt = parse(paymentEvent, JSON.parse(body));
  if (!(await firstDelivery('payment', evt.id))) return res.json({ received: true, duplicate: true });
  await settlePayment(evt.data.paymentId, evt.type === 'payment.succeeded' ? 'SUCCEEDED' : 'FAILED', evt.data.providerRef, evt.data.reason);
  res.json({ received: true });
});

webhooksRouter.post('/esign', async (req, res) => {
  const body = (req.body as Buffer)?.toString('utf8') ?? '';
  if (!verify(config.ESIGN_WEBHOOK_SECRET, body, req.header('x-signature'))) throw unauthorized('Invalid webhook signature');
  const evt = parse(esignEvent, JSON.parse(body));
  if (!(await firstDelivery('esign', evt.id))) return res.json({ received: true, duplicate: true });
  const lease = await prisma.lease.findUnique({ where: { esignEnvelopeId: evt.data.envelopeId } });
  if (!lease) throw badRequest('Unknown envelope');
  await prisma.$transaction((tx) => markSigned(tx, lease.id, undefined));
  res.json({ received: true });
});
