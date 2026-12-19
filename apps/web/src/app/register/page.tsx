'use client';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, ApiError, session } from '@/lib/api';
import { PublicNav } from '@/components/public-nav';
import { Field } from '@/components/ui';

const schema = z.object({
  name: z.string().trim().min(2, 'At least 2 characters'),
  email: z.string().email('Enter a valid email'),
  password: z.string().min(8, 'At least 8 characters').regex(/[A-Za-z]/, 'Include a letter').regex(/\d/, 'Include a digit'),
  role: z.enum(['PROSPECTIVE_TENANT', 'OWNER', 'BROKER']),
});

export default function RegisterPage() {
  const router = useRouter();
  const [err, setErr] = useState('');
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { role: 'PROSPECTIVE_TENANT' } });
  const submit = handleSubmit(async (v) => {
    setErr('');
    try { session.set(await api('/auth/register', { method: 'POST', json: v })); router.replace('/dashboard'); }
    catch (e) { setErr(e instanceof ApiError ? e.message : 'Registration failed'); }
  });
  return (
    <><PublicNav />
      <main id="main" className="mx-auto max-w-md px-6 py-16">
        <form onSubmit={submit} noValidate className="card space-y-4 p-8">
          <h1 className="text-xl font-semibold">Create your account</h1>
          {err && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{err}</p>}
          <Field label="Full name" htmlFor="name" error={errors.name?.message}><input id="name" className="input" {...register('name')} /></Field>
          <Field label="Email" htmlFor="email" error={errors.email?.message}><input id="email" type="email" className="input" {...register('email')} /></Field>
          <Field label="Password" htmlFor="password" error={errors.password?.message}><input id="password" type="password" autoComplete="new-password" className="input" {...register('password')} /></Field>
          <Field label="I am a" htmlFor="role"><select id="role" className="input" {...register('role')}><option value="PROSPECTIVE_TENANT">Tenant looking for a home</option><option value="OWNER">Property owner</option><option value="BROKER">Broker</option></select></Field>
          <p className="text-xs text-stone-500">Facility manager and administrator accounts are provisioned by an administrator.</p>
          <button className="btn-primary w-full" disabled={isSubmitting}>{isSubmitting ? 'Creating…' : 'Create account'}</button>
        </form>
      </main>
    </>
  );
}
