import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { authenticate } from '../lib/auth';
import { idParam, money, pageQuery, paged, parse, requireRole, user } from '../lib/http';
import { assertManagesProperty, managedPropertyWhere, propertyIdOfUnit } from '../lib/access';
import { audit } from '../lib/audit';
import { assertTransition } from '../lib/state';
import { badRequest, conflict, notFound } from '../lib/errors';
import { analytics } from '../integrations/analytics';
import { haversineKm } from '../integrations/geo';
import { bustSearch, cached } from '../lib/cache';
import { logger } from '../lib/logger';

export const listingsRouter = Router();

const listingInclude = { unit: { include: { property: { select: { id: true, name: true, type: true, city: true, area: true, addressLine: true, latitude: true, longitude: true, amenities: true, verification: true, images: true } } } }, broker: { select: { id: true, name: true } } } as const;

// ---------- Public search ----------
const searchQuery = pageQuery.extend({
  q: z.string().trim().max(100).optional(),
  city: z.string().trim().max(80).optional(),
  area: z.string().trim().max(80).optional(),
  type: z.enum(['APARTMENT', 'HOUSE', 'VILLA', 'COMMERCIAL', 'PG']).optional(),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  bedrooms: z.coerce.number().int().min(0).max(20).optional(),
  bathrooms: z.coerce.number().int().min(0).max(20).optional(),
  amenities: z.string().max(300).optional().transform((s) => (s ? s.split(',').map((a) => a.trim()).filter(Boolean) : [])),
  availableOnly: z.enum(['true', 'false']).default('true'),
  featured: z.enum(['true', 'false']).optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  radiusKm: z.coerce.number().positive().max(100).optional(),
  sort: z.enum(['newest', 'price_asc', 'price_desc', 'distance']).default('newest'),
}).refine((q) => q.minPrice === undefined || q.maxPrice === undefined || q.minPrice <= q.maxPrice, 'minPrice must be <= maxPrice')
  .refine((q) => (q.lat === undefined) === (q.lng === undefined), 'lat and lng must be provided together')
  .refine((q) => q.sort !== 'distance' || q.lat !== undefined, 'distance sort requires lat/lng');

