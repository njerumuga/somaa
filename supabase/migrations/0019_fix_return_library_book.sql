CREATE OR REPLACE FUNCTION return_library_book(
    p_school_id UUID,
    p_loan_id UUID
)
RETURNS TABLE (
    loan_id UUID,
    book_id UUID,
    available_copies INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_book_id UUID;
    v_available INTEGER;
BEGIN
    UPDATE library_loans
    SET returned_at = now()
    WHERE id = p_loan_id
      AND school_id = p_school_id
      AND returned_at IS NULL
    RETURNING library_loans.book_id INTO v_book_id;

    IF v_book_id IS NULL THEN
        RAISE EXCEPTION 'Active loan was not found or has already been returned';
    END IF;

    UPDATE library_books
    SET available_copies = LEAST(library_books.total_copies, library_books.available_copies + 1)
    WHERE library_books.id = v_book_id
      AND library_books.school_id = p_school_id
    RETURNING library_books.available_copies INTO v_available;

    RETURN QUERY SELECT p_loan_id, v_book_id, v_available;
END;
$$;
