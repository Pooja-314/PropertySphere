'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { ROLE_LABEL, type Role } from '@propertysphere/shared';
import { api, session } from '@/lib/api';
import { useGet } from '@/lib/hooks';
import { useSession } from './providers';

type Item = [href: string, label: string];
// Each role sees only the workflows its permissions allow (the API enforces the same rules).
export const NAV: Record<Role, Item[]> = {
  OWNER: [['/dashboard', 'Overview'], ['/properties', 'Properties'], ['/listings', 'Listings'], ['/inquiries', 'Inquiries'], ['/visits', 'Site visits'], ['/applications', 'Applications'], ['/leases', 'Leases'], ['/rent', 'Rent'], ['/deposits', 'Deposits'], ['/payments', 'Payments'], ['/maintenance', 'Maintenance'], ['/documents', 'Documents'], ['/analytics', 'Analytics']],
  BROKER: [['/dashboard', 'CRM overview'], ['/inquiries', 'Leads & inquiries'], ['/visits', 'Site visits'], ['/listings', 'Listings'], ['/properties', 'Managed properties'], ['/applications', 'Applications'], ['/leases', 'Leases'], ['/maintenance', 'Maintenance'], ['/analytics', 'Analytics']],
  PROSPECTIVE_TENANT: [['/dashboard', 'My search'], ['/search', 'Find a home'], ['/inquiries', 'My inquiries'], ['/visits', 'My visits'], ['/applications', 'My applications'], ['/leases', 'Lease offers'], ['/documents', 'Documents']],
  ACTIVE_TENANT: [['/dashboard', 'My home'], ['/leases', 'My lease'], ['/rent', 'Rent & payments'], ['/maintenance', 'Maintenance'], ['/documents', 'Documents'], ['/search', 'Find a home']],
  FACILITY_MANAGER: [['/dashboard', 'Work queue'], ['/maintenance', 'Work orders']],
  ADMIN: [['/dashboard', 'Platform'], ['/admin', 'Users & audit'], ['/properties', 'Properties'], ['/listings', 'Listings'], ['/leases', 'Leases'], ['/payments', 'Payments'], ['/maintenance', 'Maintenance'], ['/analytics', 'Analytics'], ['/documents', 'Documents']],
};

export function AppShell({ children }: { children: ReactNode }) {
  const s = useSession();
  const router = useRouter();
  const path = usePathname();
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => { if (!session.get()) router.replace(`/login?next=${encodeURIComponent(path)}`); else setReady(true); }, [router, path]);
  const notes = useGet<{ unread: number }>(s ? '/notifications' : null);
  if (!ready || !s) return null;
  const role = s.user.role as Role;
  const logout = async () => { await api('/auth/logout', { method: 'POST', json: { refreshToken: s.refreshToken } }).catch(() => undefined); session.set(null); router.replace('/login'); };
  return (
    <div className="flex min-h-screen">
      <aside className={`${open ? 'block' : 'hidden'} fixed inset-y-0 z-40 w-64 border-r border-stone-200 bg-white lg:static lg:block`}>
        <div className="flex h-16 items-center gap-2 border-b border-stone-100 px-5 font-semibold"><span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-600 text-white">P</span>PropertySphere</div>
        <nav aria-label="App" className="flex flex-col gap-0.5 p-3">
          {NAV[role].map(([href, label]) => (
            <Link key={href} href={href} onClick={() => setOpen(false)} aria-current={path.startsWith(href) ? 'page' : undefined}
              className={`rounded-lg px-3 py-2 text-sm ${path.startsWith(href) ? 'bg-brand-50 font-medium text-brand-700' : 'text-stone-600 hover:bg-stone-50'}`}>{label}</Link>
          ))}
        </nav>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 items-center justify-between border-b border-stone-200 bg-white px-6">
          <button className="btn-secondary lg:hidden" aria-label="Toggle navigation" onClick={() => setOpen(!open)}>☰</button>
          <span className="hidden text-sm text-stone-500 lg:block">{ROLE_LABEL[role]} workspace</span>
          <div className="flex items-center gap-4 text-sm">
            <Link href="/notifications" className="relative" aria-label={`Notifications, ${notes.data?.unread ?? 0} unread`}>🔔{!!notes.data?.unread && <span className="absolute -top-2 -right-3 rounded-full bg-accent px-1.5 text-xs text-white">{notes.data.unread}</span>}</Link>
            <Link href="/profile" className="font-medium hover:text-brand-600">{s.user.name}</Link>
            <button onClick={logout} className="text-stone-500 hover:text-ink">Sign out</button>
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-7xl flex-1 p-6">{children}</main>
      </div>
    </div>
  );
}
