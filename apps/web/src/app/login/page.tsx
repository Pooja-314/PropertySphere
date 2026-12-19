'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { PublicNav } from '@/components/public-nav';
import { LoginForm } from '@/components/login-form';

export default function LoginPage() {
  const router = useRouter();
  return (
    <><PublicNav />
      <main id="main" className="mx-auto max-w-md px-6 py-16">
        <div className="card p-8">
          <h1 className="text-xl font-semibold">Welcome back</h1>
          <p className="mb-6 text-sm text-stone-500">Demo accounts: owner@, broker@, tenant@, prospect@, facility@, admin@propertysphere.demo · password Demo@1234</p>
          <LoginForm onDone={() => router.replace(new URLSearchParams(window.location.search).get('next') ?? '/dashboard')} />
          <p className="mt-6 text-center text-sm text-stone-500">New here? <Link href="/register" className="text-brand-600">Create an account</Link></p>
        </div>
      </main>
    </>
  );
}
