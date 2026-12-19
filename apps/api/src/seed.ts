/* Synthetic demo data. All people, emails and addresses are fictional. Password for every account: Demo@1234 */
import bcrypt from 'bcryptjs';
import { prisma } from './lib/prisma';
import { activateLease } from './modules/leases';
import { addMonths, utcDate } from './lib/rent';
import { closeRedis } from './lib/cache';

async function main() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_SEED !== 'true') throw new Error('Refusing to seed production without ALLOW_SEED=true');
  if (await prisma.user.findFirst({ where: { email: 'admin@propertysphere.demo' } })) return console.log('Seed data already present; skipping.');
  const passwordHash = await bcrypt.hash('Demo@1234', 10);
  const mk = (email: string, name: string, role: any) => prisma.user.create({ data: { email, name, role, passwordHash } });
  const admin = await mk('admin@propertysphere.demo', 'Aditi Admin', 'ADMIN');
  const owner = await mk('owner@propertysphere.demo', 'Rohan Mehta', 'OWNER');
  const owner2 = await mk('owner2@propertysphere.demo', 'Kavya Iyer', 'OWNER');
  const broker = await mk('broker@propertysphere.demo', 'Vikram Brokers', 'BROKER');
  const fm = await mk('facility@propertysphere.demo', 'Sanjay Facilities', 'FACILITY_MANAGER');
  const tenant = await mk('tenant@propertysphere.demo', 'Neha Kapoor', 'PROSPECTIVE_TENANT');
  const prospect = await mk('prospect@propertysphere.demo', 'Arjun Verma', 'PROSPECTIVE_TENANT');

  const props = [
    { name: 'Sunrise Residency', type: 'APARTMENT', addressLine: 'Plot 12, Madhya Marg', city: 'Chandigarh', area: 'Sector 8', latitude: 30.7415, longitude: 76.7950, amenities: ['parking', 'lift', 'power-backup', 'gym'], marketValue: 42000000, owner: owner.id, broker: broker.id },
    { name: 'Green Valley Villas', type: 'VILLA', addressLine: 'Lane 3, Phase 7', city: 'Mohali', area: 'Phase 7', latitude: 30.7046, longitude: 76.7179, amenities: ['parking', 'garden', 'security'], marketValue: 30000000, owner: owner.id, broker: null },
    { name: 'Lakeview Towers', type: 'APARTMENT', addressLine: 'Block C, Sector 20', city: 'Panchkula', area: 'Sector 20', latitude: 30.6942, longitude: 76.8606, amenities: ['parking', 'lift', 'pool'], marketValue: 55000000, owner: owner2.id, broker: broker.id },
    { name: 'Tech Park Studios', type: 'PG', addressLine: 'IT Park Road', city: 'Chandigarh', area: 'IT Park', latitude: 30.7280, longitude: 76.8440, amenities: ['wifi', 'meals', 'laundry'], marketValue: 18000000, owner: owner2.id, broker: null },
  ] as const;

  const units: Array<{ id: string; propertyIdx: number }> = [];
  for (const [i, p] of props.entries()) {
    const prop = await prisma.property.create({ data: { name: p.name, type: p.type, addressLine: p.addressLine, city: p.city, area: p.area, latitude: p.latitude, longitude: p.longitude, amenities: [...p.amenities], marketValue: p.marketValue, verification: i < 3 ? 'VERIFIED' : 'PENDING', brokerId: p.broker, description: `${p.name} — synthetic demo property in ${p.area}, ${p.city}.`, owners: { create: { userId: p.owner } } } });
    for (let u = 1; u <= 3; u++) {
      const beds = p.type === 'PG' ? 1 : u + 1;
      const rent = p.type === 'PG' ? 9000 + u * 500 : 15000 + beds * 6000 + i * 1500;
      const unit = await prisma.unit.create({ data: { propertyId: prop.id, label: `${String.fromCharCode(65 + i)}-${100 + u}`, floor: u, bedrooms: beds, bathrooms: Math.max(1, beds - 1), areaSqft: 450 + beds * 350, furnished: u % 2 === 0, monthlyRent: rent, deposit: rent * 2 } });
      units.push({ id: unit.id, propertyIdx: i });
      await prisma.listing.create({ data: { unitId: unit.id, brokerId: p.broker, title: `${beds} ${p.type === 'PG' ? 'bed PG room' : 'BHK'} in ${p.area}, ${p.city}`, description: 'Well-ventilated, close to markets and transit. Synthetic listing.', price: rent, status: 'PUBLISHED', featured: u === 1, publishedAt: new Date(), expiresAt: addMonths(new Date(), 2) } });
    }
  }

  // Active tenancy for Neha on Sunrise A-101 that started 3 months ago.
  const target = units[0].id;
  const start = addMonths(utcDate(new Date()), -3);
  const app = await prisma.application.create({ data: { unitId: target, applicantId: tenant.id, monthlyIncome: 140000, moveInDate: start, status: 'APPROVED', reviewerId: owner.id, decidedAt: new Date() } });
  await prisma.unit.update({ where: { id: target }, data: { status: 'RESERVED' } });
  const unit = await prisma.unit.findUniqueOrThrow({ where: { id: target } });
  const lease = await prisma.lease.create({ data: { unitId: target, tenantId: tenant.id, applicationId: app.id, startDate: start, endDate: new Date(addMonths(start, 12).getTime() - 864e5), monthlyRent: unit.monthlyRent, depositAmount: unit.deposit, status: 'SIGNED', ownerApprovedAt: new Date(), signedAt: new Date(), esignEnvelopeId: 'env_seed_demo' } });
  await activateLease(lease.id, owner.id, 'seed');
  await prisma.occupant.create({ data: { leaseId: lease.id, name: 'Ishaan Kapoor', relation: 'Spouse' } });
  const schedules = await prisma.rentSchedule.findMany({ where: { leaseId: lease.id }, orderBy: { periodStart: 'asc' } });
  // Two months paid, third partially paid -> demonstrates arrears and overdue tracking.
  for (const [i, s] of schedules.slice(0, 3).entries()) {
    const amount = i < 2 ? Number(s.amount) : Math.round(Number(s.amount) / 2);
    await prisma.payment.create({ data: { leaseId: lease.id, scheduleId: s.id, payerId: tenant.id, amount, status: 'SUCCEEDED', providerRef: `sbx_seed_${i}`, idempotencyKey: `seed-payment-${i}`, requestHash: 'seed' } });
    await prisma.rentSchedule.update({ where: { id: s.id }, data: { paidAmount: amount, status: i < 2 ? 'PAID' : 'OVERDUE' } });
  }

  await prisma.inquiry.create({ data: { listingId: (await prisma.listing.findFirstOrThrow({ where: { unitId: units[4].id } })).id, tenantId: prospect.id, assigneeId: owner.id, message: 'Is the villa pet friendly?' } });
  const l2 = await prisma.listing.findFirstOrThrow({ where: { unitId: units[6].id } });
  const visitAt = utcDate(addMonths(new Date(), 0)); visitAt.setUTCDate(visitAt.getUTCDate() + 3); visitAt.setUTCHours(11, 0, 0, 0);
  await prisma.siteVisit.create({ data: { listingId: l2.id, tenantId: prospect.id, brokerId: broker.id, scheduledAt: visitAt, status: 'CONFIRMED' } });
  await prisma.application.create({ data: { unitId: units[6].id, applicantId: prospect.id, monthlyIncome: 95000, moveInDate: addMonths(new Date(), 1), message: 'Relocating for work.' } });

  const m1 = await prisma.maintenanceRequest.create({ data: { unitId: target, leaseId: lease.id, requesterId: tenant.id, title: 'Kitchen sink leaking', description: 'Water pooling under the sink cabinet.', priority: 'HIGH', status: 'IN_PROGRESS' } });
  await prisma.maintenanceAssignment.create({ data: { requestId: m1.id, managerId: fm.id } });
  await prisma.maintenanceExpense.create({ data: { requestId: m1.id, amount: 1450, description: 'Replaced P-trap and seals' } });
  await prisma.maintenanceRequest.create({ data: { unitId: target, leaseId: lease.id, requesterId: tenant.id, title: 'AC servicing', description: 'Annual AC service requested.', priority: 'LOW' } });

  await prisma.notification.create({ data: { userId: admin.id, type: 'system', title: 'Welcome', body: 'Demo environment seeded with synthetic data.' } });
  console.log('Seeded demo data. Accounts (password Demo@1234): admin, owner, owner2, broker, facility, tenant, prospect @propertysphere.demo');
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(async () => { await prisma.$disconnect(); await closeRedis(); });
