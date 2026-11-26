-- AlterTable
ALTER TABLE "internal_audits" ADD COLUMN "tenant_id" UUID;

-- CreateIndex
CREATE INDEX "internal_audits_tenant_id_idx" ON "internal_audits"("tenant_id");
