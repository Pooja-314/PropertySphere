/* Creates ONLY missing demo accounts (synthetic). Never updates existing users or resets passwords. Password: Demo@1234 */
import bcrypt from 'bcryptjs';
import type { PrismaClient, Role } from '@prisma/client';

export const DEMO_USERS: Array<{ email: string; name: string; role: Role }> = [
  { email: 'admin@propertysphere.demo', name: 'Aditi Admin', role: 'ADMIN' },
  { email: 'owner@propertysphere.demo', name: 'Rohan Mehta', role: 'OWNER' },
  { email: 'owner2@propertysphere.demo', name: 'Kavya Iyer', role: 'OWNER' },
  { email: 'broker@propertysphere.demo', name: 'Vikram Brokers', role: 'BROKER' },
  { email: 'facility@propertysphere.demo', name: 'Sanjay Facilities', role: 'FACILITY_MANAGER' },
  // Becomes ACTIVE_TENANT only via lease activation (full seed); here it starts as a prospect.
  { email: 'tenant@propertysphere.demo', name: 'Neha Kapoor', role: 'PROSPECTIVE_TENANT' },
  { email: 'prospect@propertysphere.demo', name: 'Arjun Verma', role: 'PROSPECTIVE_TENANT' },
];

export async function ensureDemoUsers(prisma: PrismaClient) {
  const passwordHash = await bcrypt.hash('Demo@1234', 12);
  // skipDuplicates = INSERT ... ON CONFLICT DO NOTHING on the unique email: existing rows are never touched.
  const { count } = await prisma.user.createMany({ data: DEMO_USERS.map((u) => ({ ...u, passwordHash })), skipDuplicates: true });
  return { created: count, skipped: DEMO_USERS.length - count };
}

if (require.main === module) {
  (async () => {
    if (process.env.NODE_ENV === 'production' && process.env.ALLOW_SEED !== 'true') throw new Error('Refusing to seed production without ALLOW_SEED=true');
    const { prisma } = await import('./lib/prisma');
    try {
      console.log('demo users:', await ensureDemoUsers(prisma)); // counts only; no emails, hashes or passwords
    } finally {
      await prisma.$disconnect();
    }
  })().catch((e) => { console.error(e.message); process.exit(1); });
}
