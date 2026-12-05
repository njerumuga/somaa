# Low-Level Design (LLD) & Technical Specification
**Project:** Somaa (`somaa.co.ke`)  
**Architecture:** Monorepo (`apps/web`, `apps/worker`, `packages/shared`) + Supabase (PostgreSQL 16)  

---

## 1. System Architecture Overview

```text
+-------------------------------------------------------------------+
|                        DNS & Edge (Cloudflare)                    |
|        somaa.co.ke  |  *.somaa.co.ke  |  custom.ac.ke             |
+---------------------------------+---------------------------------+
                                  |
                 +----------------v----------------+
                 |   Next.js 15 App Router (Web)   |
                 |  - Middleware Subdomain Rewrite |
                 |  - Public School Sites (/sites) |
                 |  - Staff & Parent Portals       |
                 |  - Dexie.js Offline IndexedDB   |
                 +--------+---------------+--------+
                          |               |
         Supabase JS/SSR  |               | HTTP / BullMQ Enqueue
                          v               v
+-------------------------+----+     +----+-------------------------+
|    Supabase Cloud (DB/Auth)  |     |  Node.js Worker (Hono/BullMQ)|
|  - PostgreSQL 16 + RLS       |     |  - Safaricom Daraja Webhooks |
|  - Auth (Staff JWT Claims)   |<--->|  - Meta WhatsApp Cloud API   |
|  - Storage (Logos & PDFs)    |     |  - Africa's Talking SMS      |
|  - Realtime (Bus GPS)        |     |  - Playwright Bulk PDFs      |
+------------------------------+     +------------------------------+
```

---

## 2. Multi-Tenant Routing & Resolution (`apps/web`)
1. **Request Interception (`src/middleware.ts`):**
   - Extracts `Host` header.
   - If `Host` is `somaa.co.ke` or `www.somaa.co.ke`, serves main SaaS routes (`/`, `/onboarding`, `/login`, `/dashboard/*`).
   - If `Host` is `{slug}.somaa.co.ke`, extracts `{slug}` and rewrites URL internally to `/sites/{slug}{pathname}`.
   - If `Host` is a custom domain (e.g., `brookside.ac.ke`), resolves `custom_domain` from `schools` table (cached in Redis/Edge for 5 minutes) and rewrites to `/sites/{slug}{pathname}`.
2. **Authenticated Portal Context:**
   - Staff authenticate via Supabase Auth.
   - Upon login/onboarding, `app_metadata` on `auth.users` stores `{"school_id": "<uuid>", "role": "<role>"}`.
   - PostgreSQL RLS helper `auth_school_id()` extracts `school_id` from `request.jwt.claims` so queries are automatically scoped at the database engine level.

---

## 3. Complete Database Schema Extensions (PostgreSQL / Supabase)
Core tables (`schools`, `staff_profiles`, `academic_terms`, `streams`, `guardians`, `learners`, `fee_invoices`, `fee_payments`, `assessments`) are defined in `supabase/migrations/0001_initial_schema.sql`. Additional module tables to implement:

### 3.1 Admissions (`admissions_applications`)
- `id UUID PK`, `school_id UUID FK`, `applicant_first_name TEXT`, `applicant_last_name TEXT`, `dob DATE`, `gender TEXT`, `target_grade TEXT`, `guardian_name TEXT`, `guardian_phone TEXT`, `previous_school TEXT`, `birth_cert_url TEXT`, `status TEXT ('pending'|'approved'|'rejected')`, `created_at TIMESTAMPTZ`.
- **Atomic Approval RPC (`approve_admission(application_id UUID)`):**
  1. Upserts `guardians` by `(school_id, phone_e164)`.
  2. Generates next sequential `admission_number` for the school.
  3. Inserts into `learners`.
  4. Creates initial `fee_invoices` row for the active `academic_term`.
  5. Updates application `status = 'approved'`.

### 3.2 Attendance & Welfare (`attendance_logs`, `sickbay_logs`, `gate_pickups`)
- `attendance_logs`: `id UUID PK`, `school_id UUID FK`, `learner_id UUID FK`, `date DATE`, `status ('present'|'absent'|'late')`, `synced_from_offline BOOLEAN`, `UNIQUE(school_id, learner_id, date)`.
  - *Trigger/Hook:* When `status = 'absent'`, enqueue `send-absence-sms` job in BullMQ.
