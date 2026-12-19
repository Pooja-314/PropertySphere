import type { Request, Response, NextFunction } from 'express';
import { z, ZodTypeAny } from 'zod';
import type { Role } from '@prisma/client';
import { forbidden, unauthorized } from './errors';

export const parse = <T extends ZodTypeAny>(schema: T, data: unknown): z.infer<T> => schema.parse(data);

export const pageQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export const paged = <T>(items: T[], total: number, page: number, pageSize: number) =>
  ({ data: items, meta: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) } });

export const user = (req: Request) => {
  if (!req.user) throw unauthorized();
  return req.user;
};

export const requireRole = (...roles: Role[]) => (req: Request, _res: Response, next: NextFunction) => {
  const u = user(req);
  if (!roles.includes(u.role)) throw forbidden();
  next();
};

export const idParam = z.object({ id: z.string().uuid() });
export const money = z.coerce.number().positive().max(100_000_000).multipleOf(0.01);
