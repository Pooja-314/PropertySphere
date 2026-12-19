import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, issueRefresh, rotateRefresh, revokeRefresh, signAccess } from '../lib/auth';
import { conflict, unauthorized } from '../lib/errors';
import { parse, user } from '../lib/http';
import { audit } from '../lib/audit';

export const authRouter = Router();
const publicUser = { id: true, email: true, name: true, role: true, phone: true, createdAt: true } as const;

const password = z.string().min(8).max(128).regex(/[A-Za-z]/, 'needs a letter').regex(/\d/, 'needs a digit');
const registerSchema = z.object({
  email: z.string().email().max(200).transform((s) => s.toLowerCase()),
  password,
  name: z.string().trim().min(2).max(100),
  phone: z.string().max(20).optional(),
  // ACTIVE_TENANT is earned through lease activation; ADMIN and FACILITY_MANAGER are provisioned by admins.
  role: z.enum(['OWNER', 'BROKER', 'PROSPECTIVE_TENANT']),
});

const tokens = async (u: { id: string; role: any; email: string }) => ({ accessToken: signAccess(u), refreshToken: (await issueRefresh(u.id)).token });

authRouter.post('/register', async (req, res) => {
  const body = parse(registerSchema, req.body);
  if (await prisma.user.findUnique({ where: { email: body.email } })) throw conflict('Email already registered', 'EMAIL_TAKEN');
  const u = await prisma.user.create({ data: { ...body, password: undefined, passwordHash: await bcrypt.hash(body.password, 12) } as any, select: publicUser });
  await audit(prisma, { actorId: u.id, entity: 'User', entityId: u.id, action: 'register', requestId: req.id as string });
  res.status(201).json({ user: u, ...(await tokens(u)) });
});

authRouter.post('/login', async (req, res) => {
  const { email, password: pw } = parse(z.object({ email: z.string().email().transform((s) => s.toLowerCase()), password: z.string().max(128) }), req.body);
  const u = await prisma.user.findUnique({ where: { email } });
  // Same error for unknown email and wrong password (no account enumeration).
  if (!u || !u.isActive || !(await bcrypt.compare(pw, u.passwordHash))) throw unauthorized('Invalid email or password');
  const { passwordHash: _p, ...safe } = u;
  res.json({ user: safe, ...(await tokens(u)) });
});

authRouter.post('/refresh', async (req, res) => {
  const { refreshToken } = parse(z.object({ refreshToken: z.string().min(20).max(200) }), req.body);
  const r = await rotateRefresh(refreshToken);
  res.json({ accessToken: signAccess(r.user), refreshToken: r.refreshToken });
});

authRouter.post('/logout', async (req, res) => {
  const { refreshToken } = parse(z.object({ refreshToken: z.string().max(200) }), req.body);
  await revokeRefresh(refreshToken);
  res.status(204).end();
});

authRouter.get('/me', authenticate, async (req, res) => {
  res.json(await prisma.user.findUniqueOrThrow({ where: { id: user(req).id }, select: publicUser }));
});

authRouter.patch('/me', authenticate, async (req, res) => {
  const body = parse(z.object({ name: z.string().trim().min(2).max(100).optional(), phone: z.string().max(20).optional() }).strict(), req.body);
  res.json(await prisma.user.update({ where: { id: user(req).id }, data: body, select: publicUser }));
});
