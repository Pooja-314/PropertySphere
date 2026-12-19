import http from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { activeLease, api, authOf, mkListing, mkUser, resetDb, type TUser } from './helpers';
import { prisma, db } from '../src/lib/prisma';
import { enqueueDaily, runOnce, handlers } from '../src/jobs/worker';

describe('maintenance workflow', () => {
  let owner: TUser, tenant: TUser, fm: TUser, fm2: TUser, unitId: string;
  beforeEach(async () => {
    await resetDb();
    [owner, tenant, fm, fm2] = await Promise.all([mkUser('OWNER'), mkUser('PROSPECTIVE_TENANT'), mkUser('FACILITY_MANAGER'), mkUser('FACILITY_MANAGER')]);
    unitId = (await mkListing(owner)).unit.id;
    await activeLease(owner, tenant, unitId);
    tenant = { ...tenant, role: 'ACTIVE_TENANT', auth: authOf({ ...tenant, role: 'ACTIVE_TENANT' }) } as TUser;
  });

  it('tenant raises, owner assigns, FM works and resolves, requester closes', async () => {
    const m = await api().post('/api/v1/maintenance').set(tenant.auth).send({ unitId, title: 'Geyser not heating', description: 'No hot water since morning', priority: 'HIGH' }).expect(201);
    await api().post(`/api/v1/maintenance/${m.body.id}/status`).set(fm.auth).send({ status: 'IN_PROGRESS' }).expect(403); // not assigned yet
    await api().post(`/api/v1/maintenance/${m.body.id}/assign`).set(owner.auth).send({ managerId: fm.id }).expect(200);
    expect((await api().get('/api/v1/maintenance').set(fm2.auth)).body.data).toHaveLength(0);
    await api().post(`/api/v1/maintenance/${m.body.id}/status`).set(fm2.auth).send({ status: 'IN_PROGRESS' }).expect(403);
    await api().post(`/api/v1/maintenance/${m.body.id}/status`).set(fm.auth).send({ status: 'IN_PROGRESS' }).expect(200);
    await api().post(`/api/v1/maintenance/${m.body.id}/expenses`).set(fm.auth).send({ amount: 1800, description: 'Thermostat replaced' }).expect(201);
    await api().post(`/api/v1/maintenance/${m.body.id}/status`).set(fm.auth).send({ status: 'RESOLVED' }).expect(400); // note required
    await api().post(`/api/v1/maintenance/${m.body.id}/status`).set(fm.auth).send({ status: 'RESOLVED', note: 'Replaced thermostat' }).expect(200);
    await api().post(`/api/v1/maintenance/${m.body.id}/status`).set(tenant.auth).send({ status: 'CLOSED' }).expect(200);
    expect((await api().post(`/api/v1/maintenance/${m.body.id}/status`).set(tenant.auth).send({ status: 'CANCELLED' })).body.error.code).toBe('INVALID_TRANSITION');
    const d = await api().get(`/api/v1/maintenance/${m.body.id}`).set(owner.auth).expect(200);
    expect(d.body.history.map((h: any) => h.action)).toEqual(expect.arrayContaining(['create', 'status:ASSIGNED->IN_PROGRESS', 'status:RESOLVED->CLOSED']));
  });
  it('only allows assigning active facility managers', async () => {
    const m = await api().post('/api/v1/maintenance').set(tenant.auth).send({ unitId, title: 'Door lock', description: 'Main door lock jammed' }).expect(201);
    await api().post(`/api/v1/maintenance/${m.body.id}/assign`).set(owner.auth).send({ managerId: tenant.id }).expect(400);
  });
});

