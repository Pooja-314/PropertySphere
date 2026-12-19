'use client';
import { useState } from 'react';
import { Badge, Empty, ErrorBox, Loading, Modal, PageHeader, Pager, Table } from '@/components/ui';
import { useSession } from '@/components/providers';
import { api, fmtDateTime } from '@/lib/api';
import { useAction, useGet } from '@/lib/hooks';

export default function Inquiries() {
  const s = useSession();
  const manager = s?.user.role === 'OWNER' || s?.user.role === 'BROKER' || s?.user.role === 'ADMIN';
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [reply, setReply] = useState<any>(null);
  const [text, setText] = useState('');
  const q = useGet<any>(`/inquiries?page=${page}${status ? `&status=${status}` : ''}`);
  const respond = useAction(() => api(`/inquiries/${reply.id}/respond`, { method: 'POST', json: { response: text } }), 'Response sent');
  const close = useAction((id: string) => api(`/inquiries/${id}/close`, { method: 'POST' }), 'Inquiry closed');
  return (
    <>
      <PageHeader title={manager ? 'Leads & inquiries' : 'My inquiries'} subtitle="An inquiry never reserves a unit" />
      <div className="card">
        <div className="flex gap-2 border-b border-stone-100 p-3">{['', 'OPEN', 'RESPONDED', 'CLOSED'].map((st) => <button key={st} className={status === st ? 'btn-primary' : 'btn-secondary'} onClick={() => { setStatus(st); setPage(1); }}>{st || 'All'}</button>)}</div>
        {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : <>
          <Table rows={q.data.data} empty={<Empty title="No inquiries" />} columns={[
            { key: 'l', header: 'Listing', render: (i: any) => i.listing.title }, ...(manager ? [{ key: 't', header: 'From', render: (i: any) => <span>{i.tenant.name}<br /><span className="text-xs text-stone-500">{i.tenant.email}</span></span> }] : []),
            { key: 'm', header: 'Message', render: (i: any) => <div className="max-w-sm"><p>{i.message}</p>{i.response && <p className="mt-1 rounded bg-brand-50 p-2 text-xs text-brand-700">↳ {i.response}</p>}</div> },
            { key: 'a', header: 'Assigned', render: (i: any) => i.assignee?.name ?? '—' }, { key: 's', header: 'Status', render: (i: any) => <Badge value={i.status} /> }, { key: 'd', header: 'Received', render: (i: any) => fmtDateTime(i.createdAt) },
            { key: 'x', header: '', render: (i: any) => <div className="flex gap-2 text-xs">{manager && i.status !== 'CLOSED' && <button className="text-brand-700 underline" onClick={() => { setReply(i); setText(i.response ?? ''); }}>Respond</button>}{i.status !== 'CLOSED' && <button className="text-stone-500 underline" onClick={() => close.mutate(i.id)}>Close</button>}</div> }]} />
          <Pager meta={q.data.meta} onPage={setPage} /></>}
      </div>
      <Modal open={!!reply} title="Respond to inquiry" onClose={() => setReply(null)}>
        <p className="mb-2 text-sm text-stone-600">{reply?.message}</p>
        <label htmlFor="resp" className="label">Response</label><textarea id="resp" className="input" rows={4} value={text} onChange={(e) => setText(e.target.value)} />
        <div className="mt-3 flex justify-end"><button className="btn-primary" disabled={text.trim().length < 2 || respond.isPending} onClick={() => respond.mutate(undefined, { onSuccess: () => setReply(null) })}>Send</button></div>
      </Modal>
    </>
  );
}
