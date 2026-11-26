BEGIN;

CREATE SCHEMA web_search;

CREATE TYPE web_search.request_status AS ENUM (
    'QUEUED', 'PREPARING', 'RESEARCHING', 'FINALIZING', 'COMPLETED', 'FAILED'
);
CREATE TYPE web_search.question_status AS ENUM (
    'PENDING', 'RUNNING', 'COMPLETED', 'FAILED'
);

CREATE TABLE web_search.requests (
    id uuid PRIMARY KEY,
    tenant_id text NOT NULL,
    user_id text NOT NULL,
    idempotency_key text NOT NULL,
    status web_search.request_status NOT NULL DEFAULT 'QUEUED',
    input json NOT NULL,
    stage2 jsonb,
    questions_total integer,
    questions_done integer NOT NULL DEFAULT 0,
    execution_arn text,
    result jsonb,
    error jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz,
    CHECK (questions_total IS NULL OR questions_total > 0),
    CHECK (questions_done >= 0 AND
           (questions_total IS NULL OR questions_done <= questions_total))
);

CREATE UNIQUE INDEX requests_active_idempotency
    ON web_search.requests (tenant_id, idempotency_key)
    WHERE status <> 'FAILED';

CREATE TABLE web_search.question_runs (
    request_id uuid NOT NULL REFERENCES web_search.requests (id),
    question_id text NOT NULL,
    position integer NOT NULL CHECK (position > 0),
    status web_search.question_status NOT NULL DEFAULT 'PENDING',
    research_run jsonb,
    evidence jsonb,
    lease_owner text,
    lease_expires_at timestamptz,
    attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
    duration_ms double precision CHECK (duration_ms >= 0),
    error jsonb,
    PRIMARY KEY (request_id, question_id),
    UNIQUE (request_id, position)
);

DO $roles$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'web_search_lambda') THEN
        CREATE ROLE web_search_lambda NOLOGIN;
    END IF;
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'web_search_squad') THEN
        CREATE ROLE web_search_squad NOLOGIN;
    END IF;
END
$roles$;

CREATE FUNCTION web_search.mark_dispatch_failed(p_tenant_id text, p_request_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
    WITH changed AS (
        UPDATE web_search.requests
        SET status = 'FAILED',
            error = jsonb_build_object(
                'code', 'DispatchFailed',
                'message', 'Falha no despacho do pedido',
                'stage', 'dispatch',
                'question_id', NULL,
                'source_queue', NULL,
                'message_id', NULL
            ),
            updated_at = now(),
            finished_at = now()
        WHERE id = p_request_id AND tenant_id = p_tenant_id AND status = 'QUEUED'
        RETURNING id
    )
    SELECT EXISTS (SELECT FROM changed);
$function$;

REVOKE ALL ON SCHEMA web_search FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA web_search FROM PUBLIC;
REVOKE ALL ON FUNCTION web_search.mark_dispatch_failed(text, uuid) FROM PUBLIC;
GRANT USAGE ON SCHEMA web_search TO web_search_lambda, web_search_squad;
GRANT SELECT, INSERT, UPDATE ON web_search.requests, web_search.question_runs
    TO web_search_lambda;
GRANT SELECT, INSERT ON web_search.requests TO web_search_squad;
GRANT EXECUTE ON FUNCTION web_search.mark_dispatch_failed(text, uuid)
    TO web_search_squad;

COMMIT;
