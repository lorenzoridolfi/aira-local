-- CreateTable
CREATE TABLE "documents" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "upload_id" UUID,
    "title" VARCHAR NOT NULL,
    "file_name" VARCHAR NOT NULL,
    "mime_type" VARCHAR NOT NULL,
    "file_size" BIGINT NOT NULL,
    "s3_bucket" VARCHAR NOT NULL,
    "s3_key" VARCHAR NOT NULL,
    "s3_etag" VARCHAR,
    "indexing_status" VARCHAR NOT NULL DEFAULT 'PENDING',
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
    "deleted_at" TIMESTAMPTZ,

    CONSTRAINT "documents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "documents_upload_id_key" ON "documents"("upload_id");
CREATE INDEX "idx_documents_tenant_workspace" ON "documents"("tenant_id", "workspace_id");
CREATE INDEX "idx_documents_tenant_indexing" ON "documents"("tenant_id", "indexing_status");

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_workspace_id_fkey"
    FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS
ALTER TABLE "documents" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "documents_tenant_isolation" ON "documents"
    USING ("tenant_id" = current_setting('app.current_tenant_id')::uuid);
