# Spec: Secret Manager Unificado para todas as APIs

## Contexto

O projeto possui um único secret `local/aira/app` (ministack) e `dev/aira/app` (AWS) que contém
todas as variáveis de configuração de todas as APIs. Atualmente apenas `api-personas-sinteticas-quali`
lê configuração do AWS Secrets Manager (via `AWS_SECRET_NAME`). As três APIs TypeScript
(`api-app`, `api-auth`, `api-gateway`) ignoram o Secrets Manager e leem apenas dos seus arquivos `.env`.

## Objetivo

Tornar o comportamento uniforme: quando `AWS_SECRET_NAME` estiver definido, **todas** as APIs leem
configuração do Secrets Manager antes de validar o schema de env. Quando não estiver definido,
o comportamento atual (`.env` + `process.env`) é preservado.

Os arquivos `.env` de todas as APIs devem conter apenas as variáveis de bootstrap AWS necessárias
para localizar e autenticar no secret manager — toda a config de aplicação vem do secret.

## Requisitos

### SMA-01 — Secret loader reutilizável por API ✓
DADO que `AWS_SECRET_NAME` está definido no ambiente  
QUANDO a API inicia  
ENTAO ela DEVE buscar o secret no AWS Secrets Manager e injetar as chaves em `process.env`  
antes que `loadEnv()` (validação zod) seja executado.

### SMA-02 — Fallback para .env quando `AWS_SECRET_NAME` não estiver definido ✓
DADO que `AWS_SECRET_NAME` não está definido  
QUANDO a API inicia  
ENTAO o comportamento existente (leitura de `.env` / `process.env`) DEVE ser preservado sem alteração.

### SMA-03 — Sem override de variáveis já definidas no ambiente ✓
DADO que uma variável já existe em `process.env` (e.g. injetada pelo ECS/K8s task definition)  
QUANDO o secret loader injetar as chaves do secret  
ENTAO as variáveis já definidas NÃO DEVEM ser sobrescritas (secret é fallback, não override).

### SMA-04 — Suporte ao endpoint local do ministack ✓
DADO que `AWS_ENDPOINT_URL` está definido (dev local com ministack)  
QUANDO o secret loader buscar o secret  
ENTAO ele DEVE usar o endpoint configurado em vez do endpoint real da AWS.

### SMA-05 — Cobertura: api-app, api-auth, api-gateway ✓
As três APIs TypeScript DEVEM implementar o padrão `loadSecretIntoEnv()`.

### SMA-06 — Provisioning: secret único `local/aira/app` ✓
O `provision-aws.mjs` provisiona apenas `local/aira/app` com todos os campos de todas as APIs,
incluindo os valores SES com fallbacks hardcoded:
- `SES_SMTP_HOST=email-smtp.us-east-1.amazonaws.com`
- `SES_SMTP_USER=<credencial IAM>`
- `SES_SMTP_PASS=<valor configurado>`
- `SES_FROM_EMAIL=aira@mjv.com.br`

### SMA-07 — `.env` minimalista — apenas variáveis de bootstrap AWS ✓
Cada `.env` de cada API DEVE conter somente:
```
AWS_REGION=us-east-1
AWS_DEFAULT_REGION=us-east-1
AWS_ENDPOINT_URL=http://localhost:4566
AWS_ACCESS_KEY_ID=test
AWS_SECRET_ACCESS_KEY=test
AWS_SECRET_NAME=local/aira/app
```
Toda variável de aplicação (DATABASE_URL, KEYCLOAK_*, SES_*, SQS_*, etc.) vem exclusivamente
do secret manager. Os schemas zod das APIs TypeScript têm defaults para PORT, HOST, LOG_LEVEL
e NODE_ENV, garantindo boot sem essas vars no `.env`.

### SMA-08 — api-personas: API privada sem CORS ✓
A `api-personas-sinteticas-quali` é uma API interna acessada exclusivamente pela `api-gateway`
(server-to-server). CORS é desnecessário e foi removido.

Autenticação via **gateway trust headers** (`x-user-sub`, `x-user-email`, `x-user-name`)
injetados pela `api-gateway` — nenhum token JWT de browser é processado diretamente.

Código legado de autenticação Google OAuth + JWT que existia na api-personas (mas não estava
montado no app) foi removido junto com as variáveis de config associadas
(`GOOGLE_CLIENT_ID`, `JWT_SECRET_PERSONAS`, `JWT_EXPIRE_MINUTES`, `ALLOWED_DOMAIN`, `CORS_ORIGINS`).

