# Assessment 12 - Property workflow testing

## Objective
Test overlapping leases, ownership checks, duplicate applications, rent calculations, renewal, deposit handling and maintenance status.

## Implementation details
138 API tests on a real Postgres including concurrency (parallel applications, approvals, activations, payments), DB-constraint bypass test, renewal/termination, deposits, maintenance transitions, jobs; 15 analytics tests; 8 component tests; 5 e2e journeys.

## Files / modules involved
`apps/api/test/*`, `apps/analytics/tests/*`, `apps/web/test/*`, `apps/web/e2e/*`, `docs/TESTING.md`

## Technical decisions
Integration tests hit the real database (constraints are part of the behaviour); failure injection via seams (gateway, analytics stub server, DB ping spy).

## Functional evidence
[docs/TESTING.md](../TESTING.md).

## Automated test references
All listed files.

## Execution results
API 138/138, analytics 15/15, web 8/8, e2e 5/5; API statement coverage 73.93% (measured).

## Known limitations
No load/performance test suite beyond the geo micro-benchmark.

## How to run / demonstrate
See the repository [README](../../README.md) (Docker or local setup) and [TESTING.md](../TESTING.md). Demo accounts: `owner@`, `broker@`, `tenant@`, `prospect@`, `facility@`, `admin@propertysphere.demo` / `Demo@1234`.
