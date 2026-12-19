'use client';
import { Empty, ErrorBox, Loading, PageHeader } from '@/components/ui';
import { api, fmtDateTime } from '@/lib/api';
import { useAction, useGet } from '@/lib/hooks';

export default function Notifications() {
  const q = useGet<any>('/notifications');
  const readAll = useAction(() => api('/notifications/read-all', { method: 'POST' }), 'All marked as read');
  const read = useAction((id: string) => api(`/notifications/${id}/read`, { method: 'POST' }));
  return (
    <>
      <PageHeader title="Notifications" actions={<button className="btn-secondary" onClick={() => readAll.mutate(undefined)}>Mark all read</button>} />
      <div className="card divide-y divide-stone-100">{q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : q.data.data.length === 0 ? <Empty title="You're all caught up" /> :
        q.data.data.map((n: any) => (
          <button key={n.id} onClick={() => !n.readAt && read.mutate(n.id)} className={`flex w-full items-start gap-3 px-4 py-3 text-left ${n.readAt ? 'opacity-60' : ''}`}>
            <span className={`mt-1.5 h-2 w-2 rounded-full ${n.readAt ? 'bg-stone-300' : 'bg-accent'}`} aria-hidden />
            <span className="flex-1"><span className="block font-medium">{n.title}</span><span className="block text-sm text-stone-500">{n.body}</span></span>
            <span className="text-xs text-stone-400">{fmtDateTime(n.createdAt)}</span>
          </button>))}
      </div>
    </>
  );
}
