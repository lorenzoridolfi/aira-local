-- AlterTable
ALTER TABLE "documents" ALTER COLUMN "id" DROP DEFAULT,
ALTER COLUMN "title" SET DATA TYPE TEXT,
ALTER COLUMN "file_name" SET DATA TYPE TEXT,
ALTER COLUMN "mime_type" SET DATA TYPE TEXT,
ALTER COLUMN "s3_bucket" SET DATA TYPE TEXT,
ALTER COLUMN "s3_key" SET DATA TYPE TEXT,
ALTER COLUMN "s3_etag" SET DATA TYPE TEXT,
ALTER COLUMN "indexing_status" SET DATA TYPE TEXT,
ALTER COLUMN "created_at" SET DATA TYPE TIMESTAMP(3),
ALTER COLUMN "updated_at" DROP DEFAULT,
ALTER COLUMN "updated_at" SET DATA TYPE TIMESTAMP(3),
ALTER COLUMN "deleted_at" SET DATA TYPE TIMESTAMP(3);

-- RenameIndex
ALTER INDEX "idx_documents_tenant_indexing" RENAME TO "documents_tenant_id_indexing_status_idx";

-- RenameIndex
ALTER INDEX "idx_documents_tenant_workspace" RENAME TO "documents_tenant_id_workspace_id_idx";
