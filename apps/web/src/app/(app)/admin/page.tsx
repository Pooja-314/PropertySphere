'use client';
import { useState } from 'react';
import { Badge, ErrorBox, Loading, Modal, PageHeader, Pager, Table } from '@/components/ui';
import { api, fmtDateTime } from '@/lib/api';
import { useAction, useGet } from '@/lib/hooks';

export default function Admin() {
  const [tab, setTab] = useState<'users' | 'audit' | 'jobs'>('users');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false);
  const [nu, setNu] = useState({ name: '', email: '', role: 'FACILITY_MANAGER', password: '' });
  const users = useGet<any>(tab === 'users' ? `/admin/users?page=${page}` : null);
  const audit = useGet<any>(tab === 'audit' ? `/admin/audit?page=${page}` : null);
  const jobs = useGet<any>(tab === 'jobs' ? '/admin/jobs' : null);
  const toggle = useAction((u: any) => api(`/admin/users/${u.id}`, { method: 'PATCH', json: { isActive: !u.isActive } }), 'User updated');
  const create = useAction(() => api('/admin/users', { method: 'POST', json: nu }), 'User provisioned');
  const retry = useAction((id: string) => api(`/admin/jobs/${id}/retry`, { method: 'POST' }), 'Job re-queued');
  const cur = tab === 'users' ? users : tab === 'audit' ? audit : jobs;
  return (
    <>
      <PageHeader title="Administration" subtitle="Users, audit trail and background jobs" actions={tab === 'users' && <button className="btn-primary" onClick={() => setOpen(true)}>Provision user</button>} />
      <div className="mb-4 flex gap-2" role="tablist">{(['users', 'audit', 'jobs'] as const).map((t) => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'btn-primary' : 'btn-secondary'} onClick={() => { setTab(t); setPage(1); }}>{t[0].toUpperCase() + t.slice(1)}</button>)}</div>
      <div className="card">{cur.isLoading ? <Loading /> : cur.error ? <ErrorBox error={cur.error} /> : <>
        {tab === 'users' && <><Table rows={users.data.data} columns={[{ key: 'n', header: 'Name', render: (u: any) => u.name }, { key: 'e', header: 'Email', render: (u: any) => u.email }, { key: 'r', header: 'Role', render: (u: any) => <Badge value={u.role} tone="blue" /> }, { key: 's', header: 'Status', render: (u: any) => <Badge value={u.isActive ? 'ACTIVE' : 'DEACTIVATED'} tone={u.isActive ? 'green' : 'red'} /> }, { key: 'x', header: '', render: (u: any) => <button className="text-xs text-brand-700 underline" onClick={() => toggle.mutate(u)}>{u.isActive ? 'Deactivate' : 'Activate'}</button> }]} /><Pager meta={users.data.meta} onPage={setPage} /></>}
        {tab === 'audit' && <><Table rows={audit.data.data} columns={[{ key: 'w', header: 'When', render: (a: any) => fmtDateTime(a.createdAt) }, { key: 'a', header: 'Actor', render: (a: any) => a.actor?.name ?? 'system' }, { key: 'e', header: 'Entity', render: (a: any) => `${a.entity} ${a.entityId.slice(0, 8)}` }, { key: 'ac', header: 'Action', render: (a: any) => a.action }, { key: 'r', header: 'Request', render: (a: any) => <code className="text-xs">{a.requestId?.slice(0, 8) ?? ''}</code> }]} /><Pager meta={audit.data.meta} onPage={setPage} /></>}
        {tab === 'jobs' && <Table rows={jobs.data.data} columns={[{ key: 't', header: 'Type', render: (j: any) => j.type }, { key: 's', header: 'Status', render: (j: any) => <Badge value={j.status} /> }, { key: 'a', header: 'Attempts', render: (j: any) => `${j.attempts}/${j.maxAttempts}` }, { key: 'e', header: 'Last error', render: (j: any) => j.lastError ?? '' }, { key: 'r', header: 'Run at', render: (j: any) => fmtDateTime(j.runAt) }, { key: 'x', header: '', render: (j: any) => j.status === 'FAILED' && <button className="text-xs text-brand-700 underline" onClick={() => retry.mutate(j.id)}>Retry</button> }]} />}
      </>}</div>
      <Modal open={open} title="Provision user" onClose={() => setOpen(false)}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); create.mutate(undefined, { onSuccess: () => setOpen(false) }); }}>
          <input aria-label="Name" required minLength={2} className="input" placeholder="Name" value={nu.name} onChange={(e) => setNu({ ...nu, name: e.target.value })} />
          <input aria-label="Email" required type="email" className="input" placeholder="Email" value={nu.email} onChange={(e) => setNu({ ...nu, email: e.target.value })} />
          <select aria-label="Role" className="input" value={nu.role} onChange={(e) => setNu({ ...nu, role: e.target.value })}>{['FACILITY_MANAGER', 'BROKER', 'OWNER', 'ADMIN'].map((r) => <option key={r}>{r}</option>)}</select>
          <input aria-label="Temporary password" required minLength={8} type="password" className="input" placeholder="Temporary password" value={nu.password} onChange={(e) => setNu({ ...nu, password: e.target.value })} />
          <button className="btn-primary w-full" disabled={create.isPending}>Create</button>
        </form>
      </Modal>
    </>
  );
}
