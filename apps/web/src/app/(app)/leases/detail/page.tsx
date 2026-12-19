'use client';
import { useEffect, useState } from 'react';
import { Badge, Confirm, ErrorBox, Loading, Modal, PageHeader, Stat, Table } from '@/components/ui';
import { useSession } from '@/components/providers';
import { api, fmtDate, fmtDateTime, fmtMoney, newIdempotencyKey } from '@/lib/api';
import { useAction, useGet } from '@/lib/hooks';

const STEPS = ['DRAFT', 'PENDING_SIGNATURE', 'SIGNED', 'ACTIVE'];

export default function LeaseDetail() {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => setId(new URLSearchParams(window.location.search).get('id')), []);
  const s = useSession();
  const q = useGet<any>(id ? `/leases/${id}` : null);
  const [confirm, setConfirm] = useState<'activate' | 'terminate' | null>(null);
  const [note, setNote] = useState('');
  const [occ, setOcc] = useState({ name: '', relation: '' });
  const [pay, setPay] = useState<any>(null);
  const run = (path: string, json: unknown) => api(`/leases/${id}/${path}`, { method: 'POST', json });
  const approve = useAction(() => run('approve', {}), 'Lease approved and sent for sandbox e-signature');
  const sign = useAction(() => run('sign', { consent: true }), 'Lease signed (sandbox, not legally binding)');
  const activate = useAction(() => run('activate', {}), 'Lease activated — rent schedule and deposit created');
  const renew = useAction(() => run('renew', { months: 12 }), 'Renewal draft created');
  const terminate = useAction(() => run('terminate', { note }), 'Lease terminated');
  const addOcc = useAction(() => run('occupants', occ), 'Occupant added');
  // One idempotency key per payment dialog: retries/double clicks cannot double-charge.
  const payNow = useAction(() => api('/payments', { method: 'POST', headers: { 'Idempotency-Key': pay.key }, json: { scheduleId: pay.id, amount: Number(pay.amount) } }), 'Payment processed (sandbox)');
  if (!id || q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const l = q.data;
  const role = s?.user.role;
  const isOwner = role === 'OWNER' || role === 'ADMIN';
  const isTenant = l.tenant.id === s?.user.id;
  const outstanding = l.schedules.filter((r: any) => r.status !== 'CANCELLED' && new Date(r.dueDate) <= new Date()).reduce((a: number, r: any) => a + Number(r.amount) - Number(r.paidAmount), 0);
  return (
    <>
      <PageHeader title={`${l.unit.property.name} · ${l.unit.label}`} subtitle={`${l.tenant.name} · ${fmtDate(l.startDate)} – ${fmtDate(l.endDate)}`} actions={<Badge value={l.status} />} />
      <ol aria-label="Lease progress" className="mb-6 grid grid-cols-4 gap-2">{STEPS.map((st, i) => { const done = STEPS.indexOf(l.status) >= i || ['RENEWED', 'EXPIRED'].includes(l.status); return <li key={st} className={`rounded-lg px-3 py-2 text-xs font-medium ${done ? 'bg-brand-600 text-white' : 'bg-white text-stone-500 ring-1 ring-stone-200'}`}>{i + 1}. {st.replace('_', ' ')}</li>; })}</ol>
      <div className="mb-6 flex flex-wrap gap-2">
        {isOwner && l.status === 'DRAFT' && <button className="btn-primary" onClick={() => approve.mutate(undefined)}>Approve & send for signature</button>}
        {isTenant && l.status === 'PENDING_SIGNATURE' && <button className="btn-primary" onClick={() => sign.mutate(undefined)}>I agree — sign lease (sandbox)</button>}
        {isOwner && l.status === 'SIGNED' && <button className="btn-primary" onClick={() => setConfirm('activate')}>Activate lease</button>}
        {(isOwner || role === 'BROKER') && l.status === 'ACTIVE' && <button className="btn-secondary" onClick={() => renew.mutate(undefined)}>Create renewal</button>}
        {isOwner && ['DRAFT', 'PENDING_SIGNATURE', 'SIGNED', 'ACTIVE'].includes(l.status) && <button className="btn-danger" onClick={() => setConfirm('terminate')}>{l.status === 'ACTIVE' ? 'Terminate' : 'Cancel lease'}</button>}
      </div>
      <div className="mb-6 grid gap-4 sm:grid-cols-4">
        <Stat label="Monthly rent" value={fmtMoney(l.monthlyRent)} hint={`Due on day ${l.dueDay}`} />
        <Stat label="Deposit" value={fmtMoney(l.depositAmount)} hint={l.deposit ? l.deposit.status : 'Recorded on activation'} />
        <Stat label="Outstanding (due to date)" value={fmtMoney(outstanding)} tone={l.schedules.some((r: any) => r.status === 'OVERDUE') ? 'warn' : undefined} />
        <Stat label="E-signature" value={l.signedAt ? 'Signed' : '—'} hint={l.esignEnvelopeId ? `Sandbox envelope ${l.esignEnvelopeId}` : 'Not sent'} />
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="card"><h2 className="border-b border-stone-100 px-4 py-3 font-medium">Rent schedule</h2>
          <Table rows={l.schedules} empty={<p className="p-4 text-sm text-stone-500">Generated when the lease is activated.</p>} columns={[
            { key: 'p', header: 'Period', render: (r: any) => fmtDate(r.periodStart) }, { key: 'd', header: 'Due', render: (r: any) => fmtDate(r.dueDate) },
            { key: 'a', header: 'Amount', render: (r: any) => fmtMoney(r.amount) }, { key: 'pd', header: 'Paid', render: (r: any) => fmtMoney(r.paidAmount) }, { key: 's', header: 'Status', render: (r: any) => <Badge value={r.status} /> },
            { key: 'x', header: '', render: (r: any) => isTenant && ['DUE', 'PARTIAL', 'OVERDUE'].includes(r.status) ? <button className="text-xs text-brand-700 underline" onClick={() => setPay({ id: r.id, amount: (Number(r.amount) - Number(r.paidAmount)).toFixed(2), key: newIdempotencyKey() })}>Pay</button> : null }]} />
        </div>
        <aside className="space-y-4">
          <div className="card p-4 text-sm"><h2 className="mb-2 font-medium">Occupants</h2>{l.occupants.length ? l.occupants.map((o: any) => <p key={o.id}>{o.name} <span className="text-stone-500">({o.relation})</span></p>) : <p className="text-stone-500">Only the primary tenant.</p>}
            {['DRAFT', 'PENDING_SIGNATURE', 'SIGNED', 'ACTIVE'].includes(l.status) && <form className="mt-3 flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); addOcc.mutate(undefined, { onSuccess: () => setOcc({ name: '', relation: '' }) }); }}>
              <input aria-label="Occupant name" required minLength={2} className="input" placeholder="Name" value={occ.name} onChange={(e) => setOcc({ ...occ, name: e.target.value })} />
              <input aria-label="Relation" required minLength={2} className="input" placeholder="Relation" value={occ.relation} onChange={(e) => setOcc({ ...occ, relation: e.target.value })} />
              <button className="btn-secondary">Add occupant</button></form>}</div>
          <div className="card p-4 text-sm"><h2 className="mb-2 font-medium">Documents</h2>{l.documents.length ? l.documents.map((d: any) => <p key={d.id}>{d.filename} · {d.category}</p>) : <p className="text-stone-500">None uploaded.</p>}</div>
          <div className="card p-4 text-sm"><h2 className="mb-2 font-medium">Audit trail</h2><ul className="space-y-1">{l.history.map((h: any) => <li key={h.id}><span className="text-stone-500">{fmtDateTime(h.createdAt)}</span> — {h.action}</li>)}</ul></div>
        </aside>
      </div>
      <Confirm open={confirm === 'activate'} title="Activate lease?" body="Locks the unit, verifies there is no overlapping active lease, creates the rent schedule and records the deposit." busy={activate.isPending} onClose={() => setConfirm(null)} onConfirm={() => activate.mutate(undefined, { onSettled: () => setConfirm(null) })} />
      <Modal open={confirm === 'terminate'} title="Terminate lease" onClose={() => setConfirm(null)}>
        <label className="label" htmlFor="tn">Reason (required)</label><textarea id="tn" className="input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        <p className="mt-2 text-xs text-stone-500">Future unpaid rent periods are cancelled; earlier arrears remain collectible.</p>
        <div className="mt-3 flex justify-end"><button className="btn-danger" disabled={note.trim().length < 3 || terminate.isPending} onClick={() => terminate.mutate(undefined, { onSettled: () => setConfirm(null) })}>Terminate</button></div>
      </Modal>
      <Modal open={!!pay} title="Pay rent (sandbox)" onClose={() => setPay(null)}>
        {pay && <form onSubmit={(e) => { e.preventDefault(); payNow.mutate(undefined, { onSuccess: () => setPay(null) }); }} className="space-y-3">
          <label className="label" htmlFor="amt">Amount ₹</label><input id="amt" type="number" step="0.01" min="0.01" max={pay.amount} required className="input" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} />
          <p className="text-xs text-stone-500">Sandbox gateway: no real money moves. Amounts ending in .13 simulate a decline.</p>
          <button className="btn-primary w-full" disabled={payNow.isPending}>{payNow.isPending ? 'Processing…' : 'Pay now'}</button></form>}
      </Modal>
    </>
  );
}
