'use client';
import { useState } from 'react';
import { MAINTENANCE_PRIORITIES } from '@propertysphere/shared';
import { Badge, Empty, ErrorBox, Loading, Modal, PageHeader, Pager, Table } from '@/components/ui';
import { useSession } from '@/components/providers';
import { api, fmtDate, fmtMoney } from '@/lib/api';
import { useAction, useGet } from '@/lib/hooks';

export default function Maintenance() {
  const s = useSession();
  const role = s?.user.role;
  const manager = role === 'OWNER' || role === 'BROKER' || role === 'ADMIN';
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [create, setCreate] = useState(false);
  const [form, setForm] = useState({ unitId: '', title: '', description: '', priority: 'MEDIUM' });
  const [action, setAction] = useState<{ m: any; kind: 'assign' | 'resolve' | 'expense' } | null>(null);
  const [val, setVal] = useState({ text: '', amount: '' });
  const q = useGet<any>(`/maintenance?page=${page}${status ? `&status=${status}` : ''}`);
  const dash = useGet<any>(role === 'ACTIVE_TENANT' ? '/dashboard' : null);
  const fms = useGet<any>(role === 'ADMIN' ? '/admin/users?role=FACILITY_MANAGER&pageSize=100' : null);
  const raise = useAction(() => api('/maintenance', { method: 'POST', json: form }), 'Request submitted');
  const move = useAction((v: { id: string; status: string; note?: string }) => api(`/maintenance/${v.id}/status`, { method: 'POST', json: { status: v.status, note: v.note } }), 'Status updated');
  const assign = useAction((v: { id: string; managerId: string }) => api(`/maintenance/${v.id}/assign`, { method: 'POST', json: { managerId: v.managerId } }), 'Facility manager assigned');
  const expense = useAction((v: { id: string; amount: number; description: string }) => api(`/maintenance/${v.id}/expenses`, { method: 'POST', json: { amount: v.amount, description: v.description } }), 'Expense recorded');
  const units = dash.data?.leases?.filter((l: any) => l.status === 'ACTIVE').map((l: any) => l.unit) ?? [];
  const submitAction = () => {
    const m = action!.m;
    const done = { onSuccess: () => setAction(null) };
    if (action!.kind === 'assign') assign.mutate({ id: m.id, managerId: val.text }, done);
    if (action!.kind === 'resolve') move.mutate({ id: m.id, status: 'RESOLVED', note: val.text }, done);
    if (action!.kind === 'expense') expense.mutate({ id: m.id, amount: Number(val.amount), description: val.text }, done);
  };
  return (
    <>
      <PageHeader title={role === 'FACILITY_MANAGER' ? 'Work orders' : 'Maintenance'} subtitle="Prioritised requests, assignment, resolution notes and costs" actions={role === 'ACTIVE_TENANT' && <button className="btn-primary" onClick={() => { setCreate(true); setForm((f) => ({ ...f, unitId: units[0]?.id ?? '' })); }}>New request</button>} />
      <div className="card">
        <div className="flex flex-wrap gap-2 border-b border-stone-100 p-3">{['', 'OPEN', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'].map((st) => <button key={st} className={status === st ? 'btn-primary' : 'btn-secondary'} onClick={() => { setStatus(st); setPage(1); }}>{st.replace('_', ' ') || 'All'}</button>)}</div>
        {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : <>
          <Table rows={q.data.data} empty={<Empty title="No maintenance requests" />} columns={[
            { key: 'p', header: 'Priority', render: (m: any) => <Badge value={m.priority} /> },
            { key: 't', header: 'Issue', render: (m: any) => <div className="max-w-xs"><p className="font-medium">{m.title}</p><p className="text-xs text-stone-500">{m.description}</p>{m.resolutionNote && <p className="mt-1 text-xs text-brand-700">✓ {m.resolutionNote}</p>}</div> },
            { key: 'u', header: 'Unit', render: (m: any) => `${m.unit.property.name} · ${m.unit.label}` }, { key: 'a', header: 'Assignee', render: (m: any) => m.assignments[0]?.manager.name ?? '—' },
            { key: 'c', header: 'Cost', render: (m: any) => fmtMoney(m.expenses.reduce((a: number, e: any) => a + Number(e.amount), 0)) },
            { key: 's', header: 'Status', render: (m: any) => <Badge value={m.status} /> }, { key: 'd', header: 'Raised', render: (m: any) => fmtDate(m.createdAt) },
            { key: 'x', header: '', render: (m: any) => <div className="flex flex-wrap gap-2 text-xs">
              {manager && ['OPEN', 'ASSIGNED', 'IN_PROGRESS'].includes(m.status) && <button className="text-brand-700 underline" onClick={() => { setAction({ m, kind: 'assign' }); setVal({ text: '', amount: '' }); }}>Assign</button>}
              {role === 'FACILITY_MANAGER' && m.status === 'ASSIGNED' && <button className="text-brand-700 underline" onClick={() => move.mutate({ id: m.id, status: 'IN_PROGRESS' })}>Start work</button>}
              {role === 'FACILITY_MANAGER' && m.status === 'IN_PROGRESS' && <button className="text-brand-700 underline" onClick={() => { setAction({ m, kind: 'resolve' }); setVal({ text: '', amount: '' }); }}>Resolve</button>}
              {(role === 'FACILITY_MANAGER' || role === 'OWNER') && ['ASSIGNED', 'IN_PROGRESS', 'RESOLVED'].includes(m.status) && <button className="text-brand-700 underline" onClick={() => { setAction({ m, kind: 'expense' }); setVal({ text: '', amount: '' }); }}>Add cost</button>}
              {m.status === 'RESOLVED' && role !== 'FACILITY_MANAGER' && <button className="text-brand-700 underline" onClick={() => move.mutate({ id: m.id, status: 'CLOSED' })}>Close</button>}
              {['OPEN', 'ASSIGNED'].includes(m.status) && role !== 'FACILITY_MANAGER' && <button className="text-red-600 underline" onClick={() => move.mutate({ id: m.id, status: 'CANCELLED' })}>Cancel</button>}</div> }]} />
          <Pager meta={q.data.meta} onPage={setPage} /></>}
      </div>
      <Modal open={create} title="New maintenance request" onClose={() => setCreate(false)}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); raise.mutate(undefined, { onSuccess: () => setCreate(false) }); }}>
          <label className="label" htmlFor="mu">Unit</label><select id="mu" required className="input" value={form.unitId} onChange={(e) => setForm({ ...form, unitId: e.target.value })}>{units.map((u: any) => <option key={u.id} value={u.id}>{u.property.name} · {u.label}</option>)}</select>
          <label className="label" htmlFor="mt">Title</label><input id="mt" required minLength={3} className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <label className="label" htmlFor="md">Description</label><textarea id="md" required minLength={5} rows={3} className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <label className="label" htmlFor="mp">Priority</label><select id="mp" className="input" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>{MAINTENANCE_PRIORITIES.map((p) => <option key={p}>{p}</option>)}</select>
          <button className="btn-primary w-full" disabled={raise.isPending}>Submit</button>
        </form>
      </Modal>
      <Modal open={!!action} title={action?.kind === 'assign' ? 'Assign facility manager' : action?.kind === 'resolve' ? 'Resolve request' : 'Record expense'} onClose={() => setAction(null)}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submitAction(); }}>
          {action?.kind === 'assign' ? (fms.data ? <select aria-label="Facility manager" required className="input" value={val.text} onChange={(e) => setVal({ ...val, text: e.target.value })}><option value="">Select…</option>{fms.data.data.map((u: any) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
            : <input aria-label="Facility manager user ID" required className="input" placeholder="Facility manager user ID" value={val.text} onChange={(e) => setVal({ ...val, text: e.target.value })} />) :
            <><textarea aria-label={action?.kind === 'resolve' ? 'Resolution note' : 'Expense description'} required minLength={3} rows={3} className="input" placeholder={action?.kind === 'resolve' ? 'What was done?' : 'Description'} value={val.text} onChange={(e) => setVal({ ...val, text: e.target.value })} />
              {action?.kind === 'expense' && <input aria-label="Amount" type="number" step="0.01" min="0.01" required className="input" placeholder="Amount ₹" value={val.amount} onChange={(e) => setVal({ ...val, amount: e.target.value })} />}</>}
          <button className="btn-primary w-full">Save</button>
        </form>
      </Modal>
    </>
  );
}
