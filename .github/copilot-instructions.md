# GitHub Copilot Instructions for Somaa (`somaa.co.ke`)

You are building **Somaa**, an all-in-one multi-tenant School ERP, No-Code Website Builder, and Parent Engagement SaaS for Kenyan primary, junior, and secondary schools.

## 1. Authoritative Documentation
Before writing any code, read the full specifications located in `/docs`:
- `docs/BRD.md` — Business Requirements Document (stakeholders, workflows, Kenyan compliance, pricing tiers).
- `docs/LLD.md` — Low-Level Design (PostgreSQL schema, RLS policies, Next.js subdomain routing, API contracts, M-Pesa Daraja idempotency, BullMQ jobs).

## 2. Tech Stack & Architecture Rules
- **Frontend (`apps/web`):** Next.js 15+ (App Router), TypeScript, Tailwind CSS, shadcn/ui, Dexie.js (IndexedDB offline sync).
- **Database & Auth:** Supabase (PostgreSQL 16 + Row-Level Security + Storage + Realtime).
- **Background Worker (`apps/worker`):** Node.js + Hono + BullMQ + Redis (handles Safaricom Daraja C2B webhooks, bulk PDF report cards, Africa's Talking SMS, WhatsApp Cloud API).
- **Shared Types (`packages/shared`):** Single source of truth for TypeScript interfaces, Zod schemas, and CBC grading utilities.

## 3. Strict Coding & Security Rules
1. **Multi-Tenant Isolation:** Every database table (except `schools` itself) MUST include `school_id UUID NOT NULL REFERENCES schools(id)` and have PostgreSQL Row-Level Security (RLS) enabled. Never trust client-supplied `school_id` without validating against the authenticated user's JWT claim or resolved subdomain tenant.
2. **Kenyan Domain Accuracy:**
   - Currency is always `KES` (Kenyan Shillings).
   - Academic calendar uses 3 terms per year (`Term 1`, `Term 2`, `Term 3`).
   - Grading supports both CBC performance levels (`EE`, `ME`, `AE`, `BE`) and numerical scores (`0–100%`).
   - Statutory payroll deductions include `PAYE`, `NSSF`, `SHIF`, and `Housing Levy`.
3. **Brand Palette (Somaa SaaS UI):**
   - Primary: `#065F46` (Deep Emerald)
   - Secondary: `#0F172A` (Midnight Slate)
   - Accent: `#D97706` (Warm Amber)
   - Background: `#F8FAFC` (Cool Off-White)
   - School public websites dynamically apply the school's `theme_colors` JSON from the `schools` table.
4. **Financial Idempotency:** M-Pesa C2B callbacks (`TransID`) must be locked in Redis (`SETNX`) and checked against a unique DB constraint on `mpesa_transactions.trans_id` inside an ACID transaction before crediting learner fee ledgers.
5. **Implementation Order:** Build incrementally following Phase 1 -> Phase 4 in `docs/BRD.md`. Always generate matching Supabase SQL migrations in `supabase/migrations/` alongside TypeScript types in `packages/shared/src/types.ts`.
