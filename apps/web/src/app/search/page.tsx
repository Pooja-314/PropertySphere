'use client';
import { useEffect, useMemo, useState } from 'react';
import { AMENITIES, PROPERTY_TYPES } from '@propertysphere/shared';
import { PublicNav } from '@/components/public-nav';
import { ListingCard } from '@/components/listing-card';
import { PropertyMap } from '@/components/map';
import { Empty, ErrorBox, Loading, Pager } from '@/components/ui';
import { useGet } from '@/lib/hooks';

const init = { city: '', area: '', type: '', minPrice: '', maxPrice: '', bedrooms: '', bathrooms: '', amenities: [] as string[], sort: 'newest', lat: '', lng: '', radiusKm: '', page: 1 };

export default function SearchPage() {
  const [f, setF] = useState(init);
  const [applied, setApplied] = useState(init);
  useEffect(() => { const c = new URLSearchParams(window.location.search).get('city'); if (c) { setF((x) => ({ ...x, city: c })); setApplied((x) => ({ ...x, city: c })); } }, []);
  const qs = useMemo(() => {
    const p = new URLSearchParams();
    Object.entries(applied).forEach(([k, v]) => { if (Array.isArray(v) ? v.length : v !== '') p.set(k, Array.isArray(v) ? v.join(',') : String(v)); });
    return p.toString();
  }, [applied]);
  const q = useGet<any>(`/listings/search?${qs}`);
  const pins = useMemo(() => (q.data?.data ?? []).map((l: any) => ({ id: l.id, lat: l.unit.property.latitude, lng: l.unit.property.longitude, label: `${l.title} · ₹${Number(l.price).toLocaleString('en-IN')}`, href: `/listing/?id=${l.id}` })), [q.data]);
  const set = (k: keyof typeof init, v: any) => setF((x) => ({ ...x, [k]: v }));
  const nearMe = () => navigator.geolocation?.getCurrentPosition((pos) => { const n = { ...f, lat: pos.coords.latitude.toFixed(5), lng: pos.coords.longitude.toFixed(5), radiusKm: f.radiusKm || '10', sort: 'distance', page: 1 }; setF(n); setApplied(n); });

  return (
    <><PublicNav />
      <main id="main" className="mx-auto grid max-w-7xl gap-6 px-6 py-8 lg:grid-cols-[280px_1fr]">
        <form aria-label="Search filters" className="card h-fit space-y-3 p-4" onSubmit={(e) => { e.preventDefault(); setApplied({ ...f, page: 1 }); }}>
          <h1 className="font-semibold">Filters</h1>
          <div><label className="label" htmlFor="f-city">City</label><input id="f-city" className="input" value={f.city} onChange={(e) => set('city', e.target.value)} /></div>
          <div><label className="label" htmlFor="f-area">Area / locality</label><input id="f-area" className="input" value={f.area} onChange={(e) => set('area', e.target.value)} /></div>
          <div><label className="label" htmlFor="f-type">Property type</label><select id="f-type" className="input" value={f.type} onChange={(e) => set('type', e.target.value)}><option value="">Any</option>{PROPERTY_TYPES.map((t) => <option key={t}>{t}</option>)}</select></div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="label" htmlFor="f-min">Min ₹</label><input id="f-min" type="number" min={0} className="input" value={f.minPrice} onChange={(e) => set('minPrice', e.target.value)} /></div>
            <div><label className="label" htmlFor="f-max">Max ₹</label><input id="f-max" type="number" min={0} className="input" value={f.maxPrice} onChange={(e) => set('maxPrice', e.target.value)} /></div>
            <div><label className="label" htmlFor="f-bed">Beds ≥</label><input id="f-bed" type="number" min={0} className="input" value={f.bedrooms} onChange={(e) => set('bedrooms', e.target.value)} /></div>
            <div><label className="label" htmlFor="f-bath">Baths ≥</label><input id="f-bath" type="number" min={0} className="input" value={f.bathrooms} onChange={(e) => set('bathrooms', e.target.value)} /></div>
          </div>
          <fieldset><legend className="label">Amenities</legend><div className="flex flex-wrap gap-1.5">{AMENITIES.map((a) => (
            <label key={a} className={`cursor-pointer rounded-full border px-2.5 py-1 text-xs ${f.amenities.includes(a) ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-stone-300'}`}>
              <input type="checkbox" className="sr-only" checked={f.amenities.includes(a)} onChange={() => set('amenities', f.amenities.includes(a) ? f.amenities.filter((x) => x !== a) : [...f.amenities, a])} />{a}</label>))}</div></fieldset>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="label" htmlFor="f-r">Radius km</label><input id="f-r" type="number" min={1} max={100} className="input" value={f.radiusKm} onChange={(e) => set('radiusKm', e.target.value)} /></div>
            <div className="flex items-end"><button type="button" className="btn-secondary w-full" onClick={nearMe}>Near me</button></div>
          </div>
          <div><label className="label" htmlFor="f-sort">Sort</label><select id="f-sort" className="input" value={f.sort} onChange={(e) => set('sort', e.target.value)}><option value="newest">Newest / featured</option><option value="price_asc">Price: low to high</option><option value="price_desc">Price: high to low</option>{f.lat && <option value="distance">Distance</option>}</select></div>
          <div className="flex gap-2"><button className="btn-primary flex-1">Apply</button><button type="button" className="btn-secondary" onClick={() => { setF(init); setApplied(init); }}>Reset</button></div>
        </form>
        <section aria-label="Results" className="space-y-4">
          {q.data?.geo && <p className="text-xs text-stone-500">Geospatial search within {q.data.geo.radiusKm} km · engine: {q.data.geo.engine}</p>}
          <PropertyMap pins={pins} />
          {q.isLoading ? <Loading label="Searching listings…" /> : q.error ? <ErrorBox error={q.error} onRetry={() => q.refetch()} /> : q.data.data.length === 0 ?
            <div className="card"><Empty title="No homes match these filters" body="Try widening the price range or removing amenities." /></div> :
            <><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{q.data.data.map((l: any) => <ListingCard key={l.id} l={l} />)}</div><div className="card"><Pager meta={q.data.meta} onPage={(p) => setApplied({ ...applied, page: p })} /></div></>}
        </section>
      </main>
    </>
  );
}
