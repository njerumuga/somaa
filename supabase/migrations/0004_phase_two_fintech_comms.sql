CREATE TABLE admissions_applications (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    applicant_first_name TEXT NOT NULL,
    applicant_last_name TEXT NOT NULL,
    dob DATE NOT NULL,
    gender TEXT NOT NULL CHECK (gender IN ('M', 'F')),
    target_grade TEXT NOT NULL,
    target_stream_id UUID REFERENCES streams(id) ON DELETE SET NULL,
    guardian_name TEXT NOT NULL,
    guardian_phone TEXT NOT NULL,
    previous_school TEXT,
    birth_cert_url TEXT,
    consent_given BOOLEAN NOT NULL DEFAULT false CHECK (consent_given),
    consent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'rejected')),
    enrolled_learner_id UUID REFERENCES learners(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    reviewed_at TIMESTAMPTZ
);

CREATE INDEX admissions_applications_school_status_created_idx
    ON admissions_applications (school_id, status, created_at DESC);
ALTER TABLE admissions_applications ENABLE ROW LEVEL SECURITY;

CREATE POLICY "School admins can read admission applications"
    ON admissions_applications FOR SELECT TO authenticated
    USING (
        school_id = auth_school_id()
        AND auth.jwt() -> 'app_metadata' ->> 'role' IN ('admin', 'principal')
    );
CREATE POLICY "School admins can review admission applications"
    ON admissions_applications FOR UPDATE TO authenticated
    USING (
        school_id = auth_school_id()
        AND auth.jwt() -> 'app_metadata' ->> 'role' = 'admin'
    )
    WITH CHECK (
        school_id = auth_school_id()
        AND auth.jwt() -> 'app_metadata' ->> 'role' = 'admin'
    );

CREATE TABLE school_gateways (
    school_id UUID PRIMARY KEY REFERENCES schools(id) ON DELETE CASCADE,
    mpesa_env TEXT NOT NULL DEFAULT 'sandbox'
        CHECK (mpesa_env IN ('sandbox', 'production')),
    mpesa_business_type TEXT NOT NULL DEFAULT 'paybill'
        CHECK (mpesa_business_type IN ('paybill', 'till')),
    mpesa_shortcode TEXT,
    mpesa_passkey TEXT,
    mpesa_consumer_key TEXT,
    mpesa_consumer_secret TEXT,
    at_username TEXT,
    at_api_key TEXT,
    at_sender_id TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (
        mpesa_shortcode IS NULL
        OR mpesa_shortcode ~ '^[0-9]{5,8}$'
    )
);

CREATE UNIQUE INDEX school_gateways_mpesa_shortcode_unique
    ON school_gateways (mpesa_shortcode)
    WHERE mpesa_shortcode IS NOT NULL;
ALTER TABLE school_gateways ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Only school admins and bursars can access gateway credentials"
    ON school_gateways FOR ALL TO authenticated
    USING (
        school_id = auth_school_id()
        AND auth.jwt() -> 'app_metadata' ->> 'role' IN ('admin', 'bursar')
    )
    WITH CHECK (
        school_id = auth_school_id()
        AND auth.jwt() -> 'app_metadata' ->> 'role' IN ('admin', 'bursar')
    );

