-- Convite por link de aceite (D1/D3 de .specs/features/convite-por-link-de-aceite).
-- Tabela + RLS + índice único parcial. O backfill dos legados (D6) vive na
-- migration seguinte, 20260911000001, para poder ser exercitado por teste.

CREATE TABLE "invitations" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    -- 'pending' | 'accepted' | 'revoked'. NÃO existe 'expired': expirado é
    -- derivado de "expires_at" (D3) — não há scheduler que materialize o estado.
    "status" TEXT NOT NULL DEFAULT 'pending',
    "expires_at" TIMESTAMPTZ NOT NULL,
    "invited_by" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "accepted_at" TIMESTAMPTZ,
    "revoked_at" TIMESTAMPTZ,

    CONSTRAINT "invitations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "invitations_status_check" CHECK ("status" IN ('pending', 'accepted', 'revoked'))
);

CREATE UNIQUE INDEX "invitations_token_hash_key" ON "invitations"("token_hash");
CREATE INDEX "invitations_tenant_id_idx" ON "invitations"("tenant_id");

ALTER TABLE "invitations" ADD CONSTRAINT "invitations_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS ------------------------------------------------------------------------
-- ⚠️ A chave é `app.tenant_id`, NÃO `app.current_tenant_id`.
-- `PrismaService.withTenant` executa `SET LOCAL app.tenant_id` (prisma.service.ts:38).
-- As policies de "uploads" e "documents" usam `app.current_tenant_id` e por isso
-- NÃO servem de modelo aqui — o par correto é o de "llm_usage_events"
-- (20260810000000_add_llm_usage_events/migration.sql:34-36).
ALTER TABLE "invitations" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "invitations_tenant_isolation" ON "invitations"
    USING ("tenant_id" = current_setting('app.tenant_id', true)::uuid)
    WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true)::uuid);

-- Índice único PARCIAL --------------------------------------------------------
-- "Um convite pendente por e-mail por organização", garantido no banco.
-- Prisma não expressa `WHERE` em índice, então isto vive só aqui — o comentário
-- no model Invitation do schema.prisma aponta para cá.
--
-- Consequência de desenho: como um convite expirado permanece com
-- status='pending' (D3), este índice impede INSERIR um segundo convite para o
-- mesmo e-mail. Por isso reconvidar um e-mail com convite vencido ATUALIZA a
-- linha existente (rotaciona token e validade) em vez de criar outra.
CREATE UNIQUE INDEX "invitations_pending_unique"
    ON "invitations" ("tenant_id", "email")
    WHERE "status" = 'pending';
