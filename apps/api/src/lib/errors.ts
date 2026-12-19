import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import { Prisma } from '@prisma/client';
import { logger } from './logger';

export class AppError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) { super(message); }
}
export const badRequest = (m: string, d?: unknown) => new AppError(400, 'BAD_REQUEST', m, d);
export const unauthorized = (m = 'Authentication required') => new AppError(401, 'UNAUTHORIZED', m);
export const forbidden = (m = 'You do not have permission to perform this action') => new AppError(403, 'FORBIDDEN', m);
export const notFound = (what = 'Resource') => new AppError(404, 'NOT_FOUND', `${what} not found`);
export const conflict = (m: string, code = 'CONFLICT') => new AppError(409, code, m);

// Uniform error envelope; never leaks stack traces or SQL to clients.
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  const requestId = (req as any).id;
  let e: AppError;
  if (err instanceof AppError) e = err;
  else if (err instanceof ZodError) e = new AppError(422, 'VALIDATION_ERROR', 'Invalid request', err.flatten());
  else if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') e = conflict('Duplicate record violates a uniqueness rule', 'DUPLICATE');
  else if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') e = notFound();
  else if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') e = badRequest('Referenced record does not exist');
  else if (isPgConstraint(err, '23P01')) e = conflict('Unit already has an overlapping active lease', 'LEASE_OVERLAP');
  else if (isPgConstraint(err, '23505')) e = conflict('Duplicate record violates a uniqueness rule', 'DUPLICATE');
  else if (isPgConstraint(err, '23514')) e = badRequest('Value violates a data integrity rule');
  else if (err?.type === 'entity.parse.failed') e = badRequest('Malformed JSON body');
  else if (err?.code === 'LIMIT_FILE_SIZE') e = new AppError(413, 'FILE_TOO_LARGE', 'File exceeds size limit');
  else {
    logger.error({ err, requestId }, 'unhandled error');
    e = new AppError(500, 'INTERNAL_ERROR', 'An unexpected error occurred');
  }
  if (e.status >= 500 && err instanceof AppError) logger.error({ err, requestId }, e.message);
  res.status(e.status).json({ error: { code: e.code, message: e.message, details: e.details, requestId } });
};

// Driver-adapter errors surface the Postgres SQLSTATE in different places depending on the path.
function isPgConstraint(err: any, code: string): boolean {
  const s = JSON.stringify({ c: err?.code, m: err?.meta, msg: err?.message, cause: err?.cause?.code }) ?? '';
  return s.includes(code) || (code === '23P01' && s.includes('lease_no_overlap')) || (code === '23505' && /unique constraint/i.test(s));
}
