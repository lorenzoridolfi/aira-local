-- AlterTable
ALTER TABLE "tenants" DROP COLUMN IF EXISTS "first_admin_name",
                       DROP COLUMN IF EXISTS "first_admin_email";
