import { beforeAll, describe, expect, it } from 'vitest';
import bcrypt from 'bcryptjs';
import { api, resetDb } from './helpers';
import { prisma } from '../src/lib/prisma';
import { DEMO_USERS, ensureDemoUsers } from '../src/seed-demo-users';

describe('demo user seed', () => {
  beforeAll(resetDb);

  it('creates only missing accounts and never overwrites existing ones', async () => {
    const keep = await prisma.user.create({ data: { email: 'admin@propertysphere.demo', name: 'Real Admin', role: 'ADMIN', passwordHash: bcrypt.hashSync('Existing123', 4) } });
    expect(await ensureDemoUsers(prisma)).toEqual({ created: DEMO_USERS.length - 1, skipped: 1 });
    expect(await ensureDemoUsers(prisma)).toEqual({ created: 0, skipped: DEMO_USERS.length });
    const after = await prisma.user.findUniqueOrThrow({ where: { id: keep.id } });
    expect(after).toMatchObject({ name: 'Real Admin', passwordHash: keep.passwordHash });
  });

  it('seeded accounts can log in with the documented password', async () => {
    const r = await api().post('/api/v1/auth/login').send({ email: 'owner@propertysphere.demo', password: 'Demo@1234' }).expect(200);
    expect(r.body.user).toMatchObject({ role: 'OWNER' });
    expect(r.body.user.passwordHash).toBeUndefined();
  });
});
