'use client';
import { useEffect, useState } from 'react';
import { DOCUMENT_CATEGORIES } from '@propertysphere/shared';
import { Empty, ErrorBox, Loading, PageHeader, Table } from '@/components/ui';
import { useToast } from '@/components/providers';
import { api, ApiError, fmtDateTime } from '@/lib/api';
import { useGet } from '@/lib/hooks';
import { useQueryClient } from '@tanstack/react-query';

export default function Documents() {
  const toast = useToast();
  const qc = useQueryClient();
  const [link, setLink] = useState({ kind: 'applicationId', id: '' });
  const [category, setCategory] = useState('ID_PROOF');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { const p = new URLSearchParams(window.location.search); for (const k of ['applicationId', 'leaseId', 'propertyId']) if (p.get(k)) setLink({ kind: k, id: p.get(k)! }); }, []);
  const q = useGet<any>('/documents');
  const upload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return toast('error', 'File exceeds 5 MB');
    const fd = new FormData();
    fd.set('category', category); fd.set(link.kind, link.id); fd.set('file', file);
    setBusy(true);
    try { await api('/documents', { method: 'POST', body: fd }); toast('success', 'Document uploaded securely'); setFile(null); qc.invalidateQueries(); }
    catch (err) { toast('error', err instanceof ApiError ? err.message : 'Upload failed'); }
    finally { setBusy(false); }
  };
  const download = async (d: any) => {
    try {
      const blob = await api<Blob>(`/documents/${d.id}/download`);
      const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = d.filename; a.click(); URL.revokeObjectURL(url);
    } catch (err) { toast('error', err instanceof ApiError ? err.message : 'Download failed'); }
  };
  return (
    <>
      <PageHeader title="Documents" subtitle="Access limited to parties of the linked application, lease or property. Every download is audited." />
      <form onSubmit={upload} className="card mb-6 grid gap-3 p-4 sm:grid-cols-5 sm:items-end">
        <div><label className="label" htmlFor="dk">Link to</label><select id="dk" className="input" value={link.kind} onChange={(e) => setLink({ ...link, kind: e.target.value })}><option value="applicationId">Application</option><option value="leaseId">Lease</option><option value="propertyId">Property</option></select></div>
        <div><label className="label" htmlFor="di">Record ID</label><input id="di" required pattern="[0-9a-fA-F-]{36}" title="UUID" className="input" value={link.id} onChange={(e) => setLink({ ...link, id: e.target.value })} /></div>
        <div><label className="label" htmlFor="dc">Category</label><select id="dc" className="input" value={category} onChange={(e) => setCategory(e.target.value)}>{DOCUMENT_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></div>
        <div><label className="label" htmlFor="df">File (PDF/PNG/JPEG/TXT ≤5MB)</label><input id="df" type="file" required accept=".pdf,.png,.jpg,.jpeg,.txt" className="text-sm" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></div>
        <button className="btn-primary" disabled={busy || !file}>{busy ? 'Uploading…' : 'Upload'}</button>
      </form>
      <div className="card">{q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> :
        <Table rows={q.data.data} empty={<Empty title="No documents uploaded by you" />} columns={[
          { key: 'f', header: 'File', render: (d: any) => d.filename }, { key: 'c', header: 'Category', render: (d: any) => d.category }, { key: 's', header: 'Size', render: (d: any) => `${(d.sizeBytes / 1024).toFixed(1)} KB` },
          { key: 'l', header: 'Linked to', render: (d: any) => d.leaseId ? 'Lease' : d.applicationId ? 'Application' : 'Property' }, { key: 'd', header: 'Uploaded', render: (d: any) => fmtDateTime(d.createdAt) },
          { key: 'x', header: '', render: (d: any) => <button className="text-xs text-brand-700 underline" onClick={() => download(d)}>Download</button> }]} />}
      </div>
    </>
  );
}
