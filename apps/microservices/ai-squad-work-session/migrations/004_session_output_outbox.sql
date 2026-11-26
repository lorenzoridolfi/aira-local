CREATE TABLE session_output_outbox (
    event_id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL UNIQUE REFERENCES sessions(id),
    event_type TEXT NOT NULL CHECK (event_type = 'session.completed'),
    payload JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    published_at TIMESTAMPTZ
);

CREATE INDEX session_output_outbox_pending_idx
    ON session_output_outbox (created_at, event_id)
    WHERE published_at IS NULL;
