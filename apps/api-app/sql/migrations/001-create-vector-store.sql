-- pgvector: tabela de embeddings para busca semantica
-- Dimensao fixa em 1024 = a do dev (secret dev/aira/app: cohere.embed-multilingual-v3 via
-- Bedrock, EMBEDDING_DIMENSIONS=1024). O multilingual-v3 so gera 1024.
-- Trocar de provider com dimensao diferente exige re-criar esta tabela.

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS vector_store (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL,
  workspace_id    UUID NOT NULL,
  asset_id        UUID NOT NULL,
  chunk_ordinal   INT NOT NULL,
  content_hash    TEXT NOT NULL,
  embedding       vector(1024) NOT NULL,
  metadata        JSONB DEFAULT '{}',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),

  UNIQUE (tenant_id, asset_id, chunk_ordinal)
);

CREATE INDEX IF NOT EXISTS idx_vector_store_tenant
  ON vector_store(tenant_id);

CREATE INDEX IF NOT EXISTS idx_vector_store_asset
  ON vector_store(tenant_id, asset_id);

CREATE INDEX IF NOT EXISTS idx_vector_store_embedding
  ON vector_store USING ivfflat (embedding vector_cosine_ops)
  WITH (lists = 100);

ALTER TABLE vector_store ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'vector_store' AND policyname = 'tenant_isolation'
  ) THEN
    CREATE POLICY tenant_isolation ON vector_store
      USING (tenant_id = current_setting('app.current_tenant_id')::UUID);
  END IF;
END
$$;

-- Controle de versao de migrations vetoriais
CREATE TABLE IF NOT EXISTS _vector_migrations (
  id          SERIAL PRIMARY KEY,
  filename    TEXT NOT NULL UNIQUE,
  applied_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO _vector_migrations (filename)
VALUES ('001-create-vector-store.sql')
ON CONFLICT (filename) DO NOTHING;
