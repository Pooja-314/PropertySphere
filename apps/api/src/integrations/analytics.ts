import { config } from '../lib/config';
import { fetchJson } from './http';

/** Client for the FastAPI analytics/geospatial service (pure compute; idempotent POSTs, so retries are safe). */
export const analytics = <T>(path: string, body: unknown) =>
  fetchJson<T>('analytics', `${config.ANALYTICS_URL}${path}`, {
    method: 'POST', body: JSON.stringify(body), timeoutMs: 5000, retries: 2,
    headers: { 'content-type': 'application/json', 'x-api-key': config.ANALYTICS_API_KEY },
  });
