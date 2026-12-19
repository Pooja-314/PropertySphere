---
title: "PropertySphere — Software Architecture and Technical Implementation"
subtitle: "Version 1.0 · December 2026"
---

# 1. Architecture overview
PropertySphere is a modular monolith business API (Express/TypeScript) that is the single owner of all business data in PostgreSQL, a static single-page frontend (Next.js), and a separately bounded, stateless analytics and geospatial service (FastAPI). Redis is an optional cache. External capabilities (maps, geocoding, storage, payments, e-signature, notifications) sit behind adapters.

# 2. System architecture diagram
![System architecture](../architecture/diagrams/system.png)

# 3. Service boundaries

| Service | Responsibility | Data ownership | Interfaces |
|---|---|---|---|
| Web (`apps/web`) | Presentation, UX validation, role navigation | none | HTTPS JSON to API |
| API (`apps/api`) | Business rules, authentication, authorization, transactions, integrations, jobs | all entities (sole writer) | REST `/api/v1`, signed webhooks |
| Analytics (`apps/analytics`) | Portfolio metrics, Haversine search, area aggregation | none (pure functions over request payloads) | REST, `x-api-key` |
| PostgreSQL | Authoritative store, integrity constraints, audit, job queue, document blobs | — | Prisma (pg adapter), raw SQL for locks |
| Redis | 30-second search cache | none | optional; failures ignored |

Authorization happens only in the API; the analytics service receives the minimum fields for properties the caller may see, so there is no duplicated authoritative data and no second place to get access control wrong.

# 4. Frontend architecture
- Next.js 15 App Router compiled to a static export (26 routes) for free CDN hosting; dynamic detail pages use query parameters.
- Route groups: public (landing, search, listing, login, register) and `(app)` wrapped in `AppShell`, which guards the session, renders role-specific navigation and the notification badge.
- State/data: TanStack Query; `useGet` for reads and `useAction` for mutations with toast feedback and cache invalidation; an API client that attaches the access token, transparently rotates the refresh token on 401 and maps errors to a typed `ApiError` with the server request id.
- Forms: React Hook Form with Zod resolvers; the server remains authoritative.
- UI kit: badges, stat tiles, tables, pagination, modal and confirmation dialogs, empty/loading/error states, toasts; Leaflet map with OpenStreetMap tiles; Recharts.
- Accessibility: labelled controls, skip link, `aria-current`, `role=alert/status`, native `<dialog>`.

# 5. Backend architecture
```
src/app.ts         middleware pipeline and router composition
src/lib/           config, prisma, auth, access, state, rent, audit, errors, http helpers, cache, metrics, logger
src/modules/       auth, properties(+units), listings(+search), crm, applications, leases(+rent, deposits),
                   payments(+webhooks, reconciliation), maintenance, documents, platform(dashboards, analytics, admin)
src/integrations/  http (timeout/retry), payment, esign, storage, notify, geo, analytics, signature
src/jobs/worker.ts DB-backed queue
```
Pipeline: request id → structured logging → security headers → CORS allow-list → raw body for webhooks → JSON (200 kB) → rate limits → routes → Zod validation → authorization → transactional service logic → uniform error handler.

# 6. FastAPI architecture
`app/schemas.py` (Pydantic models with coordinate/amount bounds and list size limits), `app/geo.py` (Haversine, bounding box), `app/analytics.py` (metric functions), `app/main.py` (routes, API-key dependency, request-id middleware with JSON logs, uniform 422 envelope). Stateless, horizontally scalable, no database connection. Benchmarks are in `apps/analytics/benchmarks`.

# 7. Database ER diagram
![Entity relationship diagram](../architecture/diagrams/er.png)

25 tables. Integrity mechanisms:

| Rule | Mechanism |
|---|---|
| No overlapping ACTIVE leases per unit | GiST exclusion constraint on `(unitId, daterange(startDate, endDate))` where status = ACTIVE |
| One open application per applicant per unit | partial unique index on open statuses |
| One confirmed visit per slot; one active maintenance assignment | partial unique indexes |
| Payment and webhook idempotency | unique `idempotencyKey`, `providerRef`, `(provider, eventId)` |
| Money and domain sanity | CHECK constraints (amounts > 0, paid ≤ amount, refunded ≤ deposit, coordinates, end > start, due day 1–28) |
| Referential integrity | foreign keys with explicit delete behaviour |

# 8. Data flow diagrams
![Rent payment data flow](../architecture/diagrams/dataflow-payment.png)

Search flow: Web → API validates filters → SQL filters + indexed bounding box → FastAPI `/geo/radius` exact distance filter/sort (fallback: identical in-process Haversine) → paginated response with `geo.engine`.

Analytics flow: Web → API collects authorized properties, units, active-lease rents, 12-month maintenance expenses and due rent items → FastAPI `/analytics/portfolio` → API returns metrics (503 with safe message if the service is unavailable).

