'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Confirm, Empty, ErrorBox, Loading, PageHeader, Pager, Table } from '@/components/ui';
import { useSession } from '@/components/providers';
import { api, fmtDate, fmtMoney } from '@/lib/api';
import { useAction, useGet } from '@/lib/hooks';

export default function Listings() {
  const s = useSession();
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [confirm, setConfirm] = useState<{ id: string; status: string } | null>(null);
  const q = useGet<any>(`/listings?page=${page}${status ? `&status=${status}` : ''}`);
  const change = useAction((v: { id: string; status: string }) => api(`/listings/${v.id}/status`, { method: 'POST', json: { status: v.status } }), 'Listing updated');
  const feature = useAction((v: { id: string; featured: boolean }) => api(`/listings/${v.id}/feature`, { method: 'POST', json: { featured: v.featured } }), 'Featured flag updated');
  return (
    <>
      <PageHeader title="Listings" subtitle="Publication, expiry and featured placement" />
      <div className="card">
        <div className="flex gap-2 border-b border-stone-100 p-3" role="tablist">{['', 'DRAFT', 'PUBLISHED', 'EXPIRED', 'ARCHIVED'].map((st) => <button key={st} role="tab" aria-selected={status === st} className={status === st ? 'btn-primary' : 'btn-secondary'} onClick={() => { setStatus(st); setPage(1); }}>{st || 'All'}</button>)}</div>
        {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : <>
          <Table rows={q.data.data} empty={<Empty title="No listings" body="Create a listing from a property's unit table." action={<Link href="/properties" className="btn-primary">Go to properties</Link>} />} columns={[
            { key: 't', header: 'Listing', render: (l: any) => <div><p className="font-medium">{l.title}</p><p className="text-xs text-stone-500">{l.unit.property.name} · {l.unit.label}</p></div> },
            { key: 'p', header: 'Price', render: (l: any) => fmtMoney(l.price) }, { key: 's', header: 'Status', render: (l: any) => <div className="flex gap-1"><Badge value={l.status} />{l.featured && <Badge value="FEATURED" tone="amber" />}</div> },
            { key: 'e', header: 'Expires', render: (l: any) => fmtDate(l.expiresAt) }, { key: 'c', header: 'Leads', render: (l: any) => `${l._count.inquiries} inq · ${l._count.visits} visits` },
            { key: 'a', header: '', render: (l: any) => <div className="flex flex-wrap gap-2 text-xs">
              {(l.status === 'DRAFT' || l.status === 'EXPIRED') && <button className="text-brand-700 underline" onClick={() => change.mutate({ id: l.id, status: 'PUBLISHED' })}>Publish</button>}
              {l.status === 'PUBLISHED' && <button className="text-brand-700 underline" onClick={() => setConfirm({ id: l.id, status: 'EXPIRED' })}>Expire</button>}
              {l.status !== 'ARCHIVED' && <button className="text-red-600 underline" onClick={() => setConfirm({ id: l.id, status: 'ARCHIVED' })}>Archive</button>}
              {s?.user.role === 'ADMIN' && <button className="text-brand-700 underline" onClick={() => feature.mutate({ id: l.id, featured: !l.featured })}>{l.featured ? 'Unfeature' : 'Feature'}</button>}
              {l.status === 'PUBLISHED' && <Link className="text-brand-700 underline" href={`/listing/?id=${l.id}`}>View</Link>}</div> }]} />
          <Pager meta={q.data.meta} onPage={setPage} /></>}
      </div>
      <Confirm open={!!confirm} title={`${confirm?.status === 'ARCHIVED' ? 'Archive' : 'Expire'} listing?`} body={confirm?.status === 'ARCHIVED' ? 'Archived listings cannot be republished.' : 'The listing will be hidden from search until republished.'} danger={confirm?.status === 'ARCHIVED'} busy={change.isPending}
        onClose={() => setConfirm(null)} onConfirm={() => change.mutate(confirm!, { onSettled: () => setConfirm(null) })} />
    </>
  );
}
