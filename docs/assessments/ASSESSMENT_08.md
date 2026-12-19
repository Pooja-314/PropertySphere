# Assessment 08 - Property integrations

## Objective
Integrate maps, object storage, e-signature sandbox, payment sandbox and notifications without creating legally binding signatures.

## Implementation details
OpenStreetMap Nominatim geocoding (timeout, retry, UA) and Leaflet OSM tiles; storage port with `local` and durable `db` (Postgres bytea) adapters; sandbox e-signature adapter + HMAC-signed idempotent webhook; sandbox payment gateway (idempotency key, deterministic decline rule) + signed, deduplicated webhook and reconciliation; in-app notifications with optional outbound webhook delivered by the retrying job queue; FastAPI client with API key, timeout and retries.

## Files / modules involved
`apps/api/src/integrations/*.ts`, `modules/payments.ts`, `modules/documents.ts`

## Technical decisions
Adapters behind small interfaces with test seams (`setPaymentGateway`); never blind-retry non-idempotent charges; sandbox mode labelled in API responses and UI.

## Functional evidence
Lease approval response includes `esign.mode = sandbox, legallyBinding: false`; payment references `sbx_*`.

## Automated test references
`money.test.ts` (outage → PENDING → webhook), `rent.unit.test.ts` (signatures), `operations.test.ts` (analytics outage fallback), `authz.test.ts` (storage).

## Execution results
All passing.

## Known limitations
No live payment/e-signature providers (by design). S3-compatible storage adapter not implemented (no free bucket without a card); Postgres storage capped at 5 MB/file.

## How to run / demonstrate
See the repository [README](../../README.md) (Docker or local setup) and [TESTING.md](../TESTING.md). Demo accounts: `owner@`, `broker@`, `tenant@`, `prospect@`, `facility@`, `admin@propertysphere.demo` / `Demo@1234`.
