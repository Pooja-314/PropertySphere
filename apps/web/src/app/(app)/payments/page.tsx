'use client';
import { useState } from 'react';
import { Badge, Empty, ErrorBox, Loading, PageHeader, Pager, Table } from '@/components/ui';
import { useSession } from '@/components/providers';
import { api, fmtDate, fmtDateTime, fmtMoney } from '@/lib/api';
import { useAction, useGet } from '@/lib/hooks';

export default function Payments() {
  const s = useSession();
  const [page, setPage] = useState(1);
  const q = useGet<any>(`/payments?page=${page}`);
  const canRecon = s?.user.role === 'OWNER' || s?.user.role === 'ADMIN';
  const recon = useGet<any>(canRecon ? '/payments/reconciliation' : null);
  const repair = useAction((id: string) => api(`/payments/reconciliation/${id}/repair`, { method: 'POST' }), 'Schedule recomputed from the payment ledger');
  return (
    <>
      <PageHeader title="Payments" subtitle="Sandbox gateway · idempotent · reconciled against the ledger" />
      {canRecon && recon.data && (
        <div className={`mb-6 rounded-xl border p-4 text-sm ${recon.data.ok ? 'border-emerald-200 bg-emerald-50' : 'border-red-200 bg-red-50'}`} role="status">
          <p className="font-medium">{recon.data.ok ? `Reconciled: ${recon.data.checkedSchedules} schedules match the payment ledger.` : `${recon.data.mismatches.length} mismatches, ${recon.data.stalePending.length} stale pending payments`}</p>
          {recon.data.mismatches.map((m: any) => <p key={m.scheduleId} className="mt-1">Schedule {m.scheduleId.slice(0, 8)}: recorded {fmtMoney(m.recorded)} vs ledger {fmtMoney(m.fromPayments)} {s?.user.role === 'ADMIN' && <button className="ml-2 underline" onClick={() => repair.mutate(m.scheduleId)}>Repair</button>}</p>)}
        </div>)}
      <div className="card">{q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : <>
        <Table rows={q.data.data} empty={<Empty title="No payments yet" />} columns={[
          { key: 'd', header: 'Date', render: (p: any) => fmtDateTime(p.createdAt) }, { key: 'pr', header: 'Period', render: (p: any) => fmtDate(p.schedule?.periodStart) }, { key: 'py', header: 'Payer', render: (p: any) => p.payer.name },
          { key: 'a', header: 'Amount', render: (p: any) => fmtMoney(p.amount) }, { key: 's', header: 'Status', render: (p: any) => <Badge value={p.status} /> },
          { key: 'r', header: 'Reference', render: (p: any) => <code className="text-xs">{p.providerRef ?? '—'}</code> }, { key: 'f', header: 'Note', render: (p: any) => p.failureReason ?? '' }]} />
        <Pager meta={q.data.meta} onPage={setPage} /></>}
      </div>
    </>
  );
}
