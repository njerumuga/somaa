ALTER TABLE staff_profiles
    DROP CONSTRAINT IF EXISTS staff_profiles_role_check,
    ADD CONSTRAINT staff_profiles_role_check CHECK (
        role IN (
            'admin', 'principal', 'teacher', 'bursar', 'staff',
            'nurse', 'librarian', 'gate', 'driver'
        )
    );

ALTER TABLE learners
    ADD COLUMN guardian_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    ADD COLUMN student_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    ADD COLUMN student_email TEXT,
    ADD COLUMN student_phone TEXT;

CREATE INDEX learners_guardian_user_id_idx
    ON learners (guardian_user_id) WHERE guardian_user_id IS NOT NULL;
CREATE INDEX learners_student_user_id_idx
    ON learners (student_user_id) WHERE student_user_id IS NOT NULL;

CREATE OR REPLACE FUNCTION is_active_school_staff(p_school_id UUID, p_roles TEXT[])
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
SET row_security = off
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM staff_profiles
        WHERE id = auth.uid()
          AND school_id = p_school_id
          AND p_school_id = auth_school_id()
          AND is_active = true
          AND role = ANY (p_roles)
    );
$$;
REVOKE ALL ON FUNCTION is_active_school_staff(UUID, TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION is_active_school_staff(UUID, TEXT[]) TO authenticated;

CREATE OR REPLACE FUNCTION link_portal_user()
RETURNS TEXT[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    current_user_id UUID := auth.uid();
    verified_email TEXT;
    verified_phone TEXT;
    linked_roles TEXT[] := ARRAY[]::TEXT[];
BEGIN
    IF current_user_id IS NULL THEN
        RETURN linked_roles;
    END IF;

    SELECT
        CASE WHEN email_confirmed_at IS NOT NULL THEN lower(email) END,
        CASE WHEN phone_confirmed_at IS NOT NULL THEN regexp_replace(phone, '[^0-9]', '', 'g') END
    INTO verified_email, verified_phone
    FROM auth.users
    WHERE id = current_user_id;

    IF verified_email IS NOT NULL OR verified_phone IS NOT NULL THEN
        UPDATE learners learner
        SET guardian_user_id = current_user_id
        FROM guardians guardian
        WHERE guardian.id = learner.guardian_id
          AND guardian.school_id = learner.school_id
          AND (learner.guardian_user_id IS NULL OR learner.guardian_user_id = current_user_id)
          AND (
              (verified_email IS NOT NULL AND lower(guardian.email) = verified_email)
              OR (
                  verified_phone IS NOT NULL
                  AND regexp_replace(guardian.phone_e164, '[^0-9]', '', 'g') = verified_phone
              )
          );

        WITH student_matches AS (
            SELECT id
            FROM learners
            WHERE status = 'active'
              AND (student_user_id IS NULL OR student_user_id = current_user_id)
              AND (
                  (verified_email IS NOT NULL AND lower(student_email) = verified_email)
                  OR (
                      verified_phone IS NOT NULL
                      AND regexp_replace(student_phone, '[^0-9]', '', 'g') = verified_phone
                  )
              )
        )
        UPDATE learners
        SET student_user_id = current_user_id
        WHERE id = (SELECT id FROM student_matches LIMIT 1)
          AND (SELECT count(*) FROM student_matches) = 1;
    END IF;

    IF EXISTS (SELECT 1 FROM learners WHERE guardian_user_id = current_user_id) THEN
        linked_roles := array_append(linked_roles, 'parent');
    END IF;
    IF EXISTS (SELECT 1 FROM learners WHERE student_user_id = current_user_id) THEN
        linked_roles := array_append(linked_roles, 'student');
    END IF;
    RETURN linked_roles;
END;
$$;

REVOKE ALL ON FUNCTION link_portal_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION link_portal_user() TO authenticated;

CREATE TABLE school_notices (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    title TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 160),
    body TEXT NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 5000),
    is_published BOOLEAN NOT NULL DEFAULT false,
    published_at TIMESTAMPTZ,
    created_by UUID REFERENCES staff_profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (school_id, id)
);
CREATE INDEX school_notices_published_idx
    ON school_notices (school_id, published_at DESC)
    WHERE is_published = true;
ALTER TABLE school_notices ENABLE ROW LEVEL SECURITY;
CREATE POLICY "School admins manage notices"
    ON school_notices FOR ALL TO authenticated
    USING (is_active_school_staff(school_id, ARRAY['admin', 'principal']))
    WITH CHECK (is_active_school_staff(school_id, ARRAY['admin', 'principal']));
CREATE POLICY "Linked portal users can read published notices"
    ON school_notices FOR SELECT TO authenticated
    USING (
        is_published = true
        AND (
            EXISTS (
                SELECT 1 FROM learners learner
                WHERE learner.school_id = school_notices.school_id
                  AND learner.guardian_user_id = auth.uid()
            )
            OR EXISTS (
                SELECT 1 FROM learners learner
                WHERE learner.school_id = school_notices.school_id
                  AND learner.student_user_id = auth.uid()
            )
        )
    );

