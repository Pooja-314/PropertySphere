# Deployment (₹0) and operations

## 1. Constraints evaluated
| Option | Status for this project | Decision |
|---|---|---|
| Render free web services | Available; spin down after 15 min idle, ~1 min cold start, 750 free instance hours per workspace per month shared by all free services; local files lost on redeploy | **Use** for API and analytics |
| Render free Postgres | Only one per workspace and it already serves InsureCore; free DBs also expire 30 days after creation | **Do not create another.** Reuse the existing database with a dedicated schema (`?schema=propertysphere`) **or** any free Postgres you already have (e.g. an existing Neon project) |
| Upstash | Allocation already used | Not used; Redis is optional (cache only) |
| Render Key Value (free) | In-memory, non-persistent; one per workspace (used by InsureCore) | Optional: point `REDIS_URL` at it, or leave unset — the app degrades to DB |
| GitHub Pages | Free for public repositories, HTTPS on `*.github.io` | **Use** for the static web build |
| Cloudflare Pages | Free static hosting alternative | Documented alternative |
| Object storage (S3/R2) | Free tiers typically need a payment method | **Not used**; documents stored durably in Postgres (`STORAGE_DRIVER=db`) |
| OpenStreetMap | Free tiles + Nominatim (usage policy: attribution, low volume) | **Use** |

## 2. Target architecture
![Deployment](../architecture/diagrams/deployment.png)

- **Web**: GitHub Pages (HTTPS), built with `NEXT_PUBLIC_API_URL` (repository variable `PROD_API_URL`, default `https://propertysphere-api-gulm.onrender.com/api/v1`) and `NEXT_PUBLIC_BASE_PATH=/<repo>`.
- **API**: Render free web service from `apps/api/Dockerfile` (runs `prisma migrate deploy` then starts; `RUN_WORKER=true` runs the job worker in-process because free plans have no background workers).
- **Analytics**: Render free web service from `apps/analytics/Dockerfile`.
- **Database**: private connection string only in Render env vars; TLS (`sslmode=require`); dedicated schema keeps PropertySphere tables isolated from InsureCore; connection pool 10.
- **Files**: Postgres bytea (durable). Never stored on Render's ephemeral disk.
- **Blueprint**: [`infrastructure/deployment/render.yaml`](../../infrastructure/deployment/render.yaml).

## 3. Steps
1. Push the repository to GitHub (public for free Pages).
2. Render → New → Blueprint → select repo → `infrastructure/deployment/render.yaml`. Fill the `sync: false` secrets: `DATABASE_URL` (existing DB + `?schema=propertysphere&sslmode=require`), JWT secrets (`openssl rand -hex 32`), webhook secrets, `CORS_ORIGINS=https://<user>.github.io`.
3. Demo accounts are **not** created by deploys or migrations. Verify (read-only): `SELECT email, role, "isActive" FROM propertysphere."User" WHERE email LIKE '%@propertysphere.demo' ORDER BY email;`. To add only missing demo logins (never overwrites or resets): `DATABASE_URL='<url>?schema=propertysphere&sslmode=require' NODE_ENV=production ALLOW_SEED=true npm -w apps/api run seed:demo-users`. For a rich, idempotent demo dataset in the existing schema (6 cities, 18 units, 9 leases across all lifecycle states, ledger with overdue rent, CRM, maintenance, documents, notifications; creates only missing rows, never updates/deletes, keeps existing users): `DATABASE_URL='<url>?schema=propertysphere&sslmode=require' NODE_ENV=production ALLOW_SEED=true npm -w apps/api run seed:demo-data`. Legacy all-or-nothing seed (empty database only): `DATABASE_URL=<prod url> ALLOW_SEED=true NODE_ENV=production npm run db:seed`.
4. GitHub → Settings → Pages → Source: GitHub Actions. Settings → Environments: create `staging` and `production` (add yourself as required reviewer on production). Variables: `PROD_API_URL`. Secrets: Render deploy hook URLs.
5. Tag `v1.0.0` → Deploy workflow publishes Pages and triggers Render deploy hooks.
### Schema isolation & migrations (shared database)
- `DATABASE_URL` **must** end with `?schema=propertysphere&sslmode=require`. The API derives the schema from that parameter and passes it to the pg driver adapter **and** pins the session `search_path` (`apps/api/src/lib/prisma.ts`); the adapter alone ignores `?schema=`, which previously sent every query to `public`.
- Migrations: the API container runs `prisma migrate deploy` on every start (classic engine honours `?schema=`), so the `propertysphere` schema, its tables and its own `_prisma_migrations` history are created/updated before the server listens; already-applied migrations are skipped (repeatable). A failed migration exits the container and Render keeps the previous deploy. Never use `prisma db push`.
- Manual equivalent (from a trusted machine): `DATABASE_URL='<url>?schema=propertysphere&sslmode=require' npm run db:migrate`.
- Verify (read-only): `SELECT table_name FROM information_schema.tables WHERE table_schema='propertysphere' ORDER BY 1;` and `SELECT migration_name FROM propertysphere._prisma_migrations;`
- `/ready` returns 503 unless a model query against `propertysphere."Job"` succeeds, so an unmigrated schema can no longer report ready.
- InsureCore's `public` schema is never written: the init migration only runs `CREATE SCHEMA IF NOT EXISTS "public"` (no-op) and `CREATE EXTENSION IF NOT EXISTS btree_gist` (skipped if already installed, otherwise created in `propertysphere`).

## 4. Operational limitations (honest)
- Cold start ≈ 1 minute after 15 minutes idle; the UI shows a retryable "server waking up" message.
- Two free services share 750 instance hours/month; idle services sleep, so typical demo usage stays within limits, but continuous traffic to both would exhaust the allowance.
- If the existing Render Postgres is a free instance it **expires 30 days after its creation** — export data before expiry (backups below) or move to another free Postgres.
- In-process worker only runs while the API is awake; daily jobs are keyed by date and catch up on the next wake (idempotent).
- No custom domain (₹0): HTTPS via `*.onrender.com` and `*.github.io`.

## 5. Backups & restore
- `infrastructure/deployment/backup.sh` → `pg_dump --schema=propertysphere -Fc`; `restore.sh` → `pg_restore --clean --if-exists` into a target DB.
- `.github/workflows/backup.yml` runs nightly (and on demand) using secret `BACKUP_DATABASE_URL`, uploading the dump as a 90-day workflow artifact (free). Restore validation: the workflow restores the dump into a throwaway Postgres service container and counts rows in `Lease` and `Payment`.

## 6. Monitoring
- `/health` (liveness) and `/ready` (DB + Redis) configured as the Render health check path.
- `/metrics` Prometheus text; free UptimeRobot/Better Stack monitors can poll `/ready` (also keeps the service warm — note this consumes instance hours).
- Structured JSON logs in Render log stream, searchable by `requestId`.

## 7. Environment separation
| Env | Config source | Data |
|---|---|---|
| local | `apps/api/.env`, docker compose | local Postgres volume |
| test/CI | `.env.test`, CI service container | ephemeral |
| staging | Render env group `propertysphere-staging` | separate schema `propertysphere_staging` |
| production | Render env group `propertysphere-prod` | schema `propertysphere` |

## 8. Actual deployment status
Not deployed from this build environment (no Render/GitHub credentials available here, and outbound access is restricted). Everything above is deployment-ready; the steps in §3 are the remaining manual actions.
