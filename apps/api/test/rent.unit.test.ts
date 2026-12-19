import { describe, expect, it } from 'vitest';
import { addMonths, buildSchedule, rentStatus } from '../src/lib/rent';
import { assertTransition } from '../src/lib/state';
import { sign, verify } from '../src/integrations/signature';

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe('rent calculations', () => {
  it('builds 12 full monthly periods for a 1-year lease', () => {
    const s = buildSchedule(d('2026-01-01'), d('2026-12-31'), 25000, 5);
    expect(s).toHaveLength(12);
    expect(s.every((p) => p.amount === 25000)).toBe(true);
    expect(s[0].dueDate.toISOString().slice(0, 10)).toBe('2026-01-05');
  });
  it('prorates a final partial period by days', () => {
    const s = buildSchedule(d('2026-01-01'), d('2026-02-14'), 28000, 5);
    expect(s).toHaveLength(2);
    expect(s[1].amount).toBe(14000); // 14 of 28 days in Feb 2026
  });
  it('never sets a due date before the period starts', () => {
    const s = buildSchedule(d('2026-03-20'), d('2027-03-19'), 10000, 5);
    expect(s[0].dueDate.toISOString().slice(0, 10)).toBe('2026-03-20');
  });
  it('clamps month-end anniversaries', () => {
    expect(addMonths(d('2026-01-31'), 1).toISOString().slice(0, 10)).toBe('2026-02-28');
  });
  it('rejects inverted ranges', () => {
    expect(() => buildSchedule(d('2026-02-01'), d('2026-01-01'), 1, 5)).toThrow();
  });
  it('derives rent status', () => {
    const today = d('2026-06-10');
    expect(rentStatus(100, 100, d('2026-06-01'), today)).toBe('PAID');
    expect(rentStatus(100, 40, d('2026-06-01'), today)).toBe('OVERDUE');
    expect(rentStatus(100, 40, d('2026-06-15'), today)).toBe('PARTIAL');
    expect(rentStatus(100, 0, d('2026-06-15'), today)).toBe('DUE');
  });
});

describe('state machines', () => {
  it('allows legal and rejects illegal lease transitions', () => {
    expect(() => assertTransition('lease', 'SIGNED', 'ACTIVE')).not.toThrow();
    expect(() => assertTransition('lease', 'DRAFT', 'ACTIVE')).toThrow(/Illegal/);
    expect(() => assertTransition('application', 'SUBMITTED', 'APPROVED')).toThrow(/Illegal/);
    expect(() => assertTransition('maintenance', 'CLOSED', 'OPEN')).toThrow(/Illegal/);
  });
});

describe('webhook signatures', () => {
  it('verifies valid, rejects tampered and stale', () => {
    const h = sign('secret-secret-secret', '{"a":1}');
    expect(verify('secret-secret-secret', '{"a":1}', h)).toBe(true);
    expect(verify('secret-secret-secret', '{"a":2}', h)).toBe(false);
    expect(verify('secret-secret-secret', '{"a":1}', sign('secret-secret-secret', '{"a":1}', 1000))).toBe(false);
    expect(verify('secret-secret-secret', '{"a":1}', undefined)).toBe(false);
  });
});

describe('test cleanup safety', async () => {
  const { assertSafeTestDb } = await import('./helpers');
  it('only allows a local *_test database under NODE_ENV=test', () => {
    expect(() => assertSafeTestDb('postgresql://u@localhost:5432/propertysphere_test', 'test')).not.toThrow();
    expect(() => assertSafeTestDb('postgresql://u@dpg-x.oregon-postgres.render.com/insurecore', 'test')).toThrow(/Refusing/);
    expect(() => assertSafeTestDb('postgresql://u@localhost:5432/propertysphere', 'test')).toThrow(/Refusing/);
    expect(() => assertSafeTestDb('postgresql://u@localhost:5432/propertysphere_test', 'production')).toThrow(/Refusing/);
  });
});
