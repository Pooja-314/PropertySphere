import { prisma } from '../lib/prisma';
import type { Tx } from '../lib/prisma';
import { config } from '../lib/config';
import { fetchJson } from './http';
import { logger } from '../lib/logger';

/** In-app notification (durable) + optional outbound webhook delivered by the job worker with retries. */
export async function notify(db: Tx | typeof prisma, userId: string, type: string, title: string, body: string) {
  const n = await db.notification.create({ data: { userId, type, title, body } });
  if (config.NOTIFY_WEBHOOK_URL) await db.job.create({ data: { type: 'notification.webhook', payload: { notificationId: n.id }, idempotencyKey: `notify:${n.id}` } });
  return n;
}

export async function deliverWebhook(notificationId: string) {
  const n = await prisma.notification.findUnique({ where: { id: notificationId } });
  if (!n || !config.NOTIFY_WEBHOOK_URL) return;
  await fetchJson('notify-webhook', config.NOTIFY_WEBHOOK_URL, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': n.id }, body: JSON.stringify({ id: n.id, type: n.type, title: n.title }), timeoutMs: 3000 });
  logger.info({ notificationId }, 'notification webhook delivered');
}
