ALTER TABLE school_gateways
    ADD COLUMN IF NOT EXISTS bank_name TEXT,
    ADD COLUMN IF NOT EXISTS bank_branch TEXT,
    ADD COLUMN IF NOT EXISTS bank_paybill TEXT,
    ADD COLUMN IF NOT EXISTS bank_account_number TEXT,
    ADD COLUMN IF NOT EXISTS bank_account_name TEXT;

ALTER TABLE school_gateways
    DROP CONSTRAINT IF EXISTS school_gateways_bank_paybill_check;

ALTER TABLE school_gateways
    ADD CONSTRAINT school_gateways_bank_paybill_check
    CHECK (
        bank_paybill IS NULL
        OR bank_paybill ~ '^[0-9]{5,8}$'
    );
