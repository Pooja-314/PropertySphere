'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AMENITIES, PROPERTY_TYPES } from '@propertysphere/shared';
import { Badge, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Pager, Table } from '@/components/ui';
import { useSession } from '@/components/providers';
import { api } from '@/lib/api';
import { useAction, useGet } from '@/lib/hooks';

const schema = z.object({
  name: z.string().trim().min(3, 'At least 3 characters'), type: z.enum(PROPERTY_TYPES), addressLine: z.string().trim().min(3, 'Required'),
  city: z.string().trim().min(2, 'Required'), area: z.string().trim().min(2, 'Required'),
  latitude: z.union([z.literal(''), z.coerce.number().min(-90).max(90)]), longitude: z.union([z.literal(''), z.coerce.number().min(-180).max(180)]),
  marketValue: z.union([z.literal(''), z.coerce.number().positive()]), amenities: z.array(z.string()), description: z.string().max(5000).optional(),
});
type F = z.infer<typeof schema>;

export default function Properties() {
  const s = useSession();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const q = useGet<any>(`/properties?page=${page}&q=${encodeURIComponent(search)}`);
  const form = useForm<z.input<typeof schema>, unknown, F>({ resolver: zodResolver(schema), defaultValues: { type: 'APARTMENT', amenities: [], latitude: '', longitude: '', marketValue: '' } });
  const create = useAction((v: F) => api('/properties', { method: 'POST', json: { ...v, latitude: v.latitude === '' ? undefined : v.latitude, longitude: v.longitude === '' ? undefined : v.longitude, marketValue: v.marketValue === '' ? undefined : v.marketValue } }), 'Property registered');
  const canCreate = s?.user.role === 'OWNER' || s?.user.role === 'ADMIN';
  const e = form.formState.errors;
  return (
    <>
      <PageHeader title="Properties" subtitle="Portfolio, ownership and verification" actions={canCreate && <button className="btn-primary" onClick={() => setOpen(true)}>Register property</button>} />
      <div className="card">
        <div className="border-b border-stone-100 p-3"><label htmlFor="ps" className="sr-only">Search properties</label><input id="ps" className="input max-w-xs" placeholder="Search by name…" value={search} onChange={(ev) => { setSearch(ev.target.value); setPage(1); }} /></div>
        {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : (
          <><Table rows={q.data.data} empty={<Empty title="No properties yet" body={canCreate ? 'Register your first property to start listing units.' : 'Properties assigned to you will appear here.'} />} columns={[
            { key: 'n', header: 'Property', render: (p: any) => <Link className="font-medium text-brand-700 hover:underline" href={`/properties/detail/?id=${p.id}`}>{p.name}</Link> },
            { key: 'l', header: 'Location', render: (p: any) => `${p.area}, ${p.city}` }, { key: 't', header: 'Type', render: (p: any) => p.type },
            { key: 'u', header: 'Units', render: (p: any) => `${p.units.filter((u: any) => u.status === 'OCCUPIED').length}/${p.units.length} occupied` },
            { key: 'b', header: 'Broker', render: (p: any) => p.broker?.name ?? '—' },
            { key: 'v', header: 'Verification', render: (p: any) => <Badge value={p.verification} /> }]} />
            <Pager meta={q.data.meta} onPage={setPage} /></>
        )}
      </div>
      <Modal open={open} title="Register property" onClose={() => setOpen(false)}>
        <form noValidate className="grid grid-cols-2 gap-3" onSubmit={form.handleSubmit((v) => create.mutate(v, { onSuccess: () => { setOpen(false); form.reset(); } }))}>
          <div className="col-span-2"><Field label="Name" htmlFor="p-n" error={e.name?.message}><input id="p-n" className="input" {...form.register('name')} /></Field></div>
          <Field label="Type" htmlFor="p-t"><select id="p-t" className="input" {...form.register('type')}>{PROPERTY_TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
          <Field label="Market value ₹ (optional)" htmlFor="p-mv" error={e.marketValue?.message}><input id="p-mv" type="number" className="input" {...form.register('marketValue')} /></Field>
          <div className="col-span-2"><Field label="Address" htmlFor="p-a" error={e.addressLine?.message}><input id="p-a" className="input" {...form.register('addressLine')} /></Field></div>
          <Field label="City" htmlFor="p-c" error={e.city?.message}><input id="p-c" className="input" {...form.register('city')} /></Field>
          <Field label="Area" htmlFor="p-ar" error={e.area?.message}><input id="p-ar" className="input" {...form.register('area')} /></Field>
          <Field label="Latitude" htmlFor="p-lat" error={e.latitude?.message}><input id="p-lat" className="input" placeholder="auto (OpenStreetMap)" {...form.register('latitude')} /></Field>
          <Field label="Longitude" htmlFor="p-lng" error={e.longitude?.message}><input id="p-lng" className="input" placeholder="auto (OpenStreetMap)" {...form.register('longitude')} /></Field>
          <fieldset className="col-span-2"><legend className="label">Amenities</legend><div className="flex flex-wrap gap-2">{AMENITIES.map((a) => <label key={a} className="flex items-center gap-1 text-sm"><input type="checkbox" value={a} {...form.register('amenities')} />{a}</label>)}</div></fieldset>
          <p className="col-span-2 text-xs text-stone-500">Leave coordinates empty to geocode the address with OpenStreetMap Nominatim.</p>
          <div className="col-span-2 flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={() => setOpen(false)}>Cancel</button><button className="btn-primary" disabled={create.isPending}>Save</button></div>
        </form>
      </Modal>
    </>
  );
}
