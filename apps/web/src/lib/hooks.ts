'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from './api';
import { useToast } from '@/components/providers';

/** GET with TanStack Query; the path doubles as the cache key. */
export const useGet = <T = any>(path: string | null, opts: { enabled?: boolean } = {}) =>
  useQuery<T>({ queryKey: [path], queryFn: () => api<T>(path!), enabled: !!path && (opts.enabled ?? true) });

/** Mutation that toasts the outcome and invalidates every cached query (simple + always consistent). */
export function useAction<V = any>(fn: (v: V) => Promise<any>, success?: string) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => { if (success) toast('success', success); qc.invalidateQueries(); },
    onError: (e) => toast('error', e instanceof ApiError ? e.message : 'Action failed'),
  });
}
