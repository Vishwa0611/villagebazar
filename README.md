# Village Kart – hyperlocal village shopping & delivery platform

A multi-vendor marketplace for villages and small towns in India: customers order from nearby shops, shopkeepers manage products/orders/settlements, delivery partners deliver (with mandatory settlement of platform dues), and admins run the marketplace.

> **Honest scope statement.** This repository implements the platform as **one Next.js 16 + TypeScript + PostgreSQL (Drizzle) application** that exposes a versioned REST API (`/api/v1/*`) and four web interfaces. The original brief proposed Flutter apps, a FastAPI backend, Redis, PostGIS, S3 and Firebase; those could not be built or run in this environment. See [What is / is not included](#what-is--is-not-included).

## Interfaces (all use the same API + database)

| Interface | URL | Notes |
|---|---|---|
| Customer website (SEO, responsive, Hindi/English) | `/` | home, shops, categories, product pages, search, cart, checkout, order tracking, profile, addresses, contact/about/privacy/terms |
| Shopkeeper portal | `/shop` | registration + documents, dashboard, products & inventory, orders, finance + CSV statement, payment onboarding |
| Delivery partner app (mobile-first web/PWA) | `/driver` | registration, online/offline, offers with countdown, delivery flow with OTP, wallet, UPI settlement |
| Admin dashboard | `/admin` | stats, shops, drivers, orders, finance ledgers, refunds, disputes, settings, users, audit log |
| REST API (for the future Flutter apps) | `/api/v1/…` | Bearer JWT auth; see [docs/API.md](docs/API.md) |

### Demo accounts (when `SEED_DEMO_DATA=true`)
OTP login; with `EXPOSE_DEV_OTP=true` the OTP is shown on screen (demo only!).

| Role | Phone |
|---|---|
| Admin (SUPER_ADMIN) | `9000000001` (`ADMIN_PHONE`) |
| Customer | `9000000010` |
| Shopkeeper (payments ACTIVE) | `9000000021`, `9000000022`, `9000000023` |
| Shopkeeper (COD only) | `9000000024` |
| Shopkeeper (pending approval) | `9000000025` |
| Driver (approved) | `9000000031` |
| Driver with unpaid dues (blocked) | `9000000032` |
| Driver pending approval | `9000000033` |

## Business rules implemented

* **Single shop per order** (cart rejects mixed shops).
* **All money maths on the backend**, in integer paise: `subtotal`, `tax`, `delivery fee` (admin distance tiers), `commission` (precedence **promo → shop → category → global**, locked into the order), `merchantNet = subtotal + tax − commission`.
* **Online payment** (`PAYMENT_MODE=cashfree` or `simulator`):
  * Only shops whose payment vendor status is **ACTIVE** can take online payments (`NOT_SUBMITTED → VERIFICATION_PENDING → KYC_PENDING → VERIFIED → ACTIVE`, plus `REJECTED`/`SUSPENDED`).
  * Payment order carries the split (vendor share vs. platform commission + delivery). Dynamic UPI QR + intent link.
  * An order becomes **PAID/NEW only** through a **signature-verified webhook** (HMAC-SHA256 over the raw body) or a server-side status sync with the gateway. Frontend success is never trusted; amount is re-checked; duplicate events are ignored (unique event id + row lock); failed/pending/refunded states are handled.
  * Late payment on a cancelled order → automatic refund request.
* **COD**: driver collects `total`. On OTP-confirmed delivery the cash is split into **driver earning (kept)**, **platform due** (delivery commission + shop commission → driver wallet dues) and **merchant cash** (separate `merchant_cash_ledger`, confirmed by the shopkeeper). Invariant `earning + platform due + merchant net = cash collected` is enforced in code and tested.
* **Mandatory driver settlement**: dues above the admin limit (default ₹0) block dispatch and offer acceptance. The driver pays through a gateway UPI payment; the account unlocks **only** after the verified payment event. Receipts, transaction history, admin dispute tools (confirm-paid after checking bank record / waive / reject), audited dues adjustments.
* **Dispatch**: nearest eligible online driver (not blocked, not busy, fresh location) gets an offer with a configurable timeout; decline/timeout moves to the next driver; radius expands (`dispatch_radii_km`); atomic assignment prevents two drivers taking one order.
* **Append-only ledgers** (`platform_transactions`, `driver_transactions`, …): corrections are reversal rows. Ledgers: online/COD collections, commission, delivery share, merchant payable/cash, driver earning/dues, refunds, gateway charges (estimated), subscriptions.
* **Security**: JWT (HS256) + OTP (hashed, expiring, attempt-limited), RBAC per API area, zod validation on every body, parameterised SQL (Drizzle), rate limiting (IP, OTP, uploads, delivery OTP), upload magic-byte + size validation with private KYC storage, bank account numbers AES-256-GCM encrypted, audit logs, security headers.

## Quick start (development)

```bash
cp .env.example .env            # then set DATABASE_URL, POSTGRES_PASSWORD, JWT_SECRET, ADMIN_PHONE
# For local-only OTP login, also set EXPOSE_DEV_OTP=true (never enable in production)
npm install
npx drizzle-kit push            # local development only (drizzle.config.ts)
npm run dev                     # http://localhost:3000
```
Categories are seeded on first request; demo marketplace records are added only when `SEED_DEMO_DATA=true`.
In production, set `ADMIN_PHONE` to a dedicated admin phone before first use; the server creates a SUPER_ADMIN account only when the number is unused, and refuses to promote an existing non-admin account. Admin login is available at `/admin/login`. Do not use demo phone numbers in production.
Customer, shopkeeper, and delivery-partner sign-up is available separately at `/register`; existing users sign in at `/login`. Admin accounts are never self-registered.

### Tests
```bash
npm run test:unit                                                    # 12 unit tests
npm run dev                                                         # server .env: disposable DB, SEED_DEMO_DATA=true, EXPOSE_DEV_OTP=true, PAYMENT_MODE=simulator
```
In PowerShell, after starting the dev server:
```powershell
$env:E2E_CONFIRM_DEMO_DATA = "true"
$env:BASE_URL = "http://localhost:3000"
npm run test:e2e
```
The API end-to-end test creates orders and exercises payment simulation. It refuses to run unless explicitly confirmed and the target reports demo data, development simulator mode, and development OTP exposure; never point it at production or a shared customer database.

## Payments: Cashfree sandbox

1. Create a Cashfree sandbox account, enable **Payment Gateway** and request **Easy Split** (marketplace vendors) — *this needs Cashfree's approval*.
2. Set `PAYMENT_MODE=cashfree`, `CASHFREE_ENV=sandbox`, `CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY` (and `CASHFREE_WEBHOOK_SECRET` if different).
3. In the Cashfree dashboard set the webhook URL to `https://<your-domain>/api/v1/payments/webhook`.
4. Vendor onboarding (`/shop/profile`) then calls Cashfree's vendor API; status comes from the provider (**Refresh status** / admin **Sync**).

`src/lib/payments/cashfree.ts` was written from Cashfree's documented REST API (orders, Easy Split vendors, UPI QR session, refunds, webhook signature) but **has not been exercised against a live sandbox here** — verify field names against the current docs and run the sandbox test matrix (success, failure, pending, duplicate webhook, refund, split, vendor failure) before launch.

`PAYMENT_MODE=simulator` is the development default: the simulator builds a gateway-shaped webhook, **signs it with a server-only secret** and sends it through signature verification. It is disabled in production. Selecting `PAYMENT_MODE=cashfree` without credentials fails closed rather than falling back to simulated payments.

## What is / is not included

**Implemented:** OTP auth + RBAC, catalog/search/location, cart/checkout, COD + online (simulated gateway), webhook security + idempotency, refunds, dispatch, delivery OTP, COD cash split, driver dues/blocking/settlement/unlock, merchant cash ledger, commissions (global/category/shop/promo), shop finance + CSV statements, admin approval/finance/dispute tools, audit log. Focused unit tests cover core calculations, signing, redirects, uploads and simulator policy; the stateful API E2E suite exists but was not run during this audit because no disposable test database was confirmed.

**Not included / needs follow-up (please do not treat as production-ready until done):**
* **Flutter Android/iOS apps** – not built. The REST API is ready for them (Bearer tokens, JSON). The driver and shop portals are mobile-first web apps usable as PWAs.
* **FastAPI / SQLAlchemy / Alembic / Redis / PostGIS** – replaced by Next.js route handlers + Drizzle (`drizzle-kit push` / generate migrations). Distances use haversine; rate limiting is in-memory (single instance) – use Redis for multi-instance.
* **WebSockets / FCM** – live updates use short polling; notifications are stored in-app. `src/lib/notify.ts` has the FCM hook (not wired).
* **SMS OTP provider** – none connected. Production login fails explicitly until an SMS provider is wired; choose a provider (e.g. MSG91/Twilio) and configure its credentials. Development OTP exposure works only outside production.
* **Browser E2E / Playwright suite** – not configured. Existing end-to-end coverage exercises the API and mutates demo records; run only against a disposable test database.
* **S3 storage** – local disk adapter (`UPLOAD_DIR`); swap `src/lib/storage.ts` for S3 in production.
* **Live Cashfree verification, UPI/beneficiary-name verification APIs, KYC provider** – require third-party accounts/approval.
* **Real-time driver map** – drivers post location every ~20 s; customers see an OpenStreetMap embed and route link (no live route drawing).
* **Legal pages** are templates. Regulated goods (medicines) require licence checks by your compliance team.
* Penetration testing, load testing and a payments sandbox test run are still to be done by you.

## Deployment

```bash
docker compose up -d --build        # app + postgres (see docker-compose.yml)
```
* Put it behind HTTPS (Caddy/nginx/Cloudflare). Production cookies are always `Secure`. Set strong independent `JWT_SECRET` and `POSTGRES_PASSWORD`, configure `ADMIN_PHONE`, an HTTPS `APP_BASE_URL`, `EXPOSE_DEV_OTP=false`, `SEED_DEMO_DATA=false`, a real SMS provider, and Cashfree production credentials with `CASHFREE_ENV=production` before enabling online payment. Simulator payments and simulator vendor onboarding are blocked in production.
* `drizzle-kit push` is for development. For production, generate and review versioned migrations, test them on staging, back up the database, then apply with `drizzle-kit migrate`; this repository does not yet include a reviewed production migration baseline.
* Bank-account encryption currently falls back to `JWT_SECRET` if `DATA_ENCRYPTION_KEY` is unset. Configure a separate stable key before storing production payment details; changing it later requires re-encrypting existing records.
* Backups: `scripts/backup.sh` (pg_dump, 14-day retention) – schedule with cron; test restores.
* Monitor `/api/health`.

## Project layout
```
src/db/schema.ts            all tables (users … audit_logs, settings, webhook_events, merchant_cash_ledger)
src/lib/finance.ts          ledgers, COD split, driver wallet, settlement verification
src/lib/payments/           Cashfree client, payment service (webhook, simulator, refunds), vendor onboarding
src/lib/orders.ts, dispatch.ts, pricing.ts, catalog.ts, settings.ts
src/lib/routes/*.ts         REST handlers: common (customer), shop, driver, admin
src/app/api/v1/**           thin catch-all route files
src/app/(customer)/, shop/, driver/, admin/   the four web interfaces
tests/                      unit + e2e
```
