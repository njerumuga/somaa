ALTER TABLE schools
    ADD COLUMN subscription_status TEXT NOT NULL DEFAULT 'trialing'
        CHECK (subscription_status IN ('trialing', 'active', 'past_due', 'suspended')),
    ADD COLUMN trial_ends_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '14 days');

ALTER TABLE academic_terms
    ADD CONSTRAINT academic_terms_school_id_id_unique UNIQUE (school_id, id);

CREATE TABLE saas_invoices (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    term_id UUID NOT NULL,
    invoice_number TEXT NOT NULL UNIQUE,
    tier TEXT NOT NULL CHECK (tier IN ('starter', 'growth', 'enterprise')),
    learner_count INTEGER NOT NULL CHECK (learner_count >= 0),
    rate_per_learner NUMERIC(10, 2) NOT NULL CHECK (
        rate_per_learner = CASE tier
            WHEN 'starter' THEN 50
            WHEN 'growth' THEN 100
            WHEN 'enterprise' THEN 150
        END
    ),
    amount_kes NUMERIC(12, 2) NOT NULL CHECK (
        amount_kes >= 0
        AND amount_kes = learner_count * rate_per_learner
    ),
    status TEXT NOT NULL DEFAULT 'unpaid'
        CHECK (status IN ('unpaid', 'paid', 'void')),
    mpesa_receipt TEXT UNIQUE,
    checkout_request_id TEXT UNIQUE,
    paid_at TIMESTAMPTZ,
    due_date DATE NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (school_id, id),
    FOREIGN KEY (school_id, term_id)
        REFERENCES academic_terms(school_id, id) ON DELETE CASCADE
);
CREATE INDEX saas_invoices_school_created_idx
    ON saas_invoices (school_id, created_at DESC);
CREATE INDEX saas_invoices_school_term_status_idx
    ON saas_invoices (school_id, term_id, status);
CREATE UNIQUE INDEX saas_invoices_one_pending_checkout_per_school_idx
    ON saas_invoices (school_id)
    WHERE status = 'unpaid' AND checkout_request_id IS NOT NULL;
ALTER TABLE saas_invoices ENABLE ROW LEVEL SECURITY;
CREATE POLICY "School administrators can view SaaS invoices"
    ON saas_invoices FOR SELECT TO authenticated
    USING (
        school_id = auth_school_id()
        AND auth.jwt() -> 'app_metadata' ->> 'role' IN ('admin', 'principal', 'bursar')
    );

CREATE OR REPLACE FUNCTION process_saas_stk_payment(
    p_checkout_request_id TEXT,
    p_mpesa_receipt TEXT,
    p_amount_kes NUMERIC,
    p_paid_at TIMESTAMPTZ
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    selected_invoice saas_invoices%ROWTYPE;
BEGIN
    SELECT * INTO selected_invoice
    FROM saas_invoices
    WHERE checkout_request_id = p_checkout_request_id
    FOR UPDATE;
    IF NOT FOUND THEN
        RETURN 'not_found';
    END IF;

    IF selected_invoice.status = 'paid' THEN
        IF selected_invoice.mpesa_receipt = p_mpesa_receipt THEN
            RETURN 'already_paid';
        END IF;
        RETURN 'receipt_conflict';
    END IF;
    IF selected_invoice.status <> 'unpaid' THEN
        RETURN 'void';
    END IF;
    IF p_amount_kes <> selected_invoice.amount_kes THEN
        RETURN 'amount_mismatch';
    END IF;
    IF p_mpesa_receipt IS NULL OR length(btrim(p_mpesa_receipt)) = 0 THEN
        RETURN 'invalid_receipt';
    END IF;

    UPDATE saas_invoices
    SET status = 'paid',
        mpesa_receipt = btrim(p_mpesa_receipt),
        paid_at = COALESCE(p_paid_at, now())
    WHERE id = selected_invoice.id;

    UPDATE schools
    SET subscription_tier = selected_invoice.tier,
        subscription_status = 'active'
    WHERE id = selected_invoice.school_id;

    RETURN 'paid';
END;
$$;
REVOKE ALL ON FUNCTION process_saas_stk_payment(TEXT, TEXT, NUMERIC, TIMESTAMPTZ)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION process_saas_stk_payment(TEXT, TEXT, NUMERIC, TIMESTAMPTZ)
    TO service_role;
