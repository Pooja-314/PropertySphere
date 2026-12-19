import Link from 'next/link';
import { fmtMoney } from '@/lib/api';
import { Badge } from './ui';

export function ListingCard({ l }: { l: any }) {
  const p = l.unit.property;
  return (
    <Link href={`/listing/?id=${l.id}`} className="card group block overflow-hidden transition hover:shadow-md">
      <div className="relative h-36 bg-gradient-to-br from-brand-100 via-brand-50 to-sand">
        <span className="absolute top-3 left-3 flex gap-1">{l.featured && <Badge value="FEATURED" tone="amber" />}{p.verification === 'VERIFIED' && <Badge value="VERIFIED" tone="green" />}</span>
        <span className="absolute right-3 bottom-3 rounded-md bg-white/90 px-2 py-1 text-sm font-semibold">{fmtMoney(l.price)}<span className="font-normal text-stone-500">/mo</span></span>
      </div>
      <div className="p-4">
        <p className="font-medium group-hover:text-brand-700">{l.title}</p>
        <p className="mt-1 text-sm text-stone-500">{p.name} · {p.area}, {p.city}</p>
        <p className="mt-2 text-xs text-stone-500">{l.unit.bedrooms} bed · {l.unit.bathrooms} bath · {l.unit.areaSqft} sqft{l.distanceKm !== undefined && ` · ${l.distanceKm} km away`}</p>
      </div>
    </Link>
  );
}
