import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import pinoHttp from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import YAML from 'yaml';
import { config, isTest } from './lib/config';
import { logger } from './lib/logger';
import { errorHandler, notFound } from './lib/errors';
import { db } from './lib/prisma';
import { metrics, render } from './lib/metrics';
import { redisStatus } from './lib/cache';
import { authRouter } from './modules/auth';
import { propertiesRouter, unitsRouter } from './modules/properties';
import { listingsRouter } from './modules/listings';
import { crmRouter } from './modules/crm';
import { applicationsRouter } from './modules/applications';
import { leasesRouter, rentRouter, depositsRouter } from './modules/leases';
import { paymentsRouter, webhooksRouter } from './modules/payments';
import { maintenanceRouter } from './modules/maintenance';
import { documentsRouter } from './modules/documents';
import { platformRouter } from './modules/platform';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    const incoming = req.header('x-request-id');
    req.id = incoming && /^[\w-]{8,64}$/.test(incoming) ? incoming : crypto.randomUUID();
    res.setHeader('x-request-id', req.id as string);
    const t = Date.now();
    res.on('finish', () => {
      metrics.requests++;
      metrics.latencyMsTotal += Date.now() - t;
      if (res.statusCode >= 500) metrics.errors5xx++; else if (res.statusCode >= 400) metrics.errors4xx++;
      const route = `${req.method} ${req.baseUrl}${req.route?.path ?? ''}`;
      metrics.byRoute.set(route, (metrics.byRoute.get(route) ?? 0) + 1);
    });
    next();
  });
  app.use(pinoHttp({ logger, genReqId: (req) => req.id as string, autoLogging: !isTest, serializers: { req: (r) => ({ id: r.id, method: r.method, url: r.url }), res: (r) => ({ statusCode: r.statusCode }) } }));
  app.use(helmet());
  const origins = config.CORS_ORIGINS.split(',').map((s) => s.trim());
  app.use(cors({ origin: (o, cb) => cb(null, !o || origins.includes(o)), credentials: false, exposedHeaders: ['x-request-id', 'Idempotent-Replayed'] }));

  // Webhooks need the raw body for signature verification, so they mount before express.json().
  app.use('/api/v1/webhooks', webhooksRouter);
  app.use(express.json({ limit: '200kb' }));

  const limiter = (max: number) => rateLimit({ windowMs: 60_000, limit: isTest ? 10_000 : max, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: { code: 'RATE_LIMITED', message: 'Too many requests' } } });
  app.use('/api/v1/auth', limiter(20));
  app.use('/api/v1', limiter(300));

  app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'api', uptimeSec: Math.round(process.uptime()) }));
  app.get('/ready', async (_req, res) => {
    const checks: Record<string, string> = { redis: redisStatus() };
    try { await db.ping(); checks.database = 'ok'; } catch { checks.database = 'down'; }
    const ready = checks.database === 'ok';
    res.status(ready ? 200 : 503).json({ status: ready ? 'ready' : 'not-ready', checks });
  });
  app.get('/metrics', (_req, res) => res.type('text/plain').send(render()));

  const specPath = path.resolve(__dirname, '../../../docs/api/openapi.yaml');
  if (fs.existsSync(specPath)) {
    const spec = YAML.parse(fs.readFileSync(specPath, 'utf8'));
    // Swagger UI preselects the first server, so the deployed URL goes first; localhost stays for development.
    const publicUrl = config.PUBLIC_API_URL ?? process.env.RENDER_EXTERNAL_URL;
    if (publicUrl) spec.servers = [{ url: `${publicUrl.replace(/\/+$/, '')}/api/v1`, description: 'Production' }, ...spec.servers];
    app.get('/api/v1/openapi.json', (_req, res) => res.json(spec));
    app.use('/docs', swaggerUi.serve, swaggerUi.setup(spec));
  }

  const v1 = express.Router();
  v1.use('/auth', authRouter);
  v1.use('/properties', propertiesRouter);
  v1.use('/units', unitsRouter);
  v1.use('/listings', listingsRouter);
  v1.use('/', crmRouter);
  v1.use('/applications', applicationsRouter);
  v1.use('/leases', leasesRouter);
  v1.use('/rent', rentRouter);
  v1.use('/deposits', depositsRouter);
  v1.use('/payments', paymentsRouter);
  v1.use('/maintenance', maintenanceRouter);
  v1.use('/documents', documentsRouter);
  v1.use('/', platformRouter);
  app.use('/api/v1', v1);

  app.use((_req, _res) => { throw notFound('Route'); });
  app.use(errorHandler);
  return app;
}
