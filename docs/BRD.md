# Business Requirements Document (BRD)
**Project Name:** Somaa (`somaa.co.ke`)  
**Product Category:** Multi-Tenant School ERP, No-Code Website Builder & Parent Engagement SaaS  
**Target Market:** Kenyan Primary, Junior (JSS), and Secondary Schools (Private, Mission, Public)  
**Document Version:** 1.0  

---

## 1. Executive Summary & Business Objectives
Somaa is a cloud-native, multi-tenant Software-as-a-Service (SaaS) platform engineered to replace fragmented paper registers, manual Excel fee ledgers, unverified M-Pesa SMS screenshots, and costly external web agencies for Kenyan schools.

### Primary Business Goals
1. **Zero-Friction School Onboarding:** Provision a live, customizable school website (`{slug}.somaa.co.ke`) and full ERP workspace within 60 seconds of sign-up.
2. **Eliminate Fee Leakage:** Automate Safaricom M-Pesa C2B Paybill and STK Push reconciliation directly against student Admission Numbers with instant SMS/WhatsApp receipts.
3. **Support Kenyan Curriculum Reality:** Handle both Competency-Based Curriculum (CBC) formative rubrics (`EE`, `ME`, `AE`, `BE`) and numerical exams (`0–100%`) with offline-first classroom sync for low-connectivity areas.
4. **Frictionless Parent Engagement:** Deliver real-time fee balances, report cards, absence alerts, and bus GPS tracking via a zero-login WhatsApp bot (`FEE`, `RESULTS`) and web portal.

---

## 2. Target Stakeholders & User Personas

| Persona | Portal / Interface | Core Responsibilities & Needs |
| :--- | :--- | :--- |
| **School Director / Principal** | Executive Admin Portal | Views real-time fee collection vs. arrears, termly enrollment, academic performance across streams, and manages multi-campus analytics (Enterprise). |
| **School Bursar / Accountant** | Bursar & Finance Portal | Configures termly fee structures, monitors live M-Pesa C2B/STK Push settlements, resolves unmatched payments, sends bulk SMS arrears reminders, and runs statutory payroll (`PAYE`, `NSSF`, `SHIF`, `Housing Levy`). |
| **Class & Subject Teachers** | Teacher Classroom Portal (Offline-Ready) | Takes daily digital roll-call (triggering instant parent absence alerts), enters CBC rubrics and exam marks offline, generates stream timetables, and exports bulk PDF report cards. |
| **Parents & Legal Guardians** | WhatsApp Bot & Parent Portal | Checks fee balances (`FEE`), pays via one-tap M-Pesa STK Push, downloads PDF report cards (`RESULTS`), receives sickbay/discipline alerts, and views live school bus GPS telemetry. |
| **Campus Gate, Nurse & Librarian** | Campus Welfare & Gate Desk | Verifies child pickups using time-bound OTP/QR codes, logs sickbay visits cross-checked against learner medical allergies, and tracks library book lending. |
| **Prospective Parents & Public** | School Public Website (`*.somaa.co.ke`) | Views school profile, principal's welcome, term dates, fee structures, and submits online admission applications. |

---

## 3. Functional Scope & Phased Delivery Roadmap

### Phase 1: Core MVP (Weeks 1–6)
- **FR-01 Tenant Provisioning:** Automated subdomain routing (`{slug}.somaa.co.ke`), wildcard SSL, and default tenant seeding in `< 60 seconds`.
- **FR-02 No-Code School Website Builder:** Admin toggles homepage sections (`Hero`, `Principal's Welcome`, `Term Dates`, `Gallery`, `Fee Downloads`, `Admissions`) and sets school brand colors/logo without writing code.
- **FR-03 Academic Structure & Bulk Import:** Setup of academic years, 3 terms (`Term 1–3`), grade levels, streams, staff roles, and CSV bulk upload of learners.
- **FR-04 CBC & Numerical Grading Engine:** Spreadsheet-style marks entry supporting `EE/ME/AE/BE` and `0–100%`, automated stream ranking, and background-queued bulk PDF report card generation.

