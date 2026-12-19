# Architecture decision records

| # | Decision | Rationale | Trade-off |
|---|---|---|---|
| ADR-1 | Modular monolith Express API + separate FastAPI compute service | One transactional owner of business data; Python only where it adds value (analytics/geo) | Network hop for analytics (mitigated: timeouts, retries, local fallback) |
| ADR-2 | Prisma 6 with `pg` driver adapter (`engineType = "client"`) | Type-safe queries, migrations; no native query-engine binary at runtime (smaller images, works where binary downloads are blocked) | Raw SQL needed for exclusion constraint/partial indexes (kept in migration files) |
| ADR-3 | Integrity in the database (exclusion constraint, partial unique indexes, CHECKs) in addition to application checks | Guarantees hold under races and future code paths | Postgres-specific (btree_gist) |
| ADR-4 | Postgres-backed job queue instead of BullMQ | Zero extra infrastructure on free hosting; transactional enqueue; SKIP LOCKED | Lower throughput than Redis queues; fine for daily/low-volume jobs |
| ADR-5 | Redis as optional cache only | Free Redis offerings are non-persistent; no correctness depends on Redis | Cache miss path always hits DB |
| ADR-6 | Static-exported Next.js SPA | ₹0 hosting on GitHub Pages/Cloudflare Pages, CDN caching | No SSR/SEO for listings; refresh token stored in localStorage (documented risk; move to httpOnly cookie behind same-site API in production) |
| ADR-7 | Documents stored in Postgres bytea on free hosting (`STORAGE_DRIVER=db`) | Render filesystem is ephemeral; no free S3 without a card | DB size growth (5 MB cap per file; move to S3-compatible storage when budget allows) |
| ADR-8 | Haversine approximation instead of PostGIS | No extension dependency on shared/free Postgres; <0.5% error at city scale | Candidate cap 500 per search (upgrade path: PostGIS) |
| ADR-9 | Owner-only lease approval/activation/termination; brokers manage CRM and drafts | Legal/financial authority sits with owners | Brokers need owner action to activate |
| ADR-10 | 404 instead of 403 for unauthorized document access | Prevents existence probing of sensitive files | Slightly less explicit error |
