# PropertySphere — Architecture

## 1. Overview
PropertySphere is a modular monolith API plus a separately bounded analytics service:

![System architecture](diagrams/system.png)

| Service | Responsibility | Owns data? |
|---|---|---|
| `apps/web` (Next.js static SPA) | UI for six roles; client-side validation for UX only | No |
| `apps/api` (Express) | All business rules, authN/authZ, transactions, integrations, background jobs | **Yes** — sole writer to PostgreSQL |
| `apps/analytics` (FastAPI) | Stateless computation: portfolio metrics, Haversine search, area aggregation | No — receives already-authorized inputs |
| PostgreSQL | Authoritative store, integrity constraints, audit log, job queue, durable document blobs | — |
| Redis | Optional 30 s read-through cache for public search; system degrades to DB when absent | No (cache only) |

**Data ownership rule:** every entity in `prisma/schema.prisma` is owned and written only by the Express API. The analytics service never connects to the database; Express sends it the minimum fields needed and only for properties the caller may see, so authorization is enforced in one place and no business data is duplicated.

## 2. Backend architecture (`apps/api/src`)
```
lib/         config (zod-validated env), prisma client, auth (JWT/refresh rotation), access (resource-level authz),
             state (state machines), rent (pure money/date maths), audit, errors (uniform envelope), cache, metrics
modules/     auth · properties(+units) · listings(+search) · crm(inquiries, visits) · applications ·
             leases(+rent, deposits) · payments(+webhooks, reconciliation) · maintenance · documents · platform
integrations/ http (timeout + bounded retry) · payment (sandbox) · esign (sandbox) · storage (local | db) ·
             notify · geo (Nominatim + Haversine fallback) · analytics client · signature (HMAC webhooks)
jobs/        worker: DB-backed queue, FOR UPDATE SKIP LOCKED, exponential backoff, FAILED parking + admin retry
```
Request pipeline: request-id → structured log → helmet → CORS allow-list → (raw body for webhooks) → JSON 200 kB limit → rate limit (20/min auth, 300/min API) → router → zod validation → authorization → service logic in transactions → uniform error handler (no stack traces or SQL leak).

## 3. Frontend architecture (`apps/web/src`)
- App Router with a public area (`/`, `/search`, `/listing`, `/login`, `/register`) and an authenticated `(app)` route group wrapped by `AppShell` (session guard, role navigation, notifications badge).
- Static export (`output: 'export'`) so the UI is hostable for ₹0 on GitHub Pages/Cloudflare Pages; detail pages use query parameters (`/leases/detail/?id=`) instead of dynamic segments.
- Data: TanStack Query (`useGet`, `useAction` invalidate-on-success), API client with transparent refresh-token rotation and safe error mapping.
- Forms: React Hook Form + Zod; server remains authoritative.
- Components: `ui.tsx` (badges, stats, tables, pager, modal, confirm dialog, empty/loading/error states), Leaflet map with OSM tiles, Recharts.

## 4. Database design
![ER diagram](diagrams/er.png)

Key integrity mechanisms (`prisma/migrations/*/migration.sql`):
| Rule | Mechanism |
|---|---|
| No overlapping ACTIVE leases per unit | `EXCLUDE USING gist (unitId WITH =, daterange(start,end,'[]') WITH &&) WHERE status='ACTIVE'` + row lock in activation |
| One open application per applicant per unit | partial unique index `WHERE status IN ('SUBMITTED','UNDER_REVIEW','APPROVED')` |
| One confirmed visit per slot | partial unique index on `(listingId, scheduledAt) WHERE status='CONFIRMED'` |
| One active maintenance assignment | partial unique index `WHERE active` |
| Payment idempotency | `Payment.idempotencyKey UNIQUE`, `providerRef UNIQUE`, `WebhookEvent(provider,eventId) UNIQUE` |
| Money sanity | CHECK `amount > 0`, `paidAmount <= amount`, `refundedAmount <= amount`, coordinates in range, `endDate > startDate`, `dueDay 1..28` |
| Referential integrity | FKs with explicit `onDelete` (Restrict for owners/tenants, Cascade for children, SetNull for optional actors) |

