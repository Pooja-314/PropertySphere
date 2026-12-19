# Assessment 03 - Property relational database

## Objective
Model ownership, units, listing history, applications, leases, occupants, rent schedules, deposits and maintenance records.

## Implementation details
PostgreSQL schema with 25 models (`prisma/schema.prisma`): users/refresh tokens, properties, ownership (shares, primary), images, units, listings, inquiries, visits, applications, leases (renewal self-relation), occupants, rent schedules, payments, webhook events, deposits + deductions, maintenance requests/assignments/expenses, documents + blobs, notifications, audit logs, jobs. Listing/property/lease history is kept in `AuditLog`.

## Files / modules involved
`prisma/schema.prisma`, `prisma/migrations/20261219000000_init/migration.sql`, `20261219010000_property_market_value`, `apps/api/src/seed.ts`, `docs/architecture/diagrams/er.png`

## Technical decisions
Integrity in the database: exclusion constraint against overlapping ACTIVE leases, partial unique indexes (open application, confirmed visit slot, active assignment), CHECK constraints on money/coordinates/dates, FKs with deliberate `onDelete`; indexes matched to query patterns; DECIMAL for money; transactions + row locks documented in ARCHITECTURE §6.

## Functional evidence
ER diagram; seed creates 7 users, 4 properties, 12 units, 12 listings, an active lease with schedule, payments, arrears, maintenance, inquiry, visit and pending application.

## Automated test references
`lifecycle.test.ts` › *database rejects overlapping ACTIVE leases even if application code is bypassed*; concurrency tests; `money.test.ts` CHECK-backed overpayment.

## Execution results
All constraint tests pass; backup/restore validated with constraint preserved ([backup-restore.txt](../evidence/backup-restore.txt)).

## Known limitations
Migrations in this sandbox were applied with `psql` (Prisma's native schema engine download was blocked); CI applies them with `prisma migrate deploy`.

## How to run / demonstrate
See the repository [README](../../README.md) (Docker or local setup) and [TESTING.md](../TESTING.md). Demo accounts: `owner@`, `broker@`, `tenant@`, `prospect@`, `facility@`, `admin@propertysphere.demo` / `Demo@1234`.
