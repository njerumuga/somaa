# Somaa (`somaa.co.ke`) — Starter Workspace

Multi-Tenant School ERP, No-Code Website Builder & Parent Engagement Platform for Kenyan Schools.

## Workspace Structure
- `docs/BRD.md` — Business Requirements Document
- `docs/LLD.md` — Low-Level System Design & Database Architecture
- `.github/copilot-instructions.md` — Custom instructions automatically read by GitHub Copilot in VS Code
- `supabase/migrations/0001_initial_schema.sql` — Multi-tenant PostgreSQL schema + RLS policies
- `apps/web` — Next.js App Router frontend (SaaS landing, No-Code School sites `*.somaa.co.ke`, Admin/Bursar/Teacher/Parent/Gate portals)
- `apps/worker` — Hono + BullMQ worker (Daraja M-Pesa webhooks, Bulk PDF report cards, SMS/WhatsApp bots)
- `packages/shared` — Shared TypeScript types, CBC calculators, and validation schemas

## How to Use with VS Code & GitHub Copilot
1. Extract this ZIP and open the `somaa-starter` folder in **VS Code**.
2. Copy `.env.example` to `.env.local` and add your Supabase credentials.
3. Open **GitHub Copilot Chat** (Agent mode) and prompt:
   > *"Read `.github/copilot-instructions.md`, `docs/BRD.md`, and `docs/LLD.md`. Start implementing Phase 1 (Core MVP): set up the Next.js App Router structure, Supabase client utilities, subdomain tenant middleware, and the school onboarding flow."*

## Public School Websites
With the Supabase URL and anon key configured, active school records are served at
`{slug}.somaa.co.ke`. For local development, use `{slug}.localhost:3000`.
Custom domains are resolved against each active school's `custom_domain` field.
The public school page reads its colors and homepage section toggles from the
`schools` table; configure DNS and wildcard SSL separately for deployed domains.

## School Onboarding & Admin Workspace
Apply the SQL files in `supabase/migrations/` in order before enabling school
registration. Set `SUPABASE_SERVICE_ROLE_KEY` only in the web server's private
environment; it must never use a `NEXT_PUBLIC_` prefix. School registration
creates the school, administrator, staff profile, and suggested dates for the
three academic terms. Administrators sign in at `/login` and customize their
public website from `/dashboard/website`.

## Phase 1 Academic & Finance Modules
Apply `supabase/migrations/0003_phase_one_modules.sql` after the preceding
migrations. The dashboard includes learner and stream management at
`/dashboard/students`, CBC mark entry and printable report cards at
`/dashboard/exams`, and termly KES fee structures, invoice generation, and
manual receipts at `/dashboard/fees`. These modules use tenant-scoped server
APIs and transactional database functions for learner imports and fee ledger
updates.

