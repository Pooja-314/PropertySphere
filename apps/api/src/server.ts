import { createApp } from './app';
import { config } from './lib/config';
import { logger } from './lib/logger';
import { prisma } from './lib/prisma';
import { closeRedis } from './lib/cache';
import { startWorker } from './jobs/worker';

const server = createApp().listen(config.PORT, () => logger.info({ port: config.PORT }, 'api listening'));
// On free hosting a single process runs both API and worker; set RUN_WORKER=false to split them.
const stopWorker = config.RUN_WORKER === 'true' ? startWorker() : () => undefined;

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'graceful shutdown');
  stopWorker();
  server.close(async () => {
    await Promise.allSettled([prisma.$disconnect(), closeRedis()]);
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (e) => logger.error({ err: e }, 'unhandledRejection'));
