'use client';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useSession } from '@/components/providers';
import { Empty, ErrorBox, Loading, PageHeader, Stat, Table } from '@/components/ui';
import { fmtMoney } from '@/lib/api';
import { useGet } from '@/lib/hooks';

const pct = (v: number | null) => (v === null || v === undefined ? '—' : `${v}%`);

export default function Analytics() {
  const s = useSession();
  const manager = ['OWNER', 'BROKER', 'ADMIN'].includes(s?.user.role ?? '');
  const p = useGet<any>(manager ? '/analytics/portfolio' : null);
  const a = useGet<any>(manager ? '/analytics/areas' : null);
  if (!manager) return <Empty title="Analytics are available to owners, brokers and administrators" />;
  if (p.isLoading) return <Loading label="Computing portfolio analytics…" />;
  if (p.error) return <ErrorBox error={p.error} onRetry={() => p.refetch()} />;
  const t = p.data.totals;
  const aging = Object.entries(t.arrears_aging).map(([bucket, amount]) => ({ bucket: `${bucket} days`, amount }));
  return (
    <>
      <PageHeader title="Portfolio analytics" subtitle={`Computed by the FastAPI analytics service · as of ${p.data.as_of}. Formulas and assumptions: docs/architecture/analytics.md`} />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Occupancy" value={pct(t.occupancy_rate_pct)} hint={`${t.occupied_units}/${t.lettable_units} lettable units`} tone="good" />
        <Stat label="Gross / net yield" value={`${pct(t.gross_yield_pct)} / ${pct(t.net_yield_pct)}`} hint="On declared market value" />
        <Stat label="Arrears" value={fmtMoney(t.arrears)} hint={`Collection rate ${pct(t.collection_rate_pct)}`} tone={t.arrears ? 'warn' : undefined} />
        <Stat label="Maintenance (12m)" value={fmtMoney(t.maintenance_cost_12m)} />
      </div>
      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <figure className="card p-4"><figcaption className="mb-2 font-medium">Performance score by property (0–100)</figcaption>
          <ResponsiveContainer width="100%" height={240}><BarChart data={p.data.properties} margin={{ left: -20 }}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e7e5e4" /><XAxis dataKey="name" tick={{ fontSize: 11 }} interval={0} /><YAxis domain={[0, 100]} tick={{ fontSize: 11 }} /><Tooltip /><Bar dataKey="performance_score" name="Score" fill="#1f7a68" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer>
        </figure>
        <figure className="card p-4"><figcaption className="mb-2 font-medium">Arrears aging</figcaption>
          <ResponsiveContainer width="100%" height={240}><BarChart data={aging} margin={{ left: 0 }}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e7e5e4" /><XAxis dataKey="bucket" tick={{ fontSize: 11 }} /><YAxis tick={{ fontSize: 11 }} /><Tooltip formatter={(v) => fmtMoney(v)} /><Bar dataKey="amount" name="Outstanding" fill="#d97a2b" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer>
        </figure>
      </div>
      <div className="card mb-6"><h2 className="border-b border-stone-100 px-4 py-3 font-medium">Property performance</h2>
        <Table rows={p.data.properties.map((r: any) => ({ ...r, id: r.property_id }))} columns={[
          { key: 'n', header: 'Property', render: (r: any) => r.name }, { key: 'o', header: 'Occupancy', render: (r: any) => pct(r.occupancy_rate_pct) },
          { key: 'r', header: 'Contracted rent / yr', render: (r: any) => fmtMoney(r.annual_contracted_rent) }, { key: 'y', header: 'Net yield', render: (r: any) => pct(r.net_yield_pct) },
          { key: 'a', header: 'Arrears', render: (r: any) => fmtMoney(r.arrears) }, { key: 'm', header: 'Maint. ratio', render: (r: any) => pct(r.maintenance_cost_ratio_pct) },
          { key: 'v', header: 'Valuation', render: (r: any) => r.valuation.indicator ?? '—' }, { key: 's', header: 'Score', render: (r: any) => r.performance_score }]} />
      </div>
      <div className="card"><h2 className="border-b border-stone-100 px-4 py-3 font-medium">Area analytics</h2>
        {a.isLoading ? <Loading /> : a.error ? <ErrorBox error={a.error} /> : <Table rows={a.data.areas.map((r: any) => ({ ...r, id: `${r.city}-${r.area}` }))} columns={[
          { key: 'c', header: 'Area', render: (r: any) => `${r.area}, ${r.city}` }, { key: 'p', header: 'Properties', render: (r: any) => r.properties }, { key: 'u', header: 'Units', render: (r: any) => r.units },
          { key: 'o', header: 'Occupancy', render: (r: any) => pct(r.occupancy_rate_pct) }, { key: 'ar', header: 'Avg rent', render: (r: any) => fmtMoney(r.avg_rent) }, { key: 'ps', header: '₹ / sqft', render: (r: any) => r.avg_rent_per_sqft }]} />}
      </div>
    </>
  );
}
