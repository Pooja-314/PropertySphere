import { PrismaClient, Prisma } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { config } from './config';

/**
 * Target schema comes from Prisma's `?schema=` URL parameter. The pg driver adapter ignores that parameter,
 * so without this every query silently hits `public` (shared with other apps). We pass it twice:
 * to the adapter (qualifies Prisma model queries) and as the session search_path (covers $queryRaw).
 */
export const dbSchema = new URL(config.DATABASE_URL).searchParams.get('schema') ?? 'public';
if (!/^[a-z_][a-z0-9_]{0,62}$/.test(dbSchema)) throw new Error('DATABASE_URL schema must be a lowercase SQL identifier');

// Driver-adapter client: no native query engine binary is needed at runtime.
export const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: config.DATABASE_URL, max: 10, options: `-c search_path=${dbSchema}` }, { schema: dbSchema }),
});
export type Tx = Prisma.TransactionClient;
export { Prisma };
// Readiness = the migrated schema is reachable (a model query fails if the Job table is missing), not just a TCP/SQL round trip.
export const db = { ping: () => prisma.job.findFirst({ select: { id: true } }) };
