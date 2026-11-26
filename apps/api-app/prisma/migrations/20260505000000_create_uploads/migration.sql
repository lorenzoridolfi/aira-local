-- CreateTable
CREATE TABLE "uploads" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'INITIATED',
    "file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "file_size" BIGINT NOT NULL,
    "s3_upload_id" TEXT NOT NULL,
    "s3_bucket" TEXT NOT NULL,
    "s3_key" TEXT NOT NULL,
    "total_parts" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
    "completed_at" TIMESTAMPTZ,

    CONSTRAINT "uploads_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "chk_upload_status" CHECK ("status" IN ('INITIATED','IN_PROGRESS','COMPLETED','ABORTED','EXPIRED'))
);

-- CreateTable
CREATE TABLE "upload_parts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "upload_id" UUID NOT NULL,
    "part_number" INTEGER NOT NULL,
    "etag" TEXT NOT NULL,
    "size" BIGINT NOT NULL,
    "uploaded_at" TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT "upload_parts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_uploads_tenant_status" ON "uploads"("tenant_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "upload_parts_upload_id_part_number_key" ON "upload_parts"("upload_id", "part_number");

-- CreateIndex
CREATE INDEX "idx_upload_parts_upload_id" ON "upload_parts"("upload_id");

-- AddForeignKey
ALTER TABLE "upload_parts" ADD CONSTRAINT "upload_parts_upload_id_fkey"
    FOREIGN KEY ("upload_id") REFERENCES "uploads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS
ALTER TABLE "uploads" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_uploads" ON "uploads"
    USING ("tenant_id" = current_setting('app.current_tenant_id')::UUID);