- `sickbay_logs`: `id UUID PK`, `school_id UUID FK`, `learner_id UUID FK`, `nurse_id UUID FK`, `symptoms TEXT`, `treatment_given TEXT`, `allergy_alert_acknowledged BOOLEAN`, `parent_notified BOOLEAN`, `visited_at TIMESTAMPTZ`.
- `gate_pickups`: `id UUID PK`, `school_id UUID FK`, `learner_id UUID FK`, `guardian_id UUID FK`, `otp_hash TEXT`, `expires_at TIMESTAMPTZ`, `verified_at TIMESTAMPTZ`, `guard_id UUID FK`.

### 3.3 Bus GPS Telemetry (`bus_routes`, `bus_locations`)
- `bus_routes`: `id UUID PK`, `school_id UUID FK`, `vehicle_reg TEXT`, `driver_name TEXT`, `driver_phone TEXT`, `is_active_trip BOOLEAN`.
- `bus_locations` (Published to **Supabase Realtime**): `id BIGSERIAL PK`, `school_id UUID FK`, `route_id UUID FK`, `lat DOUBLE PRECISION`, `lng DOUBLE PRECISION`, `speed_kmh NUMERIC`, `recorded_at TIMESTAMPTZ`.

### 3.4 Kenyan Statutory Payroll (`payroll_runs`, `payroll_items`)
- `payroll_runs`: `id UUID PK`, `school_id UUID FK`, `month INT`, `year INT`, `status ('draft'|'approved'|'paid')`.
- `payroll_items`: `id UUID PK`, `run_id UUID FK`, `staff_id UUID FK`, `gross_pay NUMERIC(12,2)`, `nssf NUMERIC(12,2)`, `shif NUMERIC(12,2)`, `housing_levy NUMERIC(12,2)`, `paye NUMERIC(12,2)`, `net_pay NUMERIC(12,2)`.

### 3.5 Phase 1 Website, Learner, Assessment & Fee Extensions
The Phase 1 dashboard modules use the core tables above and the extensions in
`supabase/migrations/0003_phase_one_modules.sql`:
- `schools.principal_welcome` and `schools.term_dates` store editable public-site content. Website preview drafts are validated and rendered at `/sites/{slug}` without being persisted.
- `fee_structures` stores a unique amount per `(school_id, term_id, grade_level, boarding_status)` and has RLS enabled. Its writes are available only to authorized staff for the active term.
- `import_learners_for_school` imports a validated batch transactionally, resolves each learner's stream within the tenant, and upserts guardians by `(school_id, phone_e164)`.
- `generate_fee_invoices_for_term` requires an active school term and a matching fee structure for every active learner; existing invoices are not overwritten.
- `record_manual_fee_payment` locks the tenant-owned invoice, inserts a unique receipt reference, and updates the paid amount and invoice status atomically. Manual methods are `cash`, `bank`, and `mpesa_c2b`.

Dashboard APIs derive `school_id` from the authenticated user's trusted `app_metadata`; clients do not supply tenant IDs. The students, assessment, and fee APIs are under `/api/dashboard/{students,exams,fees}`. Assessment entry stores `exam_type = 'end_term'`, calculates `cbc_level` from `raw_score` using the shared CBC helper, and validates every learner against the selected tenant stream. Report-card data is served by `/api/dashboard/exams/reports`; whole-stream ranking is calculated before optionally selecting one learner, and the dashboard renders print-ready branded cards with browser print styles.

## 3.6 Phase 2 Admissions, Payments & Communications
Apply `supabase/migrations/0004_phase_two_fintech_comms.sql` after migrations
`0001` through `0003`. It adds tenant-scoped `admissions_applications`,
`school_gateways`, `stk_requests`, and `sms_logs` tables, RLS policies, a private
`admission-documents` Storage bucket, and service-role-only transactional RPCs.
`approve_admission` locks the application and school, upserts a normalized
guardian, assigns an admission number, enrolls the learner in a matching stream,
creates the active-term invoice from the day-learner fee structure, and marks
the application approved in one transaction. Admin review APIs validate the
staff tenant context before using the service role; applicant consent is
required, and uploaded birth certificates are private and accessed through
short-lived signed URLs.

