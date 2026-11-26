-- Tetos de uso por tenant (accordion "Capacidade" do drill-in do mjv-admin).
-- Nula para todo cliente existente: NULL vale ilimitado, sem backfill.

-- AlterTable
ALTER TABLE "tenants" ADD COLUMN "capacity_limits" JSONB;
