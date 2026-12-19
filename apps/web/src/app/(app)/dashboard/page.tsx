'use client';
import Link from 'next/link';
import { ROLE_LABEL, type Role } from '@propertysphere/shared';
import { Badge, Empty, ErrorBox, Loading, PageHeader, Stat, Table } from '@/components/ui';
import { useSession } from '@/components/providers';
import { fmtDate, fmtDateTime, fmtMoney } from '@/lib/api';
import { useGet } from '@/lib/hooks';

export default function Dashboard() {
  const s = useSession();
  const q = useGet<any>('/dashboard');
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  const role = d.role as Role;
  return (
    <>
      <PageHeader title={`Good day, ${s?.user.name.split(' ')[0]}`} subtitle={ROLE_LABEL[role]} />
      {(role === 'OWNER' || role === 'BROKER' || role === 'ADMIN') && <ManagerDash d={d} role={role} />}
      {role === 'FACILITY_MANAGER' && <FacilityDash d={d} />}
      {(role === 'PROSPECTIVE_TENANT' || role === 'ACTIVE_TENANT') && <TenantDash d={d} active={role === 'ACTIVE_TENANT'} />}
    </>
  );
}

function ManagerDash({ d, role }: { d: any; role: Role }) {
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {role === 'BROKER' ? <>
          <Stat label="Open leads" value={d.openInquiries} hint="Inquiries awaiting response" tone={d.openInquiries ? 'warn' : undefined} />
          <Stat label="Upcoming visits" value={d.upcomingVisits.length} />
          <Stat label="Applications to review" value={d.pendingApplications} />
          <Stat label="Live listings" value={d.publishedListings} />
        </> : <>
          <Stat label="Occupancy" value={`${d.occupancyRate}%`} hint={`${d.occupied} of ${d.units} units occupied`} tone="good" />
          <Stat label="Overdue rent" value={fmtMoney(d.overdueAmount)} hint={`${d.overdueCount} overdue periods`} tone={d.overdueCount ? 'warn' : undefined} />
          <Stat label="Pending applications" value={d.pendingApplications} />
          <Stat label="Open maintenance" value={d.openMaintenance} />
        </>}
      </div>
      {role === 'ADMIN' && (
        <div className="grid gap-4 sm:grid-cols-3">
          <Stat label="Properties awaiting verification" value={d.pendingVerification} tone={d.pendingVerification ? 'warn' : undefined} />
          <Stat label="Failed background jobs" value={d.failedJobs} tone={d.failedJobs ? 'warn' : 'good'} />
          <Stat label="Users" value={d.users.reduce((a: number, u: any) => a + u._count, 0)} hint={d.users.map((u: any) => `${u.role.replace('_', ' ').toLowerCase()}: ${u._count}`).join(' · ')} />
        </div>
      )}
      <div className="card">
        <div className="flex items-center justify-between border-b border-stone-100 px-4 py-3"><h2 className="font-medium">Upcoming site visits</h2><Link href="/visits" className="text-sm text-brand-600">All visits</Link></div>
        <Table rows={d.upcomingVisits} empty={<Empty title="No upcoming visits" />} columns={[
          { key: 'w', header: 'When', render: (v: any) => fmtDateTime(v.scheduledAt) }, { key: 'l', header: 'Listing', render: (v: any) => v.listing.title },
          { key: 't', header: 'Visitor', render: (v: any) => v.tenant.name }, { key: 's', header: 'Status', render: (v: any) => <Badge value={v.status} /> }]} />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Properties" value={d.properties} /><Stat label="Units" value={d.units} /><Stat label="Open inquiries" value={d.openInquiries} />
      </div>
    </div>
  );
}

