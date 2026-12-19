'use client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { ApiError, session, type Session } from '@/lib/api';

type Toast = { id: number; kind: 'success' | 'error' | 'info'; text: string };
const ToastCtx = createContext<(kind: Toast['kind'], text: string) => void>(() => undefined);
const SessionCtx = createContext<Session | null>(null);
export const useToast = () => useContext(ToastCtx);
export const useSession = () => useContext(SessionCtx);

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: (n, e) => !(e instanceof ApiError && e.status < 500 && e.status !== 0) && n < 2, staleTime: 15_000, refetchOnWindowFocus: false } } }));
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [s, setS] = useState<Session | null>(null);
  useEffect(() => {
    const sync = () => setS(session.get());
    sync();
    window.addEventListener('ps-session', sync);
    return () => window.removeEventListener('ps-session', sync);
  }, []);
  const push = useCallback((kind: Toast['kind'], text: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, kind, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);
  return (
    <QueryClientProvider client={client}>
      <SessionCtx.Provider value={s}>
        <ToastCtx.Provider value={push}>
          {children}
          <div aria-live="polite" className="fixed right-4 bottom-4 z-50 flex w-80 flex-col gap-2">
            {toasts.map((t) => (
              <div key={t.id} role="status" className={`rounded-lg px-4 py-3 text-sm shadow-lg ${t.kind === 'error' ? 'bg-red-600 text-white' : t.kind === 'success' ? 'bg-brand-600 text-white' : 'bg-ink text-white'}`}>{t.text}</div>
            ))}
          </div>
        </ToastCtx.Provider>
      </SessionCtx.Provider>
    </QueryClientProvider>
  );
}
