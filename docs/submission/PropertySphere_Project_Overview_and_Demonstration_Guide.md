---
title: "PropertySphere — Project Overview and Demonstration Guide"
subtitle: "Property Listings, Rental Lifecycle & Facility Management Platform · Version 1.0 · December 2026"
---

# 1. Executive summary
PropertySphere is a full-stack platform that lets property owners, brokers, tenants, facility managers and administrators run the complete rental lifecycle in one system: from publishing a listing and handling inquiries and site visits, through applications, lease approval, sandbox e-signature and activation, to rent collection, deposits, maintenance and renewal or termination. Business rules are enforced on the server and in the database, every important state change is audited, and the system is packaged for local Docker use and zero-cost cloud deployment.

The implementation consists of a Next.js frontend, an Express/TypeScript business API backed by PostgreSQL via Prisma, and a separate FastAPI service for portfolio analytics and geospatial search. It ships with 161 automated tests (138 API, 15 analytics, 8 UI) plus 5 Playwright end-to-end journeys, all passing in the build environment.

# 2. Business problem
Small and mid-size property businesses typically manage listings on portals, leads in spreadsheets, leases on paper and maintenance over chat. The consequences are double-let units, duplicate applications, rent that is "paid" in one place and outstanding in another, sensitive documents shared too widely and no reliable view of portfolio performance. PropertySphere provides a single source of truth with explicit workflow rules and role-appropriate access.

# 3. Project objectives
1. Model the full rental lifecycle with explicit, enforced state transitions.
2. Guarantee data integrity under concurrency (no overlapping leases, no duplicate applications or payments).
3. Give every role a focused workspace and restrict data to what each role may see.
4. Provide analytics (occupancy, yield, arrears, maintenance cost, valuation indicators) and location-aware search.
5. Integrate maps, storage, payments, e-signature and notifications safely, in clearly labelled sandbox mode where real providers would need credentials or money.
6. Deliver tests, documentation, containers, CI/CD and a ₹0 deployment design.

# 4. User roles

| Role | Main capabilities |
|---|---|
| Property Owner | Register properties and units, manage co-owners and broker assignment, publish listings, review applications, approve/activate/terminate leases, settle deposits, view rent, payments reconciliation and analytics |
| Broker | CRM for leads (inquiries) and site visits, manage listings and applications for assigned properties, draft renewals; cannot approve or activate leases |
| Prospective Tenant | Search and view listings, send inquiries, book visits, apply, upload documents, sign lease offers |
| Active Tenant | View lease and rent schedule, pay rent (sandbox), raise maintenance requests, manage occupants and documents |
| Facility Manager | Prioritised work queue of assigned maintenance requests, start/resolve work, record expenses |
| Administrator | Verify properties, feature listings, provision staff accounts, deactivate users, view audit trail, retry failed background jobs, platform-wide views |

# 5. Functional modules

| Module | Highlights |
|---|---|
| Property management | Registration with OpenStreetMap geocoding fallback, editing, ownership shares, images, categorisation, verification, status, audit history |
| Unit management | Multiple units, specifications, pricing, availability/occupancy driven by the lease lifecycle, unit history |
| Listings | Draft → published (30-day default expiry) → expired/archived, featured placement, publication guards |
| Search | City/area, price range, type, bedrooms, bathrooms, amenities, availability, sorting, pagination, radius search with distance sorting, map view |
| Inquiries | Tenant inquiries, automatic assignment to broker/owner, responses, status tracking, history |
| Site visits | 30-minute slots, availability lookup, broker assignment, confirmation/cancellation/completion, double-booking blocked |
| Applications | Submission, review, approval/rejection, duplicate prevention, documents, status history |
| Leases | Draft generation, owner approval, sandbox e-signature, activation, renewal, termination, occupants, documents, audit trail |
| Rent | Monthly schedules with due dates and proration, outstanding and overdue tracking, summaries |
| Deposits | Recording on activation, deductions, refunds after lease end, balance reconciliation, audit history |
| Payments | Sandbox gateway, idempotency keys, statuses and references, signed webhooks, reconciliation and repair |
| Maintenance | Requests with priority, facility manager assignment, status transitions, resolution notes, expenses, history |
| Documents | Upload/download with party-only access, categorisation, file-type verification, audit records |
| Analytics | Portfolio KPIs, performance scores, arrears aging, area analytics |
| Notifications | In-app notifications for workflow events, optional outbound webhook |

# 6. Important workflows

## 6.1 Rental lifecycle
Property → unit → listing publication → inquiry → site visit → application → review → approval (unit RESERVED, draft lease) → owner approval + sandbox e-signature → tenant signature → activation (unit OCCUPIED, rent schedule, deposit) → payments → maintenance → renewal or termination.

![Rental lifecycle state flow](../architecture/diagrams/lifecycle.png){width=70%}

Key rules: an inquiry is not a reservation, an application is not a tenancy, approval never confirms occupancy, activation requires approval and signature, a unit can never have overlapping active leases.

## 6.2 Rent payment
The tenant pays a schedule period; the request carries an idempotency key so a double click or retry cannot charge twice. If the sandbox gateway is unavailable the payment stays PENDING and is settled exactly once by a signed webhook or flagged by reconciliation.

## 6.3 Maintenance
Active tenant raises a request → owner/broker assigns a facility manager → manager starts and resolves it with a mandatory note and records costs → requester closes it.

# 7. Technology stack