### Phase 2: FinTech & Communications (Weeks 7–12)
- **FR-05 Online Admissions Workflow:** Public admission form on `{slug}.somaa.co.ke`; admin approval atomically creates an enrolled learner profile and generates a Term 1 fee invoice.
- **FR-06 Safaricom Daraja M-Pesa Integration:**
  - **C2B Paybill:** Receives validation/confirmation webhooks, validates `TransID` idempotently, matches learner via `Admission Number`, credits `fee_invoices`, and dispatches an automated SMS/WhatsApp receipt within 10 seconds.
  - **M-Pesa Express (STK Push):** One-tap fee payment initiated from Parent Portal or WhatsApp link.
- **FR-07 Bulk SMS Engine (Africa's Talking):** Branded school SMS for fee receipts, arrears reminders, and instant roll-call absence alerts.

### Phase 3: Offline Sync, WhatsApp Bot & Welfare (Weeks 13–18)
- **FR-08 Meta WhatsApp Parent Bot:** Authenticates guardians via their registered E.164 phone number (`+2547...`); responds to `FEE` (balance + PDF statement + STK payment link) and `RESULTS` (latest PDF report card).
- **FR-09 Offline-First Classroom Sync:** Teachers record attendance and marks in local browser IndexedDB (`Dexie.js`) when offline; background sync reconciles records once internet returns.
- **FR-10 Sickbay, Library & NEMIS/KNEC Exports:** Allergy-checked nurse logs, library lending with overdue SMS alerts, and Ministry of Education formatted CSV/Excel exports.

### Phase 4: Campus Security, Bus GPS & Payroll (Weeks 19–24)
- **FR-11 OTP/QR Gate Pickup Verification:** Time-bound OTP codes sent to parents/authorized guardians for verified student pickup at school gates.
- **FR-12 Live School Bus GPS Telemetry:** Real-time bus coordinates streamed via Supabase Realtime during morning and evening routes.
- **FR-13 Kenyan Statutory Payroll & Multi-Campus Dashboard:** Staff salary processing calculating `PAYE`, `NSSF`, `SHIF`, and `Housing Levy`, plus multi-school rollups for school groups.

---

## 4. Subscription Tiers & Business Rules

| Tier | Rate (KES / Learner / Term) | Entitled Modules |
| :--- | :--- | :--- |
| **Starter** | KES 50 | No-code `.somaa.co.ke` website, student/staff records, attendance, CBC/numerical grading, bulk PDF report cards, manual fee invoicing. |
| **Growth** | KES 100 | Everything in Starter + Automated M-Pesa C2B & STK Push reconciliation, WhatsApp parent bot, online admissions, bulk SMS, sickbay & library logs, payroll. |
| **Enterprise** | KES 150 | Everything in Growth + `custom.ac.ke` domain mapping, live school bus GPS tracking, OTP/QR gate pickup security, multi-campus director dashboard. |

Schools receive a 14-day trial. Termly Somaa subscription invoices are
calculated from the active learner count multiplied by the selected tier rate
and can be paid by M-Pesa STK Push. A confirmed payment activates the selected
tier for the school.

---

## 5. Regulatory, Security & Non-Functional Requirements
1. **Kenya Data Protection Act (2019):** Strict data minimization for minors, explicit parental consent during admission, role-based access control (RBAC), and immutable audit trails on financial and medical changes.
2. **Multi-Tenant Isolation:** Shared PostgreSQL database with mandatory `school_id` foreign keys and enforced PostgreSQL Row-Level Security (RLS) on every tenant table.
3. **Performance & Reliability:** Standard portal page responses `< 400ms`; heavy batch jobs (1,500 PDF report cards, 2,000 SMS reminders) processed asynchronously via BullMQ workers without blocking web requests; `99.9%` uptime target during term weeks with daily backups.
