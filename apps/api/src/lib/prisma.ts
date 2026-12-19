import { PrismaClient, Prisma } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { config } from './config';

// Driver-adapter client: no native query engine binary is needed at runtime.
export const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: config.DATABASE_URL, max: 10 }) });
export type Tx = Prisma.TransactionClient;
export { Prisma };
export const db = { ping: () => prisma.$queryRaw`SELECT 1` };
