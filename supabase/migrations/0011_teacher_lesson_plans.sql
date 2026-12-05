CREATE TABLE lesson_plans (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    teacher_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    grade_level TEXT NOT NULL CHECK (length(btrim(grade_level)) BETWEEN 1 AND 80),
    subject TEXT NOT NULL CHECK (length(btrim(subject)) BETWEEN 1 AND 120),
    term TEXT NOT NULL CHECK (term IN ('Term 1', 'Term 2', 'Term 3')),
    week_number SMALLINT NOT NULL CHECK (week_number BETWEEN 1 AND 13),
    lesson_number SMALLINT NOT NULL CHECK (lesson_number > 0),
    strand TEXT NOT NULL CHECK (length(btrim(strand)) BETWEEN 1 AND 240),
    sub_strand TEXT NOT NULL CHECK (length(btrim(sub_strand)) BETWEEN 1 AND 240),
    specific_learning_outcomes TEXT NOT NULL,
    key_inquiry_questions TEXT NOT NULL DEFAULT '',
    core_competencies TEXT NOT NULL DEFAULT '',
    "values" TEXT NOT NULL DEFAULT '',
    learning_resources TEXT NOT NULL DEFAULT '',
    introduction_activities TEXT NOT NULL DEFAULT '',
    lesson_development TEXT NOT NULL DEFAULT '',
    conclusion_activities TEXT NOT NULL DEFAULT '',
    reflection TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX lesson_plans_teacher_lookup_idx
    ON lesson_plans (school_id, teacher_user_id, grade_level, subject, term, week_number);

CREATE TABLE schemes_of_work (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    teacher_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    grade_level TEXT NOT NULL CHECK (length(btrim(grade_level)) BETWEEN 1 AND 80),
    subject TEXT NOT NULL CHECK (length(btrim(subject)) BETWEEN 1 AND 120),
    term TEXT NOT NULL CHECK (term IN ('Term 1', 'Term 2', 'Term 3')),
    year SMALLINT NOT NULL CHECK (year BETWEEN 2000 AND 2200),
    entries JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(entries) = 'array'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX schemes_of_work_teacher_lookup_idx
    ON schemes_of_work (school_id, teacher_user_id, grade_level, subject, term, year);

CREATE TABLE records_of_work (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    teacher_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    grade_level TEXT NOT NULL CHECK (length(btrim(grade_level)) BETWEEN 1 AND 80),
    subject TEXT NOT NULL CHECK (length(btrim(subject)) BETWEEN 1 AND 120),
    term TEXT NOT NULL CHECK (term IN ('Term 1', 'Term 2', 'Term 3')),
    week_number SMALLINT NOT NULL CHECK (week_number BETWEEN 1 AND 13),
    work_covered TEXT NOT NULL CHECK (length(btrim(work_covered)) BETWEEN 1 AND 5000),
    remarks TEXT NOT NULL DEFAULT '',
    head_teacher_signed_by UUID REFERENCES auth.users(id),
    signed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK ((head_teacher_signed_by IS NULL) = (signed_at IS NULL))
);

CREATE INDEX records_of_work_teacher_lookup_idx
    ON records_of_work (school_id, teacher_user_id, grade_level, subject, term, week_number);

CREATE OR REPLACE FUNCTION set_teacher_record_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

CREATE TRIGGER lesson_plans_set_updated_at
    BEFORE UPDATE ON lesson_plans
    FOR EACH ROW EXECUTE FUNCTION set_teacher_record_updated_at();
CREATE TRIGGER schemes_of_work_set_updated_at
    BEFORE UPDATE ON schemes_of_work
    FOR EACH ROW EXECUTE FUNCTION set_teacher_record_updated_at();

ALTER TABLE lesson_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE schemes_of_work ENABLE ROW LEVEL SECURITY;
ALTER TABLE records_of_work ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON lesson_plans, schemes_of_work, records_of_work TO authenticated;

CREATE POLICY "Teachers manage their own lesson plans"
    ON lesson_plans FOR ALL TO authenticated
    USING (
        teacher_user_id = auth.uid()
        AND is_active_school_staff(school_id, ARRAY['teacher'])
    )
    WITH CHECK (
        teacher_user_id = auth.uid()
        AND is_active_school_staff(school_id, ARRAY['teacher'])
    );
CREATE POLICY "School administrators read lesson plans"
    ON lesson_plans FOR SELECT TO authenticated
    USING (is_active_school_staff(school_id, ARRAY['admin', 'principal']));

CREATE POLICY "Teachers manage their own schemes of work"
    ON schemes_of_work FOR ALL TO authenticated
    USING (
        teacher_user_id = auth.uid()
        AND is_active_school_staff(school_id, ARRAY['teacher'])
    )
    WITH CHECK (
        teacher_user_id = auth.uid()
        AND is_active_school_staff(school_id, ARRAY['teacher'])
    );
CREATE POLICY "School administrators read schemes of work"
    ON schemes_of_work FOR SELECT TO authenticated
    USING (is_active_school_staff(school_id, ARRAY['admin', 'principal']));

CREATE POLICY "Teachers read their own records of work"
    ON records_of_work FOR SELECT TO authenticated
    USING (
        teacher_user_id = auth.uid()
        AND is_active_school_staff(school_id, ARRAY['teacher'])
    );
CREATE POLICY "Teachers create their own unsigned records of work"
    ON records_of_work FOR INSERT TO authenticated
    WITH CHECK (
        teacher_user_id = auth.uid()
        AND head_teacher_signed_by IS NULL
        AND signed_at IS NULL
        AND is_active_school_staff(school_id, ARRAY['teacher'])
    );
CREATE POLICY "Teachers update their own unsigned records of work"
    ON records_of_work FOR UPDATE TO authenticated
    USING (
        teacher_user_id = auth.uid()
        AND head_teacher_signed_by IS NULL
        AND signed_at IS NULL
        AND is_active_school_staff(school_id, ARRAY['teacher'])
    )
    WITH CHECK (
        teacher_user_id = auth.uid()
        AND head_teacher_signed_by IS NULL
        AND signed_at IS NULL
        AND is_active_school_staff(school_id, ARRAY['teacher'])
    );
CREATE POLICY "Teachers delete their own unsigned records of work"
    ON records_of_work FOR DELETE TO authenticated
    USING (
        teacher_user_id = auth.uid()
        AND head_teacher_signed_by IS NULL
        AND signed_at IS NULL
        AND is_active_school_staff(school_id, ARRAY['teacher'])
    );
CREATE POLICY "School administrators read records of work"
    ON records_of_work FOR SELECT TO authenticated
    USING (is_active_school_staff(school_id, ARRAY['admin', 'principal']));

CREATE OR REPLACE FUNCTION sign_off_record_of_work(p_record_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET row_security = off
AS $$
DECLARE
    record_school_id UUID;
BEGIN
    SELECT school_id
    INTO record_school_id
    FROM records_of_work
    WHERE id = p_record_id;

    IF record_school_id IS NULL
       OR NOT is_active_school_staff(record_school_id, ARRAY['admin', 'principal']) THEN
        RAISE EXCEPTION 'Record not found or sign-off is not authorized';
    END IF;

    UPDATE records_of_work
    SET head_teacher_signed_by = auth.uid(),
        signed_at = now()
    WHERE id = p_record_id
      AND school_id = record_school_id
      AND signed_at IS NULL;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'This record has already been signed off';
    END IF;

    RETURN p_record_id;
END;
$$;

REVOKE ALL ON FUNCTION sign_off_record_of_work(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION sign_off_record_of_work(UUID) TO authenticated;
