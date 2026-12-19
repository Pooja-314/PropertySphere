# Migration governance

1. **Source of truth**: `prisma/schema.prisma` + ordered SQL in `prisma/migrations/<timestamp>_<name>/migration.sql`. Constraints Prisma cannot express (exclusion constraint, partial unique indexes, CHECKs) are appended to the migration SQL and documented in ARCHITECTURE.md §4.
2. **Creating a migration**: `npx prisma migrate dev --create-only --name <name> --schema prisma/schema.prisma`, review the SQL, add raw constraints, commit on a `db/<name>` branch.
3. **Rules**: additive first (expand → migrate data → contract in a later release); never edit an applied migration; destructive changes (DROP/RENAME/type narrowing) require a two-release plan and explicit reviewer sign-off; every migration must be applied cleanly from empty in CI (`prisma migrate deploy` runs before the API tests).
4. **Review checklist**: locks taken on large tables, index creation strategy (`CONCURRENTLY` for big tables, in a separate migration), rollback/forward-fix plan, seed impact, OpenAPI impact.
5. **Deploy**: the API container runs `prisma migrate deploy` before starting, so schema and code ship together; a failed migration stops the rollout (container exits non-zero; Render keeps the previous deploy live).
6. **History**: `20261219000000_init` (schema + integrity constraints), `20261219010000_property_market_value` (additive column + CHECK).
