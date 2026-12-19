# Incident 04 - Unauthorized document exposure

**Severity:** S1 (data integrity / security) | **Type:** simulated incident. The faulty behaviour under *Root cause* describes the failure mode the guard prevents; the regression test reproduces the trigger (races, replays, bypassed checks) against the current code and proves it is contained. Evidence lists what an investigator observes with the shipped tooling.

## Reproduction procedure
1. Owner uploads a lease contract for lease L.
2. A different tenant (or another owner) calls `GET /documents/<id>/download` with a guessed or leaked document id.

## Root cause
An early version authorised downloads by authentication only (any logged-in user), and document ids were listed for records the caller could not access.

## Investigation evidence
- API logs: `GET /documents/:id/download 200` for a user who is not a party to lease L (request id recorded).
- No `download-denied` audit entries existed: denials were not recorded.

Useful tools: `GET /api/v1/admin/audit?entityId=<id>`, API logs filtered by `requestId`, `GET /api/v1/payments/reconciliation`, `/ready`, `/metrics`.

## Resolution
- Central `canAccessDocument`: admin, uploader, or a party to the linked lease (tenant or property manager), application (applicant or manager) or property (owner or assigned broker).
- Unauthorized callers get `404` (not 403) to prevent id probing; denials and successful downloads are both audited.
- The list endpoint checks party access for the requested record and never returns `storageKey`.
- Uploads verify permission on the linked record before storing bytes; MIME type is checked against magic bytes; 5 MB cap; `content-disposition: attachment`, `nosniff`, `no-store`.

## Regression test
`authz.test.ts` > *protects documents: party access only, 404 for outsiders, audited denial*; *rejects spoofed uploads and uploads to unrelated records*.

## Prevention mechanism
All document reads go through one authorization function; `download-denied` audit events can be alerted on; storage keys are random UUIDs never exposed to clients.
