# Analytics & geospatial calculations

Implemented in `apps/analytics/app/analytics.py` and `app/geo.py`; tested with hand-computed values in `apps/analytics/tests/test_service.py`. All money is rounded to 2 dp (floating point; acceptable for indicators, not for ledgers — ledgers live in Postgres `DECIMAL`).

| Metric | Formula | Assumptions |
|---|---|---|
| Lettable units | units with status ≠ MAINTENANCE | Units offline for maintenance cannot earn rent |
| Occupancy rate % | OCCUPIED ÷ lettable × 100 | RESERVED counts as vacant (no rent yet). `null` when no lettable units |
| Annual contracted rent | 12 × Σ contracted monthly rent of OCCUPIED units | Contracted rent = active lease rent |
| Annual potential rent | 12 × Σ (contracted rent or asking rent) of all units | Market rent proxied by asking rent |
| Vacancy loss | potential − contracted | |
| Maintenance cost (12m) | Σ maintenance expenses recorded in the last 365 days | Expenses linked to the property's units |
| Net operating income (NOI) | contracted − maintenance cost | Taxes, insurance, management fees excluded (not captured) |
| Gross yield % | contracted ÷ market value × 100 | Market value is owner-declared; `null` if missing |
| Net yield % | NOI ÷ market value × 100 | |
| Billed / collected | Σ amount / Σ paid of rent items due on or before *as_of* | CANCELLED periods excluded by the API |
| Outstanding rent | billed − collected | Includes items due today |
| Arrears | Σ (amount − paid) of items with due date **before** *as_of* | Aging buckets 0–30, 31–60, 61–90, 90+ days past due |
| Collection rate % | collected ÷ billed × 100 | `null` when nothing billed |
| Maintenance cost ratio % | maintenance ÷ contracted rent × 100 | |
| Income value | NOI ÷ cap rate | Default cap rate 3.5% (Indian residential gross yields are typically 2–4%); override with `cap_rate` |
| Valuation indicator | income value ÷ market value: > 1.1 UNDERVALUED, < 0.9 OVERVALUED, else FAIR | Indicator only, not an appraisal |
| Value per sqft / price-to-rent | market value ÷ Σ unit area; market value ÷ potential annual rent | |
| Performance score (0–100) | 100 × (0.4·occupancy + 0.3·collection + 0.3·min(net yield ÷ 5%, 1)) | Missing collection (nothing billed) counts as 100% |
| Area aggregation | group by normalised (city, area): counts, occupancy, avg rent, avg rent/sqft, centroid | Centroid = mean lat/lng (fine at city scale) |

## Geospatial
- Distance: Haversine on a sphere of radius 6371.0088 km (mean Earth radius). Error vs WGS-84 < 0.5%.
- Radius search: Express prefilters by bounding box (`Δlat = r/111.195`, `Δlng = r/(111.195·cos φ)`, indexed), then FastAPI `/geo/radius` computes exact distances and filters/sorts. If FastAPI is unavailable, Express uses the identical formula in-process (`geo.engine = local-fallback`).
- Endpoints: `/geo/distance`, `/geo/radius`, `/geo/nearby` (k nearest), `/geo/bbox`, `/geo/areas`. Coordinates validated (lat ∈ [−90, 90], lng ∈ [−180, 180]); invalid bbox or radius ≤ 0 → 422.

### Sample request/response
```http
POST /geo/radius   x-api-key: <key>
{"origin":{"lat":30.7398,"lng":76.7827},"radius_km":10,
 "points":[{"id":"mohali","lat":30.7046,"lng":76.7179},{"id":"s17","lat":30.741,"lng":76.779},{"id":"delhi","lat":28.6139,"lng":77.209}]}
→ {"results":[{"id":"s17","distance_km":0.378},{"id":"mohali","distance_km":7.3272}],"count":2,"method":"haversine"}
```
A live `/analytics/portfolio` response for the seed data is stored in [`docs/evidence/analytics-portfolio-sample.json`](../evidence/analytics-portfolio-sample.json).

### Benchmarks (`python -m benchmarks.bench_geo`, sandbox VM, 2 vCPU)
See [`docs/evidence/geo-benchmark.txt`](../evidence/geo-benchmark.txt): 10,000 Haversine evaluations ≈ 3.6 ms; `POST /geo/radius` with 500 candidates ≈ 5 ms including validation.