Admissions are submitted at `/sites/{tenant}/admissions`, reviewed at
`/dashboard/admissions`, and approved through `approve_admission`. Gateway
credentials are stored per school; only that school's `admin` and `bursar`
roles can access the table through RLS. The dashboard settings API rechecks
those roles before service-role access. Configure a public HTTPS worker URL and
a separate webhook secret before using the C2B URL registration action.

The web app starts STK requests at `POST /api/payments/stk-push`; the Hono
worker receives callbacks at `POST /webhooks/mpesa/stk-callback`. C2B
validation and confirmation arrive at `POST /webhooks/mpesa/validation` and
`POST /webhooks/mpesa/confirmation`. Registered callback URLs carry the
`DARAJA_WEBHOOK_SECRET` query token. C2B confirmations use Redis
`SET ... NX EX` locks and database RPC `process_mpesa_c2b_payment`, whose unique
`fee_payments.trans_id` insert and invoice balance update execute atomically.
Unknown admission references are retained as unreconciled payments for the
tenant's `/dashboard/fees/suspense` workflow. STK callbacks use
`process_mpesa_stk_payment` to verify the pending request, receipt, amount, and
invoice before crediting the ledger.

Daraja OAuth credentials are read from the tenant's `school_gateways` record;
access tokens are cached in Redis for 3500 seconds. `mpesa_env` selects
`sandbox.safaricom.co.ke` or `api.safaricom.co.ke`. The worker enqueues fee
receipts and arrears reminders in BullMQ's `sms-queue`; delivery uses each
school's Africa's Talking credentials and persists delivery state in
`sms_logs`. The web app authenticates its internal worker requests with
`WORKER_INTERNAL_TOKEN`.

Required deployment configuration:
- Web and worker: `SUPABASE_URL` (or `NEXT_PUBLIC_SUPABASE_URL`),
  `SUPABASE_SERVICE_ROLE_KEY`, and `REDIS_URL`.
- Web: `WORKER_INTERNAL_URL` and `WORKER_INTERNAL_TOKEN`.
- Worker: `WORKER_INTERNAL_TOKEN` and `DARAJA_WEBHOOK_SECRET`.
- Daraja URL registration: `WORKER_PUBLIC_URL` must be a publicly reachable
  HTTPS base URL, and the same `DARAJA_WEBHOOK_SECRET` must be configured on
  the worker.
- Each school must enter its own Daraja and Africa's Talking credentials in
  `/dashboard/settings`; do not put provider credentials in client-exposed
  environment variables.

Public admissions rate limiting and worker queues require Redis availability.
Deploy the worker as a separate long-running service and expose only the
necessary webhook endpoints publicly; protect `/internal/*` with the shared
internal token. Applying the migration, configuring real provider credentials,
registering the Daraja URLs, and deploying the worker are deployment steps not
performed by the application build.

## 3.7 Phase 3 Classroom Sync, Welfare & WhatsApp
Apply `supabase/migrations/0005_phase_three_whatsapp_offline_welfare.sql`
after migration `0004`. It adds tenant-scoped attendance, sickbay, library
inventory/loans, WhatsApp interaction sessions, and a transactional absence-SMS
outbox. Every added table has RLS constrained by `auth_school_id()`. Composite
tenant foreign keys prevent records from linking learners, staff, or books from
another school. The `sync_classroom_records` RPC is executable only by the
service role; the web API validates the authenticated staff context and derives
the school and staff IDs server-side before invoking it.

The browser stores pending attendance and assessment mutations in the
`SomaaOfflineDB` IndexedDB database. `/dashboard/attendance` caches a stream
roster, writes attendance locally when offline, and syncs on reconnection and
periodically while online. `/dashboard/exams` shares this sync endpoint for
marks and also attempts pending synchronization when connectivity returns.
`POST /api/sync/classroom` accepts bounded batches, performs tenant/stream
validation and timestamp-based last-write-wins updates in one database
transaction, and returns authoritative records. The API writes an SMS outbox
entry when attendance changes to absent; the web service enqueues delivery
through the authenticated worker internal API. Sync records remain pending
locally if the API or required notification enqueue fails, allowing retry.

