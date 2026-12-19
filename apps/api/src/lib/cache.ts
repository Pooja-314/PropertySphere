import Redis from 'ioredis';
import { config, isTest } from './config';
import { logger } from './logger';

// Redis is an optional read-through cache; every caller degrades to the database when it is down.
const redis = config.REDIS_URL && !isTest ? new Redis(config.REDIS_URL, { maxRetriesPerRequest: 1, enableOfflineQueue: false, lazyConnect: true }) : null;
redis?.connect().catch((e) => logger.warn({ err: e.message }, 'redis unavailable; cache disabled'));
redis?.on('error', () => undefined);

export async function cached<T>(key: string, ttlSec: number, fn: () => Promise<T>): Promise<T> {
  if (redis?.status === 'ready') {
    const hit = await redis.get(key).catch(() => null);
    if (hit) return JSON.parse(hit);
    const v = await fn();
    redis.set(key, JSON.stringify(v), 'EX', ttlSec).catch(() => undefined);
    return v;
  }
  return fn();
}
export const bustSearch = () => redis?.status === 'ready' ? redis.eval("for _,k in ipairs(redis.call('keys','search:*')) do redis.call('del',k) end", 0).catch(() => undefined) : undefined;
export const redisStatus = () => (redis ? redis.status : 'disabled');
export const closeRedis = () => redis?.quit().catch(() => undefined);
