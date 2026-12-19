# Changelog

## [1.0.0] - 2026-12-19
### Added
- Property, unit, listing, search (incl. geospatial), inquiry, site-visit, application, lease, rent, deposit, payment, maintenance and document modules.
- Rental lifecycle engine with explicit state machines, row locks, exclusion constraint against overlapping active leases, and audit trail.
- FastAPI analytics (occupancy, yield, arrears, maintenance cost, valuation, area analytics) and Haversine geospatial endpoints.
- Sandbox payment and e-signature adapters with signed, deduplicated webhooks; OpenStreetMap geocoding and maps; durable Postgres-backed document storage.
- Role dashboards for six roles; Docker Compose stack; GitHub Actions CI/CD; OpenAPI + Postman; incident runbooks.