describe('search, geospatial and dependency failure', () => {
  let owner: TUser;
  let fake: http.Server;
  let mode: 'ok' | 'down' = 'ok';
  beforeAll(async () => {
    await resetDb();
    owner = await mkUser('OWNER');
    await mkListing(owner, { lat: 30.7398, lng: 76.7827, rent: 25000, amenities: ['parking', 'lift'] }); // Sector 17
    await mkListing(owner, { lat: 30.7046, lng: 76.7179, rent: 18000, amenities: ['parking'], bedrooms: 1 }); // Mohali ~7.6km
    await mkListing(owner, { lat: 28.6139, lng: 77.209, rent: 40000, city: 'Delhi', bedrooms: 3 });
    // Stand-in for the FastAPI service so the Express contract is exercised without Python.
    fake = http.createServer((req, res) => {
      let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
        if (mode === 'down') { res.statusCode = 503; return res.end(); }
        const { origin, radius_km, points } = JSON.parse(b);
        const hv = (a: any, p: any) => { const r = (x: number) => (x * Math.PI) / 180; const h = Math.sin(r(p.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(p.lat)) * Math.sin(r(p.lng - a.lng) / 2) ** 2; return 2 * 6371.0088 * Math.asin(Math.sqrt(h)); };
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ results: points.map((p: any) => ({ id: p.id, distance_km: hv(origin, p) })).filter((x: any) => x.distance_km <= radius_km) }));
      });
    }).listen(8799);
  });
  afterAll(() => new Promise((r) => fake.close(r)));

  it('filters by city, price, bedrooms and amenities with pagination meta', async () => {
    const r = await api().get('/api/v1/listings/search').query({ city: 'chandigarh', maxPrice: 30000, amenities: 'parking,lift' }).expect(200);
    expect(r.body.data).toHaveLength(1);
    expect(r.body.meta).toMatchObject({ page: 1, total: 1 });
    expect((await api().get('/api/v1/listings/search').query({ bedrooms: 3 })).body.data).toHaveLength(1);
    const sorted = await api().get('/api/v1/listings/search').query({ sort: 'price_asc' });
    expect(sorted.body.data.map((l: any) => Number(l.price))).toEqual([18000, 25000, 40000]);
  });
  it('radius search via analytics service, sorted by distance', async () => {
    mode = 'ok';
    const r = await api().get('/api/v1/listings/search').query({ lat: 30.7398, lng: 76.7827, radiusKm: 10, sort: 'distance' }).expect(200);
    expect(r.body.geo.engine).toBe('fastapi');
    expect(r.body.data).toHaveLength(2);
    expect(r.body.data[0].distanceKm).toBeLessThan(r.body.data[1].distanceKm);
  });
  it('falls back to local Haversine when the analytics service is down', async () => {
    mode = 'down';
    const r = await api().get('/api/v1/listings/search').query({ lat: 30.7398, lng: 76.7827, radiusKm: 10 }).expect(200);
    expect(r.body.geo.engine).toBe('local-fallback');
    expect(r.body.data).toHaveLength(2);
  });
  it('validates search input', async () => {
    await api().get('/api/v1/listings/search').query({ lat: 95, lng: 10 }).expect(422);
    await api().get('/api/v1/listings/search').query({ lat: 30 }).expect(422);
    await api().get('/api/v1/listings/search').query({ minPrice: 5, maxPrice: 1 }).expect(422);
    await api().get('/api/v1/listings/search').query({ pageSize: 1000 }).expect(422);
  });
});

describe('failure paths and background jobs', () => {
  beforeEach(resetDb);

  it('maps database failures to a safe 500 without leaking internals', async () => {
    const owner = await mkUser('OWNER');
    const spy = vi.spyOn(prisma.property, 'findMany').mockRejectedValueOnce(new Error('connect ECONNREFUSED 10.0.0.5:5432 password=secret'));
    const r = await api().get('/api/v1/properties').set(owner.auth).expect(500);
    expect(r.body.error).toMatchObject({ code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' });
    expect(JSON.stringify(r.body)).not.toMatch(/ECONNREFUSED|secret|5432/);
    spy.mockRestore();
  });
  it('readiness reports 503 when the database is unreachable', async () => {
    vi.spyOn(db, 'ping').mockRejectedValueOnce(new Error('db down'));
    const r = await api().get('/ready').expect(503);
    expect(r.body.checks.database).toBe('down');
    await api().get('/ready').expect(200);
    await api().get('/health').expect(200);
    expect((await api().get('/metrics')).text).toContain('http_requests_total');
  });
  it('enqueues daily jobs idempotently and marks overdue rent', async () => {
    const owner = await mkUser('OWNER'), tenant = await mkUser('PROSPECTIVE_TENANT');
    const { unit } = await mkListing(owner);
    const { leaseId } = await activeLease(owner, tenant, unit.id);
    const s = await prisma.rentSchedule.findFirstOrThrow({ where: { leaseId }, orderBy: { periodStart: 'asc' } });
    await prisma.rentSchedule.update({ where: { id: s.id }, data: { dueDate: new Date(Date.now() - 5 * 864e5) } });
    await enqueueDaily('2026-12-19'); await enqueueDaily('2026-12-19');
    expect(await prisma.job.count()).toBe(4);
    while (await runOnce());
    expect((await prisma.rentSchedule.findUniqueOrThrow({ where: { id: s.id } })).status).toBe('OVERDUE');
    expect(await prisma.job.count({ where: { status: 'DONE' } })).toBe(4);
  });
  it('retries failing jobs with backoff and parks them as FAILED for admin recovery', async () => {
    handlers['test.boom'] = async () => { throw new Error('boom'); };
    const job = await prisma.job.create({ data: { type: 'test.boom', maxAttempts: 2 } });
    await runOnce();
    await prisma.job.update({ where: { id: job.id }, data: { runAt: new Date(0) } });
    await runOnce();
    const failed = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });
    expect(failed).toMatchObject({ status: 'FAILED', attempts: 2, lastError: 'boom' });
    const admin = await mkUser('ADMIN');
    await api().post(`/api/v1/admin/jobs/${job.id}/retry`).set(admin.auth).expect(200);
    expect((await prisma.job.findUniqueOrThrow({ where: { id: job.id } })).status).toBe('PENDING');
  });
  it('expires listings past their expiry date', async () => {
    const owner = await mkUser('OWNER');
    const { listing } = await mkListing(owner);
    await prisma.listing.update({ where: { id: listing.id }, data: { expiresAt: new Date(Date.now() - 1000), publishedAt: new Date(Date.now() - 2000) } });
    await handlers['listing.expire']({});
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: listing.id } })).status).toBe('EXPIRED');
    expect((await api().get(`/api/v1/listings/public/${listing.id}`)).status).toBe(404);
  });
});
