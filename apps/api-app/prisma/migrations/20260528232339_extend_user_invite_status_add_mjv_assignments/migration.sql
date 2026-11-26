-- AlterTable
ALTER TABLE "users" ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'active',
ALTER COLUMN "keycloak_id" DROP NOT NULL;

-- CreateTable
CREATE TABLE "mjv_customer_assignments" (
    "id" UUID NOT NULL,
    "mjv_user_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "assigned_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mjv_customer_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "mjv_customer_assignments_mjv_user_id_customer_id_key" ON "mjv_customer_assignments"("mjv_user_id", "customer_id");

-- AddForeignKey
ALTER TABLE "mjv_customer_assignments" ADD CONSTRAINT "mjv_customer_assignments_mjv_user_id_fkey" FOREIGN KEY ("mjv_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mjv_customer_assignments" ADD CONSTRAINT "mjv_customer_assignments_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
