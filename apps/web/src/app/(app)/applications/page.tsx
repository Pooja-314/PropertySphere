'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Confirm, Empty, ErrorBox, Loading, PageHeader, Pager, Table } from '@/components/ui';
import { useSession } from '@/components/providers';
import { api, fmtDate, fmtMoney } from '@/lib/api';
import { useAction, useGet } from '@/lib/hooks';

export default function Applications() {
  const s = useSession();
  const manager = s?.user.role === 'OWNER' || s?.user.role === 'BROKER' || s?.user.role === 'ADMIN';
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [decide, setDecide] = useState<{ id: string; status: string } | null>(null);
  const q = useGet<any>(`/applications?page=${page}${status ? `&status=${status}` : ''}`);
  const review = useAction((v: { id: string; status: string }) => api(`/applications/${v.id}/review`, { method: 'POST', json: { status: v.status } }), 'Application updated');
  const withdraw = useAction((id: string) => api(`/applications/${id}/withdraw`, { method: 'POST' }), 'Application withdrawn');
  return (
    <>
      <PageHeader title="Rental applications" subtitle="Approval reserves the unit and generates a draft lease — it does not confirm occupancy" />
      <div className="card">
        <div className="flex flex-wrap gap-2 border-b border-stone-100 p-3">{['', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'WITHDRAWN'].map((st) => <button key={st} className={status === st ? 'btn-primary' : 'btn-secondary'} onClick={() => { setStatus(st); setPage(1); }}>{st.replace('_', ' ') || 'All'}</button>)}</div>
        {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : <>
          <Table rows={q.data.data} empty={<Empty title="No applications" />} columns={[
            { key: 'u', header: 'Unit', render: (a: any) => `${a.unit.property.name} · ${a.unit.label}` }, ...(manager ? [{ key: 'ap', header: 'Applicant', render: (a: any) => a.applicant.name }] : []),
            { key: 'i', header: 'Income', render: (a: any) => <span>{fmtMoney(a.monthlyIncome)}<span className="text-xs text-stone-500"> ({(Number(a.monthlyIncome) / Number(a.unit.monthlyRent)).toFixed(1)}× rent)</span></span> },
            { key: 'm', header: 'Move-in', render: (a: any) => fmtDate(a.moveInDate) }, { key: 'd', header: 'Docs', render: (a: any) => a.documents.length },
            { key: 's', header: 'Status', render: (a: any) => <Badge value={a.status} /> },
            { key: 'x', header: '', render: (a: any) => <div className="flex flex-wrap gap-2 text-xs">
              {manager && a.status === 'SUBMITTED' && <button className="text-brand-700 underline" onClick={() => review.mutate({ id: a.id, status: 'UNDER_REVIEW' })}>Start review</button>}
              {manager && a.status === 'UNDER_REVIEW' && <><button className="text-brand-700 underline" onClick={() => setDecide({ id: a.id, status: 'APPROVED' })}>Approve</button><button className="text-red-600 underline" onClick={() => setDecide({ id: a.id, status: 'REJECTED' })}>Reject</button></>}
              {!manager && ['SUBMITTED', 'UNDER_REVIEW'].includes(a.status) && <><Link className="text-brand-700 underline" href={`/documents?applicationId=${a.id}`}>Attach docs</Link><button className="text-red-600 underline" onClick={() => withdraw.mutate(a.id)}>Withdraw</button></>}
              {a.lease && <Link className="text-brand-700 underline" href={`/leases/detail/?id=${a.lease.id}`}>Lease ({a.lease.status.replace('_', ' ').toLowerCase()})</Link>}</div> }]} />
          <Pager meta={q.data.meta} onPage={setPage} /></>}
      </div>
      <Confirm open={!!decide} title={decide?.status === 'APPROVED' ? 'Approve application?' : 'Reject application?'} danger={decide?.status === 'REJECTED'} busy={review.isPending}
        body={decide?.status === 'APPROVED' ? 'The unit becomes RESERVED and a draft lease is generated. Occupancy starts only after lease approval, tenant signature and activation.' : 'The applicant will be notified. This cannot be undone.'}
        onClose={() => setDecide(null)} onConfirm={() => review.mutate(decide!, { onSettled: () => setDecide(null) })} />
    </>
  );
}
