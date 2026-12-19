# Assessment 13 - Property API documentation

## Objective
Document search, listings, inquiries, applications, lease, rent, payment and maintenance APIs.

## Implementation details
OpenAPI 3.0.3 spec (validated with openapi-spec-validator) served at `/api/v1/openapi.json` with Swagger UI at `/docs`; Postman collection (86 requests, auto token capture) generated from the spec; API guide with authentication, error conventions, pagination/filtering and authorization matrix; FastAPI auto-docs at `:8000/docs`.

## Files / modules involved
`docs/api/openapi.yaml`, `docs/api/README.md`, `postman/*`, `scripts/openapi-to-postman.mjs`

## Technical decisions
Spec-first artefacts kept in sync by a test that calls every documented route.

## Functional evidence
Swagger UI, Postman collection.

## Automated test references
`apps/api/test/openapi.test.ts` (87 checks).

## Execution results
Passing; spec validates.

## Known limitations
Response schemas are detailed for core resources and summarised for administrative endpoints.

## How to run / demonstrate
See the repository [README](../../README.md) (Docker or local setup) and [TESTING.md](../TESTING.md). Demo accounts: `owner@`, `broker@`, `tenant@`, `prospect@`, `facility@`, `admin@propertysphere.demo` / `Demo@1234`.
