'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Empty, ErrorBox, Loading, PageHeader, Pager, Stat, Table } from '@/components/ui';
import { fmtDate, fmtMoney } from '@/lib/api';
import { useGet } from '@/lib/hooks';

export default function Rent() {
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const sum = useGet<any>('/rent/summary');
  const q = useGet<any>(`/rent?page=${page}${status ? `&status=${status}` : ''}`);
  return (
    <>
      <PageHeader title="Rent" subtitle="Schedules, due dates, outstanding and overdue tracking" />
      {sum.data && <div className="mb-6 grid gap-4 sm:grid-cols-4"><Stat label="Billed to date" value={fmtMoney(sum.data.billed)} /><Stat label="Collected" value={fmtMoney(sum.data.collected)} tone="good" /><Stat label="Overdue" value={fmtMoney(sum.data.overdue)} hint={`${sum.data.overdueCount} periods`} tone={sum.data.overdueCount ? 'warn' : undefined} /><Stat label="Due next 30 days" value={fmtMoney(sum.data.dueNext30)} /></div>}
      <div className="card">
        <div className="flex flex-wrap gap-2 border-b border-stone-100 p-3">{['', 'DUE', 'PARTIAL', 'OVERDUE', 'PAID', 'CANCELLED'].map((st) => <button key={st} className={status === st ? 'btn-primary' : 'btn-secondary'} onClick={() => { setStatus(st); setPage(1); }}>{st || 'All'}</button>)}</div>
        {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : <>
          <Table rows={q.data.data} empty={<Empty title="No rent schedules" body="Schedules appear when a lease is activated." />} columns={[
            { key: 'l', header: 'Lease', render: (r: any) => <Link className="text-brand-700 hover:underline" href={`/leases/detail/?id=${r.lease.id}`}>{r.lease.unit.property.name} · {r.lease.unit.label}</Link> },
            { key: 't', header: 'Tenant', render: (r: any) => r.lease.tenant.name }, { key: 'p', header: 'Period', render: (r: any) => fmtDate(r.periodStart) }, { key: 'd', header: 'Due', render: (r: any) => fmtDate(r.dueDate) },
            { key: 'a', header: 'Amount', render: (r: any) => fmtMoney(r.amount) }, { key: 'o', header: 'Outstanding', render: (r: any) => fmtMoney(Number(r.amount) - Number(r.paidAmount)) }, { key: 's', header: 'Status', render: (r: any) => <Badge value={r.status} /> }]} />
          <Pager meta={q.data.meta} onPage={setPage} /></>}
      </div>
    </>
  );
}
