# Incident simulations

Each runbook follows: reproduction, root cause, investigation evidence, resolution, regression test, prevention. All regression tests run in CI (`npm -w apps/api test`).

| # | Incident | Regression test file |
|---|---|---|
| 01 | [Incorrect property availability](INCIDENT_01-incorrect-property-availability.md) | `lifecycle.test.ts` |
| 02 | [Duplicate rental application](INCIDENT_02-duplicate-application.md) | `lifecycle.test.ts` |
| 03 | [Rent payment mismatch](INCIDENT_03-rent-payment-mismatch.md) | `money.test.ts` |
| 04 | [Unauthorized document exposure](INCIDENT_04-unauthorized-document-exposure.md) | `authz.test.ts` |
| 05 | [Failed lease activation](INCIDENT_05-failed-lease-activation.md) | `lifecycle.test.ts` |
