# Incident 02 - Duplicate rental application

**Severity:** S1 (data integrity / security) | **Type:** simulated incident. The faulty behaviour under *Root cause* describes the failure mode the guard prevents; the regression test reproduces the trigger (races, replays, bypassed checks) against the current code and proves it is contained. Evidence lists what an investigator observes with the shipped tooling.

## Reproduction procedure
Double-click *Submit application* (or replay the request): three concurrent `POST /applications` with the same `unitId` from the same tenant.

## Root cause
The original duplicate check was read-then-insert in application code; under concurrency all three requests passed the read before any insert committed (TOCTOU race).

## Investigation evidence
- Three `Application` rows with identical `(unitId, applicantId)` and status SUBMITTED created within milliseconds; three `submit` audit rows with different request ids.

Useful tools: `GET /api/v1/admin/audit?entityId=<id>`, API logs filtered by `requestId`, `GET /api/v1/payments/reconciliation`, `/ready`, `/metrics`.

## Resolution
- Partial unique index `application_one_open_per_unit (unitId, applicantId) WHERE status IN ('SUBMITTED','UNDER_REVIEW','APPROVED')`.
- The handler keeps the friendly pre-check and maps the unique violation to `409 DUPLICATE_APPLICATION`.
- After WITHDRAWN/REJECTED the index no longer applies, so re-applying is allowed.

## Regression test
`lifecycle.test.ts` > *prevents duplicate applications, including concurrent double-submits* (expects statuses `[201, 409, 409]` and exactly one row).

## Prevention mechanism
Uniqueness rules are enforced by the database; the UI disables the submit button while pending; approval also locks the unit row so only one application per unit can be approved (*allows only one approval per unit*).
