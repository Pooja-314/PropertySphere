import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate } from '../lib/auth';
import { idParam, pageQuery, paged, parse, requireRole, user } from '../lib/http';
import { leaseScope, managedPropertyWhere } from '../lib/access';
import { audit } from '../lib/audit';
import { AppError, conflict, notFound } from '../lib/errors';
import { analytics } from '../integrations/analytics';
import { geocode } from '../integrations/geo';
import { utcDate } from '../lib/rent';

export const platformRouter = Router();
platformRouter.use(['/notifications', '/dashboard', '/analytics', '/geocode', '/admin'], authenticate);

// ---------- Notifications ----------
platformRouter.get('/notifications', async (req, res) => {
  const u = user(req);
  const [data, unread] = await Promise.all([
    prisma.notification.findMany({ where: { userId: u.id }, orderBy: { createdAt: 'desc' }, take: 50 }),
    prisma.notification.count({ where: { userId: u.id, readAt: null } }),
  ]);
  res.json({ data, unread });
});
platformRouter.post('/notifications/read-all', async (req, res) => {
  await prisma.notification.updateMany({ where: { userId: user(req).id, readAt: null }, data: { readAt: new Date() } });
  res.status(204).end();
});
platformRouter.post('/notifications/:id/read', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { count } = await prisma.notification.updateMany({ where: { id, userId: user(req).id }, data: { readAt: new Date() } });
  if (!count) throw notFound('Notification');
  res.status(204).end();
});

// ---------- Role dashboards (each returns only what that role is entitled to) ----------
platformRouter.get('/dashboard', async (req, res) => {
  const u = user(req);
  const today = utcDate(new Date());
  if (u.role === 'OWNER' || u.role === 'BROKER' || u.role === 'ADMIN') {
    const pw = managedPropertyWhere(u);
    const [properties, units, occupied, listings, openInquiries, pendingApps, openMaint, overdue, upcomingVisits] = await Promise.all([
      prisma.property.count({ where: pw }),
      prisma.unit.count({ where: { property: pw } }),
      prisma.unit.count({ where: { property: pw, status: 'OCCUPIED' } }),
      prisma.listing.count({ where: { unit: { property: pw }, status: 'PUBLISHED' } }),
      prisma.inquiry.count({ where: { listing: { unit: { property: pw } }, status: 'OPEN' } }),
      prisma.application.count({ where: { unit: { property: pw }, status: { in: ['SUBMITTED', 'UNDER_REVIEW'] } } }),
      prisma.maintenanceRequest.count({ where: { unit: { property: pw }, status: { in: ['OPEN', 'ASSIGNED', 'IN_PROGRESS'] } } }),
      prisma.rentSchedule.aggregate({ where: { lease: leaseScope(u), status: 'OVERDUE' }, _sum: { amount: true, paidAmount: true }, _count: true }),
      prisma.siteVisit.findMany({ where: { listing: { unit: { property: pw } }, scheduledAt: { gte: new Date() }, status: { in: ['REQUESTED', 'CONFIRMED'] } }, include: { listing: { select: { title: true } }, tenant: { select: { name: true } } }, orderBy: { scheduledAt: 'asc' }, take: 5 }),
    ]);
    const extra = u.role === 'ADMIN' ? { users: await prisma.user.groupBy({ by: ['role'], _count: true }), pendingVerification: await prisma.property.count({ where: { verification: 'PENDING' } }), failedJobs: await prisma.job.count({ where: { status: 'FAILED' } }) } : {};
    return res.json({ role: u.role, properties, units, occupied, occupancyRate: units ? Math.round((occupied / units) * 1000) / 10 : 0, publishedListings: listings, openInquiries, pendingApplications: pendingApps, openMaintenance: openMaint, overdueCount: overdue._count, overdueAmount: Number(overdue._sum.amount ?? 0) - Number(overdue._sum.paidAmount ?? 0), upcomingVisits, ...extra });
  }
  if (u.role === 'FACILITY_MANAGER') {
    const where = { assignments: { some: { managerId: u.id, active: true } } };
    const [byStatus, emergencies, queue] = await Promise.all([
      prisma.maintenanceRequest.groupBy({ by: ['status'], where, _count: true }),
      prisma.maintenanceRequest.count({ where: { ...where, priority: 'EMERGENCY', status: { in: ['ASSIGNED', 'IN_PROGRESS'] } } }),
      prisma.maintenanceRequest.findMany({ where: { ...where, status: { in: ['ASSIGNED', 'IN_PROGRESS'] } }, include: { unit: { select: { label: true, property: { select: { name: true, addressLine: true } } } } }, orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }], take: 10 }),
    ]);
    return res.json({ role: u.role, byStatus, emergencies, queue });
  }
  // Tenants (prospective and active)
  const [inquiries, visits, applications, leases, nextRent, maintenance] = await Promise.all([
    prisma.inquiry.count({ where: { tenantId: u.id, status: { not: 'CLOSED' } } }),
    prisma.siteVisit.findMany({ where: { tenantId: u.id, scheduledAt: { gte: new Date() }, status: { in: ['REQUESTED', 'CONFIRMED'] } }, include: { listing: { select: { title: true } } }, orderBy: { scheduledAt: 'asc' }, take: 5 }),
    prisma.application.findMany({ where: { applicantId: u.id }, include: { unit: { select: { label: true, property: { select: { name: true } } } }, lease: { select: { id: true, status: true } } }, orderBy: { createdAt: 'desc' }, take: 5 }),
    prisma.lease.findMany({ where: { tenantId: u.id, status: { in: ['DRAFT', 'PENDING_SIGNATURE', 'SIGNED', 'ACTIVE'] } }, include: { unit: { select: { id: true, label: true, property: { select: { name: true } } } } } }),
    prisma.rentSchedule.findFirst({ where: { lease: { tenantId: u.id }, status: { in: ['DUE', 'PARTIAL', 'OVERDUE'] } }, orderBy: { dueDate: 'asc' } }),
    prisma.maintenanceRequest.count({ where: { requesterId: u.id, status: { in: ['OPEN', 'ASSIGNED', 'IN_PROGRESS'] } } }),
  ]);
  res.json({ role: u.role, openInquiries: inquiries, upcomingVisits: visits, applications, leases, nextRent, openMaintenance: maintenance, today });
});

