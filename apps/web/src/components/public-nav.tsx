'use client';
import Link from 'next/link';
import { useSession } from './providers';

export function PublicNav() {
  const s = useSession();
  return (
    <header className="border-b border-stone-200 bg-white/80 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-4">
        <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight"><span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-600 text-white">P</span>PropertySphere</Link>
        <nav aria-label="Main" className="flex items-center gap-5 text-sm">
          <Link href="/search" className="hover:text-brand-600">Find a home</Link>
          {s ? <Link href="/dashboard" className="btn-primary">Dashboard</Link> : <><Link href="/login" className="hover:text-brand-600">Sign in</Link><Link href="/register" className="btn-primary">Get started</Link></>}
        </nav>
      </div>
    </header>
  );
}
