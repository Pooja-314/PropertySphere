'use client';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Badge, ErrorBox, Field, Loading, Modal, PageHeader, Table } from '@/components/ui';
import { PropertyMap } from '@/components/map';
import { useSession } from '@/components/providers';
import { api, fmtDateTime, fmtMoney } from '@/lib/api';
import { useAction, useGet } from '@/lib/hooks';

const unitSchema = z.object({ label: z.string().trim().min(1, 'Required'), bedrooms: z.coerce.number().int().min(0), bathrooms: z.coerce.number().int().min(0), areaSqft: z.coerce.number().int().positive('Must be > 0'), monthlyRent: z.coerce.number().positive('Must be > 0'), deposit: z.coerce.number().min(0), furnished: z.boolean() });

export default function PropertyDetail() {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => setId(new URLSearchParams(window.location.search).get('id')), []);
  const s = useSession();
  const q = useGet<any>(id ? `/properties/${id}` : null);
  const history = useGet<any[]>(id ? `/properties/${id}/history` : null);
  const brokers = useGet<any>(s?.user.role === 'ADMIN' ? '/admin/users?role=BROKER&pageSize=100' : null);
  const [unitOpen, setUnitOpen] = useState(false);
  const [brokerId, setBrokerId] = useState('');
  const [listing, setListing] = useState<any>(null);
  const uf = useForm<z.input<typeof unitSchema>, unknown, z.infer<typeof unitSchema>>({ resolver: zodResolver(unitSchema), defaultValues: { furnished: false, bedrooms: 2, bathrooms: 1 } });
  const addUnit = useAction((v: any) => api(`/properties/${id}/units`, { method: 'POST', json: v }), 'Unit added');
  const toggleMaint = useAction((u: any) => api(`/units/${u.id}`, { method: 'PATCH', json: { status: u.status === 'MAINTENANCE' ? 'AVAILABLE' : 'MAINTENANCE' } }), 'Unit status updated');
  const assign = useAction(() => api(`/properties/${id}/broker`, { method: 'PUT', json: { brokerId: brokerId || null } }), 'Broker assignment saved');
  const verify = useAction((decision: string) => api(`/properties/${id}/verify`, { method: 'POST', json: { decision } }), 'Verification updated');
  const createListing = useAction((v: any) => api('/listings', { method: 'POST', json: v }), 'Listing draft created — publish it from Listings');
  if (!id || q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const p = q.data;
  const isOwner = p.owners.some((o: any) => o.user.id === s?.user.id) || s?.user.role === 'ADMIN';
  return (
    <>
      <PageHeader title={p.name} subtitle={`${p.addressLine}, ${p.area}, ${p.city}`} actions={<><Badge value={p.verification} />{s?.user.role === 'ADMIN' && p.verification !== 'VERIFIED' && <button className="btn-secondary" onClick={() => verify.mutate('VERIFIED')}>Verify</button>}</>} />
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <div className="card">
            <div className="flex items-center justify-between border-b border-stone-100 px-4 py-3"><h2 className="font-medium">Units</h2><button className="btn-primary" onClick={() => setUnitOpen(true)}>Add unit</button></div>
            <Table rows={p.units} columns={[
              { key: 'l', header: 'Unit', render: (u: any) => u.label }, { key: 's', header: 'Specs', render: (u: any) => `${u.bedrooms}bd · ${u.bathrooms}ba · ${u.areaSqft} sqft${u.furnished ? ' · furnished' : ''}` },
              { key: 'r', header: 'Rent', render: (u: any) => fmtMoney(u.monthlyRent) }, { key: 'st', header: 'Status', render: (u: any) => <Badge value={u.status} /> },
              { key: 'a', header: '', render: (u: any) => <div className="flex gap-2">
                {(u.status === 'AVAILABLE' || u.status === 'MAINTENANCE') && <button className="text-xs text-brand-700 underline" onClick={() => toggleMaint.mutate(u)}>{u.status === 'MAINTENANCE' ? 'Mark available' : 'Take offline'}</button>}
                {u.status === 'AVAILABLE' && <button className="text-xs text-brand-700 underline" onClick={() => setListing({ unitId: u.id, title: `${u.bedrooms} BHK in ${p.area}, ${p.city}`, price: Number(u.monthlyRent) })}>Create listing</button>}</div> }]} />
          </div>
          <div className="card"><h2 className="border-b border-stone-100 px-4 py-3 font-medium">Property & unit history</h2>
            {history.isLoading ? <Loading /> : <Table rows={history.data ?? []} columns={[{ key: 'w', header: 'When', render: (h: any) => fmtDateTime(h.createdAt) }, { key: 'e', header: 'Entity', render: (h: any) => h.entity }, { key: 'a', header: 'Action', render: (h: any) => h.action }, { key: 'b', header: 'By', render: (h: any) => h.actor?.name ?? 'system' }]} />}
          </div>
        </div>
        <aside className="space-y-4">
          <PropertyMap pins={[{ id: p.id, lat: p.latitude, lng: p.longitude, label: p.name }]} height={220} />
          <div className="card p-4 text-sm"><h2 className="mb-2 font-medium">Ownership</h2>{p.owners.map((o: any) => <p key={o.user.id}>{o.user.name} — {o.sharePct}%{o.isPrimary && ' (primary)'}</p>)}
            <p className="mt-3 text-stone-500">Market value: {p.marketValue ? fmtMoney(p.marketValue) : 'not declared'}</p></div>
          {isOwner && <div className="card space-y-2 p-4 text-sm"><h2 className="font-medium">Assigned broker</h2><p className="text-stone-500">Current: {p.broker?.name ?? 'none'}</p>
            {brokers.data ? <select aria-label="Broker" className="input" value={brokerId} onChange={(e) => setBrokerId(e.target.value)}><option value="">No broker</option>{brokers.data.data.map((b: any) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
              : <input aria-label="Broker user ID" className="input" placeholder="Broker user ID" value={brokerId} onChange={(e) => setBrokerId(e.target.value)} />}
            <button className="btn-secondary w-full" onClick={() => assign.mutate(undefined)}>Save</button></div>}
          <div className="card p-4 text-sm"><h2 className="mb-1 font-medium">Amenities</h2><div className="flex flex-wrap gap-1">{p.amenities.map((a: string) => <Badge key={a} value={a} tone="blue" />)}</div></div>
        </aside>
      </div>
      <Modal open={unitOpen} title="Add unit" onClose={() => setUnitOpen(false)}>
        <form noValidate className="grid grid-cols-2 gap-3" onSubmit={uf.handleSubmit((v) => addUnit.mutate(v, { onSuccess: () => { setUnitOpen(false); uf.reset(); } }))}>
          {(['label', 'bedrooms', 'bathrooms', 'areaSqft', 'monthlyRent', 'deposit'] as const).map((k) => <Field key={k} label={k} htmlFor={`u-${k}`} error={uf.formState.errors[k]?.message}><input id={`u-${k}`} className="input" type={k === 'label' ? 'text' : 'number'} {...uf.register(k)} /></Field>)}
          <label className="col-span-2 flex items-center gap-2 text-sm"><input type="checkbox" {...uf.register('furnished')} />Furnished</label>
          <div className="col-span-2 flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={() => setUnitOpen(false)}>Cancel</button><button className="btn-primary" disabled={addUnit.isPending}>Add</button></div>
        </form>
      </Modal>
      <Modal open={!!listing} title="Create listing" onClose={() => setListing(null)}>
        {listing && <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); createListing.mutate(listing, { onSuccess: () => setListing(null) }); }}>
          <Field label="Title" htmlFor="l-t"><input id="l-t" className="input" minLength={5} required value={listing.title} onChange={(e) => setListing({ ...listing, title: e.target.value })} /></Field>
          <Field label="Monthly price ₹" htmlFor="l-p"><input id="l-p" type="number" min={1} required className="input" value={listing.price} onChange={(e) => setListing({ ...listing, price: Number(e.target.value) })} /></Field>
          <Field label="Description" htmlFor="l-d"><textarea id="l-d" className="input" rows={3} value={listing.description ?? ''} onChange={(e) => setListing({ ...listing, description: e.target.value })} /></Field>
          <div className="flex justify-end"><button className="btn-primary" disabled={createListing.isPending}>Create draft</button></div>
        </form>}
      </Modal>
    </>
  );
}
