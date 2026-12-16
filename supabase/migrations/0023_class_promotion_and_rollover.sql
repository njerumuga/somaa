-- Bulk class promotion audit trail & graduation timestamps
ALTER TABLE learners
  ADD COLUMN IF NOT EXISTS promoted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS graduated_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS learner_promotions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  learner_id UUID NOT NULL REFERENCES learners(id) ON DELETE CASCADE,
  from_stream_id UUID REFERENCES streams(id) ON DELETE SET NULL,
  to_stream_id UUID REFERENCES streams(id) ON DELETE SET NULL,
  action TEXT NOT NULL CHECK (action IN ('promoted', 'graduated')),
  academic_year INT NOT NULL,
  promoted_by UUID REFERENCES staff_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_learner_promotions_school_year
  ON learner_promotions (school_id, academic_year, created_at DESC);

ALTER TABLE learner_promotions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "School staff view learner promotions" ON learner_promotions;
CREATE POLICY "School staff view learner promotions"
  ON learner_promotions FOR SELECT
  USING (school_id = (auth.jwt() -> 'app_metadata' ->> 'school_id')::UUID);
