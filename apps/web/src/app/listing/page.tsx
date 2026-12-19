'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { PublicNav } from '@/components/public-nav';
import { PropertyMap } from '@/components/map';
import { Badge, ErrorBox, Field, Loading } from '@/components/ui';
import { useSession } from '@/components/providers';
import { api, fmtDateTime, fmtMoney } from '@/lib/api';
import { useAction, useGet } from '@/lib/hooks';

const appSchema = z.object({ monthlyIncome: z.coerce.number().min(0, 'Must be positive'), occupants: z.coerce.number().int().min(1).max(20), moveInDate: z.string().min(1, 'Pick a date'), message: z.string().max(2000).optional() });

export default function ListingPage() {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => setId(new URLSearchParams(window.location.search).get('id')), []);
  const s = useSession();
  const isTenant = s?.user.role === 'PROSPECTIVE_TENANT' || s?.user.role === 'ACTIVE_TENANT';
  const q = useGet<any>(id ? `/listings/public/${id}` : null);
  const [date, setDate] = useState(() => new Date(Date.now() + 864e5).toISOString().slice(0, 10));
  const slots = useGet<any>(id && isTenant ? `/visits/availability?listingId=${id}&date=${date}` : null);
  const [msg, setMsg] = useState('');
  const inquire = useAction(() => api('/inquiries', { method: 'POST', json: { listingId: id, message: msg } }), 'Inquiry sent to the owner/broker');
  const book = useAction((at: string) => api('/visits', { method: 'POST', json: { listingId: id, scheduledAt: at } }), 'Visit requested — you will be notified on confirmation');
  const apply = useAction((v: z.infer<typeof appSchema>) => api('/applications', { method: 'POST', json: { ...v, unitId: q.data.unit.id } }), 'Application submitted. This is not a reservation until approved.');
  const form = useForm<z.input<typeof appSchema>, unknown, z.infer<typeof appSchema>>({ resolver: zodResolver(appSchema), defaultValues: { occupants: 1 } });
  const pins = useMemo(() => (q.data ? [{ id: q.data.id, lat: q.data.unit.property.latitude, lng: q.data.unit.property.longitude, label: q.data.unit.property.name }] : []), [q.data]);

  if (!id || q.isLoading) return <><PublicNav /><Loading /></>;
  if (q.error) return <><PublicNav /><div className="mx-auto max-w-3xl p-6"><ErrorBox error={q.error} /></div></>;
  const l = q.data, p = l.unit.property;
  return (
    <><PublicNav />
      <main id="main" className="mx-auto grid max-w-7xl gap-6 px-6 py-8 lg:grid-cols-[1fr_380px]">
        <article className="space-y-6">
          <div className="card overflow-hidden">
            <div className="h-56 bg-gradient-to-br from-brand-100 via-brand-50 to-sand" />
            <div className="p-6">
              <div className="flex flex-wrap gap-2">{p.verification === 'VERIFIED' && <Badge value="VERIFIED" />}<Badge value={l.unit.status} />{l.featured && <Badge value="FEATURED" tone="amber" />}</div>
              <h1 className="mt-3 text-2xl font-semibold">{l.title}</h1>
              <p className="text-stone-500">{p.addressLine}, {p.area}, {p.city}</p>
              <dl className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
                {[['Rent', `${fmtMoney(l.price)}/mo`], ['Deposit', fmtMoney(l.unit.deposit)], ['Layout', `${l.unit.bedrooms} bd · ${l.unit.bathrooms} ba`], ['Area', `${l.unit.areaSqft} sqft`]].map(([k, v]) => <div key={k}><dt className="label">{k}</dt><dd className="font-medium">{v}</dd></div>)}
              </dl>
              <p className="mt-6 text-sm leading-relaxed text-stone-700">{l.description}</p>
              <div className="mt-4 flex flex-wrap gap-1.5">{p.amenities.map((a: string) => <Badge key={a} value={a} tone="blue" />)}</div>
            </div>
          </div>
          <PropertyMap pins={pins} height={280} />
        </article>
        <aside className="space-y-4">
          {!isTenant ? (
            <div className="card p-5 text-sm"><p className="font-medium">Interested?</p><p className="mt-1 text-stone-500">Sign in as a tenant to send inquiries, book visits and apply.</p><Link href={`/login?next=/listing/?id=${id}`} className="btn-primary mt-4 w-full">Sign in</Link></div>
          ) : (<>
            <div className="card space-y-3 p-5">
              <h2 className="font-medium">Ask a question</h2>
              <label htmlFor="msg" className="sr-only">Message</label>
              <textarea id="msg" className="input" rows={3} value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="Is parking included?" />
              <button className="btn-secondary w-full" disabled={msg.trim().length < 5 || inquire.isPending} onClick={() => inquire.mutate(undefined, { onSuccess: () => setMsg('') })}>Send inquiry</button>
            </div>
            <div className="card space-y-3 p-5">
              <h2 className="font-medium">Book a site visit</h2>
              <input aria-label="Visit date" type="date" className="input" value={date} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setDate(e.target.value)} />
              {slots.isLoading ? <Loading label="Checking availability…" /> : slots.data?.slots.length ? (
                <div className="grid grid-cols-3 gap-1.5">{slots.data.slots.map((t: string) => <button key={t} className="btn-secondary px-2 py-1 text-xs" disabled={book.isPending} onClick={() => book.mutate(t)}>{new Date(t).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })}</button>)}</div>
              ) : <p className="text-sm text-stone-500">No free slots on this date.</p>}
              <p className="text-xs text-stone-400">Times in UTC. Booking requests a slot; the broker confirms it.{slots.data?.slots[0] && ` Next: ${fmtDateTime(slots.data.slots[0])}`}</p>
            </div>
            <form className="card space-y-3 p-5" noValidate onSubmit={form.handleSubmit((v) => apply.mutate(v))}>
              <h2 className="font-medium">Apply for this unit</h2>
              <Field label="Monthly income (₹)" htmlFor="inc" error={form.formState.errors.monthlyIncome?.message}><input id="inc" type="number" className="input" {...form.register('monthlyIncome')} /></Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Occupants" htmlFor="occ" error={form.formState.errors.occupants?.message}><input id="occ" type="number" className="input" {...form.register('occupants')} /></Field>
                <Field label="Move-in" htmlFor="mi" error={form.formState.errors.moveInDate?.message}><input id="mi" type="date" className="input" {...form.register('moveInDate')} /></Field>
              </div>
              <Field label="Note to owner" htmlFor="note"><textarea id="note" rows={2} className="input" {...form.register('message')} /></Field>
              <button className="btn-primary w-full" disabled={apply.isPending}>Submit application</button>
              <p className="text-xs text-stone-400">Submitting does not reserve the unit. Upload ID/income proof from Documents after submitting.</p>
            </form>
          </>)}
        </aside>
      </main>
    </>
  );
}