export async function searchListings(q: z.infer<typeof searchQuery>) {
  const property: Prisma.PropertyWhereInput = { status: 'ACTIVE' };
  if (q.city) property.city = { equals: q.city, mode: 'insensitive' };
  if (q.area) property.area = { contains: q.area, mode: 'insensitive' };
  if (q.type) property.type = q.type;
  if (q.amenities.length) property.amenities = { hasEvery: q.amenities };
  const geo = q.lat !== undefined && q.lng !== undefined;
  const radius = q.radiusKm ?? 10;
  if (geo) {
    // Bounding-box prefilter uses the (latitude, longitude) index; exact Haversine filtering happens in the analytics service.
    const dLat = radius / 111.195, dLng = radius / (111.195 * Math.cos((q.lat! * Math.PI) / 180) || 1e-6);
    property.latitude = { gte: q.lat! - dLat, lte: q.lat! + dLat };
    property.longitude = { gte: q.lng! - dLng, lte: q.lng! + dLng };
  }
  const where: Prisma.ListingWhereInput = {
    status: 'PUBLISHED',
    OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
    ...(q.q ? { title: { contains: q.q, mode: 'insensitive' } } : {}),
    ...(q.minPrice !== undefined || q.maxPrice !== undefined ? { price: { gte: q.minPrice, lte: q.maxPrice } } : {}),
    ...(q.featured ? { featured: q.featured === 'true' } : {}),
    unit: {
      property,
      ...(q.bedrooms !== undefined ? { bedrooms: { gte: q.bedrooms } } : {}),
      ...(q.bathrooms !== undefined ? { bathrooms: { gte: q.bathrooms } } : {}),
      ...(q.availableOnly === 'true' ? { status: 'AVAILABLE' } : {}),
    },
  };
  const orderBy: Prisma.ListingOrderByWithRelationInput[] = q.sort === 'price_asc' ? [{ price: 'asc' }] : q.sort === 'price_desc' ? [{ price: 'desc' }] : [{ featured: 'desc' }, { publishedAt: 'desc' }];

  if (!geo) {
    const [items, total] = await Promise.all([
      prisma.listing.findMany({ where, include: listingInclude, orderBy, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      prisma.listing.count({ where }),
    ]);
    return { ...paged(items, total, q.page, q.pageSize), geo: null };
  }
  // shortcut: geo candidates capped at 500 per bounding box; move to PostGIS when inventory grows past that.
  const candidates = await prisma.listing.findMany({ where, include: listingInclude, orderBy, take: 500 });
  const points = candidates.map((l) => ({ id: l.id, lat: l.unit.property.latitude, lng: l.unit.property.longitude }));
  let distances: Record<string, number>;
  let engine = 'fastapi';
  try {
    const r = await analytics<{ results: Array<{ id: string; distance_km: number }> }>('/geo/radius', { origin: { lat: q.lat, lng: q.lng }, radius_km: radius, points });
    distances = Object.fromEntries(r.results.map((x) => [x.id, x.distance_km]));
  } catch (e: any) {
    // Dependency failure handling: identical Haversine maths in-process so search stays available.
    logger.warn({ err: e.message }, 'analytics unavailable, using local haversine');
    engine = 'local-fallback';
    distances = Object.fromEntries(points.map((p) => [p.id, haversineKm(q.lat!, q.lng!, p.lat, p.lng)]).filter(([, d]) => (d as number) <= radius));
  }
  let rows = candidates.filter((l) => distances[l.id] !== undefined).map((l) => ({ ...l, distanceKm: Math.round(distances[l.id] * 100) / 100 }));
  if (q.sort === 'distance') rows = rows.sort((a, b) => a.distanceKm - b.distanceKm);
  const start = (q.page - 1) * q.pageSize;
  return { ...paged(rows.slice(start, start + q.pageSize), rows.length, q.page, q.pageSize), geo: { engine, radiusKm: radius } };
}

listingsRouter.get('/search', async (req, res) => {
  const q = parse(searchQuery, req.query);
  res.json(await cached(`search:${JSON.stringify(q)}`, 30, () => searchListings(q)));
});

listingsRouter.get('/public/:id', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const l = await prisma.listing.findFirst({ where: { id, status: 'PUBLISHED' }, include: listingInclude });
  if (!l) throw notFound('Listing');
  res.json(l);
});

// ---------- Management ----------
listingsRouter.use(authenticate);

const listingBody = z.object({
  unitId: z.string().uuid(),
  title: z.string().trim().min(5).max(150),
  description: z.string().max(5000).default(''),
  price: money,
  expiresAt: z.coerce.date().optional(),
});

listingsRouter.get('/', requireRole('OWNER', 'BROKER', 'ADMIN'), async (req, res) => {
  const q = parse(pageQuery.extend({ status: z.enum(['DRAFT', 'PUBLISHED', 'EXPIRED', 'ARCHIVED']).optional() }), req.query);
  const where: Prisma.ListingWhereInput = { unit: { property: managedPropertyWhere(user(req)) }, ...(q.status ? { status: q.status } : {}) };
  const [items, total] = await Promise.all([
    prisma.listing.findMany({ where, include: { ...listingInclude, _count: { select: { inquiries: true, visits: true } } }, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.listing.count({ where }),
  ]);
  res.json(paged(items, total, q.page, q.pageSize));
});

listingsRouter.post('/', requireRole('OWNER', 'BROKER', 'ADMIN'), async (req, res) => {
  const u = user(req);
  const body = parse(listingBody, req.body);
  await assertManagesProperty(u, await propertyIdOfUnit(body.unitId));
  if (body.expiresAt && body.expiresAt <= new Date()) throw badRequest('expiresAt must be in the future');
  const l = await prisma.listing.create({ data: { ...body, brokerId: u.role === 'BROKER' ? u.id : null } });
  await audit(prisma, { actorId: u.id, entity: 'Listing', entityId: l.id, action: 'create', after: l, requestId: req.id as string });
  res.status(201).json(l);
});

async function loadManaged(req: any) {
  const { id } = parse(idParam, req.params);
  const l = await prisma.listing.findUnique({ where: { id }, include: { unit: true } });
  if (!l) throw notFound('Listing');
  await assertManagesProperty(user(req), l.unit.propertyId);
  return l;
}

listingsRouter.patch('/:id', async (req, res) => {
  const l = await loadManaged(req);
  const body = parse(listingBody.omit({ unitId: true }).partial(), req.body);
  const after = await prisma.listing.update({ where: { id: l.id }, data: body });
  await audit(prisma, { actorId: user(req).id, entity: 'Listing', entityId: l.id, action: 'update', before: l, after, requestId: req.id as string });
  bustSearch();
  res.json(after);
});

listingsRouter.post('/:id/status', async (req, res) => {
  const l = await loadManaged(req);
  const { status, expiresAt } = parse(z.object({ status: z.enum(['PUBLISHED', 'EXPIRED', 'ARCHIVED']), expiresAt: z.coerce.date().optional() }), req.body);
  assertTransition('listing', l.status, status);
  if (status === 'PUBLISHED') {
    if (l.unit.status !== 'AVAILABLE') throw conflict(`Cannot publish: unit is ${l.unit.status}`, 'UNIT_UNAVAILABLE');
    const prop = await prisma.property.findUniqueOrThrow({ where: { id: l.unit.propertyId } });
    if (prop.status !== 'ACTIVE') throw conflict('Cannot publish: property is not active', 'PROPERTY_INACTIVE');
  }
  const now = new Date();
  const after = await prisma.listing.update({
    where: { id: l.id },
    data: { status, ...(status === 'PUBLISHED' ? { publishedAt: now, expiresAt: expiresAt ?? l.expiresAt ?? new Date(now.getTime() + 30 * 864e5) } : {}) },
  });
  await audit(prisma, { actorId: user(req).id, entity: 'Listing', entityId: l.id, action: `status:${l.status}->${status}`, requestId: req.id as string });
  bustSearch();
  res.json(after);
});

listingsRouter.post('/:id/feature', requireRole('ADMIN'), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { featured } = parse(z.object({ featured: z.boolean() }), req.body);
  res.json(await prisma.listing.update({ where: { id }, data: { featured } }));
  bustSearch();
});

listingsRouter.get('/:id/history', async (req, res) => {
  const l = await loadManaged(req);
  res.json(await prisma.auditLog.findMany({ where: { entity: 'Listing', entityId: l.id }, orderBy: { createdAt: 'desc' } }));
});
