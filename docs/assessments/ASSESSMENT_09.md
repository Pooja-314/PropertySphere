# Assessment 09 - Docker property stack

## Objective
Containerize UI, API, analytics service, PostgreSQL, Redis and workers with secure storage and health checks.

## Implementation details
`docker-compose.yml` with postgres (volume, healthcheck), redis (AOF volume, healthcheck), analytics, api (runs migrations then starts; uploads volume), worker (same image, worker-only), web (nginx-unprivileged serving the static build) and an optional `seed` profile. Multi-stage Dockerfiles, non-root users, HEALTHCHECKs, graceful shutdown (SIGTERM handling, `stop_grace_period`).

## Files / modules involved
`docker-compose.yml`, `apps/{api,web,analytics}/Dockerfile`, `infrastructure/docker/nginx.conf`

## Technical decisions
Worker split from API locally (scales independently via SKIP LOCKED); env via `.env` (git-ignored); uploads on a named volume locally, Postgres storage in free deploys.

## Functional evidence
`docker compose config` validated.

## Automated test references
CI job `docker` builds all three images and validates compose.

## Execution results
Compose validated locally; image builds run in GitHub Actions (no Docker daemon available in the build sandbox, so no local image build evidence).

## Known limitations
Images were not built inside this sandbox.

## How to run / demonstrate
See the repository [README](../../README.md) (Docker or local setup) and [TESTING.md](../TESTING.md). Demo accounts: `owner@`, `broker@`, `tenant@`, `prospect@`, `facility@`, `admin@propertysphere.demo` / `Demo@1234`.
