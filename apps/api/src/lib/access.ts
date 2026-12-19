// Resource-level authorization: every sensitive read/write goes through these relationship checks.
import type { Prisma } from '@prisma/client';
import type { AuthUser } from './auth';
import { prisma } from './prisma';
import { forbidden, notFound } from './errors';

const isAdmin = (u: AuthUser) => u.role === 'ADMIN';

/** Prisma filter for properties a user may manage (owner via ownership row, broker via assignment). */
export function managedPropertyWhere(u: AuthUser): Prisma.PropertyWhereInput {
  if (isAdmin(u)) return {};
  if (u.role === 'OWNER') return { owners: { some: { userId: u.id } } };
  if (u.role === 'BROKER') return { brokerId: u.id };
  return { id: '__none__' };
}

export async function assertManagesProperty(u: AuthUser, propertyId: string, opts: { ownerOnly?: boolean } = {}) {
  const p = await prisma.property.findUnique({ where: { id: propertyId }, select: { brokerId: true, owners: { select: { userId: true } } } });
  if (!p) throw notFound('Property');
  if (isAdmin(u)) return;
  const owner = p.owners.some((o) => o.userId === u.id);
  const broker = !opts.ownerOnly && u.role === 'BROKER' && p.brokerId === u.id;
  if (!owner && !broker) throw forbidden();
}

export async function propertyIdOfUnit(unitId: string) {
  const unit = await prisma.unit.findUnique({ where: { id: unitId }, select: { propertyId: true } });
  if (!unit) throw notFound('Unit');
  return unit.propertyId;
}

/** Lease visibility: tenant on the lease, managers of the property, admin. */
export async function assertLeaseAccess(u: AuthUser, leaseId: string, mode: 'read' | 'manage' = 'read') {
  const lease = await prisma.lease.findUnique({ where: { id: leaseId }, include: { unit: { select: { propertyId: true } } } });
  if (!lease) throw notFound('Lease');
  if (isAdmin(u)) return lease;
  if (mode === 'read' && lease.tenantId === u.id) return lease;
  if (u.role === 'OWNER' || u.role === 'BROKER') {
    await assertManagesProperty(u, lease.unit.propertyId);
    return lease;
  }
  throw forbidden();
}

export function leaseScope(u: AuthUser): Prisma.LeaseWhereInput {
  if (isAdmin(u)) return {};
  if (u.role === 'OWNER' || u.role === 'BROKER') return { unit: { property: managedPropertyWhere(u) } };
  return { tenantId: u.id };
}
