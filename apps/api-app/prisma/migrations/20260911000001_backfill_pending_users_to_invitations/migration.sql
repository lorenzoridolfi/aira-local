-- Backfill dos `User pending` legados (D6 de .specs/features/convite-por-link-de-aceite).
--
-- Essas linhas nasceram do fluxo antigo de convite: não têm senha nem token,
-- ocupam assento e nunca conseguiriam entrar. Cada uma vira uma Invitation JÁ
-- EXPIRADA — o rastro de quem foi convidado se preserva, o assento é liberado no
-- deploy, e o e-mail pode ser reconvidado.
--
-- Este arquivo contém SOMENTE o backfill, e é executado na íntegra pelo teste
-- de integração `test/integration/invitations/backfill-pending-users.spec.ts`.
-- Se for dividido ou receber DDL, aquele teste precisa acompanhar.

-- ⚠️ ORDEM: o INSERT lê "users" ANTES do DELETE. Invertido, perde os dados.
INSERT INTO "invitations" ("id","tenant_id","email","role","token_hash","status","expires_at","created_at","updated_at")
SELECT gen_random_uuid(), u."tenant_id", u."email", u."app_role",
       -- token_hash é NOT NULL e UNIQUE. Valor sintético: 'legacy:' + uuid tem
       -- 43 chars e nunca colide com um SHA-256 hex (64 chars), então nenhum
       -- token real pode casar com uma destas linhas.
       'legacy:' || u."id",
       -- Nasce JÁ EXPIRADO: não conta assento (RN-CLA-005), não aparece na
       -- listagem (RN-CLA-006), e o e-mail pode ser reconvidado pelo caminho de
       -- reuso da linha (índice único parcial da migration anterior).
       'pending', now() - interval '1 second', u."created_at", now()
FROM "users" u
WHERE u."status" = 'pending';

-- Seguro contra active/disabled/removed: filtra por status='pending', cujo único
-- produtor era CustomerMember.create() (customer-member.entity.ts:40).
DELETE FROM "users" WHERE "status" = 'pending';
