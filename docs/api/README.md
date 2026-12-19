# API guide

- **Base URL**: `/api/v1` · **Spec**: [`openapi.yaml`](openapi.yaml) (served at `/api/v1/openapi.json`, Swagger UI at `/docs`) · **Postman**: `postman/PropertySphere.postman_collection.json` (generated from the spec by `npm run docs:postman`; the Login request stores tokens automatically).
- **Sync guard**: `apps/api/test/openapi.test.ts` calls every documented method/path and fails if the router does not implement it.

## Authentication
1. `POST /auth/login` → `{ accessToken, refreshToken, user }`. Send `Authorization: Bearer <accessToken>`.
2. Access tokens expire after 15 minutes → `POST /auth/refresh { refreshToken }` returns a new pair. Each refresh token is single-use; presenting an already-rotated token revokes the entire session family (theft detection).
3. `POST /auth/logout { refreshToken }` revokes. Deactivating a user revokes all their refresh tokens.
4. Role changes (e.g. prospective → active tenant on lease activation) are reflected in the next access token.

## Error conventions
```json
{ "error": { "code": "LEASE_OVERLAP", "message": "Unit already has an overlapping active lease", "details": null, "requestId": "6f0c…" } }
```
| HTTP | When |
|---|---|
| 400 BAD_REQUEST | semantic input error (e.g. unsupported file type) |
| 401 UNAUTHORIZED | missing/invalid/expired token, bad webhook signature |
| 403 FORBIDDEN | role or resource relationship check failed |
| 404 NOT_FOUND | missing resource, or a document the caller may not access |
| 409 CONFLICT family | `INVALID_TRANSITION`, `DUPLICATE_APPLICATION`, `LEASE_OVERLAP`, `UNIT_UNAVAILABLE`, `IDEMPOTENCY_MISMATCH`, `OVERPAYMENT`, `SLOT_TAKEN`, `STALE_STATE`, … |
| 413 FILE_TOO_LARGE | upload > 5 MB |
| 422 VALIDATION_ERROR | schema validation (details = flattened field errors) |
| 429 RATE_LIMITED | 20/min on `/auth`, 300/min elsewhere (per IP) |
| 502/503 | sandbox provider or analytics/geocoder unavailable (safe, retryable) |
| 500 INTERNAL_ERROR | generic message only; details in logs by `requestId` |

## Pagination & filtering
`page` (≥1, default 1) and `pageSize` (1–100, default 20) → `{ data, meta: { page, pageSize, total, totalPages } }`. Filters are query parameters documented per endpoint (e.g. `status`, `priority`, `leaseId`). Search supports `q, city, area, type, minPrice, maxPrice, bedrooms, bathrooms, amenities (comma list, all required), availableOnly, featured, lat, lng, radiusKm, sort=newest|price_asc|price_desc|distance`.

## Endpoint authorization matrix
O = Owner (of that property) · B = Broker (assigned to that property) · PT = Prospective tenant · AT = Active tenant · FM = Facility manager (assigned) · A = Admin · ✓ party = only if the caller is a party to the record

| Area | Endpoint | O | B | PT | AT | FM | A |
|---|---|---|---|---|---|---|---|
| Properties | create | ✓ | – | – | – | – | ✓ |
| | read/update, units, images, history | ✓ own | ✓ assigned | – | – | – | ✓ |
| | assign broker, add co-owner | ✓ own | – | – | – | – | ✓ |
| | verify | – | – | – | – | – | ✓ |
| Listings | public search/detail | public | public | public | public | public | public |
| | create/edit/publish/expire/archive | ✓ own | ✓ assigned | – | – | – | ✓ |
| | feature | – | – | – | – | – | ✓ |
| Inquiries/visits | create | – | – | ✓ | ✓ | – | – |
| | respond/assign/confirm/complete | ✓ own | ✓ assigned | – | – | – | ✓ |
| | list | scoped | scoped | own | own | – | all |
| | cancel visit / close inquiry | ✓ | ✓ | own | own | – | ✓ |
| Applications | submit / withdraw | – | – | ✓ | ✓ | – | – |
| | review/approve/reject | ✓ own | ✓ assigned | – | – | – | ✓ |
| Leases | read | ✓ own | ✓ assigned | ✓ party | ✓ party | ✗ | ✓ |
| | edit draft, renew | ✓ | ✓ | – | – | – | ✓ |
| | approve, activate, terminate | ✓ own | ✗ | – | – | – | ✓ |
| | sign | – | – | ✓ party | ✓ party | – | – |
| | occupants | ✓ | ✓ | ✓ party | ✓ party | – | ✓ |
| Rent | list/summary | scoped | scoped | own | own | – | all |
| Payments | pay | – | – | ✓ tenant of lease | ✓ tenant of lease | – | – |
| | reconciliation | ✓ scoped | – | – | – | – | ✓ (+repair) |
| Deposits | deduct/refund | ✓ own | ✗ | – | – | – | ✓ |
| Maintenance | create | ✓ own unit | – | – | ✓ leased unit | – | ✓ |
| | assign | ✓ | ✓ | – | – | – | ✓ |
| | start/resolve | – | – | – | – | ✓ assigned | ✓ |
| | close/cancel | ✓ | ✓ | – | requester | – | ✓ |
| | expenses | ✓ | – | – | – | ✓ assigned | ✓ |
| Documents | upload | ✓ party | ✓ party | ✓ own application | ✓ party | – | ✓ |
| | download/list | ✓ party | ✓ party | ✓ party | ✓ party | – | ✓ |
| Analytics | portfolio/areas | scoped | scoped | – | – | – | all |
| Admin | users, audit, jobs | – | – | – | – | – | ✓ |

Every ✓ is enforced server-side in `apps/api/src/lib/access.ts` / module handlers and covered by `apps/api/test/authz.test.ts`, `lifecycle.test.ts`, `money.test.ts`, `operations.test.ts`.
