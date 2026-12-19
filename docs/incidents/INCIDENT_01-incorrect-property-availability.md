# Incident 01 - Incorrect property availability

**Severity:** S1 (data integrity / security) | **Type:** simulated incident. The faulty behaviour under *Root cause* describes the failure mode the guard prevents; the regression test reproduces the trigger (races, replays, bypassed checks) against the current code and proves it is contained. Evidence lists what an investigator observes with the shipped tooling.

## Reproduction procedure
1. Owner activates a lease for unit A-101 (unit becomes OCCUPIED).
2. Before the fix, `PATCH /units/:id {"status":"AVAILABLE"}` was accepted for any unit and the listing could be republished.
3. `GET /listings/search` showed A-101 as available while an ACTIVE lease existed; a second applicant could be approved.

## Root cause
Unit status was writable through the generic unit-update endpoint, so lifecycle-owned states (RESERVED, OCCUPIED) could be overwritten manually, and listing publication did not re-check unit status.

## Investigation evidence
- Audit log for the unit showed `update` with `before.status=OCCUPIED`, `after.status=AVAILABLE` by an owner; the request id matched the API log line.
- `SELECT * FROM "Lease" WHERE "unitId" = ... AND status = 'ACTIVE'` returned a row while the unit was AVAILABLE: invariant violated.

Useful tools: `GET /api/v1/admin/audit?entityId=<id>`, API logs filtered by `requestId`, `GET /api/v1/payments/reconciliation`, `/ready`, `/metrics`.

## Resolution
- `PATCH /units/:id` only allows AVAILABLE <-> MAINTENANCE and rejects changes while RESERVED/OCCUPIED with `409 UNIT_LOCKED` (`modules/properties.ts`).
- Publishing requires `unit.status = AVAILABLE` and an ACTIVE property (`409 UNIT_UNAVAILABLE`).
- Search filters `availableOnly=true` on unit status; the Redis search cache is busted on every listing/lease state change.

## Regression test
`lifecycle.test.ts` > *does not allow publishing a listing for an occupied unit or manual status override*; *runs listing -> ... -> activation end to end* (asserts RESERVED after approval, OCCUPIED after activation, listing ARCHIVED).

## Prevention mechanism
Unit occupancy is driven only by the lease state machine; the `lease_no_overlap` exclusion constraint makes a second ACTIVE lease impossible even if availability were wrong; the daily `lease.expire` job returns units to AVAILABLE only when no successor lease is active.
