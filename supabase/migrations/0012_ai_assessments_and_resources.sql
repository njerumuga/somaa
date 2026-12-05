CREATE UNIQUE INDEX IF NOT EXISTS streams_school_id_id_uidx
    ON streams (school_id, id);

CREATE TABLE teacher_assessments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    teacher_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    grade_level TEXT NOT NULL CHECK (length(btrim(grade_level)) BETWEEN 1 AND 80),
    stream_id UUID,
    subject TEXT NOT NULL CHECK (length(btrim(subject)) BETWEEN 1 AND 120),
    term TEXT NOT NULL CHECK (term IN ('Term 1', 'Term 2', 'Term 3')),
    assessment_type TEXT NOT NULL CHECK (assessment_type IN ('exam', 'quiz', 'homework', 'project')),
    title TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
    duration_minutes INTEGER NOT NULL CHECK (duration_minutes BETWEEN 1 AND 600),
    total_marks INTEGER NOT NULL CHECK (total_marks BETWEEN 1 AND 1000),
    instructions TEXT NOT NULL DEFAULT '',
    questions_json JSONB NOT NULL CHECK (
        jsonb_typeof(questions_json) = 'object'
        AND jsonb_typeof(questions_json -> 'questions') = 'array'
    ),
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
    release_marking_scheme BOOLEAN NOT NULL DEFAULT false,
    due_date DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (school_id, id),
    FOREIGN KEY (school_id, stream_id)
        REFERENCES streams(school_id, id)
        ON DELETE SET NULL (stream_id)
);

CREATE INDEX teacher_assessments_teacher_idx
    ON teacher_assessments (school_id, teacher_user_id, created_at DESC);
CREATE INDEX teacher_assessments_family_lookup_idx
    ON teacher_assessments (school_id, grade_level, status, due_date);

CREATE TABLE teacher_assessment_marking_schemes (
    assessment_id UUID PRIMARY KEY,
    school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    marking_scheme_json JSONB NOT NULL CHECK (
        jsonb_typeof(marking_scheme_json) = 'object'
        AND jsonb_typeof(marking_scheme_json -> 'items') = 'array'
    ),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    FOREIGN KEY (school_id, assessment_id)
        REFERENCES teacher_assessments(school_id, id)
        ON DELETE CASCADE
);

CREATE TABLE ai_generation_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    teacher_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    assessment_type TEXT NOT NULL CHECK (assessment_type IN ('exam', 'quiz', 'homework', 'project')),
    source_type TEXT NOT NULL CHECK (source_type IN ('uploaded_file', 'pasted_notes', 'topics')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX ai_generation_logs_school_month_idx
    ON ai_generation_logs (school_id, created_at);
CREATE INDEX ai_generation_logs_teacher_month_idx
    ON ai_generation_logs (school_id, teacher_user_id, created_at);

CREATE OR REPLACE FUNCTION set_teacher_assessment_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

CREATE TRIGGER teacher_assessments_set_updated_at
    BEFORE UPDATE ON teacher_assessments
    FOR EACH ROW EXECUTE FUNCTION set_teacher_assessment_updated_at();

ALTER TABLE teacher_assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE teacher_assessment_marking_schemes ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_generation_logs ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON teacher_assessments, teacher_assessment_marking_schemes TO authenticated;
GRANT SELECT ON ai_generation_logs TO authenticated;

CREATE POLICY "Teachers manage their own assessments"
    ON teacher_assessments FOR ALL TO authenticated
    USING (
        teacher_user_id = auth.uid()
        AND is_active_school_staff(school_id, ARRAY['teacher'])
    )
    WITH CHECK (
        teacher_user_id = auth.uid()
        AND is_active_school_staff(school_id, ARRAY['teacher'])
    );
CREATE POLICY "School administrators manage assessments"
    ON teacher_assessments FOR ALL TO authenticated
    USING (is_active_school_staff(school_id, ARRAY['admin', 'principal']))
    WITH CHECK (is_active_school_staff(school_id, ARRAY['admin', 'principal']));
CREATE POLICY "Linked parents read published child assessments"
    ON teacher_assessments FOR SELECT TO authenticated
    USING (
        status = 'published'
        AND EXISTS (
            SELECT 1
            FROM learners learner
            JOIN streams stream
              ON stream.id = learner.stream_id
             AND stream.school_id = learner.school_id
            WHERE learner.school_id = teacher_assessments.school_id
              AND learner.status = 'active'
              AND learner.guardian_user_id = auth.uid()
              AND stream.grade_level = teacher_assessments.grade_level
              AND (
                  teacher_assessments.stream_id IS NULL
                  OR teacher_assessments.stream_id = learner.stream_id
              )
        )
    );
CREATE POLICY "Linked students read published assessments"
    ON teacher_assessments FOR SELECT TO authenticated
    USING (
        status = 'published'
        AND EXISTS (
            SELECT 1
            FROM learners learner
            JOIN streams stream
              ON stream.id = learner.stream_id
             AND stream.school_id = learner.school_id
            WHERE learner.school_id = teacher_assessments.school_id
              AND learner.status = 'active'
              AND learner.student_user_id = auth.uid()
              AND stream.grade_level = teacher_assessments.grade_level
              AND (
                  teacher_assessments.stream_id IS NULL
                  OR teacher_assessments.stream_id = learner.stream_id
              )
        )
    );

CREATE POLICY "Teachers manage their own marking schemes"
    ON teacher_assessment_marking_schemes FOR ALL TO authenticated
    USING (
        is_active_school_staff(school_id, ARRAY['teacher'])
        AND EXISTS (
            SELECT 1
            FROM teacher_assessments assessment
            WHERE assessment.id = teacher_assessment_marking_schemes.assessment_id
              AND assessment.school_id = teacher_assessment_marking_schemes.school_id
              AND assessment.teacher_user_id = auth.uid()
        )
    )
    WITH CHECK (
        is_active_school_staff(school_id, ARRAY['teacher'])
        AND EXISTS (
            SELECT 1
            FROM teacher_assessments assessment
            WHERE assessment.id = teacher_assessment_marking_schemes.assessment_id
              AND assessment.school_id = teacher_assessment_marking_schemes.school_id
              AND assessment.teacher_user_id = auth.uid()
        )
    );
CREATE POLICY "School administrators manage marking schemes"
    ON teacher_assessment_marking_schemes FOR ALL TO authenticated
    USING (
        is_active_school_staff(school_id, ARRAY['admin', 'principal'])
        AND EXISTS (
            SELECT 1
            FROM teacher_assessments assessment
            WHERE assessment.id = teacher_assessment_marking_schemes.assessment_id
              AND assessment.school_id = teacher_assessment_marking_schemes.school_id
        )
    )
    WITH CHECK (
        is_active_school_staff(school_id, ARRAY['admin', 'principal'])
        AND EXISTS (
            SELECT 1
            FROM teacher_assessments assessment
            WHERE assessment.id = teacher_assessment_marking_schemes.assessment_id
              AND assessment.school_id = teacher_assessment_marking_schemes.school_id
        )
    );
CREATE POLICY "Families read released marking schemes"
    ON teacher_assessment_marking_schemes FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM teacher_assessments assessment
            JOIN learners learner
              ON learner.school_id = assessment.school_id
             AND learner.status = 'active'
            JOIN streams stream
              ON stream.id = learner.stream_id
             AND stream.school_id = learner.school_id
            WHERE assessment.id = teacher_assessment_marking_schemes.assessment_id
              AND assessment.school_id = teacher_assessment_marking_schemes.school_id
              AND assessment.status = 'published'
              AND assessment.release_marking_scheme = true
              AND stream.grade_level = assessment.grade_level
              AND (
                  assessment.stream_id IS NULL
                  OR assessment.stream_id = learner.stream_id
              )
              AND (
                  learner.guardian_user_id = auth.uid()
                  OR learner.student_user_id = auth.uid()
              )
        )
    );

