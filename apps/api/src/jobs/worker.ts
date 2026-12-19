import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';
import { utcDate } from '../lib/rent';
import { deliverWebhook, notify } from '../integrations/notify';
import { audit } from '../lib/audit';
import { metrics } from '../lib/metrics';

/** Job handlers are idempotent: re-running any of them converges to the same state. */
export const handlers: Record<string, (payload: any) => Promise<unknown>> = {
  async 'rent.mark-overdue'() {
    const today = utcDate(new Date());
    const r = await prisma.rentSchedule.updateMany({ where: { status: { in: ['DUE', 'PARTIAL'] }, dueDate: { lt: today }, lease: { status: { in: ['ACTIVE', 'TERMINATED', 'EXPIRED', 'RENEWED'] } } }, data: { status: 'OVERDUE' } });
    return { marked: r.count };
  },
  async 'lease.expire'() {
    const today = utcDate(new Date());
    const expired = await prisma.lease.findMany({ where: { status: { in: ['ACTIVE', 'RENEWED'] }, endDate: { lt: today } } });
    for (const l of expired) {
      await prisma.$transaction(async (tx) => {
        await tx.lease.update({ where: { id: l.id }, data: { status: 'EXPIRED' } });
        const successor = await tx.lease.count({ where: { unitId: l.unitId, status: 'ACTIVE', id: { not: l.id } } });
        if (!successor) {
          await tx.unit.update({ where: { id: l.unitId }, data: { status: 'AVAILABLE' } });
          const other = await tx.lease.count({ where: { tenantId: l.tenantId, status: 'ACTIVE' } });
          if (!other) await tx.user.update({ where: { id: l.tenantId }, data: { role: 'PROSPECTIVE_TENANT' } });
        }
        await audit(tx, { entity: 'Lease', entityId: l.id, action: 'expire (job)' });
      });
    }
    return { expired: expired.length };
  },
  async 'listing.expire'() {
    const r = await prisma.listing.updateMany({ where: { status: 'PUBLISHED', expiresAt: { lt: new Date() } }, data: { status: 'EXPIRED' } });
    return { expired: r.count };
  },
  async 'rent.reminders'() {
    const today = utcDate(new Date());
    const soon = await prisma.rentSchedule.findMany({ where: { status: 'DUE', dueDate: { gte: today, lte: new Date(today.getTime() + 3 * 864e5) } }, include: { lease: true } });
    for (const s of soon) await notify(prisma, s.lease.tenantId, 'rent.reminder', 'Rent due soon', `Rent of ${s.amount} due ${s.dueDate.toISOString().slice(0, 10)}`);
    return { reminded: soon.length };
  },
  async 'notification.webhook'(p) { await deliverWebhook(p.notificationId); },
};

/** Daily jobs keyed by date: the unique idempotencyKey makes enqueueing safe from any number of instances. */
export async function enqueueDaily(date = utcDate(new Date()).toISOString().slice(0, 10)) {
  for (const type of ['rent.mark-overdue', 'lease.expire', 'listing.expire', 'rent.reminders']) {
    await prisma.job.upsert({ where: { idempotencyKey: `${type}:${date}` }, create: { type, idempotencyKey: `${type}:${date}` }, update: {} });
  }
}

/** Claims one due job with FOR UPDATE SKIP LOCKED so concurrent workers never run the same job. */
export async function runOnce(): Promise<boolean> {
  const job = await prisma.$transaction(async (tx) => {
    const [j] = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "Job" WHERE status = 'PENDING' AND "runAt" <= now() ORDER BY "runAt" LIMIT 1 FOR UPDATE SKIP LOCKED`;
    if (!j) return null;
    return tx.job.update({ where: { id: j.id }, data: { status: 'RUNNING', attempts: { increment: 1 } } });
  });
  if (!job) return false;
  const handler = handlers[job.type];
  try {
    if (!handler) throw new Error(`no handler for ${job.type}`);
    const result = await handler(job.payload);
    await prisma.job.update({ where: { id: job.id }, data: { status: 'DONE', lastError: null } });
    metrics.jobs.done++;
    logger.info({ job: job.type, result }, 'job done');
  } catch (e: any) {
    const failed = job.attempts >= job.maxAttempts;
    // Exponential backoff; after maxAttempts the job is parked as FAILED for admin retry (controlled recovery).
    await prisma.job.update({ where: { id: job.id }, data: { status: failed ? 'FAILED' : 'PENDING', lastError: String(e?.message ?? e).slice(0, 500), runAt: new Date(Date.now() + 2 ** job.attempts * 1000) } });
    metrics.jobs.failed++;
    logger.warn({ job: job.type, attempt: job.attempts, err: e?.message }, 'job failed');
  }
  return true;
}

export function startWorker(intervalMs = 5000) {
  let stopped = false;
  let lastDay = '';
  const tick = async () => {
    if (stopped) return;
    try {
      const day = new Date().toISOString().slice(0, 10);
      if (day !== lastDay) { await enqueueDaily(day); lastDay = day; }
      while (!stopped && (await runOnce()));
    } catch (e: any) {
      logger.error({ err: e.message }, 'worker tick failed');
    }
    if (!stopped) timer = setTimeout(tick, intervalMs);
  };
  let timer = setTimeout(tick, 1000);
  return () => { stopped = true; clearTimeout(timer); };
}
