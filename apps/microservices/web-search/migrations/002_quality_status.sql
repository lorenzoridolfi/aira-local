BEGIN;

ALTER TABLE web_search.requests
    ADD COLUMN quality_status text
        CHECK (quality_status IN ('partial', 'completed'));

COMMIT;
