CREATE UNIQUE INDEX IF NOT EXISTS learners_school_id_id_uidx
    ON learners (school_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS staff_profiles_school_id_id_uidx
    ON staff_profiles (school_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS guardians_school_id_id_uidx
    ON guardians (school_id, id);

ALTER TABLE assessments
    ADD COLUMN IF NOT EXISTS client_updated_at TIMESTAMPTZ;
UPDATE assessments
SET client_updated_at = updated_at
WHERE client_updated_at IS NULL;
ALTER TABLE assessments
    ALTER COLUMN client_updated_at SET DEFAULT now(),
    ALTER COLUMN client_updated_at SET NOT NULL;

CREATE TABLE attendance_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    learner_id UUID NOT NULL,
    date DATE NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('present', 'absent', 'late')),
    recorded_by UUID NOT NULL,
    synced_from_offline BOOLEAN NOT NULL DEFAULT false,
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (school_id, learner_id, date),
    UNIQUE (school_id, id),
    FOREIGN KEY (school_id, learner_id) REFERENCES learners(school_id, id) ON DELETE CASCADE,
    FOREIGN KEY (school_id, recorded_by) REFERENCES staff_profiles(school_id, id)
);

CREATE INDEX attendance_logs_school_date_idx
    ON attendance_logs (school_id, date DESC);
CREATE INDEX attendance_logs_learner_date_idx
    ON attendance_logs (school_id, learner_id, date DESC);
ALTER TABLE attendance_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "School staff can access attendance"
    ON attendance_logs FOR ALL TO authenticated
    USING (
        school_id = auth_school_id()
        AND auth.jwt() -> 'app_metadata' ->> 'role' IN ('admin', 'principal', 'teacher')
    )
    WITH CHECK (
        school_id = auth_school_id()
        AND auth.jwt() -> 'app_metadata' ->> 'role' IN ('admin', 'principal', 'teacher')
    );

CREATE TABLE attendance_sms_outbox (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    attendance_id UUID NOT NULL,
    transition_at TIMESTAMPTZ NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'enqueued', 'cancelled', 'skipped')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (school_id, attendance_id, transition_at),
    FOREIGN KEY (school_id, attendance_id)
        REFERENCES attendance_logs(school_id, id) ON DELETE CASCADE
);
CREATE INDEX attendance_sms_outbox_pending_idx
    ON attendance_sms_outbox (school_id, created_at)
    WHERE status = 'pending';
ALTER TABLE attendance_sms_outbox ENABLE ROW LEVEL SECURITY;
CREATE POLICY "School staff can access attendance notification status"
    ON attendance_sms_outbox FOR ALL TO authenticated
    USING (
        school_id = auth_school_id()
        AND auth.jwt() -> 'app_metadata' ->> 'role' IN ('admin', 'principal', 'teacher')
    )
    WITH CHECK (
        school_id = auth_school_id()
        AND auth.jwt() -> 'app_metadata' ->> 'role' IN ('admin', 'principal', 'teacher')
    );

CREATE TABLE sickbay_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    learner_id UUID NOT NULL,
    nurse_id UUID NOT NULL,
    symptoms TEXT NOT NULL CHECK (length(btrim(symptoms)) BETWEEN 1 AND 2000),
    treatment_given TEXT NOT NULL CHECK (length(btrim(treatment_given)) BETWEEN 1 AND 4000),
    allergy_alert_acknowledged BOOLEAN NOT NULL DEFAULT false,
    parent_notified BOOLEAN NOT NULL DEFAULT false,
    visited_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    FOREIGN KEY (school_id, learner_id) REFERENCES learners(school_id, id) ON DELETE CASCADE,
    FOREIGN KEY (school_id, nurse_id) REFERENCES staff_profiles(school_id, id)
);
CREATE INDEX sickbay_logs_school_visited_idx
    ON sickbay_logs (school_id, visited_at DESC);
CREATE INDEX sickbay_logs_learner_visited_idx
    ON sickbay_logs (school_id, learner_id, visited_at DESC);
