import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { authenticate } from '../lib/auth';
import { idParam, money, pageQuery, paged, parse, requireRole, user } from '../lib/http';
import { assertManagesProperty, managedPropertyWhere } from '../lib/access';
import { assertTransition } from '../lib/state';
import { audit } from '../lib/audit';
import { badRequest, forbidden, notFound } from '../lib/errors';
import { notify } from '../integrations/notify';
import type { AuthUser } from '../lib/auth';

export const maintenanceRouter = Router();
maintenanceRouter.use(authenticate);

function scope(u: AuthUser): Prisma.MaintenanceRequestWhereInput {
  if (u.role === 'ADMIN') return {};
  if (u.role === 'FACILITY_MANAGER') return { assignments: { some: { managerId: u.id, active: true } } };
  if (u.role === 'OWNER' || u.role === 'BROKER') return { unit: { property: managedPropertyWhere(u) } };
  return { requesterId: u.id };
}

maintenanceRouter.get('/', async (req, res) => {
  const q = parse(pageQuery.extend({ status: z.enum(['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED', 'CANCELLED']).optional(), priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'EMERGENCY']).optional() }), req.query);
  const where = { ...scope(user(req)), ...(q.status ? { status: q.status } : {}), ...(q.priority ? { priority: q.priority } : {}) };
  const [items, total] = await Promise.all([
    prisma.maintenanceRequest.findMany({ where, include: { unit: { select: { label: true, property: { select: { id: true, name: true } } } }, requester: { select: { name: true } }, assignments: { where: { active: true }, include: { manager: { select: { id: true, name: true } } } }, expenses: true }, orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.maintenanceRequest.count({ where }),
  ]);
  res.json(paged(items, total, q.page, q.pageSize));
});

maintenanceRouter.post('/', requireRole('ACTIVE_TENANT', 'OWNER', 'ADMIN'), async (req, res) => {
  const u = user(req);
  const body = parse(z.object({ unitId: z.string().uuid(), title: z.string().trim().min(3).max(150), description: z.string().trim().min(5).max(3000), priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'EMERGENCY']).default('MEDIUM') }), req.body);
  let leaseId: string | null = null;
  if (u.role === 'ACTIVE_TENANT') {
    // Tenants may only raise requests for a unit they currently lease.
    const lease = await prisma.lease.findFirst({ where: { unitId: body.unitId, tenantId: u.id, status: 'ACTIVE' } });
    if (!lease) throw forbidden('You can only raise requests for a unit you actively lease');
    leaseId = lease.id;
  } else {
    const unit = await prisma.unit.findUnique({ where: { id: body.unitId } });
    if (!unit) throw notFound('Unit');
    await assertManagesProperty(u, unit.propertyId);
  }
  const r = await prisma.$transaction(async (tx) => {
    const created = await tx.maintenanceRequest.create({ data: { ...body, leaseId, requesterId: u.id } });
    await audit(tx, { actorId: u.id, entity: 'MaintenanceRequest', entityId: created.id, action: 'create', after: created, requestId: req.id as string });
    return created;
  });
  res.status(201).json(r);
});

async function load(id: string) {
  const r = await prisma.maintenanceRequest.findUnique({ where: { id }, include: { unit: true, assignments: { where: { active: true } } } });
  if (!r) throw notFound('Maintenance request');
  return r;
}

maintenanceRouter.get('/:id', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const found = await prisma.maintenanceRequest.findFirst({ where: { id, ...scope(user(req)) }, include: { unit: { include: { property: { select: { name: true } } } }, assignments: { include: { manager: { select: { name: true } } } }, expenses: true } });
  if (!found) throw notFound('Maintenance request');
  const history = await prisma.auditLog.findMany({ where: { entity: 'MaintenanceRequest', entityId: id }, orderBy: { createdAt: 'asc' } });
  res.json({ ...found, history });
});

maintenanceRouter.post('/:id/assign', requireRole('OWNER', 'BROKER', 'ADMIN'), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const u = user(req);
  const { managerId } = parse(z.object({ managerId: z.string().uuid() }), req.body);
  const r = await load(id);
  await assertManagesProperty(u, r.unit.propertyId);
  if (!(await prisma.user.findFirst({ where: { id: managerId, role: 'FACILITY_MANAGER', isActive: true } }))) throw badRequest('managerId must be an active facility manager');
  assertTransition('maintenance', r.status, 'ASSIGNED');
  const out = await prisma.$transaction(async (tx) => {
    await tx.maintenanceAssignment.updateMany({ where: { requestId: id, active: true }, data: { active: false } });
    await tx.maintenanceAssignment.create({ data: { requestId: id, managerId } });
    const upd = await tx.maintenanceRequest.update({ where: { id }, data: { status: 'ASSIGNED' } });
    await notify(tx, managerId, 'maintenance.assigned', 'New work order', `${r.priority}: ${r.title}`);
    await audit(tx, { actorId: u.id, entity: 'MaintenanceRequest', entityId: id, action: `assign:${managerId}`, requestId: req.id as string });
    return upd;
  });
  res.json(out);
});

maintenanceRouter.post('/:id/status', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const u = user(req);
  const body = parse(z.object({ status: z.enum(['IN_PROGRESS', 'RESOLVED', 'CLOSED', 'CANCELLED']), note: z.string().max(2000).optional() }), req.body);
  const r = await load(id);
  const isAssignee = r.assignments.some((a) => a.managerId === u.id);
  const isRequester = r.requesterId === u.id;
  // Who may drive which transition: assignee works the job; requester/managers close or cancel.
  if (body.status === 'IN_PROGRESS' || body.status === 'RESOLVED') { if (!isAssignee && u.role !== 'ADMIN') throw forbidden('Only the assigned facility manager can update work progress'); }
  else if (!isRequester) await assertManagesProperty(u, r.unit.propertyId);
  if (body.status === 'RESOLVED' && !body.note) throw badRequest('A resolution note is required');
  assertTransition('maintenance', r.status, body.status);
  const out = await prisma.$transaction(async (tx) => {
    const upd = await tx.maintenanceRequest.update({ where: { id }, data: { status: body.status, ...(body.status === 'RESOLVED' ? { resolutionNote: body.note, resolvedAt: new Date() } : {}) } });
    if (body.status === 'RESOLVED') await notify(tx, r.requesterId, 'maintenance.resolved', 'Request resolved', r.title);
    await audit(tx, { actorId: u.id, entity: 'MaintenanceRequest', entityId: id, action: `status:${r.status}->${body.status}`, after: { note: body.note }, requestId: req.id as string });
    return upd;
  });
  res.json(out);
});

maintenanceRouter.post('/:id/expenses', requireRole('FACILITY_MANAGER', 'OWNER', 'ADMIN'), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const u = user(req);
  const r = await load(id);
  if (u.role === 'FACILITY_MANAGER' && !r.assignments.some((a) => a.managerId === u.id)) throw forbidden();
  if (u.role === 'OWNER') await assertManagesProperty(u, r.unit.propertyId);
  const body = parse(z.object({ amount: money, description: z.string().trim().min(3).max(300) }), req.body);
  const e = await prisma.maintenanceExpense.create({ data: { ...body, requestId: id } });
  await audit(prisma, { actorId: u.id, entity: 'MaintenanceRequest', entityId: id, action: 'expense', after: body, requestId: req.id as string });
  res.status(201).json(e);
});
