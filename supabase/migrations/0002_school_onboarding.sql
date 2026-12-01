-- Keep public school slugs safe for host-based tenant routing.
ALTER TABLE schools
    ADD CONSTRAINT schools_slug_format_check
    CHECK (
        slug ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$'
        AND slug NOT IN ('admin', 'api', 'app', 'dashboard', 'login', 'onboarding', 'www')
    );
