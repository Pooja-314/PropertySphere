'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Empty, ErrorBox, Loading, PageHeader, Pager, Table } from '@/components/ui';
import { fmtDate, fmtMoney } from '@/lib/api';
import { useGet } from '@/lib/hooks';

export default function Leases() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const q = useGet<any>(`/leases?page=${page}${status ? `&status=${status}` : ''}`);
  return (
    <>
      <PageHeader title="Leases" subtitle="Draft → owner approval → e-signature (sandbox) → activation → renewal / termination" />
      <div className="card">
        <div className="flex flex-wrap gap-2 border-b border-stone-100 p-3">{['', 'DRAFT', 'PENDING_SIGNATURE', 'SIGNED', 'ACTIVE', 'RENEWED', 'EXPIRED', 'TERMINATED'].map((st) => <button key={st} className={status === st ? 'btn-primary' : 'btn-secondary'} onClick={() => { setStatus(st); setPage(1); }}>{st.replace('_', ' ') || 'All'}</button>)}</div>
        {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : <>
          <Table rows={q.data.data} empty={<Empty title="No leases" />} columns={[
            { key: 'u', header: 'Unit', render: (l: any) => <Link className="font-medium text-brand-700 hover:underline" href={`/leases/detail/?id=${l.id}`}>{l.unit.property.name} · {l.unit.label}</Link> },
            { key: 't', header: 'Tenant', render: (l: any) => l.tenant.name }, { key: 'p', header: 'Term', render: (l: any) => `${fmtDate(l.startDate)} – ${fmtDate(l.endDate)}` },
            { key: 'r', header: 'Rent', render: (l: any) => fmtMoney(l.monthlyRent) }, { key: 's', header: 'Status', render: (l: any) => <Badge value={l.status} /> }]} />
          <Pager meta={q.data.meta} onPage={setPage} /></>}
      </div>
    </>
  );
}