## Fora de escopo

- Rotação automática de secrets
- Cache do secret em memória (busca a cada boot é suficiente)
- Suporte a múltiplos secrets por API
- Mudanças no schema de env (zod) de cada API

## Arquivos afetados

| Arquivo | Tipo de mudança | Status |
|---|---|---|
| `apps/api-app/src/config/secret-loader.ts` | Novo | ✓ |
| `apps/api-app/src/main.ts` | Chamar loader antes de NestFactory | ✓ |
| `apps/api-app/src/config/env.ts` | Lazy Proxy para inicialização diferida | ✓ |
| `apps/api-app/.env` | Apenas 6 vars AWS | ✓ |
| `apps/api-app/.nvmrc` | Pin Node 24.15.0 | ✓ |
| `apps/api-app/.npmrc` | Configuração pnpm (auto-install-peers) | ✓ |
| `apps/api-auth/src/config/secret-loader.ts` | Novo | ✓ |
| `apps/api-auth/src/main.ts` | Chamar loader antes de NestFactory; dynamic import de AppModule para garantir que `@Module` decorators não ativem `loadEnv()` antes do secret loader | ✓ |
| `apps/api-auth/src/config/env.ts` | Lazy Proxy + rename KEYCLOAK_AUTH_CLIENT → KEYCLOAK_CLIENT; removida duplicata `KEYCLOAK_CLIENT_ID: 'nest-app'` deixada pelo commit de rename | ✓ |
| `apps/api-auth/src/infrastructure/keycloak/keycloak-admin.client.spec.ts` | Removida duplicata `KEYCLOAK_CLIENT_ID: 'nest-app'` no mock (mesmo bug do env.ts) | ✓ |
| `apps/api-auth/.env` | Apenas 6 vars AWS | ✓ |
| `apps/api-auth/.nvmrc` | Pin Node 24.15.0 | ✓ |
| `apps/api-auth/.npmrc` | Configuração pnpm (auto-install-peers) | ✓ |
| `apps/api-auth/src/infrastructure/keycloak/keycloak-admin.client.ts` | Rename KEYCLOAK_AUTH_CLIENT_ID/SECRET → KEYCLOAK_CLIENT_ID/SECRET | ✓ |
| `apps/api-auth/src/infrastructure/keycloak/keycloak-auth.client.ts` | Rename KEYCLOAK_AUTH_CLIENT_ID/SECRET → KEYCLOAK_CLIENT_ID/SECRET | ✓ |
| `apps/api-gateway/src/config/secret-loader.ts` | Novo | ✓ |
| `apps/api-gateway/src/server.ts` | Chamar loader antes de buildApp | ✓ |
| `apps/api-gateway/src/config/env.ts` | Lazy Proxy para inicialização diferida | ✓ |
| `apps/api-gateway/.env` | Apenas 6 vars AWS | ✓ |
| `apps/api-gateway/.nvmrc` | Pin Node 24.15.0 | ✓ |
| `apps/api-gateway/.npmrc` | Configuração pnpm (auto-install-peers) | ✓ |
| `apps/api-personas-sinteticas-quali/.env` | Apenas 6 vars AWS | ✓ |
| `apps/api-personas-sinteticas-quali/main.py` | Remover CORSMiddleware | ✓ |
| `apps/api-personas-sinteticas-quali/config.py` | Remover CORS_ORIGINS, GOOGLE_CLIENT_ID, JWT_SECRET_PERSONAS, JWT_EXPIRE_MINUTES, ALLOWED_DOMAIN | ✓ |
| `apps/api-personas-sinteticas-quali/routes/auth.py` | Deletado (código morto) | ✓ |
| `apps/api-personas-sinteticas-quali/services/auth.py` | Deletado (código morto) | ✓ |
| `apps/api-personas-sinteticas-quali/tests/test_cors.py` | Deletado | ✓ |
| `apps/api-personas-sinteticas-quali/tests/test_config.py` | Remover classes TestAuthVarsFromSecret e TestCorsOriginsConfig | ✓ |
| `apps/api-app/package.json` | Adicionar `@aws-sdk/client-secrets-manager` | ✓ |
| `apps/api-auth/package.json` | Adicionar `@aws-sdk/client-secrets-manager` | ✓ |
| `apps/api-gateway/package.json` | Adicionar `@aws-sdk/client-secrets-manager` | ✓ |
| `scripts/dev/provision-aws.mjs` | Secret único, valores SES hardcoded + defaults Keycloak + rename AUTH_CLIENT vars | ✓ |
| `scripts/dev/bootstrap-local.mjs` | Rename KEYCLOAK_AUTH_CLIENT_ID/SECRET → KEYCLOAK_CLIENT_ID/SECRET | ✓ |
| `scripts/dev/configure-keycloak.mjs` | Rename KEYCLOAK_AUTH_CLIENT_SECRET → KEYCLOAK_CLIENT_SECRET | ✓ |
| `docker-compose.yml` | Rename KEYCLOAK_AUTH_CLIENT_SECRET → KEYCLOAK_CLIENT_SECRET | ✓ |
| `docker/keycloak/realm-aira.json` | Rename KEYCLOAK_AUTH_CLIENT_SECRET → KEYCLOAK_CLIENT_SECRET no import do realm | ✓ |
| `infra/k8s/api-auth.yaml` | Rename KEYCLOAK_AUTH_CLIENT_ID/SECRET → KEYCLOAK_CLIENT_ID/SECRET | ✓ |
| `infra/k8s/keycloak.yaml` | Rename KEYCLOAK_AUTH_CLIENT_SECRET → KEYCLOAK_CLIENT_SECRET | ✓ |
| `infra/k8s/local/local-config.yaml` | Rename KEYCLOAK_AUTH_CLIENT_SECRET → KEYCLOAK_CLIENT_SECRET no aira-kc Secret | ✓ |
| `.env.example` | Rename KEYCLOAK_AUTH_CLIENT_ID/SECRET → KEYCLOAK_CLIENT_ID/SECRET | ✓ |

