CREATE UNIQUE INDEX IF NOT EXISTS learners_student_user_id_uidx
    ON learners (student_user_id)
    WHERE student_user_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS fee_invoices_school_learner_id_uidx
    ON fee_invoices (school_id, learner_id, id);

CREATE TABLE fee_credit_rollovers (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    learner_id UUID NOT NULL,
    source_invoice_id UUID NOT NULL,
    target_invoice_id UUID NOT NULL,
    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT fee_credit_rollovers_distinct_invoices CHECK (source_invoice_id <> target_invoice_id),
    CONSTRAINT fee_credit_rollovers_source_target_uidx
        UNIQUE (school_id, source_invoice_id, target_invoice_id),
    CONSTRAINT fee_credit_rollovers_source_invoice_fk
        FOREIGN KEY (school_id, learner_id, source_invoice_id)
        REFERENCES fee_invoices (school_id, learner_id, id) ON DELETE CASCADE,
    CONSTRAINT fee_credit_rollovers_target_invoice_fk
        FOREIGN KEY (school_id, learner_id, target_invoice_id)
        REFERENCES fee_invoices (school_id, learner_id, id) ON DELETE CASCADE
);

CREATE INDEX fee_credit_rollovers_target_idx
    ON fee_credit_rollovers (school_id, target_invoice_id);
CREATE INDEX fee_credit_rollovers_source_idx
    ON fee_credit_rollovers (school_id, source_invoice_id);

ALTER TABLE fee_credit_rollovers ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON fee_credit_rollovers TO authenticated;
CREATE POLICY "Bursars read school credit rollovers"
    ON fee_credit_rollovers FOR SELECT TO authenticated
    USING (is_active_school_staff(school_id, ARRAY['admin', 'principal', 'bursar']));

CREATE OR REPLACE FUNCTION generate_fee_invoices_with_rollover(
    p_school_id UUID,
    p_term_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    created_count INTEGER;
    credit_applied NUMERIC(12, 2) := 0;
    target_invoice RECORD;
    source_invoice RECORD;
    available_credit NUMERIC(12, 2);
    amount_to_apply NUMERIC(12, 2);
    remaining_due NUMERIC(12, 2);
    updated_paid_amount NUMERIC(12, 2);
BEGIN
    created_count := generate_fee_invoices_for_term(p_school_id, p_term_id);

    FOR target_invoice IN
        SELECT invoice.id, invoice.learner_id, invoice.billed_amount, invoice.paid_amount
        FROM fee_invoices invoice
        WHERE invoice.school_id = p_school_id
          AND invoice.term_id = p_term_id
        ORDER BY invoice.learner_id, invoice.id
        FOR UPDATE
    LOOP
        remaining_due := GREATEST(target_invoice.billed_amount - target_invoice.paid_amount, 0);
        IF remaining_due <= 0 THEN
            CONTINUE;
        END IF;

        FOR source_invoice IN
            SELECT invoice.id, invoice.learner_id, invoice.billed_amount, invoice.paid_amount
            FROM fee_invoices invoice
            JOIN academic_terms source_term
              ON source_term.id = invoice.term_id
             AND source_term.school_id = invoice.school_id
            JOIN academic_terms target_term
              ON target_term.id = p_term_id
             AND target_term.school_id = p_school_id
            WHERE invoice.school_id = p_school_id
              AND invoice.learner_id = target_invoice.learner_id
              AND invoice.id <> target_invoice.id
              AND (source_term.academic_year, source_term.term_number)
                    < (target_term.academic_year, target_term.term_number)
              AND invoice.paid_amount > invoice.billed_amount
            ORDER BY source_term.academic_year, source_term.term_number, invoice.id
            FOR UPDATE OF invoice
        LOOP
            SELECT COALESCE(SUM(rollover.amount), 0)
            INTO available_credit
            FROM fee_credit_rollovers rollover
            WHERE rollover.school_id = p_school_id
              AND rollover.source_invoice_id = source_invoice.id;

            available_credit := GREATEST(
                source_invoice.paid_amount - source_invoice.billed_amount - available_credit,
                0
            );
            amount_to_apply := LEAST(available_credit, remaining_due);
            IF amount_to_apply <= 0 THEN
                CONTINUE;
            END IF;

            INSERT INTO fee_credit_rollovers (
                school_id, learner_id, source_invoice_id, target_invoice_id, amount
            ) VALUES (
                p_school_id,
                target_invoice.learner_id,
                source_invoice.id,
                target_invoice.id,
                amount_to_apply
            )
            ON CONFLICT (school_id, source_invoice_id, target_invoice_id)
            DO UPDATE SET amount = fee_credit_rollovers.amount + EXCLUDED.amount;

            UPDATE fee_invoices invoice
            SET paid_amount = invoice.paid_amount + amount_to_apply,
                status = CASE
                    WHEN invoice.paid_amount + amount_to_apply > invoice.billed_amount THEN 'overpaid'
                    WHEN invoice.paid_amount + amount_to_apply = invoice.billed_amount THEN 'paid'
                    WHEN invoice.paid_amount + amount_to_apply > 0 THEN 'partial'
                    ELSE 'unpaid'
                END
            WHERE invoice.school_id = p_school_id
              AND invoice.id = target_invoice.id
            RETURNING invoice.paid_amount INTO updated_paid_amount;

            remaining_due := GREATEST(target_invoice.billed_amount - updated_paid_amount, 0);
            credit_applied := credit_applied + amount_to_apply;
            EXIT WHEN remaining_due <= 0;
        END LOOP;
    END LOOP;

    RETURN jsonb_build_object(
        'created', created_count,
        'credit_applied', credit_applied
    );
END;
$$;

REVOKE ALL ON FUNCTION generate_fee_invoices_with_rollover(UUID, UUID)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION generate_fee_invoices_with_rollover(UUID, UUID)
    TO service_role;