`/dashboard/welfare` provides allergy acknowledgement before recording sickbay
treatment, optional guardian SMS, library inventory, transactional issue/return,
and overdue tracking. A daily worker job queues due-loan SMS reminders and
marks them sent only after provider acceptance. `/api/dashboard/students/export`
returns the NEMIS/KNEC column set as a UTF-8 CSV download.

The worker exposes Meta webhook verification at `GET /webhooks/whatsapp` and
signature-validated message intake at `POST /webhooks/whatsapp`. Incoming text
events are deduplicated by Meta message ID and processed asynchronously by the
`whatsapp-queue`. Sender numbers are normalized to Kenyan E.164 and matched to
registered guardians; ambiguous cross-school matches receive no private data.
`FEE`/`BALANCE`, `RESULTS`/`REPORT`, `ATTENDANCE`, and `HELP` return current
tenant-scoped information. Results are rendered as private report-card PDFs in
the `report-cards` Storage bucket and shared through short-lived signed links
and WhatsApp document messages.

Required worker configuration includes `WHATSAPP_TOKEN`,
`WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_VERIFY_TOKEN`, and `WHATSAPP_APP_SECRET`.
The app secret validates `X-Hub-Signature-256`; the verify token is used only
for Meta's initial GET challenge. Configure the Meta callback URL as the worker
HTTPS base URL plus `/webhooks/whatsapp` and subscribe to message events. The
worker also requires the Supabase service role, Redis, and `WORKER_INTERNAL_TOKEN`
for queue delivery and private storage access. Provider credentials and live
webhook delivery must be configured and tested in each deployment.

---

## 3.8 Phase 4 Transport, Gate Security, Payroll & Campus Groups
Apply `supabase/migrations/0006_phase_four_gps_gate_payroll.sql` after
migrations `0001`–`0005`. It adds tenant-scoped bus routes and location
telemetry, hashed OTP gate pickups, staff salary contracts, payroll runs/items,
and Enterprise campus groups. All added tables have RLS enabled. Staff write
operations are performed through authenticated server APIs using the private
service role; the browser can read bus telemetry only through staff RLS or the
guardian portal's scoped server API.

`/dashboard/transport` lets administrators create routes and assigned drivers
register routes for themselves and start/stop trips. The browser sends GPS updates while a trip is active;
`bus_locations` is published through Supabase Realtime for authorized staff.
The public school transport portal verifies a guardian phone by SMS OTP before
showing active buses and only the linked guardian's learners. Guardian session
tokens are stored as HMAC digests, held in an HTTP-only cookie, expire after 12
hours, and can be revoked by signing out. Pickup codes are random six-digit,
single-use, expire after 15 minutes, and are limited to five verification
attempts. OTP message bodies are sent directly by the worker and are never
persisted in `sms_logs`.

The worker's protected `POST /internal/sms/one-time` endpoint is restricted to
transport-access and gate-pickup OTP purposes. It sends directly through the
school's Africa's Talking credentials and stores a redacted delivery record;
bulk notifications continue through BullMQ. Configure `GATE_OTP_SECRET` with
at least 32 random bytes in the web environment. Keep it private and stable:
rotating it invalidates existing guardian sessions and outstanding OTPs.

`/dashboard/payroll` stores confidential salary, KRA PIN, statutory IDs, and
bank details in `staff_contracts`. The shared calculator applies the specified
2026 NSSF, SHIF, Housing Levy, and PAYE schedule. Draft creation and approval
are transactional RPCs; each school can have only one run per month/year, and
approved runs are immutable through the dashboard. Employer contributions are
shown separately from employee deductions. Confirm statutory rates with the
relevant Kenyan agencies before live payroll processing.

Enterprise administrators/principals can create a school group, invite active
Enterprise campuses by slug, and view aggregates only after each invited
campus's administrator/principal approves membership. Analytics contain active
learner counts, current-term billed/paid totals, and gross payroll from the
latest approved run. A campus can belong to at most one active group.

Required Phase 4 configuration:
- Web: `GATE_OTP_SECRET`, `WORKER_INTERNAL_URL`,
  `WORKER_INTERNAL_TOKEN`, Supabase service role, and `REDIS_URL`.
