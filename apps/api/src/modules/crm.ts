import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { authenticate } from '../lib/auth';
import { idParam, pageQuery, paged, parse, requireRole, user } from '../lib/http';
import { assertManagesProperty, managedPropertyWhere } from '../lib/access';
import { assertTransition } from '../lib/state';
import { audit } from '../lib/audit';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors';
import { notify } from '../integrations/notify';
import type { AuthUser } from '../lib/auth';

export const crmRouter = Router();
crmRouter.use(['/inquiries', '/visits'], authenticate);
const TENANTS = ['PROSPECTIVE_TENANT', 'ACTIVE_TENANT'] as const;

const scope = (u: AuthUser): { tenantId?: string; listing?: Prisma.ListingWhereInput } =>
  u.role === 'ADMIN' ? {} : (TENANTS as readonly string[]).includes(u.role) ? { tenantId: u.id } : { listing: { unit: { property: managedPropertyWhere(u) } } };

async function publishedListing(listingId: string) {
  const l = await prisma.listing.findFirst({ where: { id: listingId, status: 'PUBLISHED' }, include: { unit: { include: { property: { include: { owners: { where: { isPrimary: true } } } } } } } });
  if (!l) throw notFound('Published listing');
  return l;
}

// ---------- Inquiries (an inquiry is NOT a reservation: it never touches unit status) ----------
crmRouter.get('/inquiries', async (req, res) => {
  const q = parse(pageQuery.extend({ status: z.enum(['OPEN', 'RESPONDED', 'CLOSED']).optional() }), req.query);
  const where = { ...scope(user(req)), ...(q.status ? { status: q.status } : {}) };
  const [items, total] = await Promise.all([
    prisma.inquiry.findMany({ where, include: { listing: { select: { id: true, title: true } }, tenant: { select: { id: true, name: true, email: true } }, assignee: { select: { id: true, name: true } } }, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.inquiry.count({ where }),
  ]);
  res.json(paged(items, total, q.page, q.pageSize));
});

crmRouter.post('/inquiries', requireRole(...TENANTS), async (req, res) => {
  const u = user(req);
  const body = parse(z.object({ listingId: z.string().uuid(), message: z.string().trim().min(5).max(2000) }), req.body);
  const l = await publishedListing(body.listingId);
  const assigneeId = l.brokerId ?? l.unit.property.brokerId ?? l.unit.property.owners[0]?.userId ?? null;
  const inq = await prisma.$transaction(async (tx) => {
    const created = await tx.inquiry.create({ data: { listingId: l.id, tenantId: u.id, message: body.message, assigneeId } });
    if (assigneeId) await notify(tx, assigneeId, 'inquiry.new', 'New inquiry', `New inquiry on "${l.title}"`);
    await audit(tx, { actorId: u.id, entity: 'Inquiry', entityId: created.id, action: 'create', requestId: req.id as string });
    return created;
  });
  res.status(201).json(inq);
});

async function managedInquiry(req: any) {
  const { id } = parse(idParam, req.params);
  const inq = await prisma.inquiry.findUnique({ where: { id }, include: { listing: { include: { unit: true } } } });
  if (!inq) throw notFound('Inquiry');
  await assertManagesProperty(user(req), inq.listing.unit.propertyId);
  return inq;
}

crmRouter.post('/inquiries/:id/respond', async (req, res) => {
  const inq = await managedInquiry(req);
  const { response } = parse(z.object({ response: z.string().trim().min(2).max(2000) }), req.body);
  assertTransition('inquiry', inq.status, 'RESPONDED');
  const after = await prisma.$transaction(async (tx) => {
    const r = await tx.inquiry.update({ where: { id: inq.id }, data: { response, status: 'RESPONDED' } });
    await notify(tx, inq.tenantId, 'inquiry.responded', 'Inquiry answered', `Your inquiry on "${inq.listing.title}" has a response`);
    await audit(tx, { actorId: user(req).id, entity: 'Inquiry', entityId: inq.id, action: 'respond', requestId: req.id as string });
    return r;
  });
  res.json(after);
});

crmRouter.post('/inquiries/:id/assign', async (req, res) => {
  const inq = await managedInquiry(req);
  const { assigneeId } = parse(z.object({ assigneeId: z.string().uuid() }), req.body);
  const a = await prisma.user.findFirst({ where: { id: assigneeId, role: { in: ['BROKER', 'OWNER'] }, isActive: true } });
  if (!a) throw badRequest('Assignee must be an active broker or owner');
  const r = await prisma.inquiry.update({ where: { id: inq.id }, data: { assigneeId } });
  await audit(prisma, { actorId: user(req).id, entity: 'Inquiry', entityId: inq.id, action: 'assign', after: { assigneeId }, requestId: req.id as string });
  res.json(r);
});

crmRouter.post('/inquiries/:id/close', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const u = user(req);
  const inq = await prisma.inquiry.findUnique({ where: { id }, include: { listing: { include: { unit: true } } } });
  if (!inq) throw notFound('Inquiry');
  if (inq.tenantId !== u.id) await assertManagesProperty(u, inq.listing.unit.propertyId);
  assertTransition('inquiry', inq.status, 'CLOSED');
  res.json(await prisma.inquiry.update({ where: { id }, data: { status: 'CLOSED' } }));
});

crmRouter.get('/inquiries/:id/history', async (req, res) => {
  const inq = await managedInquiry(req);
  res.json(await prisma.auditLog.findMany({ where: { entity: 'Inquiry', entityId: inq.id }, orderBy: { createdAt: 'asc' } }));
});

// ---------- Site visits ----------
const SLOT_MIN = 30;
crmRouter.get('/visits', async (req, res) => {
  const q = parse(pageQuery, req.query);
  const where = scope(user(req));
  const [items, total] = await Promise.all([
    prisma.siteVisit.findMany({ where, include: { listing: { select: { id: true, title: true } }, tenant: { select: { id: true, name: true } }, broker: { select: { id: true, name: true } } }, orderBy: { scheduledAt: 'asc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.siteVisit.count({ where }),
  ]);
  res.json(paged(items, total, q.page, q.pageSize));
});

crmRouter.get('/visits/availability', async (req, res) => {
  const { listingId, date } = parse(z.object({ listingId: z.string().uuid(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }), req.query);
  const day = new Date(`${date}T00:00:00.000Z`);
  const taken = await prisma.siteVisit.findMany({ where: { listingId, status: 'CONFIRMED', scheduledAt: { gte: day, lt: new Date(day.getTime() + 864e5) } }, select: { scheduledAt: true } });
  const takenSet = new Set(taken.map((t) => t.scheduledAt.toISOString()));
  const slots: string[] = [];
  // Visiting hours 10:00-18:00 UTC, 30-minute slots.
  for (let m = 10 * 60; m < 18 * 60; m += SLOT_MIN) {
    const s = new Date(day.getTime() + m * 60000).toISOString();
    if (!takenSet.has(s) && new Date(s) > new Date()) slots.push(s);
  }
  res.json({ listingId, date, slots });
});

const slotOk = (d: Date) => d.getUTCMinutes() % SLOT_MIN === 0 && d.getUTCSeconds() === 0 && d.getUTCHours() >= 10 && d.getUTCHours() < 18;

crmRouter.post('/visits', requireRole(...TENANTS), async (req, res) => {
  const u = user(req);
  const body = parse(z.object({ listingId: z.string().uuid(), scheduledAt: z.coerce.date(), notes: z.string().max(500).optional() }), req.body);
  if (body.scheduledAt <= new Date()) throw badRequest('scheduledAt must be in the future');
  if (!slotOk(body.scheduledAt)) throw badRequest('Visits are booked in 30-minute slots between 10:00 and 18:00 UTC');
  const l = await publishedListing(body.listingId);
  const clash = await prisma.siteVisit.findFirst({ where: { listingId: l.id, scheduledAt: body.scheduledAt, status: 'CONFIRMED' } });
  if (clash) throw conflict('Slot already booked', 'SLOT_TAKEN');
  const v = await prisma.$transaction(async (tx) => {
    const created = await tx.siteVisit.create({ data: { listingId: l.id, tenantId: u.id, scheduledAt: body.scheduledAt, notes: body.notes, brokerId: l.brokerId ?? l.unit.property.brokerId } });
    const manager = l.brokerId ?? l.unit.property.brokerId ?? l.unit.property.owners[0]?.userId;
    if (manager) await notify(tx, manager, 'visit.requested', 'Visit requested', `Visit requested for "${l.title}"`);
    return created;
  });
  res.status(201).json(v);
});

crmRouter.post('/visits/:id/status', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const u = user(req);
  const { status, brokerId } = parse(z.object({ status: z.enum(['CONFIRMED', 'CANCELLED', 'COMPLETED']), brokerId: z.string().uuid().optional() }), req.body);
  const v = await prisma.siteVisit.findUnique({ where: { id }, include: { listing: { include: { unit: true } } } });
  if (!v) throw notFound('Visit');
  const isTenant = v.tenantId === u.id;
  if (isTenant && status !== 'CANCELLED') throw forbidden('Tenants can only cancel visits');
  if (!isTenant) await assertManagesProperty(u, v.listing.unit.propertyId);
  assertTransition('visit', v.status, status);
  // The partial unique index (listingId, scheduledAt) WHERE CONFIRMED makes double-confirmation impossible under races.
  const after = await prisma.$transaction(async (tx) => {
    const r = await tx.siteVisit.update({ where: { id }, data: { status, ...(brokerId ? { brokerId } : {}) } });
    await notify(tx, isTenant ? (v.brokerId ?? u.id) : v.tenantId, `visit.${status.toLowerCase()}`, `Visit ${status.toLowerCase()}`, `Visit on ${v.scheduledAt.toISOString()} is ${status.toLowerCase()}`);
    await audit(tx, { actorId: u.id, entity: 'SiteVisit', entityId: id, action: `status:${v.status}->${status}`, requestId: req.id as string });
    return r;
  });
  res.json(after);
});
