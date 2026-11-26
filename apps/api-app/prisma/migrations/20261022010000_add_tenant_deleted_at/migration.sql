-- Exclusão de cliente pelo Settings: lógica, não física. A linha do tenant
-- fica para o slug seguir reservado e o histórico (uso, sessões, auditoria)
-- não perder a referência; a lista de clientes passa a filtrar por esta coluna.

ALTER TABLE "tenants" ADD COLUMN "deleted_at" TIMESTAMP(3);
