# 001 — bootstrap-local: caminho do vault sem o .env da raiz

**Data:** 2026-07-20 · **Modo:** quick · **Não commitado**

## Sintoma

`pnpm infra:bootstrap` abortava com `credenciais ausentes: AZURE_OPENAI_API_KEY,
DATABASE_URL` mesmo com as duas chaves presentes no `.env` da raiz.

## Causa

`bootstrap-local.mjs:143` chamava `buildApiEnv({}, existingEnv)` — objeto **vazio** como
`rootEnv`. Funcionava enquanto os segredos eram literais dentro do `buildApiEnv`;
regrediu quando a spec `dev-scripts-secrets-from-env` os moveu para o `.env` e tornou a
ausência um erro. O caminho do vault nunca leu o `.env` da raiz — só o
`syncFromTemplates` (o *fallback*) lia.

## Correção

`syncFromVault` passou a ler o `.env` da raiz e repassá-lo ao `buildApiEnv`.

## O que a correção revelou (decidido com o usuário)

Com o bootstrap voltando a rodar até o fim, apareceram dois efeitos que a falha vinha
mascarando:

1. **Dois bancos com o mesmo nome de variável.** O `DATABASE_URL` da raiz é o banco
   LOCAL do docker-compose, mas o `buildApiEnv` o propagava para os `.env` das APIs, que
   devem apontar para o RDS de dev. Resolvido separando as chaves: a raiz agora tem
   `DATABASE_URL` (local, compose) e `DATABASE_URL` (RDS, o que vai para as APIs e
   para o secret). O `provision-aws` também lê a chave dedicada — antes o valor do secret
   dependia de qual `.env` de app fora sincronizado por último.

2. **`apps/api-ai-squad/.env` era sobrescrito** pelo template genérico, perdendo o
   cabeçalho que documenta sua config e ganhando vars que o serviço ignora. Removido de
   `RESTRICTED_API_APPS` — desde `ai-squad-database-url-secret-only` ele lê tudo do
   Secret Manager.

## Estado final verificado

| Destino | Valor |
|---|---|
| `.env` raiz `DATABASE_URL` | `localhost:5432/aira_app` (compose) |
| `.env` raiz `DATABASE_URL` | RDS de dev |
| `.env` das 4 APIs restritas | RDS de dev |
| secret `local/aira/app` | RDS de dev |
| `apps/api-ai-squad/.env` | intacto, 8 linhas |

- Fail-loud confirmado nos dois scripts (`DATABASE_URL` ausente)
- `api-ai-squad`: 273 `not pg` + 93 `pg` verdes

## ⚠ Consequência a saber

O `api-ai-squad` agora resolve para o **RDS de dev**, não mais para o `localhost/aira_app`.
Logo `alembic upgrade head` rodado local passa a mirar o RDS. A suíte `-m pg` continua
protegida (exige `AI_SQUAD_TEST_DB` + ponteiro do secret zerado, e o conftest FALHA
diante de uma URL de RDS).
