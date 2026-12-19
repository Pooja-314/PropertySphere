'use client';
import { useState } from 'react';
import { Badge, Empty, ErrorBox, Loading, PageHeader, Pager, Table } from '@/components/ui';
import { useSession } from '@/components/providers';
import { api, fmtDateTime } from '@/lib/api';
import { useAction, useGet } from '@/lib/hooks';

export default function Visits() {
  const s = useSession();
  const manager = s?.user.role === 'OWNER' || s?.user.role === 'BROKER' || s?.user.role === 'ADMIN';
  const [page, setPage] = useState(1);
  const q = useGet<any>(`/visits?page=${page}`);
  const act = useAction((v: { id: string; status: string }) => api(`/visits/${v.id}/status`, { method: 'POST', json: { status: v.status } }), 'Visit updated');
  return (
    <>
      <PageHeader title="Site visits" subtitle="30-minute slots; double-booking is blocked by the database" />
      <div className="card">{q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : <>
        <Table rows={q.data.data} empty={<Empty title="No visits scheduled" />} columns={[
          { key: 'w', header: 'When', render: (v: any) => fmtDateTime(v.scheduledAt) }, { key: 'l', header: 'Listing', render: (v: any) => v.listing.title },
          { key: 't', header: 'Visitor', render: (v: any) => v.tenant.name }, { key: 'b', header: 'Broker', render: (v: any) => v.broker?.name ?? '—' }, { key: 's', header: 'Status', render: (v: any) => <Badge value={v.status} /> },
          { key: 'a', header: '', render: (v: any) => <div className="flex gap-2 text-xs">
            {manager && v.status === 'REQUESTED' && <button className="text-brand-700 underline" onClick={() => act.mutate({ id: v.id, status: 'CONFIRMED' })}>Confirm</button>}
            {manager && v.status === 'CONFIRMED' && <button className="text-brand-700 underline" onClick={() => act.mutate({ id: v.id, status: 'COMPLETED' })}>Mark completed</button>}
            {(v.status === 'REQUESTED' || v.status === 'CONFIRMED') && <button className="text-red-600 underline" onClick={() => act.mutate({ id: v.id, status: 'CANCELLED' })}>Cancel</button>}</div> }]} />
        <Pager meta={q.data.meta} onPage={setPage} /></>}
      </div>
    </>
  );
}