## Padrão de implementação (secret-loader.ts)

```typescript
import { SecretsManagerClient, GetSecretValueCommand } from '@aws-sdk/client-secrets-manager';

export async function loadSecretIntoEnv(): Promise<void> {
  const secretName = process.env.AWS_SECRET_NAME;
  if (!secretName) return;

  const client = new SecretsManagerClient({
    region: process.env.AWS_DEFAULT_REGION ?? process.env.AWS_REGION ?? 'us-east-1',
    ...(process.env.AWS_ENDPOINT_URL ? { endpoint: process.env.AWS_ENDPOINT_URL } : {}),
  });

  const response = await client.send(new GetSecretValueCommand({ SecretId: secretName }));
  const secret: Record<string, unknown> = JSON.parse(response.SecretString ?? '{}');

  for (const [key, value] of Object.entries(secret)) {
    if (process.env[key] === undefined) {
      process.env[key] = String(value);
    }
  }
}
```

## Padrão de Lazy Proxy (env.ts TypeScript)

Necessário porque `loadEnv()` (zod) rodaria no import do módulo, antes do secret loader.
O Proxy adia a execução de `loadEnv()` para o primeiro acesso à propriedade.

```typescript
let _env: Env | undefined;
export const env: Env = new Proxy({} as Env, {
  get(_, prop: string | symbol) {
    if (!_env) _env = loadEnv();
    return _env[prop as keyof Env];
  },
});
```

## Bugs corrigidos pós-implementação

### BUG-01 — `KEYCLOAK_CLIENT_ID` duplicado no `env.ts` e no mock do teste

**Causa:** O commit `a9d9dc2` (rename `KEYCLOAK_AUTH_CLIENT_ID` → `KEYCLOAK_CLIENT_ID`) adicionou a
linha renomeada mas não removeu a linha original `KEYCLOAK_CLIENT_ID: z.string().default('nest-app')`
que já existia. Resultado: dois campos com o mesmo nome no objeto literal Zod → `TS1117`.

**Arquivos corrigidos:**
- `apps/api-auth/src/config/env.ts` — removida linha 14 (`nest-app`)
- `apps/api-auth/src/infrastructure/keycloak/keycloak-admin.client.spec.ts` — removida linha 11 no mock

**Valor correto do default:** `aira-auth` (client local Docker Keycloak).

---

### BUG-02 — Secret loader não executava antes da validação Zod

**Causa:** `main.ts` importava `AppModule` estaticamente no topo do arquivo. O decorator
`@Module({ imports: [LoggerModule.forRoot({ level: env.LOG_LEVEL })] })` é avaliado no momento
do import, acionando o proxy lazy de `env`, que por sua vez chama `loadEnv()` (validação Zod)
antes de `await loadSecretIntoEnv()`. As vars required (`GOOGLE_CLIENT_ID`, `SES_SMTP_USER`,
`SES_SMTP_PASS`) ainda não estavam no `process.env` → Zod rejeitava e o processo encerrava.

