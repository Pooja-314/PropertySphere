// Pure rent maths (unit-tested). Dates are UTC calendar dates; money is rounded to 2dp.
export const round2 = (n: number) => Math.round(n * 100) / 100;
const day = 864e5;
export const utcDate = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

export function addMonths(d: Date, n: number) {
  const y = d.getUTCFullYear(), m = d.getUTCMonth() + n, dd = d.getUTCDate();
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(dd, last)));
}

export interface Period { periodStart: Date; dueDate: Date; amount: number }

/**
 * Monthly periods from start (inclusive) to end (inclusive). Each full period costs monthlyRent; a final
 * partial period is prorated by days. Due date = dueDay of the period's month, never before periodStart.
 */
export function buildSchedule(start: Date, end: Date, monthlyRent: number, dueDay: number): Period[] {
  const s = utcDate(start), e = utcDate(end);
  if (e <= s) throw new Error('end must be after start');
  const out: Period[] = [];
  for (let i = 0; ; i++) {
    const ps = addMonths(s, i);
    if (ps > e) break;
    const next = addMonths(s, i + 1);
    const periodEnd = new Date(Math.min(next.getTime() - day, e.getTime()));
    const fullDays = (next.getTime() - ps.getTime()) / day;
    const days = (periodEnd.getTime() - ps.getTime()) / day + 1;
    let due = new Date(Date.UTC(ps.getUTCFullYear(), ps.getUTCMonth(), dueDay));
    if (due < ps) due = ps;
    out.push({ periodStart: ps, dueDate: due, amount: round2(days >= fullDays ? monthlyRent : (monthlyRent * days) / fullDays) });
  }
  return out;
}

export function rentStatus(amount: number, paid: number, dueDate: Date, today = utcDate(new Date())) {
  if (paid >= amount) return 'PAID' as const;
  if (dueDate < today) return 'OVERDUE' as const;
  return paid > 0 ? ('PARTIAL' as const) : ('DUE' as const);
}
