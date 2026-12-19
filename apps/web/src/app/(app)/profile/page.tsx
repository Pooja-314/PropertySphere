'use client';
import { useEffect, useState } from 'react';
import { ROLE_LABEL, type Role } from '@propertysphere/shared';
import { ErrorBox, Loading, PageHeader } from '@/components/ui';
import { api, session } from '@/lib/api';
import { useAction, useGet } from '@/lib/hooks';

export default function Profile() {
  const q = useGet<any>('/auth/me');
  const [form, setForm] = useState({ name: '', phone: '' });
  useEffect(() => { if (q.data) setForm({ name: q.data.name, phone: q.data.phone ?? '' }); }, [q.data]);
  const save = useAction(async () => { const u = await api('/auth/me', { method: 'PATCH', json: form }); const s = session.get(); if (s) session.set({ ...s, user: { ...s.user, name: u.name } }); }, 'Profile saved');
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  return (
    <>
      <PageHeader title="Profile & settings" />
      <form className="card max-w-lg space-y-4 p-6" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
        <p className="text-sm text-stone-500">{q.data.email} · {ROLE_LABEL[q.data.role as Role]}</p>
        <div><label className="label" htmlFor="pn">Name</label><input id="pn" className="input" required minLength={2} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
        <div><label className="label" htmlFor="pp">Phone</label><input id="pp" className="input" maxLength={20} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
        <button className="btn-primary" disabled={save.isPending}>Save changes</button>
        <p className="text-xs text-stone-500">Role changes (e.g. becoming an active tenant) take effect at the next token refresh, within 15 minutes, or on next sign-in.</p>
      </form>
    </>
  );
}
