-- Collision-Free School Timetabler (Bell Schedules, Subject Loads & Generated Timetable)

CREATE TABLE IF NOT EXISTS timetable_bell_schedules (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    day_of_week INT NOT NULL CHECK (day_of_week BETWEEN 1 AND 6),
    period_index INT NOT NULL CHECK (period_index BETWEEN 1 AND 20),
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    label TEXT NOT NULL,
    slot_type TEXT NOT NULL CHECK (slot_type IN ('lesson', 'break', 'lunch', 'assembly', 'clubs', 'games')),
    teacher_id UUID REFERENCES staff_profiles(id) ON DELETE SET NULL,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (school_id, day_of_week, period_index),
    CHECK (end_time > start_time)
);

CREATE TABLE IF NOT EXISTS timetable_subject_loads (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    stream_id UUID NOT NULL REFERENCES streams(id) ON DELETE CASCADE,
    subject_name TEXT NOT NULL,
    teacher_id UUID NOT NULL REFERENCES staff_profiles(id) ON DELETE CASCADE,
    lessons_per_week INT NOT NULL DEFAULT 5 CHECK (lessons_per_week BETWEEN 1 AND 20),
    double_lessons INT NOT NULL DEFAULT 0 CHECK (double_lessons BETWEEN 0 AND 5),
    preferred_room TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (school_id, stream_id, subject_name)
);

CREATE TABLE IF NOT EXISTS timetable_entries (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    day_of_week INT NOT NULL CHECK (day_of_week BETWEEN 1 AND 6),
    period_index INT NOT NULL CHECK (period_index BETWEEN 1 AND 20),
    stream_id UUID NOT NULL REFERENCES streams(id) ON DELETE CASCADE,
    subject_name TEXT NOT NULL,
    teacher_id UUID NOT NULL REFERENCES staff_profiles(id) ON DELETE CASCADE,
    room_name TEXT,
    is_locked BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (school_id, stream_id, day_of_week, period_index),
    UNIQUE (school_id, teacher_id, day_of_week, period_index)
);

CREATE INDEX IF NOT EXISTS idx_timetable_bell_school ON timetable_bell_schedules(school_id, day_of_week, period_index);
CREATE INDEX IF NOT EXISTS idx_timetable_loads_school ON timetable_subject_loads(school_id, stream_id);
CREATE INDEX IF NOT EXISTS idx_timetable_entries_school ON timetable_entries(school_id, day_of_week, period_index);
CREATE INDEX IF NOT EXISTS idx_timetable_entries_teacher ON timetable_entries(school_id, teacher_id);

ALTER TABLE timetable_bell_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE timetable_subject_loads ENABLE ROW LEVEL SECURITY;
ALTER TABLE timetable_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Staff can read school bell schedules" ON timetable_bell_schedules;
CREATE POLICY "Staff can read school bell schedules"
ON timetable_bell_schedules FOR SELECT
USING (school_id = (auth.jwt() -> 'app_metadata' ->> 'school_id')::uuid);

DROP POLICY IF EXISTS "Admins manage school bell schedules" ON timetable_bell_schedules;
CREATE POLICY "Admins manage school bell schedules"
ON timetable_bell_schedules FOR ALL
USING (
    school_id = (auth.jwt() -> 'app_metadata' ->> 'school_id')::uuid
    AND (auth.jwt() -> 'app_metadata' ->> 'role') IN ('admin', 'principal')
);

DROP POLICY IF EXISTS "Staff can read school subject loads" ON timetable_subject_loads;
CREATE POLICY "Staff can read school subject loads"
ON timetable_subject_loads FOR SELECT
USING (school_id = (auth.jwt() -> 'app_metadata' ->> 'school_id')::uuid);

DROP POLICY IF EXISTS "Admins manage school subject loads" ON timetable_subject_loads;
CREATE POLICY "Admins manage school subject loads"
ON timetable_subject_loads FOR ALL
USING (
    school_id = (auth.jwt() -> 'app_metadata' ->> 'school_id')::uuid
    AND (auth.jwt() -> 'app_metadata' ->> 'role') IN ('admin', 'principal')
);

DROP POLICY IF EXISTS "Staff can read school timetable entries" ON timetable_entries;
CREATE POLICY "Staff can read school timetable entries"
ON timetable_entries FOR SELECT
USING (school_id = (auth.jwt() -> 'app_metadata' ->> 'school_id')::uuid);

DROP POLICY IF EXISTS "Admins manage school timetable entries" ON timetable_entries;
CREATE POLICY "Admins manage school timetable entries"
ON timetable_entries FOR ALL
USING (
    school_id = (auth.jwt() -> 'app_metadata' ->> 'school_id')::uuid
    AND (auth.jwt() -> 'app_metadata' ->> 'role') IN ('admin', 'principal')
);