// ---------- Analytics (Express gathers authorized data; FastAPI computes) ----------
async function portfolioPayload(where: object) {
  const since = new Date(Date.now() - 365 * 864e5);
  const props = await prisma.property.findMany({
    where,
    include: {
      units: {
        include: {
          leases: { where: { status: 'ACTIVE' }, select: { monthlyRent: true } },
          maintenance: { include: { expenses: { where: { createdAt: { gte: since } }, select: { amount: true } } } },
        },
      },
    },
    take: 500,
  });
  const schedules = await prisma.rentSchedule.findMany({
    where: { lease: { unit: { property: where } }, status: { not: 'CANCELLED' }, dueDate: { lte: new Date() } },
    select: { amount: true, paidAmount: true, dueDate: true, lease: { select: { unit: { select: { propertyId: true } } } } },
  });
  return {
    as_of: utcDate(new Date()).toISOString().slice(0, 10),
    properties: props.map((p) => ({
      id: p.id, name: p.name, city: p.city, area: p.area, lat: p.latitude, lng: p.longitude,
      market_value: p.marketValue ? Number(p.marketValue) : null,
      units: p.units.map((u) => ({ id: u.id, status: u.status, area_sqft: u.areaSqft, asking_rent: Number(u.monthlyRent), contracted_rent: u.leases[0] ? Number(u.leases[0].monthlyRent) : null })),
      maintenance_cost_12m: p.units.reduce((s, u) => s + u.maintenance.reduce((a, m) => a + m.expenses.reduce((b, e) => b + Number(e.amount), 0), 0), 0),
      rent_items: schedules.filter((s) => s.lease.unit.propertyId === p.id).map((s) => ({ amount: Number(s.amount), paid: Number(s.paidAmount), due_date: s.dueDate.toISOString().slice(0, 10) })),
    })),
  };
}

platformRouter.get('/analytics/portfolio', requireRole('OWNER', 'BROKER', 'ADMIN'), async (req, res) => {
  const payload = await portfolioPayload(managedPropertyWhere(user(req)));
  try {
    res.json(await analytics('/analytics/portfolio', payload));
  } catch (e: any) {
    throw new AppError(503, 'ANALYTICS_UNAVAILABLE', 'Analytics service is temporarily unavailable', { reason: e.message });
  }
});

