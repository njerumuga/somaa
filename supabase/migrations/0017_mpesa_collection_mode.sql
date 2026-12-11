ALTER TABLE school_gateways
    ADD COLUMN IF NOT EXISTS mpesa_collection_mode TEXT NOT NULL DEFAULT 'managed';

UPDATE school_gateways
SET mpesa_collection_mode = 'custom_daraja'
WHERE mpesa_shortcode IS NOT NULL
  AND mpesa_consumer_key IS NOT NULL;

ALTER TABLE school_gateways
    DROP CONSTRAINT IF EXISTS school_gateways_mpesa_collection_mode_check;

ALTER TABLE school_gateways
    ADD CONSTRAINT school_gateways_mpesa_collection_mode_check
    CHECK (mpesa_collection_mode IN ('managed', 'bank_instructions', 'custom_daraja'));
