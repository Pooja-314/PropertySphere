'use client';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useState } from 'react';
import { api, ApiError, session } from '@/lib/api';
import { Field } from '@/components/ui';

const schema = z.object({ email: z.string().email('Enter a valid email'), password: z.string().min(1, 'Password is required') });

export function LoginForm({ onDone }: { onDone: () => void }) {
  const [err, setErr] = useState('');
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });
  const submit = handleSubmit(async (v) => {
    setErr('');
    try { session.set(await api('/auth/login', { method: 'POST', json: v })); onDone(); }
    catch (e) { setErr(e instanceof ApiError ? e.message : 'Sign in failed'); }
  });
  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {err && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{err}</p>}
      <Field label="Email" htmlFor="email" error={errors.email?.message}><input id="email" type="email" autoComplete="email" className="input" {...register('email')} /></Field>
      <Field label="Password" htmlFor="password" error={errors.password?.message}><input id="password" type="password" autoComplete="current-password" className="input" {...register('password')} /></Field>
      <button className="btn-primary w-full" disabled={isSubmitting}>{isSubmitting ? 'Signing in…' : 'Sign in'}</button>
    </form>
  );
}