# 9. Authentication architecture
- bcrypt (cost 12) password hashing; generic login error (no account enumeration).
- Access token: JWT HS256, 15 minutes, issuer-checked; `alg: none` and tampered tokens rejected.
- Refresh token: 48 random bytes, stored only as an HMAC hash, single use; rotation records `replacedBy`; reuse of a rotated token or a concurrent double refresh revokes the whole token family; logout and admin deactivation revoke.

# 10. Authorization model
Three layers: (1) role gates (`requireRole`); (2) resource relationships (`lib/access.ts`): property ownership rows or broker assignment, lease tenant, application applicant, maintenance assignee; (3) scoped queries for every list endpoint so unauthorized rows are never loaded. Lease approval, activation, termination and deposit settlement are owner-only. Documents return 404 to non-parties and log denials. Self-registration cannot create privileged roles; ACTIVE_TENANT is granted only by lease activation. A full endpoint-by-role matrix is in `docs/api/README.md`.

# 11. Rental lifecycle
![Lifecycle](../architecture/diagrams/lifecycle.png){width=65%}

State machines for listing, inquiry, visit, application, lease and maintenance are declared in one table (`lib/state.ts`); any other transition returns `409 INVALID_TRANSITION`. Every transition writes an audit row with actor and request id and, where relevant, a notification.

# 12. Transaction management

| Operation | Boundary and concurrency control |
|---|---|
| Application approval | Status-conditional update (optimistic) + unit row lock; unit → RESERVED; draft lease; audit; notification — one transaction |
| Lease activation | Single transaction: state + prerequisites (owner approval, signature), unit `FOR UPDATE`, overlap check, lease ACTIVE, unit OCCUPIED, rent schedule, deposit (or carry-over on renewal), tenant role, listings archived, audit. Exclusion constraint as final guard |
| Rent payment | PENDING insert with unique key → gateway call outside the transaction → settlement transaction guarded by `status = PENDING`, schedule row lock and CHECK constraint |
| Deposit changes | Deposit row lock; balance recomputed inside the lock |
| Background jobs | `FOR UPDATE SKIP LOCKED` claim; idempotent handlers; date-keyed enqueue; exponential backoff; FAILED parking with admin retry |

Database errors from constraints are translated to precise 409 codes instead of 500s.

# 13. API design
REST, JSON, versioned path `/api/v1`, plural resource nouns with action sub-resources for state transitions (`POST /leases/{id}/activate`), consistent pagination (`page`, `pageSize` ≤ 100, `meta`), filter query parameters, error envelope `{ error: { code, message, details, requestId } }`, idempotency header for payments, signed webhooks. OpenAPI 3.0.3 (validated) is served with Swagger UI; a Postman collection (86 requests) is generated from it; an automated test calls every documented route to prevent drift.

# 14. Security controls
Password hashing; JWT + rotating refresh tokens; RBAC and resource-level authorization; Zod/Pydantic validation; parameterised queries (Prisma and tagged-template raw SQL); per-route rate limits; CORS allow-list; helmet security headers (CSP, HSTS, frame-ancestors, nosniff); request ids; audit logging; secret management via validated environment variables; secure error responses and log redaction; document type sniffing, size limits and traversal-safe storage keys; webhook HMAC with timestamp tolerance; service API key with constant-time comparison; secret scanning and dependency scanning in CI. Current scan status: no critical npm advisories, no known Python vulnerabilities; remaining high npm advisories are confined to build/CLI tooling (Prisma CLI, Next.js build-time dependencies) and documented as accepted risks with an upgrade plan.

# 15. Integration architecture

| Integration | Adapter | Reliability and safety |
|---|---|---|
| OpenStreetMap Nominatim | `integrations/geo.ts` | 4 s timeout, 1 retry, user-agent; failure asks for manual coordinates |
| OpenStreetMap tiles | Leaflet in `components/map.tsx` | attribution |
| Analytics service | `integrations/analytics.ts` | API key, 5 s timeout, 2 retries (idempotent), local Haversine fallback for search |
| Payments (sandbox) | `integrations/payment.ts` | idempotency key, deterministic decline rule, no blind retries, PENDING on uncertainty, signed + deduplicated webhook, reconciliation |
| E-signature (sandbox, not legally binding) | `integrations/esign.ts` | deterministic envelope ids, signed idempotent webhook |
| Object storage | `integrations/storage.ts` | `local` (dev) or `db` (durable Postgres bytea); checksums; orphan cleanup on metadata failure |
| Notifications | `integrations/notify.ts` + job queue | durable in-app records; optional webhook with retries and idempotency header |

# 16. Docker architecture
Compose services: `postgres` (named volume, healthcheck), `redis` (AOF volume, healthcheck), `analytics`, `api` (multi-stage image, non-root, runs migrations then starts, healthcheck, 15 s graceful stop), `worker` (same image, worker process only), `web` (static build on unprivileged nginx with security headers) and an optional `seed` profile. All configuration comes from `.env` (git-ignored); `.env.example` documents every variable.

