# Incident 03 - Rent payment mismatch

**Severity:** S1 (data integrity / security) | **Type:** simulated incident. The faulty behaviour under *Root cause* describes the failure mode the guard prevents; the regression test reproduces the trigger (races, replays, bypassed checks) against the current code and proves it is contained. Evidence lists what an investigator observes with the shipped tooling.

## Reproduction procedure
1. Tenant pays INR 4,000 (`POST /payments`, Idempotency-Key K1).
2. A retried request with a new key, or a manual SQL correction, sets `RentSchedule.paidAmount = 9000`.
3. The owner dashboard shows collected rent that has no payment record.

## Root cause
`paidAmount` is a denormalised running total. Any write path other than `settlePayment` (manual correction, a retried non-idempotent request, a duplicate webhook) can make it diverge from the payment ledger.

## Investigation evidence
- `GET /payments/reconciliation` returned `mismatches: [{ scheduleId, recorded: 9000, fromPayments: 4000 }]`.
- The audit trail showed one `settle:SUCCEEDED` for the schedule and no second payment.

Useful tools: `GET /api/v1/admin/audit?entityId=<id>`, API logs filtered by `requestId`, `GET /api/v1/payments/reconciliation`, `/ready`, `/metrics`.

## Resolution
- Payments require `Idempotency-Key`; same key + same body replays, a different body gets `409 IDEMPOTENCY_MISMATCH`; concurrent duplicates collapse on the unique key.
- Settlement is applied once: `UPDATE ... WHERE status='PENDING'`, schedule row locked, CHECK `paidAmount <= amount`.
- Webhooks are signature-verified and deduplicated by `(provider, eventId)`.
- Admin repair `POST /payments/reconciliation/:scheduleId/repair` recomputes the schedule from SUCCEEDED payments (the ledger is the source of truth) and audits before/after.

## Regression test
`money.test.ts` > *reconciliation detects and repairs a ledger mismatch*; *replays the same result for the same key*; *handles concurrent duplicate submissions with one charge*; *leaves payment PENDING on provider outage, then settles once via signed webhook*.

## Prevention mechanism
Ledger-first design, stale-PENDING detection (>15 min) in reconciliation, no blind retries of charges, and the Payments page surfaces reconciliation status to owners and admins.
