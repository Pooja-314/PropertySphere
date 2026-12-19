# Assessment 05 - Python property analytics

## Objective
Calculate occupancy, rental yield, arrears, maintenance cost and estimated valuation indicators using clearly stated assumptions.

## Implementation details
FastAPI service computing per-property and portfolio occupancy, contracted/potential rent, vacancy loss, NOI, gross/net yield, billed/collected/outstanding, arrears with aging buckets, collection rate, maintenance cost ratio, income-capitalisation value, valuation indicator, value/sqft, price-to-rent, performance score, and area analytics. Express gathers only authorized data and proxies results to the Analytics page.

## Files / modules involved
`apps/analytics/app/{analytics,schemas,main}.py`, `apps/api/src/modules/platform.ts` (payload + proxy), `docs/architecture/analytics.md`

## Technical decisions
Stateless compute service owning no data; Pydantic validation; formulas and assumptions documented (cap rate 3.5% default, RESERVED counts as vacant, MAINTENANCE units not lettable).

## Functional evidence
Live sample `docs/evidence/analytics-portfolio-sample.json`; Analytics screen screenshot.

## Automated test references
`apps/analytics/tests/test_service.py` (hand-computed expectations, bands, empty/missing values).

## Execution results
15/15 pytest passed ([evidence](../evidence/analytics-test-run.txt)).

## Known limitations
Indicators use floats rounded to 2 dp (ledger amounts stay DECIMAL in Postgres); market value is owner-declared.

## How to run / demonstrate
See the repository [README](../../README.md) (Docker or local setup) and [TESTING.md](../TESTING.md). Demo accounts: `owner@`, `broker@`, `tenant@`, `prospect@`, `facility@`, `admin@propertysphere.demo` / `Demo@1234`.