Indexes follow query patterns: `(status, dueDate)` for overdue jobs, `(latitude, longitude)` for bounding-box search, `(status, featured)` for listing search, `(userId, readAt)` for notifications, `(entity, entityId)` for audit.

## 5. Authentication & authorization
- Passwords: bcrypt cost 12. Access JWT (HS256, 15 min, issuer-checked). Refresh tokens: 48 random bytes, stored as HMAC hash, single-use rotation with family revocation on reuse; logout and user deactivation revoke.
- RBAC via `requireRole`, **plus** resource-level checks in `lib/access.ts` on every sensitive operation: property ownership (`PropertyOwnership`) or broker assignment, lease party, application party, maintenance assignee. List endpoints apply scope filters in the query (no post-filtering), so cross-tenant rows are never loaded.
- Documents return **404** to non-parties (prevents ID probing) and every download/denial is audited.

## 6. Rental lifecycle and transactions
![Lifecycle](diagrams/lifecycle.png)

State machines live in `lib/state.ts`; any transition not listed throws `409 INVALID_TRANSITION`.
| Operation | Transaction boundary & concurrency control |
|---|---|
| Approve application | TX: conditional update on current status (optimistic), `SELECT … FOR UPDATE` on unit, unit → RESERVED, lease DRAFT created, audit, notification |
| Activate lease | TX (Read Committed): lease state check, `SELECT … FOR UPDATE` on unit, overlap query, lease ACTIVE, unit OCCUPIED, rent schedule `createMany`, deposit, tenant role, listings archived, audit. Exclusion constraint is the final guard. |
| Pay rent | Insert PENDING payment (unique key) → gateway call outside TX → settle TX guarded by `WHERE status='PENDING'` + schedule row lock + CHECK `paid <= amount` |
| Deposit deduction/refund | TX with `FOR UPDATE` on deposit, balance recomputed inside the lock |
| Jobs | claim with `FOR UPDATE SKIP LOCKED`; handlers idempotent; daily jobs deduplicated by `idempotencyKey = type:date` |

![Payment data flow](diagrams/dataflow-payment.png)

## 7. Integrations
| Adapter | Mode | Safety |
|---|---|---|
| OpenStreetMap Nominatim (geocode) | live public API | 4 s timeout, 1 retry, UA header, failure → user asked for coordinates |
| OSM tiles (Leaflet) | live public tiles | attribution shown |
| FastAPI analytics | internal | `x-api-key`, 5 s timeout, 2 retries (pure, idempotent), local Haversine fallback for search |
| Payment gateway | **SANDBOX** | idempotency key, no blind retry, PENDING on failure, HMAC-signed + deduplicated webhook, reconciliation |
| E-signature | **SANDBOX**, not legally binding | deterministic envelope id, signed idempotent webhook |
| Object storage | `local` (dev) / `db` (Postgres bytea, durable on free hosts) | server-generated keys, traversal guard, magic-byte sniffing, 5 MB cap, checksum |
| Notifications | in-app (durable) + optional webhook via job queue | retries with backoff, idempotency header |

## 8. Observability
pino JSON logs with redaction (authorization, cookies, passwords), request IDs propagated (`x-request-id` in/out, stored in audit rows), `/health`, `/ready` (DB + Redis status, 503 when DB down), `/metrics` (Prometheus text: requests, 4xx/5xx, avg latency, per-route counts, job outcomes), graceful shutdown (SIGTERM → stop worker → close server → disconnect DB/Redis, 10 s cap).

## 9. Scalability & reliability notes
- API is stateless (JWT) → horizontal scaling; worker can run as separate replicas safely (SKIP LOCKED).
- Search: bounding box uses an index; exact distances computed for ≤500 candidates (benchmarked at ~5 ms per call). Beyond that, migrate to PostGIS `ST_DWithin` with a GiST index (documented upgrade path).
- Prisma client uses the `pg` driver adapter with a 10-connection pool (fits free Postgres connection limits).
- Free-tier cold starts (~1 min on Render) are surfaced in the UI as a retryable network message.

See also [decisions.md](decisions.md) and [analytics.md](analytics.md).