CREATE TABLE stk_requests (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    learner_id UUID NOT NULL REFERENCES learners(id) ON DELETE CASCADE,
    invoice_id UUID NOT NULL REFERENCES fee_invoices(id) ON DELETE CASCADE,
    phone_e164 TEXT NOT NULL CHECK (phone_e164 ~ '^[+]254[17][0-9]{8}$'),
    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    checkout_request_id TEXT UNIQUE,
    merchant_request_id TEXT,
    status TEXT NOT NULL DEFAULT 'initiating'
        CHECK (status IN ('initiating', 'pending', 'completed', 'failed')),
    result_desc TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX stk_requests_school_created_idx
    ON stk_requests (school_id, created_at DESC);
CREATE INDEX stk_requests_invoice_idx
    ON stk_requests (school_id, invoice_id, created_at DESC);
ALTER TABLE stk_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY "School admins and bursars can read STK requests"
    ON stk_requests FOR SELECT TO authenticated
    USING (
        school_id = auth_school_id()
        AND auth.jwt() -> 'app_metadata' ->> 'role' IN ('admin', 'bursar')
    );

CREATE TABLE sms_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    recipient_phone TEXT NOT NULL CHECK (recipient_phone ~ '^[+]254[17][0-9]{8}$'),
    message_body TEXT NOT NULL CHECK (length(message_body) BETWEEN 1 AND 1600),
    purpose TEXT NOT NULL,
    provider_message_id TEXT,
    status TEXT NOT NULL DEFAULT 'queued'
        CHECK (status IN ('queued', 'sent', 'failed')),
    dedupe_key TEXT UNIQUE,
    error_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX sms_logs_school_created_idx
    ON sms_logs (school_id, created_at DESC);
CREATE INDEX sms_logs_queued_idx ON sms_logs (status, created_at)
    WHERE status = 'queued';
ALTER TABLE sms_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "School admins and bursars can read SMS logs"
    ON sms_logs FOR SELECT TO authenticated
    USING (
        school_id = auth_school_id()
        AND auth.jwt() -> 'app_metadata' ->> 'role' IN ('admin', 'bursar')
    );

CREATE OR REPLACE FUNCTION approve_admission(p_application_id UUID)
RETURNS TABLE (
    learner_id UUID,
    admission_number TEXT,
    invoice_id UUID
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    application admissions_applications%ROWTYPE;
    selected_stream streams%ROWTYPE;
    guardian_id UUID;
    current_term_id UUID;
    selected_fee NUMERIC(12, 2);
    next_number BIGINT;
    new_admission_number TEXT;
    new_learner_id UUID;
    new_invoice_id UUID;
    phone_digits TEXT;
BEGIN
    SELECT * INTO application
    FROM admissions_applications
    WHERE id = p_application_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Admission application not found';
    END IF;

    IF application.status = 'approved' AND application.enrolled_learner_id IS NOT NULL THEN
        SELECT learner.admission_number INTO new_admission_number
        FROM learners learner
        WHERE learner.id = application.enrolled_learner_id
          AND learner.school_id = application.school_id;

        SELECT invoice.id INTO new_invoice_id
        FROM fee_invoices invoice
        WHERE invoice.school_id = application.school_id
          AND invoice.learner_id = application.enrolled_learner_id
        ORDER BY invoice.created_at DESC
        LIMIT 1;

        RETURN QUERY SELECT application.enrolled_learner_id, new_admission_number, new_invoice_id;
        RETURN;
    END IF;

    IF application.status <> 'pending' OR NOT application.consent_given THEN
        RAISE EXCEPTION 'Only consented pending applications can be approved';
    END IF;

    PERFORM 1 FROM schools WHERE id = application.school_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'School not found';
    END IF;

    phone_digits := regexp_replace(application.guardian_phone, '[^0-9]', '', 'g');
    IF phone_digits LIKE '00%' THEN
        phone_digits := substr(phone_digits, 3);
    END IF;
    IF phone_digits LIKE '254%' THEN
        phone_digits := substr(phone_digits, 4);
    ELSIF phone_digits LIKE '0%' THEN
        phone_digits := substr(phone_digits, 2);
    END IF;
    IF phone_digits !~ '^[17][0-9]{8}$' THEN
        RAISE EXCEPTION 'Guardian phone number is invalid';
    END IF;

    INSERT INTO guardians (school_id, full_name, phone_e164)
    VALUES (application.school_id, application.guardian_name, '+254' || phone_digits)
    ON CONFLICT (school_id, phone_e164)
    DO UPDATE SET full_name = EXCLUDED.full_name
    RETURNING id INTO guardian_id;

    IF application.target_stream_id IS NOT NULL THEN
        SELECT * INTO selected_stream
        FROM streams
        WHERE id = application.target_stream_id
          AND school_id = application.school_id
          AND grade_level = application.target_grade;
    ELSE
        SELECT * INTO selected_stream
        FROM streams
        WHERE school_id = application.school_id
          AND grade_level = application.target_grade
        ORDER BY stream_name
        LIMIT 1;
    END IF;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Create or select a stream for the applicant grade before approval';
    END IF;

    SELECT id INTO current_term_id
    FROM academic_terms
    WHERE school_id = application.school_id AND is_current = true
    ORDER BY academic_year DESC, term_number DESC
    LIMIT 1;
    IF current_term_id IS NULL THEN
        RAISE EXCEPTION 'The school does not have an active academic term';
    END IF;

    SELECT amount INTO selected_fee
    FROM fee_structures
    WHERE school_id = application.school_id
      AND term_id = current_term_id
      AND grade_level = application.target_grade
      AND boarding_status = 'day';
    IF selected_fee IS NULL THEN
        RAISE EXCEPTION 'Set a day-learner fee structure for this grade before approval';
    END IF;

    SELECT COALESCE(MAX(substring(learner.admission_number FROM 5)::BIGINT), 0) + 1
    INTO next_number
    FROM learners learner
    WHERE learner.school_id = application.school_id
      AND learner.admission_number ~ '^ADM-[0-9]+$';
    new_admission_number := 'ADM-' || lpad(next_number::TEXT, 5, '0');

    INSERT INTO learners (
        school_id, admission_number, first_name, last_name, gender,
        stream_id, guardian_id, boarding_status, status
    ) VALUES (
        application.school_id, new_admission_number,
        application.applicant_first_name, application.applicant_last_name,
        application.gender, selected_stream.id, guardian_id, 'day', 'active'
    )
    RETURNING id INTO new_learner_id;

    INSERT INTO fee_invoices (school_id, learner_id, term_id, billed_amount)
    VALUES (application.school_id, new_learner_id, current_term_id, selected_fee)
    RETURNING id INTO new_invoice_id;

    UPDATE admissions_applications
    SET status = 'approved',
        target_stream_id = selected_stream.id,
        enrolled_learner_id = new_learner_id,
        reviewed_at = now()
    WHERE id = p_application_id;

    RETURN QUERY SELECT new_learner_id, new_admission_number, new_invoice_id;
END;
$$;

REVOKE ALL ON FUNCTION approve_admission(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION approve_admission(UUID) TO service_role;

CREATE OR REPLACE FUNCTION process_mpesa_c2b_payment(
    p_school_id UUID,
    p_trans_id TEXT,
    p_account_reference TEXT,
    p_amount NUMERIC,
    p_payer_phone TEXT,
    p_payer_name TEXT,
    p_paid_at TIMESTAMPTZ
)
RETURNS TABLE (
    inserted BOOLEAN,
    reconciled BOOLEAN,
    learner_id UUID,
    invoice_id UUID,
    invoice_balance NUMERIC,
    invoice_status TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    target_learner_id UUID;
    target_admission_number TEXT;
    target_invoice_id UUID;
    target_payment_id UUID;
    existing_school_id UUID;
    payment_was_reconciled BOOLEAN;
    current_balance NUMERIC(12, 2);
    current_status TEXT;
    updated_balance NUMERIC(12, 2);
    updated_status TEXT;
BEGIN
    IF p_school_id IS NULL
       OR NULLIF(BTRIM(p_trans_id), '') IS NULL
       OR NULLIF(BTRIM(p_account_reference), '') IS NULL
       OR p_amount IS NULL OR p_amount <= 0 THEN
        RAISE EXCEPTION 'M-Pesa transaction data is invalid';
    END IF;

    SELECT payment.id, payment.school_id, payment.learner_id, payment.invoice_id, payment.reconciled
    INTO target_payment_id, existing_school_id, target_learner_id, target_invoice_id, payment_was_reconciled
    FROM fee_payments payment
    WHERE payment.trans_id = BTRIM(p_trans_id);

    IF FOUND THEN
        IF existing_school_id <> p_school_id THEN
            RAISE EXCEPTION 'Transaction ID is already recorded by another school';
        END IF;
        IF target_invoice_id IS NOT NULL THEN
            SELECT invoice.balance, invoice.status
            INTO current_balance, current_status
            FROM fee_invoices invoice
            WHERE invoice.id = target_invoice_id AND invoice.school_id = p_school_id;
        END IF;
        RETURN QUERY SELECT false, payment_was_reconciled, target_learner_id,
                            target_invoice_id, current_balance, current_status;
        RETURN;
    END IF;

    SELECT learner.id, learner.admission_number
    INTO target_learner_id, target_admission_number
    FROM learners learner
    WHERE learner.school_id = p_school_id
      AND learner.admission_number = BTRIM(p_account_reference)
      AND learner.status = 'active';

    IF target_learner_id IS NOT NULL THEN
        SELECT invoice.id INTO target_invoice_id
        FROM fee_invoices invoice
        JOIN academic_terms term
          ON term.id = invoice.term_id AND term.school_id = invoice.school_id
        WHERE invoice.school_id = p_school_id
          AND invoice.learner_id = target_learner_id
          AND term.is_current = true
        ORDER BY term.academic_year DESC, term.term_number DESC
        LIMIT 1
        FOR UPDATE OF invoice;
    END IF;

    INSERT INTO fee_payments (
        school_id, learner_id, invoice_id, trans_id, payment_channel, amount,
        payer_phone, payer_name, account_reference, reconciled, paid_at
    ) VALUES (
        p_school_id, target_learner_id, target_invoice_id, BTRIM(p_trans_id),
        'mpesa_c2b', p_amount, p_payer_phone, p_payer_name,
        BTRIM(p_account_reference), target_invoice_id IS NOT NULL, COALESCE(p_paid_at, now())
    )
    ON CONFLICT (trans_id) DO NOTHING
    RETURNING id INTO target_payment_id;

    IF target_payment_id IS NULL THEN
        SELECT payment.school_id, payment.learner_id, payment.invoice_id, payment.reconciled
        INTO existing_school_id, target_learner_id, target_invoice_id, payment_was_reconciled
        FROM fee_payments payment
        WHERE payment.trans_id = BTRIM(p_trans_id);
        IF existing_school_id <> p_school_id THEN
            RAISE EXCEPTION 'Transaction ID is already recorded by another school';
        END IF;
        IF target_invoice_id IS NOT NULL THEN
            SELECT invoice.balance, invoice.status
            INTO current_balance, current_status
            FROM fee_invoices invoice
            WHERE invoice.id = target_invoice_id AND invoice.school_id = p_school_id;
        END IF;
        RETURN QUERY SELECT false, payment_was_reconciled, target_learner_id,
                            target_invoice_id, current_balance, current_status;
        RETURN;
    END IF;

    IF target_invoice_id IS NOT NULL THEN
        UPDATE fee_invoices invoice
        SET paid_amount = invoice.paid_amount + p_amount,
            status = CASE
                WHEN invoice.paid_amount + p_amount > invoice.billed_amount THEN 'overpaid'
                WHEN invoice.paid_amount + p_amount = invoice.billed_amount THEN 'paid'
                ELSE 'partial'
            END
        WHERE invoice.id = target_invoice_id AND invoice.school_id = p_school_id
        RETURNING invoice.balance, invoice.status
        INTO updated_balance, updated_status;
    END IF;

    RETURN QUERY SELECT true, target_invoice_id IS NOT NULL, target_learner_id,
                        target_invoice_id, updated_balance, updated_status;
END;
$$;

REVOKE ALL ON FUNCTION process_mpesa_c2b_payment(UUID, TEXT, TEXT, NUMERIC, TEXT, TEXT, TIMESTAMPTZ)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION process_mpesa_c2b_payment(UUID, TEXT, TEXT, NUMERIC, TEXT, TEXT, TIMESTAMPTZ)
    TO service_role;

CREATE OR REPLACE FUNCTION process_mpesa_stk_payment(
    p_checkout_request_id TEXT,
    p_trans_id TEXT,
    p_amount NUMERIC,
    p_payer_phone TEXT,
    p_paid_at TIMESTAMPTZ,
    p_result_desc TEXT
)
RETURNS TABLE (
    inserted BOOLEAN,
    school_id UUID,
    learner_id UUID,
    invoice_id UUID,
    invoice_balance NUMERIC,
    invoice_status TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    request stk_requests%ROWTYPE;
    existing_payment fee_payments%ROWTYPE;
    admission_number TEXT;
    payment_id UUID;
    current_balance NUMERIC(12, 2);
    current_status TEXT;
    updated_balance NUMERIC(12, 2);
    updated_status TEXT;
BEGIN
    SELECT * INTO request
    FROM stk_requests
    WHERE checkout_request_id = p_checkout_request_id
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'STK request not found';
    END IF;

    IF request.status = 'completed' THEN
        SELECT invoice.balance, invoice.status INTO current_balance, current_status
        FROM fee_invoices invoice
        WHERE invoice.id = request.invoice_id AND invoice.school_id = request.school_id;
        RETURN QUERY SELECT false, request.school_id, request.learner_id,
                            request.invoice_id, current_balance, current_status;
        RETURN;
    END IF;
    IF request.status <> 'pending' OR p_amount IS NULL OR p_amount <> request.amount
       OR NULLIF(BTRIM(p_trans_id), '') IS NULL THEN
        RAISE EXCEPTION 'STK callback does not match the pending payment';
    END IF;

    SELECT learner.admission_number INTO admission_number
    FROM learners learner
    WHERE learner.id = request.learner_id AND learner.school_id = request.school_id;
    IF admission_number IS NULL THEN
        RAISE EXCEPTION 'STK learner not found';
    END IF;

    PERFORM 1
    FROM fee_invoices invoice
    WHERE invoice.id = request.invoice_id
      AND invoice.school_id = request.school_id
      AND invoice.learner_id = request.learner_id
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'STK invoice not found';
    END IF;

    INSERT INTO fee_payments (
        school_id, learner_id, invoice_id, trans_id, payment_channel, amount,
        payer_phone, account_reference, reconciled, paid_at
    ) VALUES (
        request.school_id, request.learner_id, request.invoice_id,
        BTRIM(p_trans_id), 'mpesa_stk', p_amount, p_payer_phone,
        admission_number, true, COALESCE(p_paid_at, now())
    )
    ON CONFLICT (trans_id) DO NOTHING
    RETURNING id INTO payment_id;

    IF payment_id IS NULL THEN
        SELECT * INTO existing_payment
        FROM fee_payments
        WHERE trans_id = BTRIM(p_trans_id);
        IF NOT FOUND
           OR existing_payment.school_id IS DISTINCT FROM request.school_id
           OR existing_payment.invoice_id IS DISTINCT FROM request.invoice_id
           OR existing_payment.amount IS DISTINCT FROM p_amount THEN
            RAISE EXCEPTION 'Receipt transaction ID is already in use';
        END IF;
        SELECT invoice.balance, invoice.status INTO current_balance, current_status
        FROM fee_invoices invoice
        WHERE invoice.id = request.invoice_id AND invoice.school_id = request.school_id;
        UPDATE stk_requests
        SET status = 'completed', result_desc = p_result_desc, updated_at = now()
        WHERE id = request.id;
        RETURN QUERY SELECT false, request.school_id, request.learner_id,
                            request.invoice_id, current_balance, current_status;
        RETURN;
    END IF;

    UPDATE fee_invoices invoice
    SET paid_amount = invoice.paid_amount + p_amount,
        status = CASE
            WHEN invoice.paid_amount + p_amount > invoice.billed_amount THEN 'overpaid'
            WHEN invoice.paid_amount + p_amount = invoice.billed_amount THEN 'paid'
            ELSE 'partial'
        END
    WHERE invoice.id = request.invoice_id AND invoice.school_id = request.school_id
    RETURNING invoice.balance, invoice.status
    INTO updated_balance, updated_status;

    UPDATE stk_requests
    SET status = 'completed', result_desc = p_result_desc, updated_at = now()
    WHERE id = request.id;

    RETURN QUERY SELECT true, request.school_id, request.learner_id,
                        request.invoice_id, updated_balance, updated_status;
END;
$$;

REVOKE ALL ON FUNCTION process_mpesa_stk_payment(TEXT, TEXT, NUMERIC, TEXT, TIMESTAMPTZ, TEXT)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION process_mpesa_stk_payment(TEXT, TEXT, NUMERIC, TEXT, TIMESTAMPTZ, TEXT)
    TO service_role;

CREATE OR REPLACE FUNCTION resolve_mpesa_suspense(
    p_school_id UUID,
    p_payment_id UUID,
    p_invoice_id UUID
)
RETURNS TABLE (invoice_balance NUMERIC, invoice_status TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    payment fee_payments%ROWTYPE;
    invoice fee_invoices%ROWTYPE;
    new_balance NUMERIC(12, 2);
    new_status TEXT;
BEGIN
    SELECT * INTO payment
    FROM fee_payments
    WHERE id = p_payment_id
      AND school_id = p_school_id
      AND invoice_id IS NULL
      AND reconciled = false
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Unmatched payment was not found for this school';
    END IF;

    SELECT * INTO invoice
    FROM fee_invoices
    WHERE id = p_invoice_id AND school_id = p_school_id
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Invoice was not found for this school';
    END IF;

    UPDATE fee_invoices
    SET paid_amount = paid_amount + payment.amount,
        status = CASE
            WHEN paid_amount + payment.amount > billed_amount THEN 'overpaid'
            WHEN paid_amount + payment.amount = billed_amount THEN 'paid'
            ELSE 'partial'
        END
    WHERE id = invoice.id AND school_id = p_school_id
    RETURNING balance, status INTO new_balance, new_status;

    UPDATE fee_payments
    SET learner_id = invoice.learner_id,
        invoice_id = invoice.id,
        reconciled = true
    WHERE id = payment.id AND school_id = p_school_id;

    RETURN QUERY SELECT new_balance, new_status;
END;
$$;

REVOKE ALL ON FUNCTION resolve_mpesa_suspense(UUID, UUID, UUID)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION resolve_mpesa_suspense(UUID, UUID, UUID)
    TO service_role;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'admission-documents',
    'admission-documents',
    false,
    5242880,
    ARRAY['application/pdf', 'image/jpeg', 'image/png']
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;
