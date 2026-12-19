import { logger } from '../lib/logger';

export class IntegrationError extends Error {
  constructor(public service: string, message: string, public retryable: boolean) { super(`${service}: ${message}`); }
}

/** fetch with per-attempt timeout and bounded exponential backoff. Only call with retries>0 for idempotent requests. */
export async function fetchJson<T>(service: string, url: string, init: RequestInit & { timeoutMs?: number; retries?: number } = {}): Promise<T> {
  const { timeoutMs = 3000, retries = 0, ...rest } = init;
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { ...rest, signal: AbortSignal.timeout(timeoutMs) });
      if (res.status >= 500 || res.status === 429) throw new IntegrationError(service, `HTTP ${res.status}`, true);
      if (!res.ok) throw new IntegrationError(service, `HTTP ${res.status}`, false);
      return (await res.json()) as T;
    } catch (e: any) {
      const err = e instanceof IntegrationError ? e : new IntegrationError(service, e?.name === 'TimeoutError' ? 'timeout' : e?.message ?? 'network error', true);
      if (!err.retryable || attempt >= retries) throw err;
      logger.warn({ service, attempt, err: err.message }, 'integration retry');
      await new Promise((r) => setTimeout(r, 200 * 2 ** attempt));
    }
  }
}
