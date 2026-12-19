# Changelog

## [1.0.1] - 2026-12-19
### Fixed
- CI security job: `aquasecurity/trivy-action@0.28.0` did not resolve (tags are `v`-prefixed) -> `v0.36.0`.
- Critical dev-dependency advisories (Vitest/tinypool) by upgrading Vitest to 4.1; pytest 9.2 security fix; web Docker image runs as non-root.
### Changed
- Compatible Dependabot updates applied (Actions on Node 24 runtimes, helmet 9, jsdom 31, plugin-react 6, httpx, ruff); breaking Prisma 7 / ESLint 10 majors ignored in dependabot.yml.

## [1.0.0] - 2026-12-19
### Added
- Property, unit, listing, search (incl. geospatial), inquiry, site-visit, application, lease, rent, deposit, payment, maintenance and document modules.
- Rental lifecycle engine with explicit state machines, row locks, exclusion constraint against overlapping active leases, and audit trail.
- FastAPI analytics (occupancy, yield, arrears, maintenance cost, valuation, area analytics) and Haversine geospatial endpoints.
- Sandbox payment and e-signature adapters with signed, deduplicated webhooks; OpenStreetMap geocoding and maps; durable Postgres-backed document storage.
- Role dashboards for six roles; Docker Compose stack; GitHub Actions CI/CD; OpenAPI + Postman; incident runbooks.
