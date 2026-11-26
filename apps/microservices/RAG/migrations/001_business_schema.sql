CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY CHECK (btrim(id) <> ''),
    thread_id TEXT NOT NULL UNIQUE CHECK (btrim(thread_id) <> ''),
    challenge TEXT NOT NULL CHECK (btrim(challenge) <> ''),
    information JSONB NOT NULL DEFAULT '[]'::jsonb
        CHECK (jsonb_typeof(information) = 'array'),
    constraints JSONB NOT NULL DEFAULT '[]'::jsonb
        CHECK (jsonb_typeof(constraints) = 'array'),
    participants JSONB NOT NULL CHECK (jsonb_typeof(participants) = 'object'),
    composition JSONB NOT NULL CHECK (jsonb_typeof(composition) = 'object'),
    status TEXT NOT NULL CHECK (
        status IN (
            'created',
            'running',
            'completed',
            'completed_with_divergence',
            'inconclusive',
            'interrupted',
            'failed'
        )
    ),
    result TEXT,
    created_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL,
    CHECK (updated_at >= created_at)
);

CREATE TABLE IF NOT EXISTS artifacts (
    id TEXT PRIMARY KEY CHECK (btrim(id) <> ''),
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (btrim(type) <> ''),
    author_id TEXT CHECK (author_id IS NULL OR btrim(author_id) <> ''),
    data JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS sessions_status_created_at_idx
    ON sessions (status, created_at, id);

CREATE INDEX IF NOT EXISTS artifacts_session_created_at_idx
    ON artifacts (session_id, created_at, id);
