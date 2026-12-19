'use client';
import { useEffect, useRef, type ReactNode } from 'react';
import { ApiError } from '@/lib/api';

const tones: Record<string, string> = {
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20', amber: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  red: 'bg-red-50 text-red-700 ring-red-600/20', blue: 'bg-sky-50 text-sky-700 ring-sky-600/20', gray: 'bg-stone-100 text-stone-600 ring-stone-500/20',
};
const statusTone: Record<string, string> = {
  ACTIVE: 'green', PUBLISHED: 'green', AVAILABLE: 'green', APPROVED: 'green', PAID: 'green', SUCCEEDED: 'green', CONFIRMED: 'green', RESOLVED: 'green', VERIFIED: 'green', REFUNDED: 'green', COMPLETED: 'green', CLOSED: 'gray',
  PENDING: 'amber', SUBMITTED: 'amber', UNDER_REVIEW: 'amber', DUE: 'amber', PARTIAL: 'amber', RESERVED: 'amber', REQUESTED: 'amber', PENDING_SIGNATURE: 'amber', SIGNED: 'blue', OPEN: 'amber', ASSIGNED: 'blue', IN_PROGRESS: 'blue', RESPONDED: 'blue', HELD: 'blue', PARTIALLY_REFUNDED: 'amber', DRAFT: 'gray',
  OVERDUE: 'red', REJECTED: 'red', FAILED: 'red', TERMINATED: 'red', CANCELLED: 'gray', EXPIRED: 'gray', ARCHIVED: 'gray', WITHDRAWN: 'gray', OCCUPIED: 'blue', MAINTENANCE: 'red', EMERGENCY: 'red', HIGH: 'amber', MEDIUM: 'blue', LOW: 'gray', RENEWED: 'blue',
};
export function Badge({ value, tone }: { value: string; tone?: string }) {
  return <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${tones[tone ?? statusTone[value] ?? 'gray']}`}>{value.replaceAll('_', ' ')}</span>;
}

export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: string; tone?: 'warn' | 'good' }) {
  return (
    <div className="card p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">{label}</p>
      <p className={`mt-1 text-2xl font-semibold ${tone === 'warn' ? 'text-red-600' : tone === 'good' ? 'text-brand-600' : ''}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-stone-500">{hint}</p>}
    </div>
  );
}

export const Loading = ({ label = 'Loading…' }: { label?: string }) => (
  <div role="status" className="flex items-center gap-3 p-6 text-sm text-stone-500"><span className="h-4 w-4 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />{label}</div>
);

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const e = error instanceof ApiError ? error : null;
  return (
    <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
      <p className="font-medium">{e?.status === 403 ? 'You do not have access to this.' : e?.message ?? 'Something went wrong.'}</p>
      {e?.requestId && <p className="mt-1 text-xs text-red-600">Reference: {e.requestId}</p>}
      {onRetry && <button className="btn-secondary mt-3" onClick={onRetry}>Try again</button>}
    </div>
  );
}

export const Empty = ({ title, body, action }: { title: string; body?: string; action?: ReactNode }) => (
  <div className="flex flex-col items-center gap-2 p-10 text-center">
    <div className="grid h-12 w-12 place-items-center rounded-full bg-brand-50 text-brand-600" aria-hidden>◇</div>
    <p className="font-medium">{title}</p>
    {body && <p className="max-w-sm text-sm text-stone-500">{body}</p>}
    {action}
  </div>
);

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div><h1 className="text-2xl font-semibold tracking-tight">{title}</h1>{subtitle && <p className="mt-1 text-sm text-stone-500">{subtitle}</p>}</div>
      {actions && <div className="flex gap-2">{actions}</div>}
    </div>
  );
}

export interface Column<T> { key: string; header: string; render: (row: T) => ReactNode }
export function Table<T extends { id: string }>({ rows, columns, empty }: { rows: T[]; columns: Column<T>[]; empty?: ReactNode }) {
  if (!rows.length) return <>{empty ?? <Empty title="Nothing here yet" />}</>;
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full divide-y divide-stone-200">
        <thead className="bg-stone-50"><tr>{columns.map((c) => <th key={c.key} scope="col" className="th">{c.header}</th>)}</tr></thead>
        <tbody className="divide-y divide-stone-100">{rows.map((r) => <tr key={r.id} className="hover:bg-stone-50/60">{columns.map((c) => <td key={c.key} className="td">{c.render(r)}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

export function Pager({ meta, onPage }: { meta?: { page: number; totalPages: number; total: number }; onPage: (p: number) => void }) {
  if (!meta || meta.totalPages <= 1) return null;
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between border-t border-stone-100 px-4 py-3 text-sm">
      <span className="text-stone-500">{meta.total} results · page {meta.page} of {meta.totalPages}</span>
      <div className="flex gap-2">
        <button className="btn-secondary" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)}>Previous</button>
        <button className="btn-secondary" disabled={meta.page >= meta.totalPages} onClick={() => onPage(meta.page + 1)}>Next</button>
      </div>
    </nav>
  );
}

export function Modal({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (!d) return; if (open && !d.open) d.showModal?.(); if (!open && d.open) d.close(); }, [open]);
  if (!open) return null;
  return (
    <dialog ref={ref} onClose={onClose} aria-label={title} className="m-auto w-full max-w-lg rounded-xl p-0 shadow-xl backdrop:bg-black/40">
      <div className="flex items-center justify-between border-b border-stone-100 px-5 py-3"><h2 className="font-semibold">{title}</h2><button aria-label="Close" className="text-stone-400 hover:text-ink" onClick={onClose}>✕</button></div>
      <div className="p-5">{children}</div>
    </dialog>
  );
}

export function Confirm({ open, title, body, confirmLabel = 'Confirm', danger, onConfirm, onClose, busy }: { open: boolean; title: string; body: string; confirmLabel?: string; danger?: boolean; busy?: boolean; onConfirm: () => void; onClose: () => void }) {
  return (
    <Modal open={open} title={title} onClose={onClose}>
      <p className="text-sm text-stone-600">{body}</p>
      <div className="mt-5 flex justify-end gap-2">
        <button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className={danger ? 'btn-danger' : 'btn-primary'} disabled={busy} onClick={onConfirm}>{busy ? 'Working…' : confirmLabel}</button>
      </div>
    </Modal>
  );
}

export function Field({ label, error, children, htmlFor }: { label: string; error?: string; children: ReactNode; htmlFor?: string }) {
  return (
    <div>
      <label className="label" htmlFor={htmlFor}>{label}</label>
      {children}
      {error && <p role="alert" className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}
