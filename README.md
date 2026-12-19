# PropertySphere

**Property Listings, Rental Lifecycle & Facility Management Platform** — a monorepo with a Next.js frontend, an Express/Prisma business API, a FastAPI analytics/geospatial service, PostgreSQL and Redis.

| Layer | Stack | Path |
|---|---|---|
| Web | Next.js 15 App Router (static export), React 19, TypeScript, Tailwind 4, TanStack Query, React Hook Form, Zod, Leaflet + OpenStreetMap, Recharts | `apps/web` |
| API | Node 22, Express 5, TypeScript, Prisma 6 (pg driver adapter), Zod, JWT, pino | `apps/api` |
| Analytics | Python 3.12, FastAPI, Pydantic, pytest, HTTPX | `apps/analytics` |
| Data | PostgreSQL 16 (constraints, exclusion constraint, partial unique indexes), Redis 7 (optional cache) | `prisma/` |
| Shared | Role/enum contracts | `packages/shared` |

Roles: **Property Owner, Broker, Prospective Tenant, Active Tenant, Facility Manager, Administrator** — each with its own dashboard, navigation and server-side permissions.

## Quick start (Docker)

```bash
cp .env.example .env          # replace every change-me value
docker compose up --build -d                 # postgres, redis, analytics, api (+ migrations), worker, web
docker compose --profile seed run --rm seed  # load synthetic demo data (idempotent)
```
Open http://localhost:3000 (web), http://localhost:4000/docs (Swagger UI), http://localhost:8000/docs (FastAPI docs).

Demo accounts (synthetic): `owner@`, `owner2@`, `broker@`, `tenant@` (active tenant), `prospect@`, `facility@`, `admin@propertysphere.demo` — password `Demo@1234`.

## Local development (without Docker)

```bash
npm ci
pip install -r apps/analytics/requirements-dev.txt
cp .env.example apps/api/.env              # point DATABASE_URL at a local Postgres 16
npx prisma migrate deploy --schema prisma/schema.prisma
npx prisma generate --schema prisma/schema.prisma
npm run db:seed
npm run dev:api                            # http://localhost:4000
(cd apps/analytics && uvicorn app.main:app --reload --port 8000)
npm run dev:web                            # http://localhost:3000
```

## Tests

```bash
npm -w apps/api test          # 138 Vitest + Supertest tests against a real Postgres (uses apps/api/.env.test)
npm -w apps/web test          # React Testing Library
(cd apps/analytics && pytest) # pytest + HTTPX TestClient
npm -w apps/web run e2e       # Playwright against a running stack (CHROME_PATH optional)
```
Latest captured results: [`docs/TESTING.md`](docs/TESTING.md) and [`docs/evidence/`](docs/evidence).

## Documentation map

- Architecture, ER and data-flow diagrams: [`docs/architecture/ARCHITECTURE.md`](docs/architecture/ARCHITECTURE.md)
- Analytics formulas and assumptions: [`docs/architecture/analytics.md`](docs/architecture/analytics.md)
- API guide + authorization matrix: [`docs/api/README.md`](docs/api/README.md) · OpenAPI: [`docs/api/openapi.yaml`](docs/api/openapi.yaml) · Postman: [`postman/`](postman)
- Security checklist: [`docs/security/SECURITY_CHECKLIST.md`](docs/security/SECURITY_CHECKLIST.md)
- Zero-cost deployment: [`docs/deployment/DEPLOYMENT.md`](docs/deployment/DEPLOYMENT.md)
- Incident simulations: [`docs/incidents/`](docs/incidents)
- Assessments 01–15: [`docs/assessments/`](docs/assessments)
- Git workflow, releases, migration governance: [`CONTRIBUTING.md`](CONTRIBUTING.md), [`RELEASE.md`](RELEASE.md), [`docs/architecture/migration-governance.md`](docs/architecture/migration-governance.md)
- Submission PDFs: [`docs/submission/`](docs/submission)

## Sandbox notice

Payments and e-signatures use **sandbox adapters**: no real money moves and signatures are **not legally binding**. All data is synthetic.
