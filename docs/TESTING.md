# Test report

All results below were produced by actually running the suites in the build environment on 2026-12-19 (Node 22, Python 3.13, PostgreSQL 16, Redis 7, Google Chrome for Playwright). Raw outputs are in [`evidence/`](evidence).

| Suite | Tool | Scope | Result |
|---|---|---|---|
| API unit + integration + security | Vitest + Supertest, real PostgreSQL | 7 files: `rent.unit`, `auth`, `authz`, `lifecycle`, `money`, `operations`, `openapi` | **138 passed, 0 failed** |
| API coverage | @vitest/coverage-v8 (`src/**`) | statements 73.93% · branches 75.57% · functions 84% · lines 73.93% | measured ([api-test-run.txt](evidence/api-test-run.txt)); includes untested `seed.ts`/`server.ts` |
| Web components | Vitest + React Testing Library + jsdom | UI primitives, role navigation, login form validation/errors/success | **8 passed** |
| Analytics | pytest + HTTPX (FastAPI TestClient) | Haversine correctness, bbox, radius/nearby, validation, API key, hand-computed analytics, valuation bands | **15 passed** |
| End-to-end | Playwright (Chrome) against live API + analytics + static web | discovery/search, owner analytics, active tenant lease & rent, FM restrictions, prospect inquiry | **5 passed** (+1 screenshot capture spec) |
| Lint / types | ESLint 9 + `tsc --noEmit` (API, web), Ruff (analytics) | | clean |
| Builds | `tsc` (API), `next build` static export (26 routes) | | success |
| Docker | `docker compose config` | | valid (images build in CI; no Docker daemon in the build sandbox) |

## Coverage of required scenarios
| Scenario | Test(s) |
|---|---|
| Authentication, refresh rotation, reuse detection, forged tokens | `auth.test.ts` |
| Role permissions & privilege escalation | `auth.test.ts`, `authz.test.ts` › role gates |
| Property ownership / IDOR | `authz.test.ts` › blocks IDOR |
| Unit availability | `lifecycle.test.ts` › occupied unit/manual override |
| Listing publication & expiry | `lifecycle.test.ts`, `operations.test.ts` › expires listings |
| Search filtering & geospatial | `operations.test.ts` › filters, radius search, fallback, validation; `test_service.py` |
| Duplicate applications (concurrent) | `lifecycle.test.ts` |
| Application approval (one per unit) | `lifecycle.test.ts` |
| Lease activation prerequisites & concurrency | `lifecycle.test.ts` |
| Overlapping leases (DB constraint) | `lifecycle.test.ts` |
| Renewal & termination | `lifecycle.test.ts` |
| Rent calculations & proration | `rent.unit.test.ts` |
| Payment idempotency, overpayment, decline, outage, webhook | `money.test.ts` |
| Deposit handling | `money.test.ts` |
| Maintenance status transitions | `operations.test.ts` › maintenance workflow |
| Document authorization & upload validation | `authz.test.ts` |
| Analytics correctness | `test_service.py` |
| Integration failures (analytics down, gateway down) | `operations.test.ts`, `money.test.ts` |
| Invalid inputs | 422 assertions across suites |
| Database failures | `operations.test.ts` › safe 500, readiness 503 |
| Concurrent requests | duplicate applications, approvals, activation, payments |
| Background jobs retry/backoff/recovery | `operations.test.ts` |
| API docs in sync with routes | `openapi.test.ts` (87 path/method checks) |

## How to reproduce
```bash
npm -w apps/api test             # requires Postgres; see apps/api/.env.test
npm -w apps/api run test:cov
npm -w apps/web test
cd apps/analytics && pytest -v
npm -w apps/web run e2e          # stack running; CHROME_PATH=/path/to/chrome optional
```