- Worker: `WORKER_INTERNAL_TOKEN`, Supabase service role, and each school's
  Africa's Talking credentials.
- Schools using SMS must configure Africa's Talking credentials in
  `/dashboard/settings`. GPS requires HTTPS in production for browser
  geolocation. Migrations, provider setup, Realtime publication, and live
  provider verification are deployment responsibilities.

## 3.9 SaaS Subscription & Billing
Apply `supabase/migrations/0007_saas_subscriptions.sql` after migration `0006`.
It adds the 14-day trial and subscription status fields to `schools`, plus
tenant-scoped `saas_invoices`. Authenticated school admins, principals, and
bursars can read only their own invoice history through RLS; invoice writes
and payment processing are service-role-only. `process_saas_stk_payment`
locks the invoice, verifies the callback amount and receipt, then atomically
marks it paid and activates the tier recorded on that invoice.

The shared `TIER_PRICING_KES` values are Starter 50, Growth 100, and Enterprise
150 per active learner per term. `/dashboard/billing` calculates the estimate
from the server-side active learner count and current academic term, reuses
unpaid invoices, and displays the trial/term countdown and invoice history.
Plan changes take effect only after a successful M-Pesa callback. Daraja
callback handling distinguishes school fee `stk_requests` from `saas_invoices`;
cancelled subscription prompts void their invoice, while repeated successful
callbacks are idempotent.

`canAccessFeature` is the shared source of truth for tier entitlement. The
dashboard layout displays an upgrade card for unavailable modules, and
authenticated API routes independently enforce both tier and subscription
status. Public online admissions, M-Pesa payment prompts, WhatsApp commands,
and custom-domain websites are also gated by their required tier.

Somaa subscription STK prompts use the platform's master Daraja account,
separate from school gateway credentials. Configure these private values in
the worker environment: `DARAJA_ENV` (`sandbox` or `production`),
`DARAJA_BUSINESS_TYPE` (`paybill` or `till`), `DARAJA_SHORTCODE`,
`DARAJA_PASSKEY`, `DARAJA_CONSUMER_KEY`, and `DARAJA_CONSUMER_SECRET`. The
worker also needs the existing HTTPS `WORKER_PUBLIC_URL`,
`DARAJA_WEBHOOK_SECRET`, `WORKER_INTERNAL_TOKEN`, Supabase service role, and
Redis. Never place master Daraja secrets in `NEXT_PUBLIC_` variables.

## 3.10 Public School Website CMS
Apply `supabase/migrations/0008_school_website_cms.sql` after migration `0007`.
It adds `schools.website_config` for the public-site brand, leadership, CBC
programmes, admissions, gallery, and contact details, plus the public
`school-media` Storage bucket. Media is limited to 5 MB JPEG, PNG, WebP, or GIF
images. Public visitors can read media; authenticated staff can manage only
objects under their own `{school_id}/...` path while their `staff_profiles`
membership is active.

The public school homepage at `/sites/{slug}` submits short parent enquiries
directly to `admission_inquiries`. The table permits public inserts for active
schools and limits staff reads/updates to active staff profiles in the
authenticated tenant. The website builder at `/dashboard/website` manages
school configuration, uploaded media, and inquiry statuses (`new`,
`contacted`, `admitted`, and `archived`); its inquiry API also uses the
authenticated RLS-protected client.

## 3.11 School Roles and Learner Portals
Apply `supabase/migrations/0009_role_based_portals.sql` after migration `0008`.
Staff access is based on an active `staff_profiles` row for the JWT school and
role. Teachers can read learners and streams and manage assessments and daily
attendance; finance, subscription, and website configuration access is excluded.
Parents and students are linked only when a confirmed Supabase Auth email or
phone matches the guardian contact or the learner's `student_email` /
`student_phone`. The `link_portal_user()` RPC performs this linking without
accepting a client-supplied learner or user ID.

Parent phone login does not send SMS. `/api/auth/parent-activate` validates the
registered guardian phone against a case-insensitive learner admission number,
then creates or updates the confirmed Auth account using the deterministic
`254...@phone.somaa.local` alias and chosen password/PIN. Kenyan mobile numbers
are normalized to `+2547...` or `+2541...` in the application and by the
database `normalize_ke_phone()` function before guardian matching; activation
links all learners registered to that guardian phone.