ALTER TABLE sickbay_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "School health staff can access sickbay logs"
    ON sickbay_logs FOR ALL TO authenticated
    USING (
        school_id = auth_school_id()
        AND auth.jwt() -> 'app_metadata' ->> 'role' IN ('admin', 'principal', 'nurse')
    )
    WITH CHECK (
        school_id = auth_school_id()
        AND auth.jwt() -> 'app_metadata' ->> 'role' IN ('admin', 'principal', 'nurse')
    );

CREATE TABLE library_books (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    isbn TEXT,
    title TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 240),
    author TEXT NOT NULL CHECK (length(btrim(author)) BETWEEN 1 AND 160),
    total_copies INTEGER NOT NULL CHECK (total_copies > 0),
    available_copies INTEGER NOT NULL CHECK (available_copies >= 0 AND available_copies <= total_copies),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (school_id, id)
);
CREATE UNIQUE INDEX library_books_school_isbn_uidx
    ON library_books (school_id, isbn)
    WHERE isbn IS NOT NULL;
CREATE INDEX library_books_school_title_idx
    ON library_books (school_id, title);
ALTER TABLE library_books ENABLE ROW LEVEL SECURITY;
CREATE POLICY "School library staff can access books"
    ON library_books FOR ALL TO authenticated
    USING (
        school_id = auth_school_id()
        AND auth.jwt() -> 'app_metadata' ->> 'role' IN ('admin', 'principal', 'librarian')
    )
    WITH CHECK (
        school_id = auth_school_id()
        AND auth.jwt() -> 'app_metadata' ->> 'role' IN ('admin', 'principal', 'librarian')
    );

CREATE TABLE library_loans (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    book_id UUID NOT NULL,
    learner_id UUID NOT NULL,
    issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    due_date DATE NOT NULL,
    returned_at TIMESTAMPTZ,
    overdue_sms_sent BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (returned_at IS NULL OR returned_at >= issued_at),
    FOREIGN KEY (school_id, book_id) REFERENCES library_books(school_id, id),
    FOREIGN KEY (school_id, learner_id) REFERENCES learners(school_id, id) ON DELETE CASCADE
);
CREATE INDEX library_loans_due_idx
    ON library_loans (due_date, school_id)
    WHERE returned_at IS NULL;
CREATE INDEX library_loans_learner_idx
    ON library_loans (school_id, learner_id, issued_at DESC);
ALTER TABLE library_loans ENABLE ROW LEVEL SECURITY;
CREATE POLICY "School library staff can access loans"
    ON library_loans FOR ALL TO authenticated
    USING (
        school_id = auth_school_id()
        AND auth.jwt() -> 'app_metadata' ->> 'role' IN ('admin', 'principal', 'librarian')
    )
    WITH CHECK (
        school_id = auth_school_id()
        AND auth.jwt() -> 'app_metadata' ->> 'role' IN ('admin', 'principal', 'librarian')
    );

CREATE TABLE whatsapp_sessions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    guardian_id UUID NOT NULL,
    phone_e164 TEXT NOT NULL CHECK (phone_e164 ~ '^[+]254[17][0-9]{8}$'),
    last_command TEXT CHECK (
        last_command IS NULL OR last_command IN ('FEE', 'BALANCE', 'RESULTS', 'REPORT', 'ATTENDANCE', 'HELP')
    ),
    last_interaction_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (school_id, guardian_id),
    FOREIGN KEY (school_id, guardian_id) REFERENCES guardians(school_id, id) ON DELETE CASCADE
);
CREATE INDEX whatsapp_sessions_phone_idx ON whatsapp_sessions (phone_e164);
ALTER TABLE whatsapp_sessions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "School administrators can access WhatsApp sessions"
    ON whatsapp_sessions FOR ALL TO authenticated
    USING (
        school_id = auth_school_id()
        AND auth.jwt() -> 'app_metadata' ->> 'role' IN ('admin', 'principal')
    )
    WITH CHECK (
        school_id = auth_school_id()
        AND auth.jwt() -> 'app_metadata' ->> 'role' IN ('admin', 'principal')
    );