## Phase 2 Admissions, M-Pesa & SMS
Apply `supabase/migrations/0004_phase_two_fintech_comms.sql` after the Phase 1
migrations. It creates the admissions and gateway tables, RLS policies,
transactional payment/admission RPCs, and the private `admission-documents`
Storage bucket. Configure `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
`REDIS_URL`, `WORKER_INTERNAL_URL`, and a long random `WORKER_INTERNAL_TOKEN`
for the web app and worker. The worker also requires the same
`WORKER_INTERNAL_TOKEN` and a separate long random `DARAJA_WEBHOOK_SECRET`.
For C2B URL registration, set `WORKER_PUBLIC_URL` to the worker's public HTTPS
base URL.

Run the Hono/BullMQ worker separately with `npm run dev --workspace=apps/worker`
for local development, or build and start it with
`npm run build --workspace=apps/worker` and `npm run start --workspace=apps/worker`.
Redis must be reachable by both web and worker. Schools configure their own
Daraja and Africa's Talking credentials at `/dashboard/settings`; credentials
are stored server-side and must not be added to public environment variables.
The public application form is at `/sites/{tenant}/admissions`, and staff
review applications at `/dashboard/admissions`. Fee payments and unmatched
references are managed from `/dashboard/fees` and
`/dashboard/fees/suspense`.

In production, use HTTPS for the public worker endpoint, provision the worker
with secure secret values, and register the C2B URLs from the school's settings
page after the school has saved its Daraja credentials. Migration application,
Redis provisioning, provider credentials, and provider-side callback
registration are operational prerequisites and are not performed by the build.

## Phase 3 Classroom, Welfare & WhatsApp
Apply `supabase/migrations/0005_phase_three_whatsapp_offline_welfare.sql`
after migrations `0001`–`0004`. The web app provides offline attendance and
marks through the `SomaaOfflineDB` IndexedDB store, allergy-aware sickbay and
library tools at `/dashboard/welfare`, and a NEMIS/KNEC CSV export on the
students page. The worker handles Meta WhatsApp commands and daily overdue
library reminders.

Set `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_VERIFY_TOKEN`, and
`WHATSAPP_APP_SECRET` in the worker environment. Configure Meta's callback to
the public worker URL at `/webhooks/whatsapp`, subscribe to message events,
and provide a private Supabase `report-cards` storage bucket (created by the
migration). The worker also needs `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
`REDIS_URL`, and `WORKER_INTERNAL_TOKEN`. Local build success does not validate
Meta, SMS, Redis, or Supabase integrations; verify those with deployment
credentials and test webhooks before enabling them for families.

## Phase 4 Transport, Gate, Payroll & Campus Analytics
Apply `supabase/migrations/0006_phase_four_gps_gate_payroll.sql` after the
Phase 3 migration. Enterprise school administrators can configure bus routes
at `/dashboard/transport`; assigned drivers can register their own routes,
start trips, and share GPS locations from an HTTPS browser. Guardians verify
their registered Kenyan phone by SMS
at `/sites/{tenant}/transport` to see live buses and request one-time learner
pickup codes. Gate staff verify the learner admission number and code at
`/dashboard/gate`. Set `GATE_OTP_SECRET` in the web environment to a private,
stable random value of at least 32 bytes. OTP texts are sent directly and their
contents are not persisted.

Payroll contracts and monthly payslips are managed at `/dashboard/payroll`.
The shared calculator uses the 2026 NSSF, SHIF, Housing Levy, and PAYE rates
specified in the LLD; confirm the current statutory rates before production
payroll. Enterprise administrators can invite campuses to a group at
`/dashboard/group`; invited campus administrators must approve before metrics
are included.

Phase 4 requires the Supabase service role, `REDIS_URL`,
`WORKER_INTERNAL_URL`, and matching `WORKER_INTERNAL_TOKEN` values in web and
worker deployments. Schools must configure Africa's Talking credentials in
`/dashboard/settings` to deliver OTP SMS. Production GPS requires HTTPS.
Migrations and real SMS, geolocation, and Supabase Realtime integrations must
be validated in the target deployment.

## SaaS Subscription & Billing
Apply `supabase/migrations/0007_saas_subscriptions.sql` after the Phase 4
migration. New schools receive a 14-day trial. `/dashboard/billing` shows the
current subscription, active learner count, tier estimates, termly invoice
history, and accepts plan payments by M-Pesa STK Push. Termly prices are KES 50
(Starter), KES 100 (Growth), and KES 150 (Enterprise) per active learner.
Confirmed STK callbacks mark the invoice paid and activate the selected tier.
Dashboard routes and server APIs enforce tier and subscription status; upgrade
prompts link school administrators to billing.

Configure these private worker values for Somaa's master Daraja account:
`DARAJA_ENV`, `DARAJA_BUSINESS_TYPE`, `DARAJA_SHORTCODE`, `DARAJA_PASSKEY`,
`DARAJA_CONSUMER_KEY`, and `DARAJA_CONSUMER_SECRET`. The worker also requires
`WORKER_PUBLIC_URL`, `DARAJA_WEBHOOK_SECRET`, and `WORKER_INTERNAL_TOKEN`.
Never expose master credentials through `NEXT_PUBLIC_` variables. Real STK
payments require a production HTTPS worker callback and must be tested with
the intended Daraja account before enabling billing.
