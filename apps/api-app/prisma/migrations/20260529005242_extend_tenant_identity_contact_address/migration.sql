-- AlterTable
ALTER TABLE "tenants" ADD COLUMN     "address" JSONB,
ADD COLUMN     "cnpj" TEXT,
ADD COLUMN     "contact_email" TEXT,
ADD COLUMN     "first_admin_email" TEXT,
ADD COLUMN     "first_admin_name" TEXT,
ADD COLUMN     "legal_name" TEXT,
ADD COLUMN     "phone" TEXT,
ADD COLUMN     "trade_name" TEXT,
ADD COLUMN     "website" TEXT;
