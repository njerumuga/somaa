ALTER TABLE schools
    ADD COLUMN IF NOT EXISTS principal_welcome TEXT,
    ADD COLUMN IF NOT EXISTS term_dates TEXT;

CREATE TABLE fee_structures (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    term_id UUID NOT NULL REFERENCES academic_terms(id) ON DELETE CASCADE,
    grade_level TEXT NOT NULL,
    boarding_status TEXT NOT NULL CHECK (boarding_status IN ('day', 'boarding')),
    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(school_id, term_id, grade_level, boarding_status)
);

ALTER TABLE fee_structures ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Tenant isolation on fee structures" ON fee_structures
    FOR ALL USING (school_id = auth_school_id());

CREATE OR REPLACE FUNCTION import_learners_for_school(
    p_school_id UUID,
    p_rows JSONB
) RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    learner_row JSONB;
    learner_count INTEGER := 0;
    learner_admission_number TEXT;
    learner_first_name TEXT;
    learner_last_name TEXT;
    learner_gender TEXT;
    learner_boarding_status TEXT;
    learner_grade_level TEXT;
    learner_stream_name TEXT;
    guardian_name TEXT;
    guardian_phone TEXT;
    stream_id UUID;
    guardian_id UUID;
BEGIN
    IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array'
       OR jsonb_array_length(p_rows) < 1 OR jsonb_array_length(p_rows) > 1000 THEN
        RAISE EXCEPTION 'Learner import must contain between 1 and 1000 rows';
    END IF;

    FOR learner_row IN SELECT value FROM jsonb_array_elements(p_rows)
    LOOP
        learner_admission_number := NULLIF(BTRIM(learner_row ->> 'admission_number'), '');
        learner_first_name := NULLIF(BTRIM(learner_row ->> 'first_name'), '');
        learner_last_name := NULLIF(BTRIM(learner_row ->> 'last_name'), '');
        learner_gender := NULLIF(UPPER(BTRIM(learner_row ->> 'gender')), '');
        learner_boarding_status := NULLIF(LOWER(BTRIM(learner_row ->> 'boarding_status')), '');
        learner_grade_level := NULLIF(BTRIM(learner_row ->> 'grade_level'), '');
        learner_stream_name := NULLIF(BTRIM(learner_row ->> 'stream_name'), '');
        guardian_name := NULLIF(BTRIM(learner_row ->> 'guardian_name'), '');
        guardian_phone := NULLIF(BTRIM(learner_row ->> 'guardian_phone'), '');

        IF learner_admission_number IS NULL OR learner_first_name IS NULL
           OR learner_last_name IS NULL OR learner_gender IS NULL
           OR learner_gender NOT IN ('M', 'F')
           OR learner_boarding_status IS NULL
           OR learner_boarding_status NOT IN ('day', 'boarding')
           OR learner_grade_level IS NULL OR learner_stream_name IS NULL THEN
            RAISE EXCEPTION 'A learner row is missing required or valid fields';
        END IF;

        SELECT id INTO stream_id
        FROM streams
        WHERE school_id = p_school_id
          AND grade_level = learner_grade_level
          AND stream_name = learner_stream_name;

        IF stream_id IS NULL THEN
            RAISE EXCEPTION 'Stream "%" in grade "%" does not exist',
                learner_stream_name, learner_grade_level;
        END IF;

        guardian_id := NULL;
        IF guardian_phone IS NOT NULL OR guardian_name IS NOT NULL THEN
            IF guardian_phone IS NULL OR guardian_name IS NULL
               OR guardian_phone !~ '^\+254[17][0-9]{8}$' THEN
                RAISE EXCEPTION 'Guardian name and valid Kenyan phone must both be provided';
            END IF;

            INSERT INTO guardians (school_id, full_name, phone_e164)
            VALUES (p_school_id, guardian_name, guardian_phone)
            ON CONFLICT (school_id, phone_e164)
            DO UPDATE SET full_name = EXCLUDED.full_name
            RETURNING id INTO guardian_id;
        END IF;

        INSERT INTO learners (
            school_id,
            admission_number,
            first_name,
            last_name,
            gender,
            stream_id,
            guardian_id,
            boarding_status
        ) VALUES (
            p_school_id,
            learner_admission_number,
            learner_first_name,
            learner_last_name,
            learner_gender,
            stream_id,
            guardian_id,
            learner_boarding_status
        );

        learner_count := learner_count + 1;
    END LOOP;

    RETURN learner_count;
END;
$$;