| Layer | Technologies |
|---|---|
| Frontend | React 19, Next.js 15 (App Router, static export), TypeScript, Tailwind CSS 4, TanStack Query, React Hook Form, Zod, Leaflet + OpenStreetMap, Recharts |
| Backend | Node.js 22, Express 5, TypeScript, Prisma 6 (pg driver adapter), Zod, JWT, bcrypt, pino, helmet, express-rate-limit, multer |
| Analytics | Python, FastAPI, Pydantic, Uvicorn |
| Data | PostgreSQL 16 (constraints, exclusion constraint, partial unique indexes), Redis 7 (optional cache) |
| Testing | Vitest, Supertest, React Testing Library, pytest, HTTPX, Playwright |
| DevOps | Docker, Docker Compose, GitHub Actions, Render Blueprint, GitHub Pages |

# 8. Application screenshots
All screenshots below were captured automatically by Playwright from the running application with synthetic seed data. Map tiles are blank because the build environment's network policy blocked the OpenStreetMap tile servers; tiles render normally on an open network.

![Landing page](screenshots/01-landing.png)

![Property discovery and search results with filters and map](screenshots/02-search.png)

![Listing details with inquiry, visit booking and application (signed-out view)](screenshots/03-listing-details.png)

![Owner dashboard](screenshots/05-owner-dashboard.png)

![Property management with units and history](screenshots/07-property-units.png)

![Listings management](screenshots/08-listings.png)

![Applications review](screenshots/09-applications.png)

![Broker CRM overview](screenshots/15-broker-crm.png)

![Inquiries](screenshots/16-inquiries.png)

![Site visits](screenshots/17-visits.png)

![Active tenant dashboard](screenshots/18-active-tenant-dashboard.png)

![Lease detail with lifecycle stepper, rent schedule and audit trail](screenshots/19-lease-detail.png)

![Rent tracking](screenshots/11-rent.png)

![Security deposits](screenshots/12-deposits.png)

![Payments with reconciliation status](screenshots/13-payments-reconciliation.png)

![Tenant maintenance requests](screenshots/20-tenant-maintenance.png)

![Facility manager work queue](screenshots/22-facility-dashboard.png)

![Portfolio analytics](screenshots/14-analytics.png)

![Prospective tenant dashboard](screenshots/21-prospective-tenant-dashboard.png)

![Administrator dashboard](screenshots/24-admin-dashboard.png)

![Administration: users, audit, jobs](screenshots/25-admin-users.png)

![Notifications](screenshots/26-notifications.png)

# 9. Setup instructions

## 9.1 Docker (recommended)
```bash
git clone <repository-url> propertysphere && cd propertysphere
cp .env.example .env            # replace every change-me value
docker compose up --build -d
docker compose --profile seed run --rm seed
```
Web: http://localhost:3000 · API docs: http://localhost:4000/docs · Analytics docs: http://localhost:8000/docs

## 9.2 Local without Docker
Requires Node 22, Python 3.12+, PostgreSQL 16 (and optionally Redis).
```bash
npm ci && pip install -r apps/analytics/requirements-dev.txt
cp .env.example apps/api/.env          # set DATABASE_URL
npx prisma migrate deploy --schema prisma/schema.prisma
npx prisma generate --schema prisma/schema.prisma
npm run db:seed
npm run dev:api & (cd apps/analytics && uvicorn app.main:app --port 8000) & npm run dev:web
```

# 10. Usage instructions
Sign in with a demo account (password `Demo@1234`): `owner@`, `owner2@`, `broker@`, `tenant@`, `prospect@`, `facility@`, `admin@propertysphere.demo`. The left navigation shows only the workflows permitted for the signed-in role. Destructive actions ask for confirmation; validation errors appear next to the field; server errors show a reference id for support.

# 11. Demonstration scenarios

| # | Scenario | Steps | Expected outcome |
|---|---|---|---|
| 1 | Discovery | Landing → search "Chandigarh", set max price, use *Near me* | Filtered results, distance sorting, map |
| 2 | Lead to visit | `prospect@` → open listing → send inquiry → book slot; `broker@` → Site visits → Confirm | Inquiry appears in broker CRM; confirmed slot no longer offered |
| 3 | Duplicate protection | `prospect@` submits an application twice | Second attempt rejected: "already have an open application" |
| 4 | Approval ≠ occupancy | `owner@` → Applications → Start review → Approve | Unit RESERVED, lease DRAFT generated, tenant still prospective |
| 5 | Contract steps | Owner: Approve & send for signature; tenant: Sign; owner: Activate | Activation blocked until signed; then schedule + deposit created |
| 6 | Rent payment | `tenant@` → My lease → Pay an overdue period (try amount ending .13) | PAID/PARTIAL; .13 simulates a decline with no credit |
| 7 | Reconciliation | `owner@` → Payments | Banner shows ledger reconciled |
| 8 | Maintenance | `tenant@` new request; `owner@` assigns `facility@`; FM starts, resolves with note, adds cost; tenant closes | Status history and cost visible |
| 9 | Access control | `facility@` opens /leases | "You do not have access" (API 403) |
| 10 | Analytics | `owner@` → Analytics | Occupancy, yield, arrears aging, area table |
| 11 | Renewal/termination | Owner on an active lease: Create renewal or Terminate | Successor draft lease / unit freed, future rent cancelled |
| 12 | Admin | `admin@` → Users & audit, Jobs | Audit trail with request ids; failed jobs retryable |

# 12. Known limitations
- Payments and e-signatures are sandbox adapters: no real money moves and signatures are not legally binding.
- Not deployed to a public URL from the build environment; the deployment is fully scripted (see the technical document, section 21).
- Free hosting implies cold starts of about a minute after inactivity.
- Documents are stored in PostgreSQL on free hosting (5 MB per file); an S3-compatible adapter is a planned upgrade.
- Property images are referenced by HTTPS URL (no image upload UI).
- Role changes appear in the UI after the next token refresh (≤15 minutes) or sign-in.
- Geospatial search uses a Haversine approximation (<0.5% error) with up to 500 candidates per query.