The parent portal reads only linked learners' fee invoices/payments,
assessments, and attendance. A parent pickup-code request sends a short-lived
one-time code to the registered guardian phone; the portal does not expose the
stored code hash. Student portal access is read-only and scoped to the linked
learner, including published rows from `school_notices`. Admins and principals
can publish notices and manage staff invitations/roles. Dashboard routes and
service-role APIs enforce the same role boundaries as database RLS.

Students without personal email addresses or phones can activate `/portal/student`
from `/login` using their school slug, admission number, and registered guardian
phone or date of birth. Accounts use a deterministic school-scoped
`student.<school-id>.<normalized-admission>@student.somaa.local` Auth alias;
the activation API verifies the active learner, rate-limits attempts with an
in-memory fallback, and links `learners.student_user_id` before signing the
student in.

## 3.12 CBC Lesson Planning and Teaching Records
Apply `supabase/migrations/0011_teacher_lesson_plans.sql` after migration
`0010`. It adds tenant-scoped `lesson_plans`, `schemes_of_work`, and
`records_of_work` tables. Teachers can manage only their own records; admins
and principals can review school-wide records. Record-of-work sign-off is
performed by `sign_off_record_of_work`, which verifies an active admin or
principal membership and records the authenticated signer and timestamp.

`/dashboard/lesson-plans` provides CBC lesson planning fields aligned to KICD
lesson preparation and TPAD reflection, 13-week schemes of work, and weekly
records of work covered. Teachers can create and edit their records and export
lesson plans as Word-compatible documents or CSV; all record types have
print-ready views. Admins and principals have read-only review access and can
verify/sign off submitted records. The workspace API derives tenant and owner
IDs from the authenticated staff context rather than accepting them from the
browser.

## 3.13 CBC Assessments, Revision Resources, and Monthly Attendance
Apply `supabase/migrations/0012_ai_assessments_and_resources.sql` after
migration `0011`. It adds school-scoped `teacher_assessments`, physically
separate `teacher_assessment_marking_schemes`, and `ai_generation_logs`.
Teachers manage only their own assessment content; school admins and principals
can manage all school assessments. Parents and students can read only published
papers matching their linked learner's grade and stream. Marking-scheme rows
are available to a linked family only after the parent assessment is published
and its release flag is enabled.

`/dashboard/assessments` supports manual authoring and CBC/KICD-aligned drafts
generated from pasted notes, topic prompts, or `.txt`, `.md`, `.pdf`, and
`.docx` files. The server extracts and bounds source text, removes common
contact/admission identifiers before sending it to the configured AI provider,
and validates question marks and rubric coverage before returning a draft.
Configure `GEMINI_API_KEY` or `OPENAI_API_KEY`; without either key generation
returns a setup error. A database-serialized quota allows at most 100 successful
generation reservations per school per UTC calendar month; failed provider or
validation requests release their reservation. Family portals expose only
published papers and released marking schemes, with print-to-PDF question
papers and answer schemes.

`/dashboard/attendance` retains its offline daily roll-call and adds a
school-scoped monthly register endpoint at
`GET /api/dashboard/attendance/monthly?month=YYYY-MM&streamId=<uuid>`. The
register totals recorded present, absent, and late days, reports attended
percentage with late arrivals counted as attended, flags three or more
absences, and supports CSV and print/PDF exports. Unmarked days are excluded
from the percentage.

## 3.14 Student Admission Login and Fee Credit Rollover
Apply `supabase/migrations/0013_student_login_and_bursar_reports.sql` after
migration `0012`. It enforces one learner per student Auth account and adds
`fee_credit_rollovers`, an auditable school/learner-scoped ledger tying prior
term overpayment invoices to the next invoice that receives that credit. The
service-role-only `generate_fee_invoices_with_rollover` function creates
missing active-term invoices and applies only the amount needed to reduce each
invoice's balance. It locks source and target invoices and records each
application in the same transaction, so retrying invoice generation cannot
apply the same credit twice; any unused credit remains available for a later
term.

