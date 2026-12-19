# Security checklist

| Control | Implementation | Verified by |
|---|---|---|
| Password hashing | bcrypt cost 12 (`modules/auth.ts`) | auth.test.ts |
| AuthN middleware | JWT HS256, issuer check, 15 min expiry; `alg:none` rejected | auth.test.ts "rejects forged tokens" |
| Refresh tokens | random 48 B, HMAC-hashed at rest, single-use rotation, family revocation on reuse, revoked on logout/deactivation | auth.test.ts |
| RBAC | `requireRole` on every privileged route | authz.test.ts |
| Resource-level authZ / IDOR | ownership/assignment/party checks in `lib/access.ts`; scoped list queries | authz.test.ts (IDOR, tenant isolation) |
| Privilege escalation | self-registration limited to OWNER/BROKER/PROSPECTIVE_TENANT; ACTIVE_TENANT only via lease activation; admins provision FM/admin | auth.test.ts |
| Document protection | party-only access, 404 to outsiders, audit on download & denial, magic-byte sniffing, 5 MB cap, server-generated keys, path traversal guard, `nosniff`, `no-store` | authz.test.ts |
| Input validation | Zod on every body/query/param; Pydantic in FastAPI | 422 tests in all suites |
| SQL injection | Prisma parameterised queries; raw SQL only via tagged templates (`$queryRaw\`…${v}\``) | code review |
| Rate limiting | 20 req/min `/auth`, 300 req/min API (per IP, `trust proxy` 1) | config |
| CORS | explicit origin allow-list (`CORS_ORIGINS`), no credentials | config |
| Security headers | helmet (CSP, HSTS, frame-ancestors, nosniff, referrer policy); nginx headers for web | auth.test.ts header assertions |
| Request IDs | `x-request-id` validated/propagated, in logs, errors and audit rows | auth.test.ts |
| Audit logging | `AuditLog` for property, unit, listing, application, lease, deposit, payment, maintenance, document, user, job actions | lifecycle/money tests |
| Secret management | env vars only, zod-validated at boot (min 32-char JWT secrets); `.env*` git-ignored; gitleaks in CI | CI security job |
| Environment separation | `.env.test` (test DB), local `.env`, Render env groups for staging/production; seed refuses production without `ALLOW_SEED=true` | seed.ts |
| Secure errors | uniform envelope; 500s return generic text; logs redact auth headers/passwords | operations.test.ts "safe 500" |
| Duplicate requests | idempotency keys (payments), partial unique indexes (applications, visit slots), webhook event dedupe | lifecycle/money tests |
| Race conditions | `FOR UPDATE` row locks, optimistic status-conditional updates, exclusion constraint, SKIP LOCKED jobs | concurrency tests |
| Webhook verification | HMAC-SHA256 with timestamp tolerance (300 s), constant-time compare | rent.unit.test.ts, money.test.ts |
| Service-to-service auth | `x-api-key` with `hmac.compare_digest` on FastAPI | test_service.py |
| Dependency scanning | `npm audit`, `pip-audit`, Trivy (CI) | docs/evidence |

## Dependency scan status (2026-12-19, sandbox run)
- `pip-audit` (analytics runtime): **no known vulnerabilities** after upgrading to FastAPI 0.168.3 / Starlette 1.11.1.
- `npm audit --omit=dev`: **0 critical**. Remaining *high* advisories are in build/CLI tooling, not request-handling code:
  - `prisma` CLI 6.x chain (`@prisma/config` → `effect`, `deepmerge-ts`): used only for `generate`/`migrate`; fix requires Prisma 7 (breaking generator change) — planned upgrade.
  - `next` nested `postcss`/`sharp`: build-time CSS processing and image optimisation; the app is a static export with `images.unoptimized`, so `sharp` is not executed at runtime.
  - Accepted risk, tracked; CI fails on **critical** and reports **high**.
- Zod upgraded to v4 to clear a high-severity advisory.
- 2026-12-19 CI fix: Vitest 3 -> 4.1 (dev-only, clears critical GHSA-82fw-gwwq-j7x9 and tinypool GHSA-5gmw-xhrv-c9v3/GHSA-85c8-ppgw-ccpr); pytest 9.2.0 (PYSEC-2026-1845); `npm audit fix` (non-breaking lockfile refresh); web image now runs as non-root `USER 101` (Trivy DS-0002). `npm audit --audit-level=critical` is clean for prod **and** dev deps; `pip-audit` clean for runtime and dev requirements; gitleaks clean.
- Rejected Dependabot majors (breaking): `@prisma/adapter-pg` 7 (must match Prisma client 6), `eslint` 10 (plugin support pending). Accepted: actions/checkout, setup-node, upload-artifact v7, gitleaks-action v3, trivy-action v0.36.0, helmet 9, jsdom 31, @vitejs/plugin-react 6, httpx 0.29, pytest 9.2, ruff 0.17.7.

## Known residual risks
- Refresh token in `localStorage` (static hosting). Mitigations: short access TTL, rotation + reuse detection, strict CSP on API. Production hardening: same-site API domain + httpOnly cookie.
- JWT role claim can lag a role change by ≤15 min; resource checks still use DB relationships.
- Rate limiting is in-memory per instance (adequate for a single free instance; use a Redis store when scaling out).
