import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../lib/config';
import { prisma } from '../lib/prisma';

/** Object storage port. `local` = disk (dev only, ephemeral on free hosts); `db` = Postgres bytea (durable, zero-cost). */
export interface Storage { put(key: string, data: Buffer): Promise<void>; get(key: string): Promise<Buffer | null>; remove(key: string): Promise<void> }

const root = path.resolve(config.STORAGE_DIR);
// Keys are server-generated UUIDs; the resolve check blocks any path traversal regardless.
const safe = (key: string) => {
  const p = path.resolve(root, key);
  if (!p.startsWith(root + path.sep)) throw new Error('invalid storage key');
  return p;
};

const local: Storage = {
  async put(key, data) { await fs.mkdir(root, { recursive: true }); await fs.writeFile(safe(key), data); },
  async get(key) { try { return await fs.readFile(safe(key)); } catch { return null; } },
  async remove(key) { await fs.rm(safe(key), { force: true }); },
};

const db: Storage = {
  async put(key, data) { await prisma.documentBlob.create({ data: { storageKey: key, data: new Uint8Array(data) } }); },
  async get(key) { const b = await prisma.documentBlob.findUnique({ where: { storageKey: key } }); return b ? Buffer.from(b.data) : null; },
  async remove(key) { await prisma.documentBlob.deleteMany({ where: { storageKey: key } }); },
};

export const storage: Storage = config.STORAGE_DRIVER === 'db' ? db : local;
export const newKey = () => crypto.randomUUID();
export const checksum = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');
