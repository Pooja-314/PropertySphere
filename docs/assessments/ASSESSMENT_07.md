# Assessment 07 - Rental lifecycle engine

## Objective
Implement inquiry-to-application workflow, approval, lease activation, renewals, rent due dates, overdue tracking and maintenance assignment.

## Implementation details
Explicit state machines (`lib/state.ts`) for listing, inquiry, visit, application, lease and maintenance. Approval reserves the unit and drafts a lease; owner approval sends a sandbox e-signature envelope; tenant signature (or signed webhook) marks SIGNED; activation (locked transaction) creates the monthly rent schedule (prorated final period, due-day rule), deposit, role upgrade and archives listings; renewal drafts a successor lease and carries the deposit; termination cancels future unpaid rent and frees the unit; daily jobs mark overdue rent, expire leases and listings, and send reminders.

## Files / modules involved
`apps/api/src/modules/{applications,leases,crm,maintenance}.ts`, `lib/{state,rent}.ts`, `jobs/worker.ts`, `docs/architecture/diagrams/lifecycle.png`

## Technical decisions
Inquiry ≠ reservation, application ≠ tenancy, approval ≠ occupancy; DB transactions + `FOR UPDATE` + exclusion constraint; audit for every state change; idempotent jobs keyed by date.

## Functional evidence
Lease detail screenshot with stepper, schedule, audit trail.

## Automated test references
`lifecycle.test.ts` (9 tests), `rent.unit.test.ts`, `operations.test.ts` (jobs, maintenance).

## Execution results
All passing.

## Known limitations
Rent schedule uses full calendar months from the start date; no late fees or rent escalation clauses.

## How to run / demonstrate
See the repository [README](../../README.md) (Docker or local setup) and [TESTING.md](../TESTING.md). Demo accounts: `owner@`, `broker@`, `tenant@`, `prospect@`, `facility@`, `admin@propertysphere.demo` / `Demo@1234`.
