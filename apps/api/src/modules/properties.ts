import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate } from '../lib/auth';
import { idParam, money, pageQuery, paged, parse, requireRole, user } from '../lib/http';
import { assertManagesProperty, managedPropertyWhere, propertyIdOfUnit } from '../lib/access';
import { audit } from '../lib/audit';
import { badRequest, conflict, notFound } from '../lib/errors';
import { geocode } from '../integrations/geo';

export const propertiesRouter = Router();
propertiesRouter.use(authenticate);

const propertyBody = z.object({
  name: z.string().trim().min(3).max(120),
  type: z.enum(['APARTMENT', 'HOUSE', 'VILLA', 'COMMERCIAL', 'PG']),
  description: z.string().max(5000).default(''),
  addressLine: z.string().trim().min(3).max(200),
  city: z.string().trim().min(2).max(80),
  area: z.string().trim().min(2).max(80),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  amenities: z.array(z.string().trim().min(1).max(40)).max(30).default([]),
  marketValue: z.coerce.number().positive().max(1e11).optional(),
  status: z.enum(['DRAFT', 'ACTIVE', 'INACTIVE']).optional(),
});
const unitBody = z.object({
  label: z.string().trim().min(1).max(40),
  floor: z.number().int().min(-5).max(200).default(0),
  bedrooms: z.number().int().min(0).max(20),
  bathrooms: z.number().int().min(0).max(20),
  areaSqft: z.number().int().positive().max(1_000_000),
  furnished: z.boolean().default(false),
  monthlyRent: money,
  deposit: z.coerce.number().min(0).max(100_000_000),
});

propertiesRouter.get('/', async (req, res) => {
  const u = user(req);
  const q = parse(pageQuery.extend({ q: z.string().max(100).optional() }), req.query);
  const where = { ...managedPropertyWhere(u), ...(q.q ? { name: { contains: q.q, mode: 'insensitive' as const } } : {}) };
  const [items, total] = await Promise.all([
    prisma.property.findMany({ where, include: { units: true, owners: { include: { user: { select: { id: true, name: true } } } }, broker: { select: { id: true, name: true } } }, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.property.count({ where }),
  ]);
  res.json(paged(items, total, q.page, q.pageSize));
});

propertiesRouter.post('/', requireRole('OWNER', 'ADMIN'), async (req, res) => {
  const u = user(req);
  const body = parse(propertyBody, req.body);
  let { latitude, longitude } = body;
  if (latitude === undefined || longitude === undefined) {
    // OSM geocoding fallback; a failure must not block registration, so the user is asked for coordinates instead.
    const g = await geocode(`${body.addressLine}, ${body.area}, ${body.city}`).catch(() => null);
    if (!g) throw badRequest('Could not geocode address; please provide latitude and longitude');
    latitude = g.lat; longitude = g.lng;
  }
  const p = await prisma.$transaction(async (tx) => {
    const created = await tx.property.create({ data: { ...body, latitude: latitude!, longitude: longitude!, owners: { create: { userId: u.id } } } });
    await audit(tx, { actorId: u.id, entity: 'Property', entityId: created.id, action: 'create', after: created, requestId: req.id as string });
    return created;
  });
  res.status(201).json(p);
});

propertiesRouter.get('/:id', async (req, res) => {
  const { id } = parse(idParam, req.params);
  await assertManagesProperty(user(req), id);
  res.json(await prisma.property.findUnique({ where: { id }, include: { units: { orderBy: { label: 'asc' } }, images: true, owners: { include: { user: { select: { id: true, name: true, email: true } } } }, broker: { select: { id: true, name: true } } } }));
});

propertiesRouter.patch('/:id', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const u = user(req);
  await assertManagesProperty(u, id);
  const body = parse(propertyBody.partial(), req.body);
  const before = await prisma.property.findUniqueOrThrow({ where: { id } });
  const after = await prisma.$transaction(async (tx) => {
    // Material address changes reset verification.
    const reverify = body.addressLine && body.addressLine !== before.addressLine;
    const p = await tx.property.update({ where: { id }, data: { ...body, ...(reverify ? { verification: 'PENDING' } : {}) } });
    await audit(tx, { actorId: u.id, entity: 'Property', entityId: id, action: 'update', before, after: p, requestId: req.id as string });
    return p;
  });
  res.json(after);
});

propertiesRouter.post('/:id/verify', requireRole('ADMIN'), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { decision } = parse(z.object({ decision: z.enum(['VERIFIED', 'REJECTED']) }), req.body);
  const p = await prisma.property.update({ where: { id }, data: { verification: decision } });
  await audit(prisma, { actorId: user(req).id, entity: 'Property', entityId: id, action: `verify:${decision}`, requestId: req.id as string });
  res.json(p);
});

