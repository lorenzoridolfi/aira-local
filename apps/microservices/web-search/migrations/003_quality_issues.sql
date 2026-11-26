BEGIN;

ALTER TABLE web_search.requests
    ADD COLUMN quality_issues jsonb;

COMMIT;
