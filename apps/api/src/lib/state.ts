import { conflict } from './errors';

// Explicit state machines for every lifecycle entity. Anything not listed is an illegal transition.
export const transitions = {
  listing: { DRAFT: ['PUBLISHED', 'ARCHIVED'], PUBLISHED: ['EXPIRED', 'ARCHIVED'], EXPIRED: ['PUBLISHED', 'ARCHIVED'], ARCHIVED: [] },
  inquiry: { OPEN: ['RESPONDED', 'CLOSED'], RESPONDED: ['RESPONDED', 'CLOSED'], CLOSED: [] },
  visit: { REQUESTED: ['CONFIRMED', 'CANCELLED'], CONFIRMED: ['COMPLETED', 'CANCELLED'], CANCELLED: [], COMPLETED: [] },
  application: { SUBMITTED: ['UNDER_REVIEW', 'REJECTED', 'WITHDRAWN'], UNDER_REVIEW: ['APPROVED', 'REJECTED', 'WITHDRAWN'], APPROVED: [], REJECTED: [], WITHDRAWN: [] },
  lease: { DRAFT: ['PENDING_SIGNATURE', 'TERMINATED'], PENDING_SIGNATURE: ['SIGNED', 'TERMINATED'], SIGNED: ['ACTIVE', 'TERMINATED'], ACTIVE: ['EXPIRED', 'TERMINATED', 'RENEWED'], EXPIRED: [], TERMINATED: [], RENEWED: ['EXPIRED'] },
  maintenance: { OPEN: ['ASSIGNED', 'CANCELLED'], ASSIGNED: ['IN_PROGRESS', 'ASSIGNED', 'CANCELLED'], IN_PROGRESS: ['RESOLVED', 'ASSIGNED'], RESOLVED: ['CLOSED', 'IN_PROGRESS'], CLOSED: [], CANCELLED: [] },
} as const;

type Machines = typeof transitions;
export function assertTransition<K extends keyof Machines>(kind: K, from: string, to: string) {
  const allowed = (transitions[kind] as Record<string, readonly string[]>)[from] ?? [];
  if (!allowed.includes(to)) throw conflict(`Illegal ${kind} transition ${from} -> ${to}`, 'INVALID_TRANSITION');
}