REVOKE ALL ON FUNCTION import_learners_for_school(UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION import_learners_for_school(UUID, JSONB) TO service_role;

CREATE OR REPLACE FUNCTION generate_fee_invoices_for_term(
    p_school_id UUID,
    p_term_id UUID
) RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    created_count INTEGER;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM academic_terms
        WHERE id = p_term_id AND school_id = p_school_id AND is_current = true
    ) THEN
        RAISE EXCEPTION 'The selected term is not the active term for this school';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM learners learner
        LEFT JOIN streams stream
          ON stream.id = learner.stream_id AND stream.school_id = learner.school_id
        LEFT JOIN fee_structures structure
          ON structure.school_id = learner.school_id
         AND structure.term_id = p_term_id
         AND structure.grade_level = stream.grade_level
         AND structure.boarding_status = learner.boarding_status
        WHERE learner.school_id = p_school_id
          AND learner.status = 'active'
          AND (stream.id IS NULL OR structure.id IS NULL)
    ) THEN
        RAISE EXCEPTION 'Every active learner needs a matching term fee structure and stream';
    END IF;

    INSERT INTO fee_invoices (school_id, learner_id, term_id, billed_amount)
    SELECT learner.school_id, learner.id, p_term_id, structure.amount
    FROM learners learner
    JOIN streams stream
      ON stream.id = learner.stream_id AND stream.school_id = learner.school_id
    JOIN fee_structures structure
      ON structure.school_id = learner.school_id
     AND structure.term_id = p_term_id
     AND structure.grade_level = stream.grade_level
     AND structure.boarding_status = learner.boarding_status
    WHERE learner.school_id = p_school_id
      AND learner.status = 'active'
    ON CONFLICT (school_id, learner_id, term_id) DO NOTHING;

    GET DIAGNOSTICS created_count = ROW_COUNT;
    RETURN created_count;
END;
$$;

REVOKE ALL ON FUNCTION generate_fee_invoices_for_term(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION generate_fee_invoices_for_term(UUID, UUID) TO service_role;

CREATE OR REPLACE FUNCTION record_manual_fee_payment(
    p_school_id UUID,
    p_invoice_id UUID,
    p_amount NUMERIC,
    p_payment_channel TEXT,
    p_reference TEXT,
    p_payer_name TEXT DEFAULT NULL
) RETURNS TABLE (
    fee_payment_id UUID,
    payment_paid_amount NUMERIC,
    invoice_balance NUMERIC,
    invoice_status TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    target_invoice fee_invoices%ROWTYPE;
    target_admission_number TEXT;
    inserted_payment_id UUID;
    updated_paid_amount NUMERIC(12, 2);
    updated_invoice_status TEXT;
BEGIN
    IF p_amount IS NULL OR p_amount <= 0
       OR p_payment_channel IS NULL
       OR p_payment_channel NOT IN ('cash', 'bank', 'mpesa_c2b')
       OR NULLIF(BTRIM(p_reference), '') IS NULL THEN
        RAISE EXCEPTION 'A positive amount, supported payment method, and reference are required';
    END IF;

    SELECT * INTO target_invoice
    FROM fee_invoices
    WHERE id = p_invoice_id AND school_id = p_school_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Invoice not found for this school';
    END IF;

    SELECT admission_number INTO target_admission_number
    FROM learners
    WHERE id = target_invoice.learner_id AND school_id = p_school_id;

    IF target_admission_number IS NULL THEN
        RAISE EXCEPTION 'Invoice learner not found for this school';
    END IF;

    INSERT INTO fee_payments (
        school_id,
        learner_id,
        invoice_id,
        trans_id,
        payment_channel,
        amount,
        payer_name,
        account_reference,
        reconciled
    ) VALUES (
        p_school_id,
        target_invoice.learner_id,
        target_invoice.id,
        BTRIM(p_reference),
        p_payment_channel,
        p_amount,
        NULLIF(BTRIM(p_payer_name), ''),
        target_admission_number,
        true
    )
    RETURNING id INTO inserted_payment_id;

    updated_paid_amount := target_invoice.paid_amount + p_amount;
    updated_invoice_status := CASE
        WHEN updated_paid_amount > target_invoice.billed_amount THEN 'overpaid'
        WHEN updated_paid_amount = target_invoice.billed_amount THEN 'paid'
        WHEN updated_paid_amount > 0 THEN 'partial'
        ELSE 'unpaid'
    END;

    UPDATE fee_invoices
    SET paid_amount = updated_paid_amount,
        status = updated_invoice_status
    WHERE id = target_invoice.id AND school_id = p_school_id;

    RETURN QUERY
    SELECT inserted_payment_id, updated_paid_amount,
           target_invoice.billed_amount - updated_paid_amount,
           updated_invoice_status;
END;
$$;

REVOKE ALL ON FUNCTION record_manual_fee_payment(UUID, UUID, NUMERIC, TEXT, TEXT, TEXT)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION record_manual_fee_payment(UUID, UUID, NUMERIC, TEXT, TEXT, TEXT)
    TO service_role;
