'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { PublicNav } from '@/components/public-nav';
import { ListingCard } from '@/components/listing-card';
import { ErrorBox, Loading } from '@/components/ui';
import { useGet } from '@/lib/hooks';

export default function Landing() {
  const router = useRouter();
  const [city, setCity] = useState('');
  const featured = useGet<any>('/listings/search?featured=true&pageSize=6');
  return (
    <>
      <PublicNav />
      <main id="main">
        <section className="mx-auto grid max-w-7xl gap-10 px-6 py-16 lg:grid-cols-2 lg:items-center">
          <div>
            <p className="text-sm font-semibold uppercase tracking-widest text-brand-600">Listings · Leases · Facilities</p>
            <h1 className="mt-3 text-4xl font-semibold tracking-tight lg:text-5xl">One platform from first inquiry to final deposit refund.</h1>
            <p className="mt-4 max-w-xl text-stone-600">Owners, brokers, tenants and facility teams share one source of truth for listings, site visits, applications, leases, rent and maintenance.</p>
            <form className="mt-8 flex max-w-lg gap-2" onSubmit={(e) => { e.preventDefault(); router.push(`/search/?city=${encodeURIComponent(city)}`); }}>
              <label htmlFor="city" className="sr-only">City</label>
              <input id="city" className="input" placeholder="Search by city, e.g. Chandigarh" value={city} onChange={(e) => setCity(e.target.value)} />
              <button className="btn-primary">Search</button>
            </form>
          </div>
          <div className="grid grid-cols-2 gap-4">
            {[['Rental lifecycle', 'Inquiry → visit → application → lease → rent, with explicit state rules.'], ['Role workspaces', 'Six roles, each with its own dashboard and permissions.'], ['Facility ops', 'Prioritised work orders, assignment and cost tracking.'], ['Portfolio analytics', 'Occupancy, yield, arrears and area insights.']].map(([t, b]) => (
              <div key={t} className="card p-5"><p className="font-medium">{t}</p><p className="mt-1 text-sm text-stone-500">{b}</p></div>
            ))}
          </div>
        </section>
        <section className="mx-auto max-w-7xl px-6 pb-16">
          <div className="mb-4 flex items-end justify-between"><h2 className="text-xl font-semibold">Featured homes</h2><Link href="/search" className="text-sm text-brand-600">View all →</Link></div>
          {featured.isLoading ? <Loading /> : featured.error ? <ErrorBox error={featured.error} onRetry={() => featured.refetch()} /> :
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{featured.data.data.map((l: any) => <ListingCard key={l.id} l={l} />)}</div>}
        </section>
      </main>
    </>
  );
}
