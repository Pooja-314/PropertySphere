# Assessment 15 - Property incident simulation

## Objective
Investigate incorrect availability, duplicate application, rent payment mismatch, document exposure and failed lease workflow.

## Implementation details
Five runbooks with reproduction, root cause, investigation evidence, resolution, regression test and prevention, each tied to automated tests and observability tooling (request IDs, audit API, reconciliation endpoint, metrics).

## Files / modules involved
`docs/incidents/*.md`, `apps/api/test/{lifecycle,money,authz}.test.ts`

## Technical decisions
Incidents are simulated: the triggers (races, replays, bypassed checks) are reproduced by tests against current guards.

## Functional evidence
Live error envelope with propagated request id in `docs/evidence/observability-live.txt`.

## Automated test references
Referenced per incident.

## Execution results
All regression tests passing.

## Known limitations
Simulations, not production incidents.

## How to run / demonstrate
See the repository [README](../../README.md) (Docker or local setup) and [TESTING.md](../TESTING.md). Demo accounts: `owner@`, `broker@`, `tenant@`, `prospect@`, `facility@`, `admin@propertysphere.demo` / `Demo@1234`.