CREATE POLICY "Teachers read their own AI usage"
    ON ai_generation_logs FOR SELECT TO authenticated
    USING (
        teacher_user_id = auth.uid()
        AND is_active_school_staff(school_id, ARRAY['teacher'])
    );
CREATE POLICY "School administrators read AI usage"
    ON ai_generation_logs FOR SELECT TO authenticated
    USING (is_active_school_staff(school_id, ARRAY['admin', 'principal']));

CREATE OR REPLACE FUNCTION claim_ai_assessment_generation(
    p_school_id UUID,
    p_teacher_user_id UUID,
    p_assessment_type TEXT,
    p_source_type TEXT,
    p_month_start TIMESTAMPTZ,
    p_month_end TIMESTAMPTZ,
    p_monthly_limit INTEGER
)
RETURNS TABLE (allowed BOOLEAN, log_id UUID, monthly_usage INTEGER)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET row_security = off
AS $$
DECLARE
    current_usage INTEGER;
    inserted_id UUID;
BEGIN
    IF p_month_end <= p_month_start
       OR p_monthly_limit < 1
       OR p_monthly_limit > 1000
       OR p_assessment_type NOT IN ('exam', 'quiz', 'homework', 'project')
       OR p_source_type NOT IN ('uploaded_file', 'pasted_notes', 'topics')
       OR NOT EXISTS (
           SELECT 1
           FROM staff_profiles profile
           WHERE profile.id = p_teacher_user_id
             AND profile.school_id = p_school_id
             AND profile.is_active = true
             AND profile.role IN ('teacher', 'admin', 'principal')
       ) THEN
        RAISE EXCEPTION 'Invalid AI generation claim';
    END IF;

    PERFORM pg_advisory_xact_lock(hashtext(p_school_id::TEXT), hashtext(p_month_start::DATE::TEXT));

    SELECT count(*)::INTEGER
    INTO current_usage
    FROM ai_generation_logs log
    WHERE log.school_id = p_school_id
      AND log.created_at >= p_month_start
      AND log.created_at < p_month_end;

    IF current_usage >= p_monthly_limit THEN
        RETURN QUERY SELECT false, NULL::UUID, current_usage;
        RETURN;
    END IF;

    INSERT INTO ai_generation_logs (school_id, teacher_user_id, assessment_type, source_type)
    VALUES (p_school_id, p_teacher_user_id, p_assessment_type, p_source_type)
    RETURNING id INTO inserted_id;

    RETURN QUERY SELECT true, inserted_id, current_usage + 1;
END;
$$;

REVOKE ALL ON FUNCTION claim_ai_assessment_generation(UUID, UUID, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, INTEGER)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION claim_ai_assessment_generation(UUID, UUID, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, INTEGER)
    TO service_role;
