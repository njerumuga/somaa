CREATE OR REPLACE FUNCTION normalize_ke_phone(raw_phone TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
STRICT
PARALLEL SAFE
SET search_path = pg_catalog, public
AS $$
DECLARE
    phone_digits TEXT;
BEGIN
    phone_digits := regexp_replace(raw_phone, '[^0-9]', '', 'g');
    IF phone_digits LIKE '00%' THEN
        phone_digits := substr(phone_digits, 3);
    END IF;

    IF phone_digits ~ '^0[17][0-9]{8}$' THEN
        phone_digits := '254' || substr(phone_digits, 2);
    ELSIF phone_digits !~ '^254[17][0-9]{8}$' THEN
        RETURN NULL;
    END IF;

    RETURN '+' || phone_digits;
END;
$$;

CREATE INDEX IF NOT EXISTS guardians_normalized_phone_idx
    ON guardians (normalize_ke_phone(phone_e164));

CREATE OR REPLACE FUNCTION parent_phone_activation_candidates(p_phone TEXT)
RETURNS TABLE (learner_id UUID, admission_number TEXT)
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
SET row_security = off
AS $$
    SELECT learner.id, learner.admission_number
    FROM learners AS learner
    JOIN guardians AS guardian
      ON guardian.id = learner.guardian_id
     AND guardian.school_id = learner.school_id
    WHERE normalize_ke_phone(guardian.phone_e164) = normalize_ke_phone(p_phone);
$$;
REVOKE ALL ON FUNCTION parent_phone_activation_candidates(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION parent_phone_activation_candidates(TEXT) TO service_role;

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
        CASE WHEN phone_confirmed_at IS NOT NULL THEN normalize_ke_phone(phone) END
    INTO verified_email, verified_phone
    FROM auth.users
    WHERE id = current_user_id;

    IF verified_email IS NOT NULL OR verified_phone IS NOT NULL THEN
        UPDATE learners AS learner
        SET guardian_user_id = current_user_id
        FROM guardians AS guardian
        WHERE guardian.id = learner.guardian_id
          AND guardian.school_id = learner.school_id
          AND (learner.guardian_user_id IS NULL OR learner.guardian_user_id = current_user_id)
          AND (
              (verified_email IS NOT NULL AND lower(guardian.email) = verified_email)
              OR (
                  verified_phone IS NOT NULL
                  AND normalize_ke_phone(guardian.phone_e164) = verified_phone
              )
          );

        WITH student_matches AS (
            SELECT learner.id
            FROM learners AS learner
            WHERE learner.status = 'active'
              AND (learner.student_user_id IS NULL OR learner.student_user_id = current_user_id)
              AND (
                  (verified_email IS NOT NULL AND lower(learner.student_email) = verified_email)
                  OR (
                      verified_phone IS NOT NULL
                      AND normalize_ke_phone(learner.student_phone) = verified_phone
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
