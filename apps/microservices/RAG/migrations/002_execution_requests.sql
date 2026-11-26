CREATE TABLE IF NOT EXISTS execution_requests (
    request_id TEXT PRIMARY KEY CHECK (btrim(request_id) <> ''),
    session_id TEXT NOT NULL CHECK (btrim(session_id) <> ''),
    payload_hash TEXT NOT NULL CHECK (payload_hash ~ '^[0-9a-f]{64}$'),
    status TEXT NOT NULL CHECK (status IN ('processing', 'completed', 'failed')),
    owner_id TEXT CHECK (owner_id IS NULL OR btrim(owner_id) <> ''),
    lease_expires_at TIMESTAMPTZ,
    attempt_count INTEGER NOT NULL DEFAULT 1 CHECK (attempt_count > 0),
    started_at TIMESTAMPTZ NOT NULL,
    completed_at TIMESTAMPTZ,
    error TEXT,
    CHECK (
        (
            status = 'processing'
            AND completed_at IS NULL
            AND owner_id IS NOT NULL
            AND lease_expires_at IS NOT NULL
        )
        OR (
            status = 'completed'
            AND completed_at IS NOT NULL
            AND owner_id IS NULL
            AND lease_expires_at IS NULL
            AND error IS NULL
        )
        OR (
            status = 'failed'
            AND completed_at IS NOT NULL
            AND owner_id IS NULL
            AND lease_expires_at IS NULL
            AND error IS NOT NULL
        )
    ),
    CHECK (completed_at IS NULL OR completed_at >= started_at)
);

CREATE INDEX IF NOT EXISTS execution_requests_session_started_at_idx
    ON execution_requests (session_id, started_at, request_id);

CREATE INDEX IF NOT EXISTS execution_requests_status_started_at_idx
    ON execution_requests (status, started_at, request_id);
