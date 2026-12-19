# Incident 05 - Failed lease activation

**Severity:** S1 (data integrity / security) | **Type:** simulated incident. The faulty behaviour under *Root cause* describes the failure mode the guard prevents; the regression test reproduces the trigger (races, replays, bypassed checks) against the current code and proves it is contained. Evidence lists what an investigator observes with the shipped tooling.

## Reproduction procedure
1. Owner clicks *Activate* twice quickly (or two admins activate the same lease), or activates a lease that has not been signed.
2. Before the fix, both transactions tried to create a full rent schedule and a deposit, and an unsigned lease could become ACTIVE.

## Root cause
Activation did not lock the unit row and state checks ran outside the transaction, so concurrent requests both observed `SIGNED`. Contract steps (owner approval, tenant signature) were not prerequisites.

## Investigation evidence
- Unique violation on `RentSchedule (leaseId, periodStart)` in the second transaction (surfaced as a 500).
- The audit trail showed two `activate` attempts with different request ids.

Useful tools: `GET /api/v1/admin/audit?entityId=<id>`, API logs filtered by `requestId`, `GET /api/v1/payments/reconciliation`, `/ready`, `/metrics`.

## Resolution
- `activateLease` runs entirely in one transaction: re-reads the lease, enforces the state machine (`SIGNED -> ACTIVE` only; already ACTIVE gives `409 ALREADY_ACTIVE`), requires `ownerApprovedAt` and `signedAt` (`409 LEASE_NOT_READY`), locks the unit `FOR UPDATE`, checks overlap, then writes schedule and deposit.
- The `lease_no_overlap` exclusion constraint and unique `(leaseId, periodStart)` are database backstops; constraint errors map to `409 LEASE_OVERLAP` instead of 500.
- The e-signature webhook is idempotent (already SIGNED is a no-op).

## Regression test
`lifecycle.test.ts` > *serialises concurrent activation: exactly one lease activates* (3 parallel calls, 1 success, 12 schedules); *requires owner approval and signature before activation*; *database rejects overlapping ACTIVE leases even if application code is bypassed*.

## Prevention mechanism
Critical sections are documented in ARCHITECTURE section 6; the UI puts activation behind a confirmation dialog with the button disabled while pending; investigation uses `GET /api/v1/admin/audit?entityId=<leaseId>`.