**Fix:** `AppModule` passou a ser importado com dynamic import (`await import('./app.module')`)
dentro de `bootstrap()`, após `await loadSecretIntoEnv()`.

**Nota:** O Lazy Proxy em `env.ts` é condição necessária mas não suficiente — o import estático
do módulo NestJS anula a laziness porque o decorator é código de nível de módulo.

---

## Critérios de aceite

- [x] `pnpm run infra:provision` cria apenas `local/aira/app` (sem `local/aira/personas`)
- [x] Secret contém todas as variáveis de aplicação de todas as APIs, incluindo SES
- [x] `.env` de cada API contém somente as 6 variáveis de bootstrap AWS
- [x] Com `AWS_SECRET_NAME=local/aira/app`, a API inicia corretamente lendo do ministack
- [x] Sem `AWS_SECRET_NAME`, a API inicia normalmente (comportamento atual preservado)
- [x] api-personas não tem CORS (API privada server-to-server)
- [x] Código morto de OAuth/JWT removido da api-personas
- [x] Typecheck passa em api-gateway e api-auth; api-app tem erros pré-existentes (D-ARP-02) não relacionados a esta feature
- [x] Testes unitários: api-gateway 70/70 ✓, api-auth 47/47 ✓, api-app falhas pré-existentes (vectors/SQS, L-02) não introduzidas por esta feature

## Alterações complementares (2026-06-11)

### Rename: KEYCLOAK_AUTH_CLIENT_ID/SECRET → KEYCLOAK_CLIENT_ID/SECRET

As variáveis `KEYCLOAK_AUTH_CLIENT_ID` e `KEYCLOAK_AUTH_CLIENT_SECRET` foram renomeadas para
`KEYCLOAK_CLIENT_ID` e `KEYCLOAK_CLIENT_SECRET` em toda a stack — eliminando o prefixo `AUTH_`
que era redundante no contexto da `api-auth`.

Arquivos impactados: `api-auth/config/env.ts`, `keycloak-admin.client.ts`,
`keycloak-auth.client.ts`, `keycloak-admin.client.spec.ts`, `docker-compose.yml`,
`docker/keycloak/realm-aira.json`, `infra/k8s/api-auth.yaml`, `infra/k8s/keycloak.yaml`,
`infra/k8s/local/local-config.yaml`, `scripts/dev/bootstrap-local.mjs`,
`scripts/dev/configure-keycloak.mjs`, `scripts/dev/provision-aws.mjs`, `.env.example`,
`.specs/HANDOFF.md`, `.specs/features/auth-roles-keycloak-fixes/context.md` e docs.

### Defaults Keycloak em provision-aws.mjs

`provision-aws.mjs` atualizado para usar o Keycloak externo MJV como fallback local,
em vez de `localhost:8080`:
- `KEYCLOAK_BASE_URL` → `https://key-cloak-dev.mjvmobile.com.br`
- `KEYCLOAK_REALM` → `MJV-Aira-dev`
- `KEYCLOAK_ADMIN_PASSWORD` → valor real da conta dev
- `KEYCLOAK_AZP_ALLOWLIST` → `aira-auth,nest-app`
- `KEYCLOAK_PUBLIC_URL` → `https://key-cloak-dev.mjvmobile.com.br`

### Pin de versão Node 24.15.0

Adicionados `.nvmrc` (Node 24.15.0) e `.npmrc` (`auto-install-peers=true`,
`strict-peer-dependencies=false`) em `apps/api-app`, `apps/api-auth` e `apps/api-gateway`.

## Bug fix pós-implementação (2026-06-11)

**Causa raiz:** `provision-aws.mjs` inclui chaves com valor `''` (string vazia) no secret para variáveis opcionais não definidas (ex.: `KEYCLOAK_PUBLIC_URL`, `AZURE_OPENAI_ENDPOINT`). O `secret-loader.ts` injetava `''` em `process.env`, e o Zod falhava com `"Invalid url"` ao validar `z.string().url().optional()` — `.optional()` aceita `undefined` mas não string vazia.

**Fix:** `secret-loader.ts` nas 3 APIs TypeScript agora ignora valores vazios do secret (`strValue !== ''`). String vazia é tratada como "não definido" — o Zod usa o default ou mantém `undefined`.

**Campos protegidos pelo fix:**
- api-gateway + api-auth: `KEYCLOAK_PUBLIC_URL`
- api-app: `AZURE_OPENAI_ENDPOINT`, e qualquer outro campo `z.string().url().optional()` sem default no secret
