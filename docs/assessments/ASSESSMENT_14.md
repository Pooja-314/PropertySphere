# Assessment 14 - Property deployment

## Objective
Deploy portals and services with HTTPS, private database, secure file storage, backups, monitoring and environment separation.

## Implementation details
Zero-cost deployment architecture: GitHub Pages (web), Render free web services (API with in-process worker, analytics) via Blueprint, existing Postgres reused with a dedicated schema (no new database), documents in Postgres, optional existing Redis; backups (scripts + nightly workflow with restore validation), health/readiness/metrics monitoring, environment separation table.

## Files / modules involved
`docs/deployment/DEPLOYMENT.md`, `infrastructure/deployment/{render.yaml,backup.sh,restore.sh}`, `.github/workflows/{deploy,backup}.yml`

## Technical decisions
Free-tier limits addressed: cold starts, 750 shared instance hours, ephemeral disk, 30-day free DB expiry, connection pool sizing, non-persistent Redis.

## Functional evidence
Backup/restore validated locally ([backup-restore.txt](../evidence/backup-restore.txt)).

## Automated test references
`/ready` checks used as Render health check; smoke test in deploy workflow.

## Execution results
Deployment-ready; **not deployed** from this environment (no Render/GitHub credentials).

## Known limitations
Live URLs must be created by following DEPLOYMENT.md §3.

## How to run / demonstrate
See the repository [README](../../README.md) (Docker or local setup) and [TESTING.md](../TESTING.md). Demo accounts: `owner@`, `broker@`, `tenant@`, `prospect@`, `facility@`, `admin@propertysphere.demo` / `Demo@1234`.
