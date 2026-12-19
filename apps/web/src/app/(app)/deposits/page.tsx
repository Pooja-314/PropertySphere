'use client';
import { useState } from 'react';
import { Badge, Empty, ErrorBox, Loading, Modal, PageHeader, Table } from '@/components/ui';
import { api, fmtMoney } from '@/lib/api';
import { useAction, useGet } from '@/lib/hooks';

export default function Deposits() {
  const q = useGet<any>('/deposits');
  const [act, setAct] = useState<{ d: any; kind: 'deductions' | 'refund' } | null>(null);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const run = useAction(() => api(`/deposits/${act!.d.id}/${act!.kind}`, { method: 'POST', json: act!.kind === 'refund' ? { amount: Number(amount) } : { amount: Number(amount), reason } }), act?.kind === 'refund' ? 'Refund recorded' : 'Deduction recorded');
  return (
    <>
      <PageHeader title="Security deposits" subtitle="Recording, deductions, refunds and reconciliation" />
      <div className="card">{q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> :
        <Table rows={q.data.data} empty={<Empty title="No deposits" body="Deposits are recorded when a lease is activated." />} columns={[
          { key: 'l', header: 'Lease', render: (d: any) => `${d.lease.unit.property.name} · ${d.lease.unit.label}` }, { key: 't', header: 'Tenant', render: (d: any) => d.lease.tenant.name },
          { key: 'a', header: 'Held', render: (d: any) => fmtMoney(d.amount) }, { key: 'x', header: 'Deducted', render: (d: any) => <span title={d.deductions.map((x: any) => `${x.reason}: ${x.amount}`).join('\n')}>{fmtMoney(d.deducted)}</span> },
          { key: 'r', header: 'Refunded', render: (d: any) => fmtMoney(d.refundedAmount) }, { key: 'b', header: 'Balance', render: (d: any) => <b>{fmtMoney(d.balance)}</b> }, { key: 's', header: 'Status', render: (d: any) => <><Badge value={d.status} /> <Badge value={`LEASE ${d.lease.status}`} tone="gray" /></> },
          { key: 'o', header: '', render: (d: any) => d.balance > 0 && <div className="flex gap-2 text-xs"><button className="text-brand-700 underline" onClick={() => { setAct({ d, kind: 'deductions' }); setAmount(''); setReason(''); }}>Deduct</button>{!['ACTIVE', 'DRAFT', 'PENDING_SIGNATURE', 'SIGNED'].includes(d.lease.status) && <button className="text-brand-700 underline" onClick={() => { setAct({ d, kind: 'refund' }); setAmount(String(d.balance)); }}>Refund</button>}</div> }]} />}
      </div>
      <Modal open={!!act} title={act?.kind === 'refund' ? 'Record refund' : 'Record deduction'} onClose={() => setAct(null)}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run.mutate(undefined, { onSuccess: () => setAct(null) }); }}>
          <label className="label" htmlFor="da">Amount ₹ (max {act && fmtMoney(act.d.balance)})</label><input id="da" type="number" step="0.01" min="0.01" max={act?.d.balance} required className="input" value={amount} onChange={(e) => setAmount(e.target.value)} />
          {act?.kind === 'deductions' && <><label className="label" htmlFor="dr">Reason</label><input id="dr" required minLength={3} className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></>}
          <button className="btn-primary w-full" disabled={run.isPending}>Save</button>
        </form>
      </Modal>
    </>
  );
}
