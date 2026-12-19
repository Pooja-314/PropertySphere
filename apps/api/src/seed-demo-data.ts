/*
 * Idempotent synthetic demo data. Every row has a deterministic id and is written with
 * upsert(update: {}), so re-runs create only what is missing and never modify or delete anything.
 * Existing demo users are looked up by email and never changed. All people/addresses are fictional.
 */
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { PrismaClient, Role } from '@prisma/client';
import { addMonths, buildSchedule, rentStatus, round2, utcDate } from './lib/rent';
import { ensureDemoUsers } from './seed-demo-users';

/** Deterministic RFC-4122 (v5-style) UUID, accepted by the API's zod uuid validators. */
export const did = (key: string) => {
  const h = crypto.createHash('sha256').update(`propertysphere-demo:${key}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

const DAY = 864e5;
const PROPERTIES = [
  { k: 'blr', name: 'Prestige Lakeside Habitat', type: 'APARTMENT', city: 'Bengaluru', area: 'Whitefield', addressLine: 'Varthur Main Road', lat: 12.9698, lng: 77.75, value: 65000000, owner: 'owner', broker: true, rent: 32000 },
  { k: 'pune', name: 'Kalyani Nagar Heights', type: 'APARTMENT', city: 'Pune', area: 'Kalyani Nagar', addressLine: 'Lane 6, Kalyani Nagar', lat: 18.5463, lng: 73.9033, value: 42000000, owner: 'owner', broker: true, rent: 26000 },
  { k: 'mum', name: 'Powai Vista Residency', type: 'APARTMENT', city: 'Mumbai', area: 'Powai', addressLine: 'Hiranandani Gardens', lat: 19.1176, lng: 72.906, value: 95000000, owner: 'owner2', broker: true, rent: 55000 },
  { k: 'hyd', name: 'Gachibowli Greens', type: 'VILLA', city: 'Hyderabad', area: 'Gachibowli', addressLine: 'Financial District Road', lat: 17.4401, lng: 78.3489, value: 48000000, owner: 'owner2', broker: false, rent: 38000 },
  { k: 'chd', name: 'Sector 22 Courtyard', type: 'HOUSE', city: 'Chandigarh', area: 'Sector 22', addressLine: 'House 1120, Sector 22-B', lat: 30.7333, lng: 76.7794, value: 30000000, owner: 'owner', broker: false, rent: 22000 },
  { k: 'jpr', name: 'Malviya Nagar Co-Living', type: 'PG', city: 'Jaipur', area: 'Malviya Nagar', addressLine: 'Jawahar Lal Nehru Marg', lat: 26.8549, lng: 75.8243, value: 16000000, owner: 'owner2', broker: true, rent: 11000 },
] as const;

// Synthetic tenants; random unusable password hashes (they exist for data, not for login).
const TENANTS = [
  { k: 'ananya', name: 'Ananya Reddy' }, { k: 'karthik', name: 'Karthik Nair' }, { k: 'meera', name: 'Meera Joshi' },
  { k: 'rahul', name: 'Rahul Deshmukh' }, { k: 'sneha', name: 'Sneha Banerjee' }, { k: 'vivek', name: 'Vivek Malhotra' },
  { k: 'ishita', name: 'Ishita Agarwal' }, { k: 'farhan', name: 'Farhan Qureshi' },
];

export async function seedDemoData(prisma: PrismaClient, now = new Date()) {
  const counts: Record<string, number> = {};
  // Creates only if absent (where: id or a unique key); existing rows are never updated.
  const up = async (model: string, where: Record<string, unknown>, data: Record<string, unknown>) => {
    const m = (prisma as any)[model];
    if (await m.findUnique({ where })) return;
    await m.create({ data: { ...Object.fromEntries(Object.entries(where).filter(([, v]) => typeof v !== 'object')), ...data } });
    counts[model] = (counts[model] ?? 0) + 1;
  };
  const today = utcDate(now);
  const at = (days: number, hour = 0, min = 0) => new Date(today.getTime() + days * DAY + (hour * 60 + min) * 60000);

  await ensureDemoUsers(prisma); // creates missing demo logins only; never touches existing ones
  const u = Object.fromEntries((await prisma.user.findMany({ where: { email: { endsWith: '@propertysphere.demo' } } })).map((x) => [x.email.split('@')[0], x]));
  const unusable = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10);
  const t: Record<string, { id: string }> = {};
  for (const [i, x] of TENANTS.entries()) {
    const email = `${x.k}@tenants.propertysphere.demo`;
    await up('user', { email }, { id: did(`user:${x.k}`), name: x.name, role: (i < 4 ? 'ACTIVE_TENANT' : 'PROSPECTIVE_TENANT') as Role, passwordHash: unusable });
    t[x.k] = (await prisma.user.findUniqueOrThrow({ where: { email }, select: { id: true } }));
  }

  // ---- Lease plan (drives unit status so units are created in a lifecycle-consistent state) ----
  type L = { k: string; p: string; n: number; tenant: string; status: string; start: number; months: number; overdue?: number; endedAt?: number };
  const LEASES: L[] = [
    { k: 'neha', p: 'chd', n: 1, tenant: 'tenant', status: 'ACTIVE', start: -4, months: 12, overdue: 1 },
    { k: 'ananya', p: 'blr', n: 1, tenant: 'ananya', status: 'ACTIVE', start: -7, months: 11 },
    { k: 'karthik', p: 'blr', n: 2, tenant: 'karthik', status: 'ACTIVE', start: -3, months: 12, overdue: 2 },
    { k: 'meera', p: 'pune', n: 1, tenant: 'meera', status: 'ACTIVE', start: -9, months: 12 },
    { k: 'rahul', p: 'mum', n: 1, tenant: 'rahul', status: 'ACTIVE', start: -2, months: 12, overdue: 1 },
    { k: 'arjun-offer', p: 'pune', n: 2, tenant: 'prospect', status: 'PENDING_SIGNATURE', start: 0.5, months: 12 },
    { k: 'vivek-draft', p: 'hyd', n: 1, tenant: 'vivek', status: 'DRAFT', start: 1, months: 11 },
    { k: 'sneha-old', p: 'blr', n: 3, tenant: 'sneha', status: 'EXPIRED', start: -15, months: 12 },
    { k: 'ishita-term', p: 'mum', n: 2, tenant: 'ishita', status: 'TERMINATED', start: -8, months: 12, endedAt: -60 },
  ];
  const unitStatus = new Map<string, string>([[`hyd:3`, 'MAINTENANCE']]);
  for (const l of LEASES) if (['ACTIVE', 'PENDING_SIGNATURE', 'DRAFT'].includes(l.status)) unitStatus.set(`${l.p}:${l.n}`, l.status === 'ACTIVE' ? 'OCCUPIED' : 'RESERVED');

  // ---- Properties, ownership, units ----
  const unitId = (p: string, n: number) => did(`unit:${p}:${n}`);
  for (const p of PROPERTIES) {
    const pid = did(`property:${p.k}`);
    await up('property', { id: pid }, { name: p.name, type: p.type, city: p.city, area: p.area, addressLine: p.addressLine, latitude: p.lat, longitude: p.lng, marketValue: p.value, amenities: ['parking', 'security', 'power-backup', ...(p.type === 'PG' ? ['wifi', 'meals'] : ['lift'])], verification: p.k === 'jpr' ? 'PENDING' : 'VERIFIED', brokerId: p.broker ? u.broker.id : null, description: `Synthetic demo property in ${p.area}, ${p.city}.` });
    await up('propertyOwnership', { propertyId_userId: { propertyId: pid, userId: u[p.owner].id } }, { propertyId: pid, userId: u[p.owner].id });
    for (let n = 1; n <= 3; n++) {
      const beds = p.type === 'PG' ? 1 : n + 1;
      const rent = p.rent + (n - 1) * Math.round(p.rent * 0.15);
      await up('unit', { id: unitId(p.k, n) }, { propertyId: pid, label: `${p.k.toUpperCase()}-${100 + n}`, floor: n, bedrooms: beds, bathrooms: Math.max(1, beds - 1), areaSqft: 450 + beds * 380, furnished: n % 2 === 1, monthlyRent: rent, deposit: rent * 3, status: unitStatus.get(`${p.k}:${n}`) ?? 'AVAILABLE' });
    }
  }

  const tenantId = (k: string) => (u[k] ?? t[k]).id;
  // ---- Leases, applications, rent ledger, deposits ----
  for (const l of LEASES) {
    const unit = await prisma.unit.findUniqueOrThrow({ where: { id: unitId(l.p, l.n) } });
    const lid = did(`lease:${l.k}`), aid = did(`application:${l.k}`);
    const start = l.start % 1 ? at(15) : addMonths(today, l.start);
    const end = new Date(addMonths(start, l.months).getTime() - DAY);
    const rent = Number(unit.monthlyRent);
    await up('application', { id: aid }, { unitId: unit.id, applicantId: tenantId(l.tenant), status: 'APPROVED', monthlyIncome: rent * 4, occupants: 2, moveInDate: start, reviewerId: u.owner.id, decidedAt: new Date(start.getTime() - 20 * DAY), message: 'Relocating for work; references available.' });
    const signed = ['ACTIVE', 'EXPIRED', 'TERMINATED'].includes(l.status);
    await up('lease', { id: lid }, {
      unitId: unit.id, tenantId: tenantId(l.tenant), applicationId: aid, startDate: start, endDate: end, monthlyRent: rent, depositAmount: Number(unit.deposit), status: l.status,
      ownerApprovedAt: l.status === 'DRAFT' ? null : new Date(start.getTime() - 15 * DAY), esignEnvelopeId: l.status === 'DRAFT' ? null : `env_demo_${l.k}`,
      signedAt: signed ? new Date(start.getTime() - 10 * DAY) : null, activatedAt: signed ? start : null,
      terminatedAt: l.endedAt ? at(l.endedAt) : null, terminationNote: l.endedAt ? 'Tenant relocated to another city (mutual agreement).' : null,
    });
    if (!signed) continue;
    // Rent ledger: past periods paid via sandbox references, except the last `overdue` periods.
    const periods = buildSchedule(start, end, rent, 5);
    const due = periods.filter((p) => p.dueDate < today);
    for (const [i, p] of periods.entries()) {
      const cancelled = l.endedAt !== undefined && p.periodStart > at(l.endedAt);
      const unpaid = i >= due.length - (l.overdue ?? 0) && p.dueDate < today;
      const paid = cancelled || p.dueDate >= today ? 0 : unpaid ? (i === due.length - 1 && l.overdue === 2 ? round2(p.amount / 2) : 0) : p.amount;
      const sid = did(`schedule:${l.k}:${i}`);
      await up('rentSchedule', { id: sid }, { leaseId: lid, periodStart: p.periodStart, dueDate: p.dueDate, amount: p.amount, paidAmount: paid, status: cancelled ? 'CANCELLED' : rentStatus(p.amount, paid, p.dueDate, today) });
      if (paid > 0) await up('payment', { id: did(`payment:${l.k}:${i}`) }, { leaseId: lid, scheduleId: sid, payerId: tenantId(l.tenant), amount: paid, status: 'SUCCEEDED', provider: 'sandbox', providerRef: `sbx_demo_${l.k}_${i}`, idempotencyKey: `demo-${l.k}-${i}`, requestHash: 'demo-seed', createdAt: new Date(p.dueDate.getTime() - 2 * DAY) });
    }
    const depId = did(`deposit:${l.k}`);
    const refunded = l.status === 'EXPIRED' ? Number(unit.deposit) - 8000 : l.status === 'TERMINATED' ? Number(unit.deposit) / 2 : 0;
    await up('deposit', { id: depId }, { leaseId: lid, amount: Number(unit.deposit), refundedAmount: refunded, status: l.status === 'EXPIRED' ? 'REFUNDED' : l.status === 'TERMINATED' ? 'PARTIALLY_REFUNDED' : 'HELD', settledAt: l.status === 'EXPIRED' ? end : null });
    if (l.status === 'EXPIRED') await up('depositDeduction', { id: did(`deduction:${l.k}`) }, { depositId: depId, amount: 8000, reason: 'Repainting and broken window latch' });
    await up('auditLog', { id: did(`audit:activate:${l.k}`) }, { actorId: u.owner.id, entity: 'Lease', entityId: lid, action: 'activate', after: { periods: periods.length, source: 'demo-seed' }, createdAt: start });
  }
  await up('occupant', { id: did('occupant:neha') }, { leaseId: did('lease:neha'), name: 'Ishaan Kapoor', relation: 'Spouse' });

  // ---- Listings: published (some featured), drafts, archived for let units ----
  for (const p of PROPERTIES) for (let n = 1; n <= 3; n++) {
    const id = unitId(p.k, n);
    const unit = await prisma.unit.findUniqueOrThrow({ where: { id } });
    const status = unit.status !== 'AVAILABLE' ? 'ARCHIVED' : (p.k === 'chd' && n === 3) || (p.k === 'jpr' && n === 3) ? 'DRAFT' : 'PUBLISHED';
    await up('listing', { id: did(`listing:${p.k}:${n}`) }, { unitId: id, brokerId: p.broker ? u.broker.id : null, title: `${unit.bedrooms} ${p.type === 'PG' ? 'bed co-living room' : 'BHK'} in ${p.area}, ${p.city}`, description: 'Synthetic demo listing close to schools, metro and markets.', price: unit.monthlyRent, status, featured: status === 'PUBLISHED' && n === 3, publishedAt: status === 'DRAFT' ? null : at(-20), expiresAt: status === 'DRAFT' ? null : at(40) });
  }

  // ---- CRM: applications, visits, inquiries ----
  const openApps: Array<[string, string, string, string]> = [['arjun-chd', 'chd', 'prospect', 'SUBMITTED'], ['farhan-hyd', 'hyd', 'farhan', 'UNDER_REVIEW'], ['vivek-jpr', 'jpr', 'vivek', 'REJECTED']];
  for (const [k, p, who, status] of openApps) await up('application', { id: did(`application:${k}`) }, { unitId: unitId(p, 2), applicantId: tenantId(who), status, monthlyIncome: 110000, occupants: 1, moveInDate: at(30), message: 'Looking for a 12-month lease.', ...(status === 'REJECTED' ? { reviewerId: u.owner2.id, decidedAt: at(-3), decisionNote: 'Unit allocated to an earlier applicant.' } : {}) });
  const visits: Array<[string, string, string, number, number, string]> = [['v1', 'chd:2', 'prospect', 2, 11, 'CONFIRMED'], ['v2', 'jpr:1', 'prospect', 3, 14, 'REQUESTED'], ['v3', 'hyd:2', 'farhan', -5, 12, 'COMPLETED'], ['v4', 'pune:3', 'ishita', 4, 10, 'REQUESTED']];
  for (const [k, l, who, d, h, status] of visits) await up('siteVisit', { id: did(`visit:${k}`) }, { listingId: did(`listing:${l}`), tenantId: tenantId(who), brokerId: u.broker.id, scheduledAt: at(d, h, 30), status });
  const inquiries: Array<[string, string, string, string, string | null]> = [
    ['i1', 'chd:2', 'prospect', 'Is covered parking included for two-wheelers?', null],
    ['i2', 'blr:3', 'farhan', 'Is the society pet friendly?', 'Yes, small pets are allowed with a one-time cleaning fee.'],
    ['i3', 'mum:3', 'vivek', 'Can the move-in date be the 1st of next month?', null],
    ['i4', 'jpr:1', 'ishita', 'Are meals vegetarian?', 'Both vegetarian and non-vegetarian options are served.'],
  ];
  for (const [k, l, who, message, response] of inquiries) await up('inquiry', { id: did(`inquiry:${k}`) }, { listingId: did(`listing:${l}`), tenantId: tenantId(who), assigneeId: u.broker.id, message, response, status: response ? 'RESPONDED' : 'OPEN' });

  // ---- Maintenance with assignments and expenses ----
  const MAINT: Array<[string, string, string, string, string, string, number?]> = [
    ['m1', 'neha', 'Kitchen sink leaking', 'HIGH', 'IN_PROGRESS', 'Water pooling under the sink cabinet.', 1450],
    ['m2', 'neha', 'AC servicing due', 'LOW', 'OPEN', 'Annual servicing of split AC requested.'],
    ['m3', 'karthik', 'Power fluctuation in bedroom', 'EMERGENCY', 'ASSIGNED', 'Lights flicker and MCB trips frequently.'],
    ['m4', 'ananya', 'Geyser not heating', 'MEDIUM', 'RESOLVED', 'No hot water since Monday.', 2800],
    ['m5', 'meera', 'Balcony door lock jammed', 'MEDIUM', 'CLOSED', 'Sliding door lock stuck.', 950],
    ['m6', 'rahul', 'Seepage on living room wall', 'HIGH', 'ASSIGNED', 'Damp patch spreading after rains.'],
  ];
  for (const [k, lease, title, priority, status, description, cost] of MAINT) {
    const l = LEASES.find((x) => x.k === lease)!;
    const mid = did(`maintenance:${k}`);
    await up('maintenanceRequest', { id: mid }, { unitId: unitId(l.p, l.n), leaseId: did(`lease:${lease}`), requesterId: tenantId(l.tenant), title, description, priority, status, resolutionNote: ['RESOLVED', 'CLOSED'].includes(status) ? 'Issue fixed and verified with tenant.' : null, resolvedAt: ['RESOLVED', 'CLOSED'].includes(status) ? at(-4) : null, createdAt: at(-10) });
    if (status !== 'OPEN') await up('maintenanceAssignment', { id: did(`assignment:${k}`) }, { requestId: mid, managerId: u.facility.id, active: true });
    if (cost) await up('maintenanceExpense', { id: did(`expense:${k}`) }, { requestId: mid, amount: cost, description: 'Parts and labour', createdAt: at(-5) });
  }

  // ---- Documents (metadata + durable blob so downloads work with STORAGE_DRIVER=db) ----
  const docs: Array<[string, string, string, Record<string, string>]> = [
    ['lease-neha', 'owner', 'LEASE_CONTRACT', { leaseId: did('lease:neha') }],
    ['id-arjun', 'prospect', 'ID_PROOF', { applicationId: did('application:arjun-chd') }],
    ['deed-blr', 'owner', 'PROPERTY_DEED', { propertyId: did('property:blr') }],
  ];
  for (const [k, who, category, link] of docs) {
    const key = did(`blob:${k}`);
    const bytes = Buffer.from(`%PDF-1.4\n% PropertySphere synthetic demo document: ${k}\n`);
    await up('documentBlob', { storageKey: key }, { data: new Uint8Array(bytes) });
    await up('document', { id: did(`document:${k}`) }, { uploaderId: u[who].id, category, filename: `${k}.pdf`, mimeType: 'application/pdf', sizeBytes: bytes.length, storageKey: key, checksum: crypto.createHash('sha256').update(bytes).digest('hex'), ...link });
  }

  // ---- Notifications ----
  const NOTES: Array<[string, string, string, string]> = [
    ['admin', 'property.verification', 'Verification pending', 'Malviya Nagar Co-Living awaits verification.'],
    ['owner', 'application.new', 'New application', 'Arjun Verma applied for CHD-102.'],
    ['owner2', 'rent.overdue', 'Overdue rent', 'Rent for MUM-101 is overdue.'],
    ['broker', 'visit.requested', 'Visit requested', 'New visit request for Malviya Nagar Co-Living.'],
    ['facility', 'maintenance.assigned', 'Emergency work order', 'Power fluctuation in bedroom (BLR-102).'],
    ['tenant', 'rent.overdue', 'Rent overdue', 'Your rent for this month is overdue.'],
    ['prospect', 'lease.signature', 'Lease ready to sign', 'Your lease for PUNE-102 is ready for sandbox e-signature.'],
  ];
  for (const [who, type, title, body] of NOTES) await up('notification', { id: did(`notification:${who}:${type}`) }, { userId: u[who].id, type, title, body });

  return counts;
}

if (require.main === module) {
  (async () => {
    if (process.env.NODE_ENV === 'production' && process.env.ALLOW_SEED !== 'true') throw new Error('Refusing to seed production without ALLOW_SEED=true');
    const { prisma, dbSchema } = await import('./lib/prisma');
    try {
      console.log(`seeding demo data into schema "${dbSchema}"`);
      console.log('created:', await seedDemoData(prisma)); // counts only; no credentials or hashes
    } finally {
      await prisma.$disconnect();
    }
  })().catch((e) => { console.error(e.message); process.exit(1); });
}