propertiesRouter.put('/:id/broker', requireRole('OWNER', 'ADMIN'), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const u = user(req);
  await assertManagesProperty(u, id, { ownerOnly: true });
  const { brokerId } = parse(z.object({ brokerId: z.string().uuid().nullable() }), req.body);
  if (brokerId && !(await prisma.user.findFirst({ where: { id: brokerId, role: 'BROKER', isActive: true } }))) throw badRequest('brokerId must reference an active broker');
  const p = await prisma.property.update({ where: { id }, data: { brokerId } });
  await audit(prisma, { actorId: u.id, entity: 'Property', entityId: id, action: 'assign-broker', after: { brokerId }, requestId: req.id as string });
  res.json(p);
});

propertiesRouter.post('/:id/owners', requireRole('OWNER', 'ADMIN'), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const u = user(req);
  await assertManagesProperty(u, id, { ownerOnly: true });
  const body = parse(z.object({ email: z.string().email(), sharePct: z.number().int().min(1).max(99) }), req.body);
  const co = await prisma.user.findFirst({ where: { email: body.email.toLowerCase(), role: 'OWNER' } });
  if (!co) throw badRequest('Co-owner must be a registered owner');
  await prisma.$transaction(async (tx) => {
    const owners = await tx.propertyOwnership.findMany({ where: { propertyId: id } });
    const primary = owners.find((o) => o.isPrimary)!;
    if (primary.sharePct - body.sharePct < 1) throw badRequest('Primary owner share would drop below 1%');
    await tx.propertyOwnership.update({ where: { propertyId_userId: { propertyId: id, userId: primary.userId } }, data: { sharePct: primary.sharePct - body.sharePct } });
    await tx.propertyOwnership.create({ data: { propertyId: id, userId: co.id, sharePct: body.sharePct, isPrimary: false } });
    await audit(tx, { actorId: u.id, entity: 'Property', entityId: id, action: 'add-owner', after: { userId: co.id, sharePct: body.sharePct }, requestId: req.id as string });
  });
  res.status(201).json(await prisma.propertyOwnership.findMany({ where: { propertyId: id } }));
});

propertiesRouter.post('/:id/images', async (req, res) => {
  const { id } = parse(idParam, req.params);
  await assertManagesProperty(user(req), id);
  const body = parse(z.object({ url: z.string().url().max(500).refine((s) => s.startsWith('https://'), 'must be https'), caption: z.string().max(200).default('') }), req.body);
  res.status(201).json(await prisma.propertyImage.create({ data: { ...body, propertyId: id } }));
});

propertiesRouter.get('/:id/history', async (req, res) => {
  const { id } = parse(idParam, req.params);
  await assertManagesProperty(user(req), id);
  const unitIds = (await prisma.unit.findMany({ where: { propertyId: id }, select: { id: true } })).map((x) => x.id);
  res.json(await prisma.auditLog.findMany({ where: { entityId: { in: [id, ...unitIds] } }, orderBy: { createdAt: 'desc' }, take: 200, include: { actor: { select: { name: true, role: true } } } }));
});

// ---- Units ----
propertiesRouter.post('/:id/units', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const u = user(req);
  await assertManagesProperty(u, id);
  const body = parse(unitBody, req.body);
  const unit = await prisma.$transaction(async (tx) => {
    const created = await tx.unit.create({ data: { ...body, propertyId: id } });
    await audit(tx, { actorId: u.id, entity: 'Unit', entityId: created.id, action: 'create', after: created, requestId: req.id as string });
    return created;
  });
  res.status(201).json(unit);
});

export const unitsRouter = Router();
unitsRouter.use(authenticate);

unitsRouter.patch('/:id', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const u = user(req);
  await assertManagesProperty(u, await propertyIdOfUnit(id));
  const body = parse(unitBody.partial().extend({ status: z.enum(['AVAILABLE', 'MAINTENANCE']).optional() }), req.body);
  const before = await prisma.unit.findUniqueOrThrow({ where: { id } });
  // OCCUPIED/RESERVED are owned by the lease lifecycle and cannot be overridden manually.
  if (body.status && (before.status === 'OCCUPIED' || before.status === 'RESERVED')) throw conflict(`Unit is ${before.status}; status is controlled by the lease lifecycle`, 'UNIT_LOCKED');
  const after = await prisma.unit.update({ where: { id }, data: { ...body, version: { increment: 1 } } });
  await audit(prisma, { actorId: u.id, entity: 'Unit', entityId: id, action: 'update', before, after, requestId: req.id as string });
  res.json(after);
});

unitsRouter.get('/:id', async (req, res) => {
  const { id } = parse(idParam, req.params);
  await assertManagesProperty(user(req), await propertyIdOfUnit(id));
  const unit = await prisma.unit.findUnique({ where: { id }, include: { listings: true, leases: { include: { tenant: { select: { name: true } } } } } });
  if (!unit) throw notFound('Unit');
  res.json(unit);
});
