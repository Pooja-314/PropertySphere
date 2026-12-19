import type { Tx } from './prisma';
import { prisma } from './prisma';

export async function audit(db: Tx | typeof prisma, a: { actorId?: string; entity: string; entityId: string; action: string; before?: unknown; after?: unknown; requestId?: string }) {
  await db.auditLog.create({ data: { ...a, before: json(a.before), after: json(a.after) } });
}
const json = (v: unknown) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
