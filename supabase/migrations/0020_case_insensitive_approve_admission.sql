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
          AND lower(trim(grade_level)) = lower(trim(application.target_grade));
    ELSE
        SELECT * INTO selected_stream
        FROM streams
        WHERE school_id = application.school_id
          AND lower(trim(grade_level)) = lower(trim(application.target_grade))
        ORDER BY stream_name
        LIMIT 1;
    END IF;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Create or select a stream for % before approval', application.target_grade;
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
      AND lower(trim(grade_level)) = lower(trim(selected_stream.grade_level))
      AND boarding_status = 'day'
    LIMIT 1;
    IF selected_fee IS NULL THEN
        RAISE EXCEPTION 'Set a day-learner fee structure for % in the active term before approval', selected_stream.grade_level;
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
        target_grade = selected_stream.grade_level,
        target_stream_id = selected_stream.id,
        enrolled_learner_id = new_learner_id,
        reviewed_at = now()
    WHERE id = application.id;

    RETURN QUERY SELECT new_learner_id, new_admission_number, new_invoice_id;
END;
$$;
