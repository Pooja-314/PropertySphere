import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { Request, Response, NextFunction } from 'express';
import type { Role } from '@prisma/client';
import { config } from './config';
import { prisma } from './prisma';
import { unauthorized } from './errors';

export interface AuthUser { id: string; role: Role; email: string }
declare module 'express-serve-static-core' { interface Request { user?: AuthUser } }

export const signAccess = (u: AuthUser) =>
  jwt.sign({ role: u.role, email: u.email }, config.JWT_ACCESS_SECRET, { subject: u.id, expiresIn: config.ACCESS_TTL as any, issuer: 'propertysphere' });

const hash = (t: string) => crypto.createHmac('sha256', config.JWT_REFRESH_SECRET).update(t).digest('hex');

export async function issueRefresh(userId: string, familyId: string = crypto.randomUUID()) {
  const token = crypto.randomBytes(48).toString('base64url');
  const row = await prisma.refreshToken.create({
    data: { userId, familyId, tokenHash: hash(token), expiresAt: new Date(Date.now() + config.REFRESH_TTL_DAYS * 864e5) },
  });
  return { token, id: row.id };
}

// Rotation: each refresh token is single-use. Re-use of a rotated token revokes the whole family (theft signal).
export async function rotateRefresh(token: string) {
  const row = await prisma.refreshToken.findUnique({ where: { tokenHash: hash(token) }, include: { user: true } });
  if (!row) throw unauthorized('Invalid refresh token');
  if (row.revokedAt) {
    await prisma.refreshToken.updateMany({ where: { familyId: row.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
    throw unauthorized('Refresh token reuse detected; session revoked');
  }
  if (row.expiresAt < new Date() || !row.user.isActive) throw unauthorized('Refresh token expired');
  const next = await issueRefresh(row.userId, row.familyId);
  // Conditional update guards against two concurrent refreshes both succeeding.
  const { count } = await prisma.refreshToken.updateMany({ where: { id: row.id, revokedAt: null }, data: { revokedAt: new Date(), replacedBy: next.id } });
  if (count === 0) {
    await prisma.refreshToken.updateMany({ where: { familyId: row.familyId }, data: { revokedAt: new Date() } });
    throw unauthorized('Refresh token reuse detected; session revoked');
  }
  return { user: row.user, refreshToken: next.token };
}

export const revokeRefresh = (token: string) =>
  prisma.refreshToken.updateMany({ where: { tokenHash: hash(token), revokedAt: null }, data: { revokedAt: new Date() } });

export function authenticate(req: Request, _res: Response, next: NextFunction) {
  const h = req.headers.authorization;
  if (!h?.startsWith('Bearer ')) throw unauthorized();
  try {
    const p = jwt.verify(h.slice(7), config.JWT_ACCESS_SECRET, { issuer: 'propertysphere' }) as jwt.JwtPayload;
    req.user = { id: p.sub!, role: p.role, email: p.email };
  } catch {
    throw unauthorized('Invalid or expired access token');
  }
  next();
}

export function optionalAuth(req: Request, res: Response, next: NextFunction) {
  if (req.headers.authorization) return authenticate(req, res, next);
  next();
}
