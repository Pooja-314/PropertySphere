# Assessment 06 - FastAPI geospatial search

## Objective
Build location-aware search, filters, distance calculations and area analytics using a supported approach or documented approximation.

## Implementation details
Haversine (mean Earth radius 6371.0088 km) endpoints: `/geo/distance`, `/geo/radius`, `/geo/nearby`, `/geo/bbox`, `/geo/areas`. Express search combines SQL filters + indexed bounding box with FastAPI exact distance filtering/sorting, and falls back to the same formula in-process if the service is down.

## Files / modules involved
`apps/analytics/app/geo.py`, `app/main.py`, `apps/api/src/modules/listings.ts` (`searchListings`), `apps/analytics/benchmarks/bench_geo.py`

## Technical decisions
Documented approximation instead of PostGIS (portable to shared/free Postgres, <0.5% error); bounding box prefilter for index use; 500-candidate cap with documented PostGIS upgrade path.

## Functional evidence
Sample request/response in analytics.md; benchmark: 10k distances ≈ 3.6 ms, `/geo/radius` (500 pts) ≈ 5 ms ([geo-benchmark.txt](../evidence/geo-benchmark.txt)).

## Automated test references
`test_service.py` (known distances, bbox containment, radius/nearby ordering, invalid coordinates); `operations.test.ts` (radius search via service, fallback, validation).

## Execution results
All passing.

## Known limitations
Spherical model; candidate cap per search.

## How to run / demonstrate
See the repository [README](../../README.md) (Docker or local setup) and [TESTING.md](../TESTING.md). Demo accounts: `owner@`, `broker@`, `tenant@`, `prospect@`, `facility@`, `admin@propertysphere.demo` / `Demo@1234`.
