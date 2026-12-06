ALTER TABLE fee_payments
    ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS voided_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS void_reason TEXT;

CREATE INDEX IF NOT EXISTS fee_payments_invoice_active_idx
    ON fee_payments (school_id, invoice_id, paid_at DESC)
    WHERE voided_at IS NULL;

CREATE OR REPLACE FUNCTION void_fee_payment(
    p_school_id UUID,
    p_payment_id UUID,
    p_voided_by UUID,
    p_reason TEXT
)
RETURNS TABLE (
    payment_id UUID,
    invoice_id UUID,
    updated_paid_amount NUMERIC(12, 2),
    updated_balance NUMERIC(12, 2),
    updated_status TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    target_payment fee_payments%ROWTYPE;
    target_invoice fee_invoices%ROWTYPE;
    next_paid_amount NUMERIC(12, 2);
    next_status TEXT;
BEGIN
    IF NULLIF(BTRIM(p_reason), '') IS NULL THEN
        RAISE EXCEPTION 'A void reason is required';
    END IF;

    SELECT * INTO target_payment
    FROM fee_payments
    WHERE id = p_payment_id AND school_id = p_school_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Payment receipt not found for this school';
    END IF;

    IF target_payment.voided_at IS NOT NULL THEN
        RAISE EXCEPTION 'This payment receipt has already been voided';
    END IF;

    UPDATE fee_payments
    SET voided_at = now(),
        voided_by = p_voided_by,
        void_reason = BTRIM(p_reason)
    WHERE id = target_payment.id AND school_id = p_school_id;

    IF target_payment.invoice_id IS NOT NULL THEN
        SELECT * INTO target_invoice
        FROM fee_invoices
        WHERE id = target_payment.invoice_id AND school_id = p_school_id
        FOR UPDATE;

        IF FOUND THEN
            next_paid_amount := GREATEST(0, target_invoice.paid_amount - target_payment.amount);
            next_status := CASE
                WHEN next_paid_amount > target_invoice.billed_amount THEN 'overpaid'
                WHEN next_paid_amount = target_invoice.billed_amount AND target_invoice.billed_amount > 0 THEN 'paid'
                WHEN next_paid_amount > 0 THEN 'partial'
                ELSE 'unpaid'
            END;

            UPDATE fee_invoices
            SET paid_amount = next_paid_amount,
                status = next_status
            WHERE id = target_invoice.id AND school_id = p_school_id;

            RETURN QUERY
            SELECT
                target_payment.id,
                target_invoice.id,
                next_paid_amount,
                target_invoice.billed_amount - next_paid_amount,
                next_status;
            RETURN;
        END IF;
    END IF;

    RETURN QUERY
    SELECT
        target_payment.id,
        target_payment.invoice_id,
        NULL::NUMERIC(12, 2),
        NULL::NUMERIC(12, 2),
        NULL::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION void_fee_payment(UUID, UUID, UUID, TEXT)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION void_fee_payment(UUID, UUID, UUID, TEXT)
    TO service_role;
