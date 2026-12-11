ALTER TABLE school_gateways
    ADD COLUMN IF NOT EXISTS mpesa_store_number TEXT;

ALTER TABLE school_gateways
    DROP CONSTRAINT IF EXISTS school_gateways_mpesa_store_number_check;

ALTER TABLE school_gateways
    ADD CONSTRAINT school_gateways_mpesa_store_number_check
    CHECK (
        mpesa_store_number IS NULL
        OR mpesa_store_number ~ '^[0-9]{5,8}$'
    );