# 17. CI/CD
- `ci.yml`: API lint/typecheck and tests with coverage against a Postgres service after `prisma migrate deploy`; web lint, tests and build; analytics Ruff and pytest; Playwright e2e on a live stack with seeded data; security (gitleaks, npm audit, pip-audit, Trivy); Docker builds and compose validation.
- `deploy.yml`: staging on `main` (Render deploy hooks), production on `v*` tags gated by the `production` environment (GitHub Pages + Render) with a readiness smoke test.
- `backup.yml`: nightly logical backup with restore validation into a throwaway Postgres, stored as a 90-day artifact.
All workflows use free GitHub-hosted runners and free actions.

# 18. Testing strategy
Test pyramid with integration tests against a real PostgreSQL (constraints and locks are part of the behaviour), failure injection through seams (gateway replacement, analytics stub server, database ping spy), concurrency tests (parallel requests), unit tests for pure maths and state machines, component tests for UI behaviour, and Playwright journeys across roles.

# 19. Test evidence

| Suite | Result (executed 2026-12-19) |
|---|---|
| API (Vitest + Supertest, PostgreSQL) | 138 passed / 0 failed, 7 files |
| API coverage (v8, `src/**`) | statements 73.93%, branches 75.57%, functions 84% |
| Analytics (pytest + HTTPX) | 15 passed |
| Web (RTL) | 8 passed |
| End-to-end (Playwright, Chrome) | 5 passed |
| Lint/typecheck | ESLint + tsc (API, web), Ruff (analytics): clean |
| Production builds | API `tsc`, web `next build` (26 routes): success |
| Backup/restore | dump restored into a fresh database; row counts and exclusion constraint verified |

Raw outputs: `docs/evidence/`. Scenario-to-test mapping: `docs/TESTING.md`.

# 20. Deployment architecture
![Zero-cost deployment](../architecture/diagrams/deployment.png){width=80%}

| Component | Free platform | Notes |
|---|---|---|
| Web | GitHub Pages | HTTPS, CDN, built with API URL and base path |
| API (+ worker in-process) | Render free web service (Docker) | migrations on start, `/ready` health check |
| Analytics | Render free web service (Docker) | API key shared via Blueprint |
| Database | existing PostgreSQL, dedicated schema | no new database provisioned; TLS; pool of 10 |
| Files | PostgreSQL bytea | durable despite ephemeral container disks |
| Cache | existing Redis/Key Value (optional) | non-persistent acceptable |

Free-tier constraints addressed: services sleep after 15 minutes idle with about one minute cold start (surfaced in UI as retryable), 750 free instance hours per workspace shared by both services, ephemeral filesystem, 30-day expiry of free Render Postgres instances (backups and migration path documented), connection limits. Actual status: deployment-ready; not deployed from the build environment because it has no Render/GitHub credentials.

# 21. Reliability
Health (`/health`), readiness (`/ready` with DB/Redis checks), Prometheus-style metrics, JSON logs with request ids and redaction, graceful shutdown, timeouts and bounded retries only for idempotent calls, PENDING-state handling for uncertain payments, reconciliation and repair, retry-safe idempotent jobs with failure parking and controlled recovery, cache that fails open, analytics fallback, backups with restore validation. Five incident simulations (availability, duplicate application, payment mismatch, document exposure, failed activation) are documented with regression tests in `docs/incidents/`.

# 22. Scalability
Stateless API (JWT) scales horizontally; worker replicas are safe through `SKIP LOCKED`; analytics service is stateless; indexes match query patterns; geo search pre-filters by indexed bounding box with exact distance on a bounded candidate set (~5 ms for 500 candidates). Upgrade paths: PostGIS for large inventories, Redis-backed rate limiting and caching for multi-instance deployments, S3-compatible object storage, read replicas for analytics payloads.

# 23. Architectural decisions

| Decision | Reason | Trade-off |
|---|---|---|
| Modular monolith + separate analytics service | one transactional owner; Python where it adds value | extra network hop (timeouts, fallback) |
| Prisma with pg driver adapter | type safety; no native query engine at runtime | raw SQL for advanced constraints |
| Integrity in the database | correctness under races and future code paths | PostgreSQL-specific features |
| PostgreSQL job queue | zero extra infrastructure; transactional enqueue | lower throughput than Redis queues |
| Redis as optional cache | free Redis is non-persistent | cache misses hit the database |
| Static SPA | ₹0 hosting | refresh token in localStorage (documented) |
| Documents in PostgreSQL on free hosting | durable without a paid bucket | database growth; 5 MB cap |
| Haversine instead of PostGIS | works on any PostgreSQL | candidate cap |
| Owner-only lease authority | legal/financial responsibility | brokers depend on owners for activation |

# 24. Limitations
- Sandbox payments and e-signature only (by design); no legally binding signatures, no real money.
- Not publicly deployed from the build environment; manual deployment steps documented.
- Docker images were not built in the build sandbox (no Docker daemon); CI builds them.
- Migrations in the sandbox were applied with `psql` because Prisma's native schema-engine download was blocked by the sandbox network; CI and Docker use `prisma migrate deploy`.
- Remaining high-severity advisories in build/CLI tooling pending a Prisma 7 upgrade.
- No S3 adapter; documents stored in PostgreSQL on free hosting.
- In-memory rate limiting per instance; JWT role claim may lag a role change by up to 15 minutes.
