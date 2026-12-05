ALTER TABLE schools
    ADD COLUMN IF NOT EXISTS website_config JSONB NOT NULL DEFAULT '{}'::jsonb;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'school-media',
    'school-media',
    true,
    5242880,
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE POLICY "Public can view school media"
ON storage.objects FOR SELECT
USING (bucket_id = 'school-media');

CREATE POLICY "Active school staff can upload school media"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
    bucket_id = 'school-media'
    AND (storage.foldername(name))[1] = auth_school_id()::text
    AND EXISTS (
        SELECT 1
        FROM public.staff_profiles staff
        WHERE staff.id = auth.uid()
          AND staff.school_id = auth_school_id()
          AND staff.is_active = true
    )
);

CREATE POLICY "Active school staff can update school media"
ON storage.objects FOR UPDATE TO authenticated
USING (
    bucket_id = 'school-media'
    AND (storage.foldername(name))[1] = auth_school_id()::text
    AND EXISTS (
        SELECT 1
        FROM public.staff_profiles staff
        WHERE staff.id = auth.uid()
          AND staff.school_id = auth_school_id()
          AND staff.is_active = true
    )
)
WITH CHECK (
    bucket_id = 'school-media'
    AND (storage.foldername(name))[1] = auth_school_id()::text
    AND EXISTS (
        SELECT 1
        FROM public.staff_profiles staff
        WHERE staff.id = auth.uid()
          AND staff.school_id = auth_school_id()
          AND staff.is_active = true
    )
);

CREATE POLICY "Active school staff can delete school media"
ON storage.objects FOR DELETE TO authenticated
USING (
    bucket_id = 'school-media'
    AND (storage.foldername(name))[1] = auth_school_id()::text
    AND EXISTS (
        SELECT 1
        FROM public.staff_profiles staff
        WHERE staff.id = auth.uid()
          AND staff.school_id = auth_school_id()
          AND staff.is_active = true
    )
);

CREATE TABLE admission_inquiries (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    parent_name TEXT NOT NULL CHECK (char_length(parent_name) BETWEEN 1 AND 120),
    parent_phone TEXT NOT NULL CHECK (char_length(parent_phone) BETWEEN 7 AND 32),
    parent_email TEXT CHECK (parent_email IS NULL OR char_length(parent_email) <= 254),
    student_name TEXT NOT NULL CHECK (char_length(student_name) BETWEEN 1 AND 120),
    grade_applying_for TEXT NOT NULL CHECK (char_length(grade_applying_for) BETWEEN 1 AND 80),
    message TEXT NOT NULL DEFAULT '' CHECK (char_length(message) <= 3000),
    status TEXT NOT NULL DEFAULT 'new'
        CHECK (status IN ('new', 'contacted', 'admitted', 'archived')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX admission_inquiries_school_created_idx
    ON admission_inquiries (school_id, created_at DESC);

ALTER TABLE admission_inquiries ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public can submit admission inquiries for active schools"
ON admission_inquiries FOR INSERT TO anon, authenticated
WITH CHECK (
    status = 'new'
    AND EXISTS (
        SELECT 1
        FROM schools
        WHERE schools.id = admission_inquiries.school_id
          AND schools.is_active = true
    )
);

CREATE POLICY "Active school staff can manage their admission inquiries"
ON admission_inquiries FOR ALL TO authenticated
USING (
    school_id = auth_school_id()
    AND EXISTS (
        SELECT 1
        FROM staff_profiles staff
        WHERE staff.id = auth.uid()
          AND staff.school_id = admission_inquiries.school_id
          AND staff.is_active = true
    )
)
WITH CHECK (
    school_id = auth_school_id()
    AND EXISTS (
        SELECT 1
        FROM staff_profiles staff
        WHERE staff.id = auth.uid()
          AND staff.school_id = admission_inquiries.school_id
          AND staff.is_active = true
    )
);

GRANT SELECT, INSERT, UPDATE, DELETE ON admission_inquiries TO authenticated;
GRANT INSERT ON admission_inquiries TO anon;
