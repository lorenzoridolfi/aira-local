-- AlterTable
ALTER TABLE "users" ADD COLUMN "feature_flags" JSONB;

-- AlterTable
ALTER TABLE "mjv_customer_assignments" ADD COLUMN "feature_flags" JSONB;