function FacilityDash({ d }: { d: any }) {
  const count = (s: string) => d.byStatus.find((x: any) => x.status === s)?._count ?? 0;
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-4">
        <Stat label="Emergencies" value={d.emergencies} tone={d.emergencies ? 'warn' : 'good'} /><Stat label="Assigned" value={count('ASSIGNED')} />
        <Stat label="In progress" value={count('IN_PROGRESS')} /><Stat label="Resolved" value={count('RESOLVED')} />
      </div>
      <div className="card"><h2 className="border-b border-stone-100 px-4 py-3 font-medium">Priority work queue</h2>
        <Table rows={d.queue} empty={<Empty title="Queue is clear" body="New work orders appear here when assigned to you." />} columns={[
          { key: 'p', header: 'Priority', render: (m: any) => <Badge value={m.priority} /> }, { key: 't', header: 'Issue', render: (m: any) => <Link className="text-brand-700 hover:underline" href={`/maintenance?id=${m.id}`}>{m.title}</Link> },
          { key: 'u', header: 'Location', render: (m: any) => `${m.unit.property.name} · ${m.unit.label}` }, { key: 's', header: 'Status', render: (m: any) => <Badge value={m.status} /> }, { key: 'c', header: 'Raised', render: (m: any) => fmtDate(m.createdAt) }]} />
      </div>
    </div>
  );
}

function TenantDash({ d, active }: { d: any; active: boolean }) {
  const lease = d.leases.find((l: any) => l.status === 'ACTIVE');
  const pending = d.leases.find((l: any) => l.status === 'PENDING_SIGNATURE');
  return (
    <div className="space-y-6">
      {pending && <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm">A lease for <b>{pending.unit.property.name} {pending.unit.label}</b> is waiting for your signature. <Link className="font-medium text-brand-700 underline" href={`/leases/detail/?id=${pending.id}`}>Review and sign</Link></div>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {active && lease ? <>
          <Stat label="My home" value={`${lease.unit.property.name}`} hint={`Unit ${lease.unit.label}`} />
          <Stat label="Next rent" value={d.nextRent ? fmtMoney(Number(d.nextRent.amount) - Number(d.nextRent.paidAmount)) : '—'} hint={d.nextRent ? `${d.nextRent.status} · due ${fmtDate(d.nextRent.dueDate)}` : 'All settled'} tone={d.nextRent?.status === 'OVERDUE' ? 'warn' : undefined} />
          <Stat label="Open maintenance" value={d.openMaintenance} />
          <Stat label="Lease" value="Active" tone="good" />
        </> : <>
          <Stat label="Open inquiries" value={d.openInquiries} /><Stat label="Upcoming visits" value={d.upcomingVisits.length} />
          <Stat label="Applications" value={d.applications.length} /><Stat label="Lease offers" value={d.leases.length} />
        </>}
      </div>
      <div className="card"><div className="flex items-center justify-between border-b border-stone-100 px-4 py-3"><h2 className="font-medium">My applications</h2><Link href="/search" className="text-sm text-brand-600">Find more homes</Link></div>
        <Table rows={d.applications} empty={<Empty title="No applications yet" body="Browse listings and apply in a couple of minutes." action={<Link href="/search" className="btn-primary">Browse listings</Link>} />} columns={[
          { key: 'u', header: 'Home', render: (a: any) => `${a.unit.property.name} · ${a.unit.label}` }, { key: 's', header: 'Status', render: (a: any) => <Badge value={a.status} /> },
          { key: 'l', header: 'Lease', render: (a: any) => a.lease ? <Link className="text-brand-700 underline" href={`/leases/detail/?id=${a.lease.id}`}>{a.lease.status.replace('_', ' ')}</Link> : '—' }, { key: 'd', header: 'Submitted', render: (a: any) => fmtDate(a.createdAt) }]} />
      </div>
      {!!d.upcomingVisits.length && <div className="card"><h2 className="border-b border-stone-100 px-4 py-3 font-medium">Upcoming visits</h2>
        <Table rows={d.upcomingVisits} columns={[{ key: 'w', header: 'When', render: (v: any) => fmtDateTime(v.scheduledAt) }, { key: 'l', header: 'Listing', render: (v: any) => v.listing.title }, { key: 's', header: 'Status', render: (v: any) => <Badge value={v.status} /> }]} /></div>}
    </div>
  );
}
