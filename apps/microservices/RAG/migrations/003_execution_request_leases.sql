ALTER TABLE execution_requests
    ADD COLUMN IF NOT EXISTS owner_id TEXT,
    ADD COLUMN IF NOT EXISTS lease_expires_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS attempt_count INTEGER NOT NULL DEFAULT 1;

UPDATE execution_requests
SET owner_id = request_id || '-migration',
    lease_expires_at = CURRENT_TIMESTAMP
WHERE status = 'processing'
  AND (owner_id IS NULL OR lease_expires_at IS NULL);

UPDATE execution_requests
SET owner_id = NULL,
    lease_expires_at = NULL,
    completed_at = COALESCE(completed_at, CURRENT_TIMESTAMP)
WHERE status IN ('completed', 'failed');

ALTER TABLE execution_requests
    DROP CONSTRAINT IF EXISTS execution_requests_lease_state_check;

ALTER TABLE execution_requests
    ADD CONSTRAINT execution_requests_lease_state_check CHECK (
        (
            status = 'processing'
            AND completed_at IS NULL
            AND owner_id IS NOT NULL
            AND lease_expires_at IS NOT NULL
        )
        OR (
            status IN ('completed', 'failed')
            AND completed_at IS NOT NULL
            AND owner_id IS NULL
            AND lease_expires_at IS NULL
        )
    );