CREATE OR REPLACE FUNCTION sync_classroom_records(
    p_school_id UUID,
    p_user_id UUID,
    p_records JSONB
)
RETURNS TABLE (
    client_record_id UUID,
    record_type TEXT,
    server_record JSONB
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    entry JSONB;
    v_learner_id UUID;
    v_term_id UUID;
    client_id UUID;
    client_at TIMESTAMPTZ;
    attendance_date_value DATE;
    attendance_status TEXT;
    previous_attendance_status TEXT;
    previous_client_at TIMESTAMPTZ;
    subject_name_value TEXT;
    v_subject_code TEXT;
    raw_score_value NUMERIC(5, 2);
    teacher_remarks_value TEXT;
    was_found BOOLEAN;
    is_stale BOOLEAN;
BEGIN
    IF p_school_id IS NULL OR p_user_id IS NULL
       OR p_records IS NULL OR jsonb_typeof(p_records) <> 'array'
       OR jsonb_array_length(p_records) < 1 OR jsonb_array_length(p_records) > 500 THEN
        RAISE EXCEPTION 'Classroom sync must contain between 1 and 500 records';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM staff_profiles staff
        WHERE staff.id = p_user_id
          AND staff.school_id = p_school_id
          AND staff.is_active = true
          AND staff.role IN ('admin', 'principal', 'teacher')
    ) THEN
        RAISE EXCEPTION 'The staff member is not authorized for this school';
    END IF;

    FOR entry IN SELECT value FROM jsonb_array_elements(p_records)
    LOOP
        client_id := (entry ->> 'client_record_id')::UUID;
        client_at := (entry ->> 'client_updated_at')::TIMESTAMPTZ;
        v_learner_id := (entry ->> 'learner_id')::UUID;
        record_type := entry ->> 'record_type';
        client_record_id := client_id;
        server_record := NULL;

        IF client_at IS NULL OR client_at > now() + interval '5 minutes' THEN
            RAISE EXCEPTION 'Client timestamp is invalid';
        END IF;

        PERFORM 1
        FROM learners learner
        WHERE learner.id = v_learner_id
          AND learner.school_id = p_school_id
          AND learner.status = 'active'
        FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Learner is not active in this school';
        END IF;

        IF record_type = 'attendance' THEN
            attendance_date_value := (entry ->> 'attendance_date')::DATE;
            attendance_status := entry ->> 'status';
            IF attendance_date_value IS NULL
               OR attendance_date_value > (now() AT TIME ZONE 'Africa/Nairobi')::DATE
               OR attendance_status IS NULL
               OR attendance_status NOT IN ('present', 'absent', 'late') THEN
                RAISE EXCEPTION 'Attendance record is invalid';
            END IF;

            SELECT attendance.status, attendance.client_updated_at
            INTO previous_attendance_status, previous_client_at
            FROM attendance_logs attendance
            WHERE attendance.school_id = p_school_id
              AND attendance.learner_id = v_learner_id
              AND attendance.date = attendance_date_value
            FOR UPDATE;
            was_found := FOUND;
            is_stale := was_found AND previous_client_at >= client_at;

            IF NOT is_stale THEN
                INSERT INTO attendance_logs (
                    school_id, learner_id, date, status, recorded_by,
                    synced_from_offline, client_updated_at, updated_at
                ) VALUES (
                    p_school_id, v_learner_id, attendance_date_value, attendance_status,
                    p_user_id, true, client_at, now()
                )
                ON CONFLICT (school_id, learner_id, date)
                DO UPDATE SET
                    status = EXCLUDED.status,
                    recorded_by = EXCLUDED.recorded_by,
                    synced_from_offline = true,
                    client_updated_at = EXCLUDED.client_updated_at,
                    updated_at = now()
                WHERE attendance_logs.client_updated_at < EXCLUDED.client_updated_at;

                IF attendance_status = 'absent'
                   AND (NOT was_found OR previous_attendance_status <> 'absent') THEN
                    INSERT INTO attendance_sms_outbox (school_id, attendance_id, transition_at)
                    SELECT p_school_id, attendance.id, client_at
                    FROM attendance_logs attendance
                    WHERE attendance.school_id = p_school_id
                      AND attendance.learner_id = v_learner_id
                      AND attendance.date = attendance_date_value
                    ON CONFLICT (school_id, attendance_id, transition_at) DO NOTHING;
                ELSIF attendance_status <> 'absent' AND previous_attendance_status = 'absent' THEN
                    UPDATE attendance_sms_outbox outbox
                    SET status = 'cancelled'
                    FROM attendance_logs attendance
                    WHERE attendance.id = outbox.attendance_id
                      AND attendance.school_id = outbox.school_id
                      AND outbox.school_id = p_school_id
                      AND attendance.learner_id = v_learner_id
                      AND attendance.date = attendance_date_value
                      AND outbox.status = 'pending';
                END IF;
            END IF;

            SELECT jsonb_build_object(
                'id', attendance.id,
                'status', attendance.status,
                'date', attendance.date,
                'client_updated_at', attendance.client_updated_at
            ) INTO server_record
            FROM attendance_logs attendance
            WHERE attendance.school_id = p_school_id
              AND attendance.learner_id = v_learner_id
              AND attendance.date = attendance_date_value;

        ELSIF record_type = 'assessment' THEN
            v_term_id := (entry ->> 'term_id')::UUID;
            subject_name_value := NULLIF(BTRIM(entry ->> 'subject_name'), '');
            v_subject_code := NULLIF(BTRIM(entry ->> 'subject_code'), '');
            raw_score_value := NULLIF(entry ->> 'score', '')::NUMERIC;
            teacher_remarks_value := NULLIF(BTRIM(entry ->> 'teacher_remarks'), '');

            IF NOT EXISTS (
                SELECT 1 FROM academic_terms term
                WHERE term.id = v_term_id AND term.school_id = p_school_id
            ) OR subject_name_value IS NULL OR length(subject_name_value) > 120
              OR v_subject_code IS NULL OR length(v_subject_code) > 24
              OR (raw_score_value IS NOT NULL AND (raw_score_value < 0 OR raw_score_value > 100))
              OR (teacher_remarks_value IS NOT NULL AND length(teacher_remarks_value) > 1000) THEN
                RAISE EXCEPTION 'Assessment record is invalid';
            END IF;

            INSERT INTO assessments (
                school_id, term_id, learner_id, subject_code, subject_name, exam_type,
                raw_score, cbc_level, teacher_remarks, recorded_by, updated_at, client_updated_at
            ) VALUES (
                p_school_id, v_term_id, v_learner_id, v_subject_code, subject_name_value,
                'end_term', raw_score_value,
                CASE
                    WHEN raw_score_value IS NULL THEN NULL
                    WHEN raw_score_value >= 80 THEN 'EE'
                    WHEN raw_score_value >= 60 THEN 'ME'
                    WHEN raw_score_value >= 40 THEN 'AE'
                    ELSE 'BE'
                END,
                teacher_remarks_value, p_user_id, now(), client_at
            )
            ON CONFLICT (school_id, term_id, learner_id, subject_code, exam_type)
            DO UPDATE SET
                subject_name = EXCLUDED.subject_name,
                raw_score = EXCLUDED.raw_score,
                cbc_level = EXCLUDED.cbc_level,
                teacher_remarks = EXCLUDED.teacher_remarks,
                recorded_by = EXCLUDED.recorded_by,
                updated_at = now(),
                client_updated_at = EXCLUDED.client_updated_at
            WHERE assessments.client_updated_at < EXCLUDED.client_updated_at;

            SELECT jsonb_build_object(
                'learner_id', assessment.learner_id,
                'term_id', assessment.term_id,
                'subject_code', assessment.subject_code,
                'subject_name', assessment.subject_name,
                'raw_score', assessment.raw_score,
                'cbc_level', assessment.cbc_level,
                'teacher_remarks', assessment.teacher_remarks,
                'client_updated_at', assessment.client_updated_at
            ) INTO server_record
            FROM assessments assessment
            WHERE assessment.school_id = p_school_id
              AND assessment.term_id = v_term_id
              AND assessment.learner_id = v_learner_id
              AND assessment.subject_code = v_subject_code
              AND assessment.exam_type = 'end_term';
        ELSE
            RAISE EXCEPTION 'Classroom record type is unsupported';
        END IF;

        RETURN NEXT;
    END LOOP;
    RETURN;