platformRouter.get('/analytics/areas', async (req, res) => {
  const payload = await portfolioPayload(user(req).role === 'ADMIN' ? {} : { ...managedPropertyWhere(user(req)) });
  try {
    res.json(await analytics('/geo/areas', { properties: payload.properties }));
  } catch (e: any) {
    throw new AppError(503, 'ANALYTICS_UNAVAILABLE', 'Analytics service is temporarily unavailable', { reason: e.message });
  }
});

platformRouter.get('/geocode', async (req, res) => {
  const { q } = parse(z.object({ q: z.string().trim().min(3).max(200) }), req.query);
  try {
    res.json(await geocode(q));
  } catch {
    throw new AppError(503, 'GEOCODER_UNAVAILABLE', 'OpenStreetMap geocoder unavailable; enter coordinates manually');
  }
});

// ---------- Administration ----------
platformRouter.get('/admin/users', requireRole('ADMIN'), async (req, res) => {
  const q = parse(pageQuery.extend({ role: z.enum(['OWNER', 'BROKER', 'PROSPECTIVE_TENANT', 'ACTIVE_TENANT', 'FACILITY_MANAGER', 'ADMIN']).optional() }), req.query);
  const where = q.role ? { role: q.role } : {};
  const [items, total] = await Promise.all([
    prisma.user.findMany({ where, select: { id: true, email: true, name: true, role: true, isActive: true, createdAt: true }, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.user.count({ where }),
  ]);
  res.json(paged(items, total, q.page, q.pageSize));
});

platformRouter.post('/admin/users', requireRole('ADMIN'), async (req, res) => {
  const body = parse(z.object({ email: z.string().email().transform((s) => s.toLowerCase()), name: z.string().min(2).max(100), role: z.enum(['FACILITY_MANAGER', 'BROKER', 'ADMIN', 'OWNER']), password: z.string().min(8).max(128) }), req.body);
  if (await prisma.user.findUnique({ where: { email: body.email } })) throw conflict('Email already registered', 'EMAIL_TAKEN');
  const u = await prisma.user.create({ data: { email: body.email, name: body.name, role: body.role, passwordHash: await bcrypt.hash(body.password, 12) }, select: { id: true, email: true, name: true, role: true } });
  await audit(prisma, { actorId: user(req).id, entity: 'User', entityId: u.id, action: `provision:${body.role}`, requestId: req.id as string });
  res.status(201).json(u);
});

platformRouter.patch('/admin/users/:id', requireRole('ADMIN'), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { isActive } = parse(z.object({ isActive: z.boolean() }), req.body);
  if (id === user(req).id) throw conflict('Administrators cannot deactivate themselves');
  const u = await prisma.user.update({ where: { id }, data: { isActive }, select: { id: true, isActive: true } });
  if (!isActive) await prisma.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
  await audit(prisma, { actorId: user(req).id, entity: 'User', entityId: id, action: isActive ? 'activate' : 'deactivate', requestId: req.id as string });
  res.json(u);
});

platformRouter.get('/admin/audit', requireRole('ADMIN'), async (req, res) => {
  const q = parse(pageQuery.extend({ entity: z.string().max(40).optional(), entityId: z.string().max(60).optional() }), req.query);
  const where = { ...(q.entity ? { entity: q.entity } : {}), ...(q.entityId ? { entityId: q.entityId } : {}) };
  const [items, total] = await Promise.all([
    prisma.auditLog.findMany({ where, include: { actor: { select: { name: true, role: true } } }, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.auditLog.count({ where }),
  ]);
  res.json(paged(items, total, q.page, q.pageSize));
});

platformRouter.get('/admin/jobs', requireRole('ADMIN'), async (_req, res) => {
  res.json({ data: await prisma.job.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }) });
});

platformRouter.post('/admin/jobs/:id/retry', requireRole('ADMIN'), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { count } = await prisma.job.updateMany({ where: { id, status: 'FAILED' }, data: { status: 'PENDING', attempts: 0, runAt: new Date(), lastError: null } });
  if (!count) throw conflict('Only FAILED jobs can be retried');
  await audit(prisma, { actorId: user(req).id, entity: 'Job', entityId: id, action: 'retry', requestId: req.id as string });
  res.json({ retried: true });
});
