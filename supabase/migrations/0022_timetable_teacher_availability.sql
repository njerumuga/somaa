-- Teacher availability preferences & classroom wall-chart metadata

ALTER TABLE timetable_subject_loads
ADD COLUMN IF NOT EXISTS availability_window TEXT NOT NULL DEFAULT 'any'
CHECK (availability_window IN ('any', 'morning_only', 'afternoon_only'));

ALTER TABLE timetable_subject_loads
ADD COLUMN IF NOT EXISTS unavailable_days INT[] NOT NULL DEFAULT '{}';