END;
$$;

REVOKE ALL ON FUNCTION sync_classroom_records(UUID, UUID, JSONB)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION sync_classroom_records(UUID, UUID, JSONB) TO service_role;

CREATE OR REPLACE FUNCTION issue_library_book(
    p_school_id UUID,
    p_book_id UUID,
    p_learner_id UUID,
    p_due_date DATE
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    selected_book library_books%ROWTYPE;
    new_loan_id UUID;
BEGIN
    IF p_due_date IS NULL OR p_due_date < CURRENT_DATE THEN
        RAISE EXCEPTION 'Choose a due date that is today or later';
    END IF;

    SELECT * INTO selected_book
    FROM library_books
    WHERE id = p_book_id AND school_id = p_school_id
    FOR UPDATE;
    IF NOT FOUND OR selected_book.available_copies < 1 THEN
        RAISE EXCEPTION 'This book is not available for lending';
    END IF;

    PERFORM 1 FROM learners
    WHERE id = p_learner_id AND school_id = p_school_id AND status = 'active';
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Learner is not active in this school';
    END IF;

    INSERT INTO library_loans (school_id, book_id, learner_id, due_date)
    VALUES (p_school_id, p_book_id, p_learner_id, p_due_date)
    RETURNING id INTO new_loan_id;

    UPDATE library_books
    SET available_copies = available_copies - 1, updated_at = now()
    WHERE id = p_book_id AND school_id = p_school_id;

    RETURN new_loan_id;
END;
$$;

REVOKE ALL ON FUNCTION issue_library_book(UUID, UUID, UUID, DATE)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION issue_library_book(UUID, UUID, UUID, DATE) TO service_role;

CREATE OR REPLACE FUNCTION return_library_book(
    p_school_id UUID,
    p_loan_id UUID
)
RETURNS TABLE (returned_at TIMESTAMPTZ, available_copies INTEGER)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    selected_loan library_loans%ROWTYPE;
    new_returned_at TIMESTAMPTZ;
    new_available_copies INTEGER;
BEGIN
    SELECT * INTO selected_loan
    FROM library_loans
    WHERE id = p_loan_id AND school_id = p_school_id
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Library loan not found for this school';
    END IF;
    IF selected_loan.returned_at IS NOT NULL THEN
        RAISE EXCEPTION 'This loan has already been returned';
    END IF;

    UPDATE library_books
    SET available_copies = LEAST(total_copies, available_copies + 1),
        updated_at = now()
    WHERE id = selected_loan.book_id AND school_id = p_school_id
    RETURNING library_books.available_copies INTO new_available_copies;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'The loan book was not found for this school';
    END IF;

    UPDATE library_loans
    SET returned_at = now()
    WHERE id = selected_loan.id AND school_id = p_school_id
    RETURNING library_loans.returned_at INTO new_returned_at;

    RETURN QUERY SELECT new_returned_at, new_available_copies;
END;
$$;

REVOKE ALL ON FUNCTION return_library_book(UUID, UUID)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION return_library_book(UUID, UUID) TO service_role;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'report-cards',
    'report-cards',
    false,
    5242880,
    ARRAY['application/pdf']
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;
