-- Somaa Multi-Tenant Core Schema (PostgreSQL 16 / Supabase)
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. Schools (Tenants)
CREATE TABLE schools (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    custom_domain TEXT UNIQUE,
    motto TEXT,
    logo_url TEXT,
    phone TEXT,
    email TEXT,
    county TEXT,
    theme_colors JSONB NOT NULL DEFAULT '{"primary": "#065F46", "secondary": "#0F172A", "accent": "#D97706"}'::jsonb,
    website_sections JSONB NOT NULL DEFAULT '{"hero": true, "principal_welcome": true, "term_dates": true, "gallery": true, "fee_downloads": true, "admissions": true}'::jsonb,
    subscription_tier TEXT NOT NULL DEFAULT 'starter' CHECK (subscription_tier IN ('starter', 'growth', 'enterprise')),
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Staff & Portal Users (Linked to auth.users)
CREATE TABLE staff_profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'principal', 'bursar', 'teacher', 'nurse', 'librarian', 'gate')),
    tsc_number TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Academic Years & Terms
CREATE TABLE academic_terms (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    academic_year INT NOT NULL,
    term_number INT NOT NULL CHECK (term_number IN (1, 2, 3)),
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    is_current BOOLEAN NOT NULL DEFAULT false,
    UNIQUE(school_id, academic_year, term_number)
);

-- 4. Classes / Streams
CREATE TABLE streams (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    grade_level TEXT NOT NULL,
    stream_name TEXT NOT NULL,
    class_teacher_id UUID REFERENCES staff_profiles(id) ON DELETE SET NULL,
    UNIQUE(school_id, grade_level, stream_name)
);

-- 5. Guardians (Zero-login WhatsApp & Parent Portal auth via verified phone)
CREATE TABLE guardians (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL,
    phone_e164 TEXT NOT NULL,
    national_id TEXT,
    email TEXT,
    relationship TEXT DEFAULT 'Parent',
    UNIQUE(school_id, phone_e164)
);

-- 6. Learners
CREATE TABLE learners (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    admission_number TEXT NOT NULL,
    nemis_upi TEXT,
    first_name TEXT NOT NULL,
    last_name TEXT NOT NULL,
    gender TEXT CHECK (gender IN ('M', 'F')),
    dob DATE,
    stream_id UUID REFERENCES streams(id) ON DELETE SET NULL,
    guardian_id UUID REFERENCES guardians(id) ON DELETE SET NULL,
    medical_allergies TEXT,
    boarding_status TEXT NOT NULL DEFAULT 'day' CHECK (boarding_status IN ('day', 'boarding')),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'alumni', 'transferred', 'suspended')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(school_id, admission_number)
);

-- 7. Fee Invoices & Ledger Entries
CREATE TABLE fee_invoices (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    learner_id UUID NOT NULL REFERENCES learners(id) ON DELETE CASCADE,
    term_id UUID NOT NULL REFERENCES academic_terms(id) ON DELETE CASCADE,
    billed_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    paid_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    balance NUMERIC(12, 2) GENERATED ALWAYS AS (billed_amount - paid_amount) STORED,
    status TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid', 'partial', 'paid', 'overpaid')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(school_id, learner_id, term_id)
);

-- 8. M-Pesa & Fee Transactions (Idempotent)
CREATE TABLE fee_payments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    learner_id UUID REFERENCES learners(id) ON DELETE SET NULL,
    invoice_id UUID REFERENCES fee_invoices(id) ON DELETE SET NULL,
    trans_id TEXT UNIQUE NOT NULL,
    payment_channel TEXT NOT NULL CHECK (payment_channel IN ('mpesa_c2b', 'mpesa_stk', 'bank', 'cash')),
    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    payer_phone TEXT,
    payer_name TEXT,
    account_reference TEXT NOT NULL,
    reconciled BOOLEAN NOT NULL DEFAULT false,
    paid_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 9. Assessments & CBC Grading
CREATE TABLE assessments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    term_id UUID NOT NULL REFERENCES academic_terms(id) ON DELETE CASCADE,
    learner_id UUID NOT NULL REFERENCES learners(id) ON DELETE CASCADE,
    subject_code TEXT NOT NULL,
    subject_name TEXT NOT NULL,
    exam_type TEXT NOT NULL DEFAULT 'end_term',
    raw_score NUMERIC(5, 2) CHECK (raw_score >= 0 AND raw_score <= 100),
    cbc_level TEXT CHECK (cbc_level IN ('EE', 'ME', 'AE', 'BE')),
    teacher_remarks TEXT,
    recorded_by UUID REFERENCES staff_profiles(id),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(school_id, term_id, learner_id, subject_code, exam_type)
);

-- Enable Row-Level Security (RLS)
ALTER TABLE schools ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE academic_terms ENABLE ROW LEVEL SECURITY;
ALTER TABLE streams ENABLE ROW LEVEL SECURITY;
ALTER TABLE guardians ENABLE ROW LEVEL SECURITY;
ALTER TABLE learners ENABLE ROW LEVEL SECURITY;
ALTER TABLE fee_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE fee_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessments ENABLE ROW LEVEL SECURITY;

-- Public read access to active schools for No-Code public websites
CREATE POLICY "Public can view active schools" ON schools
    FOR SELECT USING (is_active = true);

-- Tenant isolation helper using JWT app_metadata.school_id
CREATE OR REPLACE FUNCTION auth_school_id() RETURNS UUID AS $$
    SELECT NULLIF(current_setting('request.jwt.claims', true)::jsonb -> 'app_metadata' ->> 'school_id', '')::UUID;
$$ LANGUAGE SQL STABLE;

CREATE POLICY "Tenant isolation on staff" ON staff_profiles
    FOR ALL USING (school_id = auth_school_id());
CREATE POLICY "Tenant isolation on terms" ON academic_terms
    FOR ALL USING (school_id = auth_school_id());
CREATE POLICY "Tenant isolation on streams" ON streams
    FOR ALL USING (school_id = auth_school_id());
CREATE POLICY "Tenant isolation on guardians" ON guardians
    FOR ALL USING (school_id = auth_school_id());
CREATE POLICY "Tenant isolation on learners" ON learners
    FOR ALL USING (school_id = auth_school_id());
CREATE POLICY "Tenant isolation on invoices" ON fee_invoices
    FOR ALL USING (school_id = auth_school_id());
CREATE POLICY "Tenant isolation on payments" ON fee_payments
    FOR ALL USING (school_id = auth_school_id());
CREATE POLICY "Tenant isolation on assessments" ON assessments
    FOR ALL USING (school_id = auth_school_id());
