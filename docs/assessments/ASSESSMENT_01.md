# Assessment 01 - Property frontend

## Objective
Build property search, listing details, owner portal, broker CRM, tenant portal, lease dashboard and maintenance request screens.

## Implementation details
Next.js 15 App Router SPA (static export) with 26 routes: public landing, search (filters, map, pagination, near-me radius), listing details (inquiry, visit slots, application form), login/register, and an authenticated workspace with role-specific dashboards for all six roles plus properties, units, listings, inquiries, visits, applications, leases (+detail with lifecycle stepper, payments, occupants, audit trail), rent, deposits, payments (reconciliation banner), maintenance, documents, analytics (Recharts), notifications, profile and admin.

## Files / modules involved
`apps/web/src/app/**`, `components/app-shell.tsx` (role navigation + session guard), `components/ui.tsx`, `components/map.tsx` (Leaflet/OSM), `lib/api.ts` (refresh rotation, error mapping), `lib/hooks.ts` (TanStack Query)

## Technical decisions
Static export for ₹0 hosting; query-string detail routes instead of dynamic segments; React Hook Form + Zod for UX validation only (server is authoritative); invalidate-all on mutation for consistency over micro-caching; every screen has loading, empty and error states, toasts and confirmation dialogs for destructive actions; accessible labels, skip link, `aria-current`, keyboard-usable dialogs.

## Functional evidence
Screenshots of 26 real screens in `docs/submission/screenshots/` captured by Playwright from the running stack.

## Automated test references
`apps/web/test/components.test.tsx` (8 RTL tests); `apps/web/e2e/workflows.spec.ts` (5 Playwright journeys).

## Execution results
Web 8/8 passed; e2e 5/5 passed ([evidence](../evidence/web-test-run.txt), [e2e](../evidence/e2e-test-run.txt)); `next build` succeeded (26 static routes).

## Known limitations
Map tiles could not load inside the build sandbox (OSM blocked by its network allow-list), so screenshots show the map frame without tiles; tiles load normally on an open network. Property images are URL references (no image upload UI).

## How to run / demonstrate
See the repository [README](../../README.md) (Docker or local setup) and [TESTING.md](../TESTING.md). Demo accounts: `owner@`, `broker@`, `tenant@`, `prospect@`, `facility@`, `admin@propertysphere.demo` / `Demo@1234`.
