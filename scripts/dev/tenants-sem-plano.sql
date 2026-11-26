-- Tenants sem plano: quem fica SEM tool nenhuma
-- =============================================
--
-- SOMENTE LEITURA. Rode ANTES de subir a spec `sidebar-menus-pelo-plano`
-- (24/09/2026). A partir dela o `resolveUserFeatureFlags` trata tenant sem
-- plano como teto ZERO: as três tools (Personas/Quali, Espaços, AI Squads)
-- saem `false` e somem da sidebar, e as rotas fecham junto (`RequireFeature`)
-- no PRÓXIMO refresh de token. Não há aviso.
--
-- Uso (ver reference_acesso_rds_dev_airadb para a credencial do dev):
--   psql "$DATABASE_URL" -f scripts/dev/tenants-sem-plano.sql
--
-- "Sem plano" é o mesmo que o `GetPlanToolsUseCase.caps` devolve como
-- `plan: null`, e cobre dois casos:
--   1. `plan_id IS NULL`;
--   2. `plan_id` apontando para um plano que não existe mais (órfão).
--
-- Quem é afetado, por tenant:
--   - `customer-*` e `admin` do próprio tenant (teto do tenant deles);
--   - `mjv-*` quando ESCOLHEM esse tenant como cliente. Pelo tenant de origem
--     o mjv-* não é afetado: sem cliente escolhido ele segue sem teto (D-5).
--     A coluna `mjv_atribuidos` conta só os consultores atribuídos; o
--     mjv-admin alcança todo cliente, com ou sem atribuição.
--
-- O conserto é operacional: atribuir um plano a quem deve manter acesso.

SELECT
  t.id                                               AS tenant_id,
  t.name                                             AS tenant_nome,
  t.status                                           AS tenant_status,
  CASE WHEN t.plan_id IS NULL THEN 'sem plan_id'
       ELSE 'plano órfão (' || t.plan_id || ')' END  AS motivo,
  (SELECT count(*)
     FROM users u
    WHERE u.tenant_id = t.id
      AND u.status = 'active'
      AND u.app_role NOT LIKE 'mjv-%')               AS usuarios_ativos_afetados,
  (SELECT count(*)
     FROM mjv_customer_assignments a
    WHERE a.customer_id = t.id)                      AS mjv_atribuidos
FROM tenants t
LEFT JOIN plans p ON p.id = t.plan_id
WHERE p.id IS NULL
ORDER BY usuarios_ativos_afetados DESC, t.name;
