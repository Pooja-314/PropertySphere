# Assessment 02 - Property backend APIs

## Objective
Implement properties, units, listings, inquiries, site visits, applications, leases, rent schedules, payments and maintenance endpoints.

## Implementation details
Express 5 + TypeScript REST API under `/api/v1` with 86 documented operations across auth, properties/units, listings/search, inquiries, visits, applications, leases, rent, deposits, payments (+webhooks, reconciliation), maintenance, documents, notifications, dashboards, analytics, admin. Uniform error envelope, Zod validation, pagination, filtering, request IDs, versioned path.

## Files / modules involved
`apps/api/src/app.ts`, `modules/*.ts`, `lib/{errors,http,access,state,audit}.ts`

## Technical decisions
Modular-monolith with module routers and shared libs; validation at the trust boundary; services keep critical logic in transactions (`activateLease`, `settlePayment`); errors never leak stack/SQL; rate limits per route group.

## Functional evidence
Swagger UI at `/docs`; live responses in `docs/evidence/observability-live.txt`; Postman collection with 86 requests.

## Automated test references
`apps/api/test/*.test.ts` — success, invalid input (422), authorization (401/403/404) and failure paths for every module.

## Execution results
138/138 API tests passed ([evidence](../evidence/api-test-files.txt)).

## Known limitations
No bulk import endpoints; image upload is by URL.

## How to run / demonstrate
See the repository [README](../../README.md) (Docker or local setup) and [TESTING.md](../TESTING.md). Demo accounts: `owner@`, `broker@`, `tenant@`, `prospect@`, `facility@`, `admin@propertysphere.demo` / `Demo@1234`.