DROP POLICY IF EXISTS "Public can view active schools" ON schools;
CREATE POLICY "Public can view active schools"
    ON schools FOR SELECT TO anon USING (is_active = true);
CREATE POLICY "School administrators can view their school"
    ON schools FOR SELECT TO authenticated
    USING (is_active_school_staff(id, ARRAY['admin', 'principal']));

DROP POLICY IF EXISTS "Tenant isolation on staff" ON staff_profiles;
CREATE POLICY "School administrators manage staff profiles"
    ON staff_profiles FOR ALL TO authenticated
    USING (is_active_school_staff(school_id, ARRAY['admin', 'principal']))
    WITH CHECK (is_active_school_staff(school_id, ARRAY['admin', 'principal']));

DROP POLICY IF EXISTS "Tenant isolation on terms" ON academic_terms;
CREATE POLICY "School staff read academic terms"
    ON academic_terms FOR SELECT TO authenticated
    USING (is_active_school_staff(school_id, ARRAY['admin', 'principal', 'teacher', 'bursar']));
CREATE POLICY "School administrators manage academic terms"
    ON academic_terms FOR ALL TO authenticated
    USING (is_active_school_staff(school_id, ARRAY['admin', 'principal']))
    WITH CHECK (is_active_school_staff(school_id, ARRAY['admin', 'principal']));

DROP POLICY IF EXISTS "Tenant isolation on streams" ON streams;
CREATE POLICY "School staff read streams"
    ON streams FOR SELECT TO authenticated
    USING (is_active_school_staff(school_id, ARRAY['admin', 'principal', 'teacher', 'bursar']));
CREATE POLICY "School administrators manage streams"
    ON streams FOR ALL TO authenticated
    USING (is_active_school_staff(school_id, ARRAY['admin', 'principal']))
    WITH CHECK (is_active_school_staff(school_id, ARRAY['admin', 'principal']));

DROP POLICY IF EXISTS "Tenant isolation on guardians" ON guardians;
CREATE POLICY "School administrators and bursars manage guardians"
    ON guardians FOR ALL TO authenticated
    USING (is_active_school_staff(school_id, ARRAY['admin', 'principal', 'bursar']))
    WITH CHECK (is_active_school_staff(school_id, ARRAY['admin', 'principal', 'bursar']));

DROP POLICY IF EXISTS "Tenant isolation on learners" ON learners;
CREATE POLICY "School administrators manage learners"
    ON learners FOR ALL TO authenticated
    USING (is_active_school_staff(school_id, ARRAY['admin', 'principal']))
    WITH CHECK (is_active_school_staff(school_id, ARRAY['admin', 'principal']));
CREATE POLICY "Teachers and bursars read learners"
    ON learners FOR SELECT TO authenticated
    USING (is_active_school_staff(school_id, ARRAY['teacher', 'bursar']));
CREATE POLICY "Parents read linked learners"
    ON learners FOR SELECT TO authenticated
    USING (guardian_user_id = auth.uid());
CREATE POLICY "Students read their own learner record"
    ON learners FOR SELECT TO authenticated
    USING (student_user_id = auth.uid());

DROP POLICY IF EXISTS "Tenant isolation on invoices" ON fee_invoices;
CREATE POLICY "School finance staff manage fee invoices"
    ON fee_invoices FOR ALL TO authenticated
    USING (is_active_school_staff(school_id, ARRAY['admin', 'principal', 'bursar']))
    WITH CHECK (is_active_school_staff(school_id, ARRAY['admin', 'principal', 'bursar']));
CREATE POLICY "Parents read linked learner invoices"
    ON fee_invoices FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM learners learner
            WHERE learner.id = fee_invoices.learner_id
              AND learner.school_id = fee_invoices.school_id
              AND learner.guardian_user_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "Tenant isolation on fee structures" ON fee_structures;
CREATE POLICY "School finance staff manage fee structures"
    ON fee_structures FOR ALL TO authenticated
    USING (is_active_school_staff(school_id, ARRAY['admin', 'principal', 'bursar']))
    WITH CHECK (is_active_school_staff(school_id, ARRAY['admin', 'principal', 'bursar']));

DROP POLICY IF EXISTS "Only school admins and bursars can access gateway credentials" ON school_gateways;
CREATE POLICY "School admins and bursars access gateway credentials"
    ON school_gateways FOR ALL TO authenticated
    USING (is_active_school_staff(school_id, ARRAY['admin', 'principal', 'bursar']))
    WITH CHECK (is_active_school_staff(school_id, ARRAY['admin', 'principal', 'bursar']));

DROP POLICY IF EXISTS "School admins can read admission applications" ON admissions_applications;
CREATE POLICY "School administrators and bursars read admission applications"
    ON admissions_applications FOR SELECT TO authenticated
    USING (is_active_school_staff(school_id, ARRAY['admin', 'principal', 'bursar']));
