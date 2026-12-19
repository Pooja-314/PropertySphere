import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, type AuthUser } from '../lib/auth';
import { idParam, parse, user } from '../lib/http';
import { assertLeaseAccess, assertManagesProperty } from '../lib/access';
import { audit } from '../lib/audit';
import { badRequest, forbidden, notFound } from '../lib/errors';
import { checksum, newKey, storage } from '../integrations/storage';

export const documentsRouter = Router();
documentsRouter.use(authenticate);

const MAX = 5 * 1024 * 1024;
const ALLOWED = new Set(['application/pdf', 'image/png', 'image/jpeg', 'text/plain']);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX, files: 1 } });
// Magic-byte sniffing so a renamed executable can't pass as a PDF/image.
const sniff = (b: Buffer, mime: string) =>
  mime === 'application/pdf' ? b.subarray(0, 4).toString() === '%PDF' :
  mime === 'image/png' ? b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])) :
  mime === 'image/jpeg' ? b[0] === 0xff && b[1] === 0xd8 : !b.includes(0);

/** Central document authorization: uploader, admin, or a party to the linked property/lease/application. */
export async function canAccessDocument(u: AuthUser, doc: { uploaderId: string; propertyId: string | null; leaseId: string | null; applicationId: string | null }) {
  if (u.role === 'ADMIN' || doc.uploaderId === u.id) return true;
  try {
    if (doc.leaseId) { await assertLeaseAccess(u, doc.leaseId); return true; }
    if (doc.applicationId) {
      const a = await prisma.application.findUnique({ where: { id: doc.applicationId }, include: { unit: true } });
      if (!a) return false;
      if (a.applicantId === u.id) return true;
      await assertManagesProperty(u, a.unit.propertyId); return true;
    }
    if (doc.propertyId) { await assertManagesProperty(u, doc.propertyId); return true; }
  } catch { return false; }
  return false;
}

documentsRouter.post('/', upload.single('file'), async (req, res) => {
  const u = user(req);
  const meta = parse(z.object({
    category: z.enum(['ID_PROOF', 'INCOME_PROOF', 'LEASE_CONTRACT', 'PROPERTY_DEED', 'INVOICE', 'PHOTO', 'OTHER']),
    propertyId: z.string().uuid().optional(), leaseId: z.string().uuid().optional(), applicationId: z.string().uuid().optional(),
  }).refine((m) => [m.propertyId, m.leaseId, m.applicationId].filter(Boolean).length === 1, 'Link exactly one of propertyId, leaseId, applicationId'), req.body);
  const f = req.file;
  if (!f) throw badRequest('file is required');
  if (!ALLOWED.has(f.mimetype) || !sniff(f.buffer, f.mimetype)) throw badRequest('Unsupported or mismatched file type (pdf, png, jpeg, txt only)');
  // Write permission to the linked record is checked before anything is stored.
  if (meta.leaseId) await assertLeaseAccess(u, meta.leaseId);
  if (meta.propertyId) await assertManagesProperty(u, meta.propertyId);
  if (meta.applicationId) {
    const a = await prisma.application.findUnique({ where: { id: meta.applicationId } });
    if (!a) throw notFound('Application');
    if (a.applicantId !== u.id) throw forbidden('Only the applicant can attach application documents');
  }
  const key = newKey();
  await storage.put(key, f.buffer);
  try {
    const doc = await prisma.document.create({ data: { ...meta, uploaderId: u.id, filename: f.originalname.replace(/[^\w.\- ]/g, '_').slice(0, 150), mimeType: f.mimetype, sizeBytes: f.size, storageKey: key, checksum: checksum(f.buffer) } });
    await audit(prisma, { actorId: u.id, entity: 'Document', entityId: doc.id, action: 'upload', after: { category: doc.category }, requestId: req.id as string });
    const { storageKey: _k, ...safe } = doc;
    res.status(201).json(safe);
  } catch (e) {
    await storage.remove(key); // no orphaned blobs on metadata failure
    throw e;
  }
});

documentsRouter.get('/', async (req, res) => {
  const u = user(req);
  const q = parse(z.object({ propertyId: z.string().uuid().optional(), leaseId: z.string().uuid().optional(), applicationId: z.string().uuid().optional() }), req.query);
  if (!q.propertyId && !q.leaseId && !q.applicationId) {
    const mine = await prisma.document.findMany({ where: u.role === 'ADMIN' ? {} : { uploaderId: u.id }, omit: { storageKey: true }, orderBy: { createdAt: 'desc' }, take: 100 });
    return res.json({ data: mine });
  }
  if (!(await canAccessDocument(u, { uploaderId: '', propertyId: q.propertyId ?? null, leaseId: q.leaseId ?? null, applicationId: q.applicationId ?? null }))) throw forbidden();
  res.json({ data: await prisma.document.findMany({ where: q, omit: { storageKey: true }, orderBy: { createdAt: 'desc' } }) });
});

documentsRouter.get('/:id/download', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const u = user(req);
  const doc = await prisma.document.findUnique({ where: { id } });
  // 404 (not 403) for unauthorized callers so document IDs can't be probed.
  if (!doc || !(await canAccessDocument(u, doc))) {
    if (doc) await audit(prisma, { actorId: u.id, entity: 'Document', entityId: id, action: 'download-denied', requestId: req.id as string });
    throw notFound('Document');
  }
  const data = await storage.get(doc.storageKey);
  if (!data) throw notFound('Document content');
  await audit(prisma, { actorId: u.id, entity: 'Document', entityId: id, action: 'download', requestId: req.id as string });
  res.set({ 'content-type': doc.mimeType, 'content-disposition': `attachment; filename="${doc.filename}"`, 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store' }).send(data);
});

documentsRouter.delete('/:id', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const u = user(req);
  const doc = await prisma.document.findUnique({ where: { id } });
  if (!doc || (doc.uploaderId !== u.id && u.role !== 'ADMIN')) throw notFound('Document');
  await prisma.document.delete({ where: { id } });
  await storage.remove(doc.storageKey);
  await audit(prisma, { actorId: u.id, entity: 'Document', entityId: id, action: 'delete', requestId: req.id as string });
  res.status(204).end();
});