`/dashboard/fees` adds grade, stream, and balance-status filters; KES arrears
CSV export; and individual, selected, or filtered bulk print-ready statements.
Statements display billed and applied amounts, outstanding balance or credit,
the latest payment reference, and prior-term credits applied. Credit rollover
is automatic when the bursar generates invoices for the school's active term.
Only active admins, principals, and bursars can read the rollover ledger.

## 4. External API & Webhook Specifications (`apps/worker`)

### 4.1 Safaricom Daraja M-Pesa C2B Flow
1. **Validation Endpoint (`POST /webhooks/mpesa/validation`):**
   - Receives `BillRefNumber` (format: `{SCHOOL_CODE}#{ADM_NO}` or `{ADM_NO}` mapped via school Paybill).
   - Verifies active learner exists; returns `{"ResultCode": 0, "ResultDesc": "Accepted"}` or `{"ResultCode": "C2B00012", "ResultDesc": "Invalid Account Number"}`.
2. **Confirmation Endpoint (`POST /webhooks/mpesa/confirmation`):**
   - Acquires Redis lock: `SET lock:mpesa:{TransID} 1 NX EX 86400`. If lock fails, return `200 OK` immediately (idempotency guard).
   - Executes PostgreSQL transaction:
     - Inserts into `fee_payments` (`trans_id` unique constraint).
     - If learner matched, increments `fee_invoices.paid_amount` and updates `status` (`partial` / `paid` / `overpaid`).
     - If learner unmatched (typo in admission number), marks `reconciled = false` for Bursar manual suspense resolution.
   - Enqueues `send-fee-receipt` BullMQ job (sends SMS via Africa's Talking + WhatsApp receipt within 10s).

### 4.2 M-Pesa Express (STK Push)
- **Initiation (`POST /api/payments/stk-push`):**
  - Body: `{ school_id, learner_id, phone_e164, amount }`.
  - Calls Daraja `/mpesa/stkpush/v1/processrequest` with `AccountReference = learner.admission_number`.
  - Stores `CheckoutRequestID` in `stk_requests` table; callback updates `fee_payments` upon `ResultCode === 0`.

### 4.3 Meta WhatsApp Cloud API Bot
Meta verifies the callback using `GET /webhooks/whatsapp` and
`WHATSAPP_VERIFY_TOKEN`. Message intake uses `POST /webhooks/whatsapp` and
validates `X-Hub-Signature-256` with `WHATSAPP_APP_SECRET` before queueing
deduplicated events. The worker normalizes sender phone numbers and scopes
guardian, learner, invoice, attendance, and assessment queries by tenant.
Supported commands are `FEE`/`BALANCE`, `RESULTS`/`REPORT`, `ATTENDANCE`, and
`HELP`. Private result PDFs are uploaded to the `report-cards` bucket and
shared with a short-lived signed URL and WhatsApp document message.

---

## 5. Offline-First Sync Protocol (`apps/web`)
1. **Local Storage (`Dexie.js`):**
   - `SomaaOfflineDB` stores `offline_attendance`, `offline_assessments`, cached
     stream rosters, and term/stream context. Mutations use `sync_status:
     'pending' | 'synced'` and ISO `client_updated_at` timestamps.
2. **Sync Engine:**
   - Attendance syncs on reconnection and at a 30-second interval while online;
     exams sync pending marks on reconnection and after a save.
   - Sends bounded batches to `POST /api/sync/classroom`; stable local record
     IDs and database unique constraints make retries idempotent.
   - The server validates learner/stream membership and performs last-write-wins
     merges by `client_updated_at` in a transaction, returning authoritative
     state. Failed requests leave local records pending for a later retry.
   - An absent transition creates a tenant-scoped SMS outbox item in the same
     transaction. The web API queues it to the worker after commit.

---

## 6. Bulk PDF Report Card Pipeline
1. Teacher or Admin triggers **Generate Stream Report Cards** (`POST /api/reports/generate-stream`).
2. API enqueues `generate-report-cards` job in BullMQ with `{ school_id, term_id, stream_id }`.
3. Worker fetches school branding (`logo_url`, `theme_colors`), stream learners, subject assessments, CBC rubrics, class teacher remarks, and stream rankings.
4. Renders branded HTML/CSS template via headless **Playwright**, uploads individual PDFs + merged stream PDF to Supabase Storage bucket `report-cards`, and notifies user via Supabase Realtime / toast.
