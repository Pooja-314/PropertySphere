import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { authenticate } from '../lib/auth';
import { idParam, pageQuery, paged, parse, requireRole, user } from '../lib/http';
import { assertManagesProperty, managedPropertyWhere } from '../lib/access';
import { assertTransition } from '../lib/state';
import { audit } from '../lib/audit';
import { conflict, forbidden, notFound, badRequest } from '../lib/errors';
import { notify } from '../integrations/notify';
import { addMonths } from '../lib/rent';

export const applicationsRouter = Router();
applicationsRouter.use(authenticate);

applicationsRouter.get('/', async (req, res) => {
  const u = user(req);
  const q = parse(pageQuery.extend({ status: z.enum(['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'WITHDRAWN']).optional() }), req.query);
  const where: Prisma.ApplicationWhereInput = {
    ...(u.role === 'ADMIN' ? {} : u.role === 'OWNER' || u.role === 'BROKER' ? { unit: { property: managedPropertyWhere(u) } } : { applicantId: u.id }),
    ...(q.status ? { status: q.status } : {}),
  };
  const [items, total] = await Promise.all([
    prisma.application.findMany({ where, include: { unit: { include: { property: { select: { id: true, name: true } } } }, applicant: { select: { id: true, name: true, email: true } }, documents: { select: { id: true, filename: true, category: true } }, lease: { select: { id: true, status: true } } }, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.application.count({ where }),
  ]);
  res.json(paged(items, total, q.page, q.pageSize));
});

applicationsRouter.post('/', requireRole('PROSPECTIVE_TENANT', 'ACTIVE_TENANT'), async (req, res) => {
  const u = user(req);
  const body = parse(z.object({
    unitId: z.string().uuid(),
    monthlyIncome: z.coerce.number().min(0).max(100_000_000),
    occupants: z.number().int().min(1).max(20).default(1),
    moveInDate: z.coerce.date(),
    message: z.string().max(2000).default(''),
  }), req.body);
  if (body.moveInDate < new Date(Date.now() - 864e5)) throw badRequest('moveInDate cannot be in the past');
  const unit = await prisma.unit.findUnique({ where: { id: body.unitId }, include: { listings: { where: { status: 'PUBLISHED' } } } });
  if (!unit || unit.listings.length === 0) throw notFound('Unit with a published listing');
  if (unit.status !== 'AVAILABLE') throw conflict(`Unit is ${unit.status} and not accepting applications`, 'UNIT_UNAVAILABLE');
  const dup = await prisma.application.findFirst({ where: { unitId: unit.id, applicantId: u.id, status: { in: ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'] } } });
  if (dup) throw conflict('You already have an open application for this unit', 'DUPLICATE_APPLICATION');
  // Partial unique index application_one_open_per_unit catches the concurrent double-submit the pre-check cannot.
  const app = await prisma.$transaction(async (tx) => {
    const created = await tx.application.create({ data: { ...body, applicantId: u.id } });
    await audit(tx, { actorId: u.id, entity: 'Application', entityId: created.id, action: 'submit', after: created, requestId: req.id as string });
    return created;
  }).catch((e) => { if (String(e?.code) === 'P2002' || /unique/i.test(String(e?.message))) throw conflict('You already have an open application for this unit', 'DUPLICATE_APPLICATION'); throw e; });
  res.status(201).json(app);
});

applicationsRouter.get('/:id', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const u = user(req);
  const a = await prisma.application.findUnique({ where: { id }, include: { unit: { include: { property: true } }, applicant: { select: { id: true, name: true, email: true } }, documents: true, lease: true } });
  if (!a) throw notFound('Application');
  if (a.applicantId !== u.id) await assertManagesProperty(u, a.unit.propertyId);
  const history = await prisma.auditLog.findMany({ where: { entity: 'Application', entityId: id }, orderBy: { createdAt: 'asc' } });
  res.json({ ...a, history });
});

applicationsRouter.post('/:id/review', requireRole('OWNER', 'BROKER', 'ADMIN'), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const u = user(req);
  const { status, note } = parse(z.object({ status: z.enum(['UNDER_REVIEW', 'APPROVED', 'REJECTED']), note: z.string().max(2000).optional() }), req.body);
  const a = await prisma.application.findUnique({ where: { id }, include: { unit: true } });
  if (!a) throw notFound('Application');
  await assertManagesProperty(u, a.unit.propertyId);
  assertTransition('application', a.status, status);

  const result = await prisma.$transaction(async (tx) => {
    // Conditional update = optimistic lock on the application's state.
    const upd = await tx.application.updateMany({ where: { id, status: a.status }, data: { status, decisionNote: note, reviewerId: u.id, decidedAt: status === 'UNDER_REVIEW' ? null : new Date() } });
    if (upd.count === 0) throw conflict('Application changed concurrently; reload and retry', 'STALE_STATE');
    let lease = null;
    if (status === 'APPROVED') {
      // Lock the unit row so two approvals for one unit serialize; approval reserves, it does NOT occupy.
      const [unit] = await tx.$queryRaw<Array<{ status: string; monthlyRent: string; deposit: string }>>`SELECT status, "monthlyRent", deposit FROM "Unit" WHERE id = ${a.unitId} FOR UPDATE`;
      if (unit.status !== 'AVAILABLE') throw conflict(`Unit is ${unit.status}; another application may already be approved`, 'UNIT_UNAVAILABLE');
      await tx.unit.update({ where: { id: a.unitId }, data: { status: 'RESERVED', version: { increment: 1 } } });
      const start = new Date(Date.UTC(a.moveInDate.getUTCFullYear(), a.moveInDate.getUTCMonth(), a.moveInDate.getUTCDate()));
      lease = await tx.lease.create({ data: { unitId: a.unitId, tenantId: a.applicantId, applicationId: a.id, startDate: start, endDate: new Date(addMonths(start, 12).getTime() - 864e5), monthlyRent: unit.monthlyRent, depositAmount: unit.deposit } });
      await audit(tx, { actorId: u.id, entity: 'Lease', entityId: lease.id, action: 'generate-draft', after: lease, requestId: req.id as string });
    }
    await notify(tx, a.applicantId, `application.${status.toLowerCase()}`, `Application ${status.replace('_', ' ').toLowerCase()}`, note ?? '');
    await audit(tx, { actorId: u.id, entity: 'Application', entityId: id, action: `status:${a.status}->${status}`, after: { note }, requestId: req.id as string });
    return { application: await tx.application.findUniqueOrThrow({ where: { id } }), lease };
  });
  res.json(result);
});

applicationsRouter.post('/:id/withdraw', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const u = user(req);
  const a = await prisma.application.findUnique({ where: { id } });
  if (!a) throw notFound('Application');
  if (a.applicantId !== u.id) throw forbidden();
  assertTransition('application', a.status, 'WITHDRAWN');
  const r = await prisma.application.update({ where: { id }, data: { status: 'WITHDRAWN' } });
  await audit(prisma, { actorId: u.id, entity: 'Application', entityId: id, action: `status:${a.status}->WITHDRAWN`, requestId: req.id as string });
  res.json(r);
});