DROP POLICY IF EXISTS "School admins can review admission applications" ON admissions_applications;
CREATE POLICY "School administrators review admission applications"
    ON admissions_applications FOR UPDATE TO authenticated
    USING (is_active_school_staff(school_id, ARRAY['admin', 'principal']))
    WITH CHECK (is_active_school_staff(school_id, ARRAY['admin', 'principal']));

DROP POLICY IF EXISTS "Tenant isolation on payments" ON fee_payments;
CREATE POLICY "School finance staff manage fee payments"
    ON fee_payments FOR ALL TO authenticated
    USING (is_active_school_staff(school_id, ARRAY['admin', 'principal', 'bursar']))
    WITH CHECK (is_active_school_staff(school_id, ARRAY['admin', 'principal', 'bursar']));
CREATE POLICY "Parents read linked learner payments"
    ON fee_payments FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM learners learner
            WHERE learner.id = fee_payments.learner_id
              AND learner.school_id = fee_payments.school_id
              AND learner.guardian_user_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "Tenant isolation on assessments" ON assessments;
CREATE POLICY "School teachers manage assessments"
    ON assessments FOR ALL TO authenticated
    USING (is_active_school_staff(school_id, ARRAY['admin', 'principal', 'teacher']))
    WITH CHECK (is_active_school_staff(school_id, ARRAY['admin', 'principal', 'teacher']));
CREATE POLICY "Parents read linked learner assessments"
    ON assessments FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM learners learner
            WHERE learner.id = assessments.learner_id
              AND learner.school_id = assessments.school_id
              AND learner.guardian_user_id = auth.uid()
        )
    );
CREATE POLICY "Students read their own assessments"
    ON assessments FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM learners learner
            WHERE learner.id = assessments.learner_id
              AND learner.school_id = assessments.school_id
              AND learner.student_user_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "School staff can access attendance" ON attendance_logs;
CREATE POLICY "School teachers manage attendance"
    ON attendance_logs FOR ALL TO authenticated
    USING (is_active_school_staff(school_id, ARRAY['admin', 'principal', 'teacher']))
    WITH CHECK (is_active_school_staff(school_id, ARRAY['admin', 'principal', 'teacher']));
CREATE POLICY "Parents read linked learner attendance"
    ON attendance_logs FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM learners learner
            WHERE learner.id = attendance_logs.learner_id
              AND learner.school_id = attendance_logs.school_id
              AND learner.guardian_user_id = auth.uid()
        )
    );
CREATE POLICY "Students read their own attendance"
    ON attendance_logs FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM learners learner
            WHERE learner.id = attendance_logs.learner_id
              AND learner.school_id = attendance_logs.school_id
              AND learner.student_user_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "Active school staff can upload school media" ON storage.objects;
CREATE POLICY "Active school staff can upload school media"
    ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (
        bucket_id = 'school-media'
        AND (storage.foldername(name))[1] = auth_school_id()::text
        AND is_active_school_staff(auth_school_id(), ARRAY[
            'admin', 'principal', 'teacher', 'bursar', 'staff',
            'nurse', 'librarian', 'gate', 'driver'
        ])
    );

DROP POLICY IF EXISTS "Active school staff can update school media" ON storage.objects;
CREATE POLICY "Active school staff can update school media"
    ON storage.objects FOR UPDATE TO authenticated
    USING (
        bucket_id = 'school-media'
        AND (storage.foldername(name))[1] = auth_school_id()::text
        AND is_active_school_staff(auth_school_id(), ARRAY[
            'admin', 'principal', 'teacher', 'bursar', 'staff',
            'nurse', 'librarian', 'gate', 'driver'
        ])
    )
    WITH CHECK (
        bucket_id = 'school-media'
        AND (storage.foldername(name))[1] = auth_school_id()::text
        AND is_active_school_staff(auth_school_id(), ARRAY[
            'admin', 'principal', 'teacher', 'bursar', 'staff',
            'nurse', 'librarian', 'gate', 'driver'
        ])
    );

DROP POLICY IF EXISTS "Active school staff can delete school media" ON storage.objects;
CREATE POLICY "Active school staff can delete school media"
    ON storage.objects FOR DELETE TO authenticated
    USING (
        bucket_id = 'school-media'
        AND (storage.foldername(name))[1] = auth_school_id()::text
        AND is_active_school_staff(auth_school_id(), ARRAY[
            'admin', 'principal', 'teacher', 'bursar', 'staff',
            'nurse', 'librarian', 'gate', 'driver'
        ])
    );

DROP POLICY IF EXISTS "Active school staff can manage their admission inquiries" ON admission_inquiries;
CREATE POLICY "Active school staff can manage their admission inquiries"
    ON admission_inquiries FOR ALL TO authenticated
    USING (
        school_id = auth_school_id()
        AND is_active_school_staff(school_id, ARRAY['admin', 'principal', 'bursar'])
    )
    WITH CHECK (
        school_id = auth_school_id()
        AND is_active_school_staff(school_id, ARRAY['admin', 'principal', 'bursar'])
    );
