import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().optional(),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  ACCESS_TTL: z.string().default('15m'),
  REFRESH_TTL_DAYS: z.coerce.number().default(7),
  CORS_ORIGINS: z.string().default('http://localhost:3000'),
  ANALYTICS_URL: z.string().default('http://localhost:8000'),
  ANALYTICS_API_KEY: z.string().default('dev-internal-key'),
  STORAGE_DRIVER: z.enum(['local', 'db']).default('local'),
  STORAGE_DIR: z.string().default('./uploads'),
  PAYMENT_WEBHOOK_SECRET: z.string().min(16),
  ESIGN_WEBHOOK_SECRET: z.string().min(16),
  NOMINATIM_URL: z.string().default('https://nominatim.openstreetmap.org'),
  NOTIFY_WEBHOOK_URL: z.string().optional(),
  RUN_WORKER: z.string().default('true'),
  // Public base URL for API docs; Render injects RENDER_EXTERNAL_URL automatically.
  PUBLIC_API_URL: z.string().url().optional(),
});

export const config = schema.parse(process.env);
export const isTest = config.NODE_ENV === 'test';
