# Assessment 04 - Property authorization

## Objective
Enforce owner, broker, tenant and facility roles; protect document access; verify ownership/lease relationships on every sensitive API.

## Implementation details
JWT auth with refresh rotation and reuse detection; `requireRole` RBAC; resource-level checks in `lib/access.ts` (ownership, broker assignment, lease party, application party, maintenance assignee); scoped list queries; document access via `canAccessDocument` with 404 for outsiders and audited denials; owner-only lease approval/activation/termination and deposit settlement.

## Files / modules involved
`apps/api/src/lib/{auth,access}.ts`, `modules/documents.ts`, `docs/api/README.md` (authorization matrix), `docs/security/SECURITY_CHECKLIST.md`

## Technical decisions
Defence in depth: role gate + relationship check + scoped queries; privileged roles cannot be self-registered; ACTIVE_TENANT is earned through lease activation only.

## Functional evidence
Authorization matrix; e2e shows facility manager limited to two nav items and API denying leases.

## Automated test references
`authz.test.ts` (IDOR, broker scope, tenant isolation, document protection, spoofed uploads, role gates); `auth.test.ts` (escalation, forged tokens).

## Execution results
All authorization tests pass.

## Known limitations
Role claim in the JWT can lag a role change by up to 15 minutes (relationship checks still use the DB).

## How to run / demonstrate
See the repository [README](../../README.md) (Docker or local setup) and [TESTING.md](../TESTING.md). Demo accounts: `owner@`, `broker@`, `tenant@`, `prospect@`, `facility@`, `admin@propertysphere.demo` / `Demo@1234`.
