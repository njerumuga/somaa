ALTER TABLE staff_contracts
    ALTER COLUMN kra_pin DROP NOT NULL;

ALTER TABLE staff_contracts
    DROP CONSTRAINT IF EXISTS staff_contracts_kra_pin_check;

ALTER TABLE staff_contracts
    ADD CONSTRAINT staff_contracts_kra_pin_check
    CHECK (kra_pin IS NULL OR btrim(kra_pin) = '' OR kra_pin ~ '^[A-Z][0-9]{9}[A-Z]$');

ALTER TABLE staff_contracts
    ADD COLUMN IF NOT EXISTS mpesa_phone TEXT CHECK (mpesa_phone IS NULL OR mpesa_phone ~ '^\+254[17][0-9]{8}$'),
    ADD COLUMN IF NOT EXISTS payout_method TEXT NOT NULL DEFAULT 'mpesa' CHECK (payout_method IN ('mpesa', 'bank'));

UPDATE staff_contracts sc
SET mpesa_phone = sp.phone
FROM staff_profiles sp
WHERE sc.staff_id = sp.id
  AND sc.school_id = sp.school_id
  AND sc.mpesa_phone IS NULL
  AND sp.phone ~ '^\+254[17][0-9]{8}$';

ALTER TABLE payroll_runs
    ADD COLUMN IF NOT EXISTS payroll_mode TEXT NOT NULL DEFAULT 'simple_mpesa'
    CHECK (payroll_mode IN ('simple_mpesa', 'statutory'));

ALTER TABLE payroll_items
    ADD COLUMN IF NOT EXISTS mpesa_phone TEXT,
    ADD COLUMN IF NOT EXISTS payout_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (payout_status IN ('pending', 'processing', 'paid', 'failed')),
    ADD COLUMN IF NOT EXISTS mpesa_receipt TEXT,
    ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION create_payroll_run(
    p_school_id UUID,
    p_year INTEGER,
    p_month INTEGER,
    p_items JSONB,
    p_payroll_mode TEXT DEFAULT 'simple_mpesa'
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    new_run_id UUID;
    item JSONB;
    expected_count INTEGER;
    inserted_count INTEGER := 0;
BEGIN
    IF p_month NOT BETWEEN 1 AND 12 OR p_year NOT BETWEEN 2020 AND 2200
       OR p_payroll_mode NOT IN ('simple_mpesa', 'statutory')
       OR p_items IS NULL OR jsonb_typeof(p_items) <> 'array'
       OR jsonb_array_length(p_items) < 1 OR jsonb_array_length(p_items) > 2000 THEN
        RAISE EXCEPTION 'Payroll run period or items are invalid';
    END IF;

    PERFORM 1 FROM schools WHERE id = p_school_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'School was not found';
    END IF;
    PERFORM contract.staff_id
    FROM staff_contracts contract
    JOIN staff_profiles staff
      ON staff.id = contract.staff_id AND staff.school_id = contract.school_id
    WHERE contract.school_id = p_school_id AND staff.is_active = true
    ORDER BY contract.staff_id
    FOR SHARE OF contract, staff;
    IF EXISTS (
        SELECT 1 FROM payroll_runs
        WHERE school_id = p_school_id AND year = p_year AND month = p_month
    ) THEN
        RAISE EXCEPTION 'A payroll run already exists for this month';
    END IF;

    SELECT count(*) INTO expected_count
    FROM staff_contracts contract
    JOIN staff_profiles staff
      ON staff.id = contract.staff_id AND staff.school_id = contract.school_id
    WHERE contract.school_id = p_school_id AND staff.is_active = true;
    IF expected_count <> jsonb_array_length(p_items) THEN
        RAISE EXCEPTION 'Payroll must include every active contracted staff member exactly once';
    END IF;

    INSERT INTO payroll_runs (school_id, year, month, payroll_mode)
    VALUES (p_school_id, p_year, p_month, p_payroll_mode)
    RETURNING id INTO new_run_id;

    FOR item IN SELECT value FROM jsonb_array_elements(p_items)
    LOOP
        IF NOT EXISTS (
            SELECT 1
            FROM staff_contracts contract
            JOIN staff_profiles staff
              ON staff.id = contract.staff_id AND staff.school_id = contract.school_id
            WHERE contract.school_id = p_school_id
              AND contract.staff_id = (item ->> 'staff_id')::UUID
              AND staff.is_active = true
        ) THEN
            RAISE EXCEPTION 'Payroll contains an uncontracted or inactive staff member';
        END IF;

        INSERT INTO payroll_items (
            school_id, run_id, staff_id, gross_pay, nssf, employer_nssf, shif,
            housing_levy, employer_housing_levy, paye, net_pay, mpesa_phone
        ) VALUES (
            p_school_id, new_run_id, (item ->> 'staff_id')::UUID,
            (item ->> 'gross_pay')::NUMERIC,
            (item ->> 'nssf')::NUMERIC,
            (item ->> 'employer_nssf')::NUMERIC,
            (item ->> 'shif')::NUMERIC,
            (item ->> 'housing_levy')::NUMERIC,
            (item ->> 'employer_housing_levy')::NUMERIC,
            (item ->> 'paye')::NUMERIC,
            (item ->> 'net_pay')::NUMERIC,
            NULLIF(btrim(item ->> 'mpesa_phone'), '')
        );
        inserted_count := inserted_count + 1;
    END LOOP;

    IF inserted_count <> expected_count THEN
        RAISE EXCEPTION 'Payroll includes duplicate staff members';
    END IF;
    RETURN new_run_id;
END;
$$;
REVOKE ALL ON FUNCTION create_payroll_run(UUID, INTEGER, INTEGER, JSONB, TEXT)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION create_payroll_run(UUID, INTEGER, INTEGER, JSONB, TEXT) TO service_role;
