# Backlog — Fase 1: MVP

**ManutençãoPRO · Meses 1 a 3 · Beta fechado com 20 empresas**

---

## Contexto e objetivo

O MVP valida a proposta de valor central: **toda OS encerrada automaticamente agenda a próxima manutenção preventiva**. Nenhuma IA nesta fase — o produto precisa provar utilidade com o fluxo operacional antes de adicionar automação. O critério de saída do MVP é NPS ≥ 40, taxa de abertura de OS por usuário ativo ≥ 5/semana e churn < 10% no período de beta.

---

## Pré-requisito: Infraestrutura base (Semanas 1–2)

> Executado antes de qualquer história de produto. Sem essas tarefas nenhuma US pode ser iniciada.

**Repositório e tooling**

- [ ] Criar repositório monorepo (apps/web, apps/mobile, apps/api, packages/shared) e configurar Turborepo
- [ ] Configurar ESLint + Prettier com regras de nomenclatura do projeto (PascalCase para classes, camelCase para métodos, kebab-case para arquivos); CI falha se lint não passar
- [ ] Criar `.env.example` com todas as variáveis necessárias (sem valores) — `.env` no `.gitignore`

**Tailwind CSS v4 (apps/web)**

O projeto usa Tailwind v4, cuja configuração é completamente diferente do v3.

_Dependências (`apps/web/package.json`):_

```json
"devDependencies": {
  "tailwindcss": "^4.2.2",
  "@tailwindcss/postcss": "^4.2.2",
  "postcss": "^8.4.31"
}
```

> Não instalar `tailwind.config.js` nem `autoprefixer` como plugin do PostCSS — no v4 eles são desnecessários.

_PostCSS (`apps/web/postcss.config.js`):_

```js
module.exports = {
  plugins: {
    '@tailwindcss/postcss': {},
  },
};
```

_CSS global (`apps/web/src/app/globals.css`):_

```css
@import 'tailwindcss';
```

> Substituiu as três diretivas `@tailwind base/components/utilities` do v3. Um único `@import` é suficiente.

_Layout raiz (`apps/web/src/app/layout.tsx`):_

```tsx
import './globals.css';
```

> Importar apenas no layout raiz. O Next.js 14 App Router injeta o CSS em toda a aplicação automaticamente.

_Diferenças-chave v3 → v4:_

- Sem arquivo `tailwind.config.js` — customizações são feitas via `@theme` no CSS
- Sem `content` array — o scanner de classes é automático
- Plugin PostCSS é `@tailwindcss/postcss`, não `tailwindcss` direto
- Classes utilitárias e variáveis CSS customizadas podem ser definidas com `@theme { --color-brand: #1d4ed8; }`

**Estrutura de código (Clean Architecture)**

- [ ] Criar estrutura de pastas da API: `src/domain/` (entidades, interfaces, domain services), `src/application/` (use cases, ports), `src/infrastructure/` (Prisma, adapters), `src/presentation/` (controllers, guards, pipes)
- [ ] Criar `config/constants.ts` com `QUEUES`, `EVENTS` e `CACHE_KEYS` tipados como `const` — nenhum nome de fila ou evento deve ser string literal fora deste arquivo
- [ ] Criar `config/env.validation.ts` com schema Zod validando todas as variáveis de ambiente (`DATABASE_URL`, `ANTHROPIC_API_KEY`, `REDIS_URL`, `KEYCLOAK_BASE_URL`, `KEYCLOAK_REALM`, `KEYCLOAK_CLIENT_SECRET`, `KEYCLOAK_ADMIN_CLIENT_SECRET`, etc.); app falha no startup com erro claro se variável ausente
- [ ] Criar `domain/errors/domain.error.ts` com classe abstrata `DomainError` (campos `code: string`, `httpStatus: number`) e `DomainExceptionFilter` em `presentation/` que converte `DomainError` em resposta HTTP com `{ error, message }`
- [ ] Criar pacote `packages/shared/schemas/` no monorepo com schemas Zod compartilhados entre API (NestJS via `ZodValidationPipe`) e frontend (React Hook Form) — zero duplicação de contratos de dados

**Banco de dados e infraestrutura**

- [ ] Provisionar Postgres 16 no Railway com extensões `pgcrypto`, `uuid-ossp` e `pgvector` (pgvector habilitado agora para evitar downtime no V3)
- [ ] Criar schema Prisma inicial: TENANT, USER, CLIENT, EQUIPMENT, SERVICE_TYPE, SERVICE_ORDER, PREVENTION_SCHEDULE — todos com `branch_id` nullable (preparação para V3 sem migration futura)
- [ ] Implementar Row-Level Security: políticas por tabela usando `current_setting('app.tenant_id')`; Prisma middleware injeta `SET LOCAL app.tenant_id = ?` antes de cada query; `TenantGuard` no NestJS valida presença do `tenantId` no JWT antes de qualquer request
- [ ] Criar índices compostos com `tenant_id` como primeira coluna usando `CREATE INDEX CONCURRENTLY` para não bloquear a tabela durante criação
- [ ] Escrever teste de isolamento de tenant a ser executado em todo PR: criar dois tenants, inserir dados em cada um, query autenticada como tenant A deve retornar exatamente os seus dados e nenhum dado do tenant B

**Keycloak — Configuração do Realm**

> Configuração manual única via Admin UI (`http://localhost:8180`). Executada uma vez por ambiente (local, staging, produção). Sem essa configuração o `JwtAuthGuard` não valida tokens e o `KeycloakAdminAdapter` não consegue criar usuários.

_Realm_

- [ ] Criar Realm `manutencaopro`; desabilitar "User registration" pública — cadastro é gerenciado pelo `RegisterTenantUseCase` via Admin REST API, nunca pelo formulário nativo do Keycloak

_Clients_

- [ ] Criar Client `api`: Client authentication **ON**, Standard Flow **OFF**, Service accounts roles **ON** → anotar o Client Secret gerado → valor de `KEYCLOAK_CLIENT_SECRET` no `.env`
- [ ] Criar Client `web`: Client authentication **OFF**, Standard Flow **ON**, PKCE method **S256** → Valid redirect URIs: `http://localhost:3000/*` e `http://localhost:3000/silent-check-sso.html` → Web origins: `http://localhost:3000`

_Service account para o `KeycloakAdminAdapter`_

- [ ] Criar Client `admin-cli-manpro`: Client authentication **ON**, Service accounts roles **ON** → na aba "Service account roles" adicionar role `realm-admin` → anotar Client Secret → valor de `KEYCLOAK_ADMIN_CLIENT_ID` e `KEYCLOAK_ADMIN_CLIENT_SECRET` no `.env`
  > O `KeycloakAdminAdapter` autentica via `grant_type=client_credentials` com este client para criar usuários, disparar reset de senha e revogar sessões

_Protocol Mappers — Client `api`_

- [ ] Mapper **tenant_id**: tipo "User Attribute", User Attribute `tenant_id`, Token Claim Name `tenant_id`, Add to access token: **ON**
- [ ] Mapper **app_role**: tipo "User Attribute", User Attribute `app_role`, Token Claim Name `app_role`, Add to access token: **ON**
  > O `JwtAuthGuard` lê exatamente `tenant_id` e `app_role` do payload JWT. Sem esses mappers o guard rejeita todos os tokens com 401 mesmo que válidos

_Token lifespan — Client `web` → aba "Advanced"_

- [ ] Access Token Lifespan: **7 dias**
- [ ] Client Session Max: **30 dias** (Refresh Token)

_Variáveis de ambiente resultantes_

Após concluir os passos acima, preencher no `.env` (e no `.env.example` sem valores):

```
KEYCLOAK_BASE_URL=http://localhost:8180
KEYCLOAK_REALM=manutencaopro
KEYCLOAK_CLIENT_ID=api
KEYCLOAK_CLIENT_SECRET=<gerado no Client api>
KEYCLOAK_PUBLIC_CLIENT_ID=web
KEYCLOAK_ADMIN_CLIENT_ID=admin-cli-manpro
KEYCLOAK_ADMIN_CLIENT_SECRET=<gerado no Client admin-cli-manpro>
```

_Lições aprendidas (validadas em execução real com Keycloak 26)_

> Os itens abaixo foram descobertos durante a primeira execução completa e não são óbvios na documentação oficial. Ignorá-los resulta em falhas silenciosas difíceis de diagnosticar.

**1. Imagem Docker — usar tag completa `x.y.z`, nunca `major` isolado**

A tag `quay.io/keycloak/keycloak:24` não existe — o Keycloak usa versionamento `24.0.x`. A tag curta `:24` não é publicada no quay.io.

```yaml
# ERRADO — não resolve
image: quay.io/keycloak/keycloak:24

# CORRETO
image: quay.io/keycloak/keycloak:26.2.4
```

**2. User Profile bloqueia atributos customizados por padrão no Keycloak 17+**

A partir do Keycloak 17, o subsistema de "User Profile" só permite os atributos `username`, `email`, `firstName` e `lastName` por padrão. Tentar salvar `tenant_id` ou `app_role` via Admin REST API retorna HTTP 204 mas silenciosamente descarta os valores — o campo `attributes` simplesmente não aparece na resposta de leitura.

**Solução obrigatória — executar antes de criar qualquer usuário:**

```bash
PUT /admin/realms/{realm}/users/profile
Content-Type: application/json

{
  "attributes": [
    { "name": "username" },
    { "name": "email" },
    { "name": "firstName" },
    { "name": "lastName" },
    {
      "name": "tenant_id",
      "displayName": "Tenant ID",
      "permissions": { "view": ["admin"], "edit": ["admin"] },
      "required": {}
    },
    {
      "name": "app_role",
      "displayName": "App Role",
      "permissions": { "view": ["admin"], "edit": ["admin"] },
      "required": {}
    }
  ],
  "groups": []
}
```

> O `KeycloakAdminAdapter.onModuleInit()` deve executar esse PUT antes de qualquer `createUser()`. Sem isso, todos os tokens gerados não terão `tenant_id` nem `app_role` e o `JwtAuthGuard` rejeitará com 401.

**3. Protocol Mappers devem ser criados no client diretamente, não no `client-scope` dedicado**

No Keycloak 26, o scope `{clientId}-dedicated` não é criado automaticamente ao criar um novo client via Admin REST API — apenas via Admin UI. Tentar criar mappers via `POST /admin/realms/{realm}/client-scopes/{scope-id}/protocol-mappers/models` retorna 404.

**Solução:** criar os mappers diretamente no client:

```bash
POST /admin/realms/{realm}/clients/{clientUUID}/protocol-mappers/models
```

**4. `realm-admin` é role de client, não role de realm**

Ao atribuir permissões ao service account do `admin-cli-manpro`, a role `realm-admin` não existe em `GET /admin/realms/{realm}/roles` — ela pertence ao client interno `realm-management`.

**Caminho correto:**

```bash
# 1. Buscar UUID do client realm-management
GET /admin/realms/{realm}/clients?clientId=realm-management

# 2. Buscar a role realm-admin dentro desse client
GET /admin/realms/{realm}/clients/{realm-management-uuid}/roles/realm-admin

# 3. Atribuir ao service account do admin-cli-manpro
POST /admin/realms/{realm}/users/{service-account-user-id}/role-mappings/clients/{realm-management-uuid}
Body: [{ "id": "{realm-admin-role-id}", "name": "realm-admin" }]
```

**5. `CREATE INDEX CONCURRENTLY` é incompatível com o modo de transação do Prisma Migrate**

O `prisma migrate deploy` sempre executa cada migration dentro de uma transaction implícita. O `CONCURRENTLY` exige ausência de transaction (`SET autocommit`). O pragma `-- This migration is not run inside a transaction: true` só funciona se for a **primeira linha do arquivo** — comentários antes do pragma o invalidam.

**Solução adotada:** remover `CONCURRENTLY` das migrations gerenciadas pelo Prisma e aplicar os índices principais fora do Prisma via script separado (psql ou `$npm run db:indexes`) executado uma única vez após o `migrate deploy`.

```bash
# Cada índice em chamada separada — psql não aceita múltiplos CONCURRENTLY em -c
psql $DATABASE_URL -c "CREATE INDEX CONCURRENTLY IF NOT EXISTS ..."
```

**6. `keycloak-admin` npm v1.x tem incompatibilidade parcial com Keycloak 26**

O pacote `keycloak-admin@1.x` não inclui o campo `attributes` no tipo `UserRepresentation` que envia ao Keycloak 26, resultando em criação de usuário sem atributos. O adapter `KeycloakAdminAdapter.createUser()` precisa de ajuste para enviar os atributos via REST puro ou migrar para `@keycloak/keycloak-admin-client` (pacote oficial, mantido a partir do Keycloak 19).

**Deploy e observabilidade**

> **Nota — Keycloak vs Clerk:** O Keycloak foi escolhido para eliminar dependência de serviço SaaS externo na camada de autenticação. A troca exige um container extra (`keycloak:24`) no `docker-compose.yml` e uma instância gerenciada em produção (Railway ou Render), mas remove os custos por MAU do Clerk e mantém todos os dados de sessão dentro da infraestrutura controlada. O sistema de convites permanece inteiramente próprio (tabela `INVITE` + Resend) — o Keycloak só gerencia emissão e validação de tokens OIDC.

- [ ] Deploy Keycloak 24 via Docker Compose (desenvolvimento) e Railway/Render (produção): criar Realm `manutencaopro`, configurar Client `api` (bearer-only) e Client `web` (public, PKCE); desabilitar Realm Registration pública (cadastro gerenciado pelo nosso `RegisterTenantUseCase`)
- [ ] Protocol Mapper no Realm: mapper tipo "User Attribute" expondo `tenant_id` e `role` como claims do JWT — sem JWT template externo
- [ ] Integrar Keycloak com NestJS via verificação de JWKS (`jwks-rsa`) no `JwtAuthGuard`; extrai `tenant_id` e `role` do token verificado e injeta contexto RLS
- [ ] Deploy inicial funcional: Railway (API + Postgres + Keycloak), Vercel (web), GitHub Actions com pipeline CI rodando `prisma migrate deploy` e suite de testes
- [ ] Configurar Redis 7 + BullMQ com Bull Board (UI de monitoramento de filas) acessível internamente
- [ ] Configurar Sentry (API + web + mobile) com alertas de erro e taxa de falha por endpoint

---

## Épico 1 — Autenticação e setup de tenant

### US-001 · Cadastro de empresa

**Como** novo usuário
**Quero** criar minha conta informando apenas nome da empresa e e-mail
**Para que** eu acesse o sistema sem burocracia de configuração inicial

**Critérios de aceite:**

- Formulário com dois campos: nome da empresa e e-mail
- Senha definida pelo próprio usuário no mesmo passo
- Verificação de e-mail é enviada mas **não bloqueia** o primeiro acesso
- Após cadastro, sistema cria o `TENANT` com `slug` gerado automaticamente (ex: `refrigeracaosilva`)
- Dashboard carregado com dados de exemplo já preenchidos (3 clientes fictícios, 4 OS abertas, 2 preventivas vencendo)
- Tempo total do fluxo: ≤ 90 segundos

**Notas técnicas:**

- Multi-tenancy via Row-Level Security no Postgres — `tenant_id` definido no JWT
- Slug deve ser único; colisões resolvidas com sufixo numérico automático
- Dados de exemplo são registros reais no banco marcados com `is_example = true`; removidos automaticamente quando o usuário cadastra o primeiro dado real

**Atividades:**

_Backend_

- [ ] Implementar `RegisterTenantUseCase` em `src/application/use-cases/register-tenant/` — `OrderController` só recebe, delega e retorna; nenhuma lógica de negócio no controller
- [ ] Schema Zod `RegisterTenantSchema` em `packages/shared/schemas/tenant.schema.ts` — importado pelo `ZodValidationPipe` do NestJS e pelo formulário do frontend sem duplicação
- [ ] Lógica de geração de `slug` único encapsulada em `src/domain/services/slug.domain-service.ts` — chamada pelo use case via interface, nunca diretamente pelo controller
- [ ] `RegisterTenantUseCase` depende de `ITenantRepository` e `IUserRepository` (interfaces) — sem import de Prisma no use case
- [ ] Erros tipados: `EmailAlreadyRegisteredError extends DomainError` (httpStatus 409) — nenhum `throw new Error(...)` genérico nos use cases
- [ ] Após criar usuário via Keycloak Admin API (`POST /admin/realms/{realm}/users`), disparar e-mail de boas-vindas via Resend (não bloqueante — retornar 201 antes do envio); Keycloak envia link de verificação de e-mail nativo ou o próprio sistema envia via `/auth/verify-email/{token}`
- [ ] Enfileirar job BullMQ `seed-example-data` usando constante `QUEUES.SEED_EXAMPLE_DATA` de `config/constants.ts` — nunca string literal
- [ ] Endpoint `GET /tenants/me` retornando dados do tenant autenticado

_Frontend (web)_

- [ ] Página `/register` com campos: nome da empresa, e-mail, senha
- [ ] Validação client-side usando o mesmo `RegisterTenantSchema` de `packages/shared/schemas/` via React Hook Form + Zod resolver — zero duplicação da validação
- [ ] Loading state no botão durante submit (desabilitado para evitar duplo envio)
- [ ] Redirect automático para `/dashboard` após sucesso
- [ ] Toast de erro semântico para e-mail já cadastrado (409)

_Testes_

- [ ] **Unitário** (`RegisterTenantUseCase`): usar `InMemoryTenantRepository` e `InMemoryUserRepository` — sem banco real, execução < 1ms; cobrir caminho feliz + `EmailAlreadyRegisteredError`
- [ ] **Unitário** (`SlugDomainService`): colisão gera sufixo numérico correto; nome sem colisão não adiciona sufixo
- [ ] **Integração** (`PrismaTenantRepository`): cadastro persiste tenant + user no banco real; dados de exemplo inseridos com `is_example = true`
- [ ] **Integração (RLS)**: query autenticada como tenant A não retorna dados do tenant B em nenhuma tabela

**Lições aprendidas (QA):**

- **`POST /tenants` exige `@Public()`** — o `JwtAuthGuard` é registrado globalmente via `APP_GUARD`. Toda rota sem `@Public()` será bloqueada com 401, inclusive rotas públicas como o cadastro. A ausência desse decorator foi a causa direta do erro de registro.
- **A API NestJS não funciona sem `main.ts` e `app.module.ts`** — o Turborepo e o NestJS CLI não geram esses arquivos automaticamente ao criar um workspace. Eles precisam ser criados manualmente antes de qualquer `nest start`.
- **`@nestjs/bullmq` + `bullmq` são incompatíveis com `@nestjs/bull` + `bull`** — os decorators `@Processor`, `WorkerHost` e `InjectQueue` existem apenas em `@nestjs/bullmq`. Declarar `@nestjs/bull` no `package.json` e usar a API do `bullmq` no código causa falha silenciosa no bootstrap.
- **`@nestjs/config`, `nestjs-zod` e `resend` devem estar explicitamente em `dependencies`** — não são transitivas de nenhum outro pacote NestJS instalado e não serão resolvidas sem declaração própria.
- **Não usar `output` customizado no `generator client` do `schema.prisma`** — um path customizado gera o client dentro de `src/`, que não é copiado para `dist/` durante o build. Em runtime, o `require('./generated')` falha com `MODULE_NOT_FOUND`. A abordagem correta é omitir o campo `output` para que o Prisma gere o client no destino padrão (`node_modules/@prisma/client`), acessível em qualquer contexto de execução. O import em `prisma.service.ts` deve ser `import { PrismaClient } from '@prisma/client'`.
- **A API precisa de `tsconfig.json` próprio com `emitDecoratorMetadata: true` e `experimentalDecorators: true`** — sem essas flags os decorators do NestJS não funcionam; o compilador não emite metadados de tipo e o container de injeção de dependência falha silenciosamente.
- **O campo `paths` do `tsconfig.json` da API deve apontar para `dist/` do pacote compartilhado, não para `src/`** — apontar para arquivos `.ts` fora do `rootDir` causa TS6059 ("file is not under rootDir"). Arquivos `.d.ts` de `dist/` não são código-fonte e não violam `rootDir`. Configuração correta: `"@manutencaopro/shared/*": ["../../packages/shared/dist/*"]`.
- **`@types/express` deve estar em `devDependencies` da API** — o `JwtAuthGuard` usa `Request` do Express diretamente. Sem essa declaração o TypeScript não encontra o módulo, mesmo que `@nestjs/platform-express` esteja instalado como dependência transitiva.
- **`readonly code = 'LITERAL'` em classes `DomainError` infere tipo literal, impedindo `override` em subclasses** — o TypeScript infere `readonly code: 'CONFLICT'` (literal) em vez de `string`. Qualquer subclasse que tente fazer `override readonly code = 'OUTRO_VALOR'` falha com TS2416. Todas as classes concretas de `domain.error.ts` que possam ser subclassadas devem declarar o tipo explicitamente: `readonly code: string = 'CONFLICT'`.

---

### US-002 · Login e sessão

**Como** usuário cadastrado
**Quero** fazer login com e-mail e senha e permanecer autenticado
**Para que** não precise logar a cada acesso

**Critérios de aceite:**

- JWT com expiração de 7 dias para web, 30 dias para mobile
- Refresh token automático sem logout forçado
- Logout encerra sessão em todos os dispositivos
- Tela de recuperação de senha por e-mail

**Atividades:**

_Backend_

- [ ] Protocol Mapper no Keycloak Realm: adicionar `tenant_id` (User Attribute) e `role` (User Realm Role) como claims do `access_token`
- [ ] Token lifespan configurado por Client: `web` → Access Token Lifespan 7d + Refresh Token 30d; `mobile` → Access Token 1h + Offline Session (equivalente a 30d de refresh via `grant_type=refresh_token`)
- [ ] `JwtAuthGuard` no NestJS valida token via JWKS público do Keycloak (`GET /realms/manutencaopro/protocol/openid-connect/certs`) usando `jwks-rsa`; extrai `tenant_id` e `role`; injeta contexto RLS
- [ ] Endpoint `POST /auth/forgot-password` → Keycloak Admin API: `PUT /admin/realms/{realm}/users/{id}/execute-actions-email` com action `UPDATE_PASSWORD`; retorna 202 sem revelar se e-mail existe (anti-enumeração)
- [ ] Endpoint `POST /auth/reset-password` removido — Keycloak gerencia o fluxo de reset nativamente via link no e-mail; o frontend redireciona para a Action URL do Keycloak
- [ ] Endpoint `POST /auth/logout` → RP-Initiated Logout OIDC: `POST /realms/{realm}/protocol/openid-connect/logout` com `refresh_token`; para revogar todos os dispositivos: Keycloak Admin API `DELETE /admin/realms/{realm}/users/{id}/sessions`

_Frontend (web)_

- [ ] Página `/login` com campos e-mail + senha e link "Esqueci minha senha"
- [ ] Redirect para `/dashboard` se já autenticado (middleware Next.js)
- [ ] Página `/forgot-password` com input de e-mail e feedback de confirmação de envio
- [ ] Interceptor de request: usar `keycloak-js` `updateToken(30)` antes de cada chamada à API para renovar o access token silenciosamente quando restam menos de 30s de validade; em falha de renovação → redirecionar para `/login`

_Frontend (mobile)_

- [ ] Tela de login com e-mail + senha
- [ ] Armazenamento seguro do token via `expo-secure-store`
- [ ] Refresh automático do token via `expo-auth-session` com PKCE: armazenar `refresh_token` em `expo-secure-store`; chamar `POST /realms/{realm}/protocol/openid-connect/token` com `grant_type=refresh_token` antes de requests quando o access token estiver expirado

_Testes_

- [ ] Login com credenciais válidas retorna JWT com claims `tenant_id` e `role` corretos
- [ ] Token expirado em request protegida → refresh automático bem-sucedido
- [ ] Logout: endpoint protegido com token anterior retorna 401

**Lições aprendidas (QA):**

- **`keycloak-js` não pode ser instanciado no nível do módulo em Next.js** — a biblioteca acessa `document` internamente durante a construção do objeto `new Keycloak(...)`. O SSR do Next.js executa o módulo no servidor onde `document` não existe, causando `ReferenceError: document is not defined`. A instância deve ser criada de forma lazy dentro de uma função chamada apenas em contexto de browser (ex: dentro de handlers de evento ou `useEffect`).
- **O `layout.tsx` raiz deve importar `globals.css` explicitamente** — o Next.js App Router não injeta estilos automaticamente. Sem `import './globals.css'` no layout raiz, nenhuma classe Tailwind será processada mesmo com PostCSS corretamente configurado.
- **`RequiredActionAlias` é um enum da lib `keycloak-admin` — nunca usar string literal** — o método `executeActionsEmail` espera `RequiredActionAlias[]` no campo `actions`. Passar `['UPDATE_PASSWORD']` como `string[]` causa TS2322. Importar e usar o enum diretamente: `import { RequiredActionAlias } from 'keycloak-admin/lib/defs/requiredActionProviderRepresentation'` e passar `RequiredActionAlias.UPDATE_PASSWORD`.
- **O app web exige `.env.local` com as variáveis `NEXT_PUBLIC_*` do Keycloak** — `keycloak-js` lê `NEXT_PUBLIC_KEYCLOAK_BASE_URL`, `NEXT_PUBLIC_KEYCLOAK_REALM` e `NEXT_PUBLIC_KEYCLOAK_PUBLIC_CLIENT_ID` em tempo de execução no browser. Sem `.env.local` em `apps/web/`, as três chegam como `undefined`, `new Keycloak({ url: undefined, ... })` falha e o `catch` do formulário exibe "Erro ao iniciar login". O arquivo não é gerado automaticamente — deve ser criado manualmente a partir do `.env.example` da raiz.
- **`silent-check-sso.html` deve existir em `apps/web/public/`** — o `keycloak-js` abre um iframe invisível apontando para `{origin}/silent-check-sso.html` quando `silentCheckSsoRedirectUri` está configurado. Se o arquivo não existe, o iframe retorna 404, a Promise do `kc.init()` rejeita e o login falha antes de redirecionar ao Keycloak. Conteúdo mínimo obrigatório: `<script>parent.postMessage(location.href, location.origin);</script>`.
- **Na tela de login, `initKeycloak()` não deve usar `onLoad: 'check-sso'`** — o `check-sso` realiza verificação silenciosa de sessão via iframe, desnecessária na tela de login (usuário não está autenticado) e dependente do `silent-check-sso.html`. Qualquer falha bloqueia o `keycloak.login()`. Solução: separar em `initKeycloak()` com `check-sso` para páginas autenticadas e `initKeycloakForLogin()` com init mínimo (`pkceMethod: 'S256'` apenas) para a tela de login.
- **O fluxo PKCE (`keycloak.login()`) redireciona o usuário para a tela de login do Keycloak, quebrando a experiência** — o PKCE é correto para SSO corporativo, mas inaceitável para um SaaS com tela de login própria. A solução é substituir o PKCE por ROPC (Resource Owner Password Credentials) proxiado pela API: o frontend envia email+senha para `POST /auth/login`, a API chama internamente `POST /realms/{realm}/protocol/openid-connect/token` com `grant_type=password` e retorna os tokens. O usuário nunca sai da aplicação.
- **`directAccessGrantsEnabled` deve estar habilitado no client Keycloak para ROPC funcionar** — por padrão o Keycloak cria clients com Direct Access Grants desabilitado (`directAccessGrantsEnabled: false`). Sem essa flag, qualquer chamada ROPC retorna `unauthorized_client: Client not allowed for direct access grants`, que chega ao frontend como 401. A flag deve ser habilitada via Admin API (`PUT /admin/realms/{realm}/clients/{id}` com `directAccessGrantsEnabled: true`) ou manualmente em `Clients → web → Settings → Direct Access Grants Enabled`.
- **O token de acesso obtido via ROPC deve ser armazenado em memória no frontend (não em `localStorage`)** — `localStorage` é vulnerável a XSS. A solução adotada usa uma variável de módulo (`auth-store.ts`) para o access token e um cookie de sessão sem valor sensível (`APP_SESSION=1`) apenas para que o middleware Next.js detecte o estado autenticado e faça os redirecionamentos server-side. Ao recarregar a página o token é perdido — o refresh token deve ser usado para reemitir um novo access token sem solicitar credenciais ao usuário.

---

### US-003 · Perfis de acesso: gestor e técnico

**Como** gestor
**Quero** convidar técnicos para o sistema com permissões restritas
**Para que** eles vejam apenas as OS atribuídas a eles

**Critérios de aceite:**

- Gestor pode convidar via e-mail; técnico recebe link de acesso
- Papel `technician`: vê apenas OS com `assigned_to = seu ID`; não acessa configurações, relatórios nem cadastro de clientes
- Papel `admin`: acesso completo ao tenant
- Papel `manager`: acesso completo exceto configurações de cobrança
- Convite expira em 48 horas; pode ser reenviado

**Atividades:**

_Backend_

- [ ] Migration: tabela `INVITE` com `id`, `tenant_id`, `email`, `role`, `token` (UUID), `expires_at`, `status` (`pending` | `accepted` | `expired`)
- [ ] Endpoint `POST /invites` — cria convite, dispara e-mail via Resend com link `app.manutencaopro.com/invite/{token}`
- [ ] Endpoint `GET /invites/{token}` — valida token (não expirado, status `pending`) e retorna nome da empresa e role
- [ ] Endpoint `POST /invites/{token}/accept` — técnico define nome + senha; cria `USER` com role do convite
- [ ] Endpoint `POST /invites/{id}/resend` — redefine `expires_at = now() + 48h`, reenvia e-mail
- [ ] Guard `RolesGuard` com decorator `@Roles(...)` aplicado em todas as rotas protegidas
- [ ] RLS por papel: query de OS para `role = 'technician'` sempre adiciona filtro `assigned_to = userId`

_Frontend (web)_

- [ ] Página de configurações → aba "Equipe": lista de usuários ativos + convites pendentes com status e expiração
- [ ] Modal "Convidar membro": campo e-mail + select de role (`technician` | `manager`)
- [ ] Botão "Reenviar" para convites com badge "Expirado"
- [ ] Página pública `/invite/{token}`: exibe nome da empresa, solicita nome + senha para aceitar
- [ ] Tela de erro para token inválido ou expirado com call-to-action para contato

_Testes_

- [ ] **Unitário** (`AcceptInviteUseCase`): convite expirado lança `InviteExpiredError extends DomainError` (410); convite já aceito lança `InviteAlreadyUsedError` (409)
- [ ] **Integração**: técnico autenticado fazendo `GET /clients` retorna 403
- [ ] **Integração**: técnico vê apenas OS com `assigned_to = seu ID` — RLS por papel funcionando

---

## Épico 2 — Cadastro de clientes e equipamentos

### US-004 · Cadastro mínimo de cliente

**Como** gestor
**Quero** cadastrar um cliente informando apenas nome e telefone
**Para que** eu possa abrir uma OS mesmo sem ter todos os dados do cliente

**Critérios de aceite:**

- Campos obrigatórios: `name` e `phone` apenas
- Campos opcionais visíveis mas não bloqueantes: e-mail, endereço, observações
- Busca por nome ou telefone ao abrir OS (mínimo 2 caracteres para sugerir)
- Cliente salvo em menos de 3 segundos após submit
- Primeiro cadastro real dispara evento `first_real_client_created`

**Notas técnicas:**

- Tabela `CLIENT` com `tenant_id` FK e RLS ativo
- Índice em `(tenant_id, phone)` para busca rápida

**Atividades:**

_Backend_

- [ ] Migration: tabela `CLIENT` com RLS policy `tenant_id = current_setting('app.tenant_id')`
- [ ] Índice composto `(tenant_id, phone)` criado com `CREATE INDEX CONCURRENTLY` para não bloquear a tabela
- [ ] Implementar `CreateClientUseCase` em `src/application/use-cases/create-client/`; controller delega, não processa
- [ ] Schema Zod `CreateClientSchema` em `packages/shared/schemas/client.schema.ts` — importado pelo NestJS e pelo frontend sem duplicação
- [ ] Endpoint `GET /clients/search?q=` — busca por `name ILIKE` ou `phone ILIKE`, retorna até 8 resultados; `limit` máximo de 20 validado no schema
- [ ] Ao criar primeiro cliente com `is_example = false`: disparar evento `first_real_client_created` usando constante `EVENTS.FIRST_REAL_CLIENT_CREATED` de `config/constants.ts`
- [ ] Enfileirar job `cleanup-example-clients` usando `QUEUES.CLEANUP_EXAMPLE_DATA`

_Frontend (web)_

- [ ] Modal "Novo cliente" acessível pelo botão na listagem e na tela de abertura de OS
- [ ] Campos: nome* e telefone* em destaque; e-mail, endereço e observações em seção colapsável "Mais informações"
- [ ] Validação usando `CreateClientSchema` de `packages/shared/schemas/` — sem schema duplicado no frontend
- [ ] Feedback de erro inline por campo com mensagem clara
- [ ] Toast de sucesso com link para a ficha do cliente recém-criado

_Frontend (mobile)_

- [ ] Campo de busca de cliente ao abrir OS: debounce 300ms, mínimo 2 chars, resultado em dropdown com até 8 sugestões

_Testes_

- [ ] **Unitário** (`CreateClientUseCase`): `name` ausente lança erro de validação; criação bem-sucedida retorna cliente com `id`
- [ ] **Unitário**: `first_real_client_created` emitido apenas na primeira criação real — não para clientes com `is_example = true`
- [ ] **Integração**: busca por telefone parcial retorna cliente correto dentro do tenant sem vazar dados de outro tenant

---

### US-005 · Edição e complemento de dados do cliente

**Como** gestor
**Quero** adicionar e editar informações do cliente progressivamente
**Para que** o cadastro fique completo com o tempo, sem travar o fluxo inicial

**Critérios de aceite:**

- Todos os campos editáveis a qualquer momento na ficha do cliente
- Histórico de OS do cliente visível na ficha
- Busca global por nome, telefone ou e-mail

**Atividades:**

_Backend_

- [ ] Endpoint `PUT /clients/{id}` — todos os campos editáveis; validação Zod no body
- [ ] Endpoint `GET /clients/{id}` — retorna dados do cliente + OS paginadas (20 por página, `opened_at DESC`)
- [ ] Endpoint `GET /clients/search?q=` — busca por `name`, `phone` ou `email` com `ILIKE`; índice GIN ou trigram para performance

_Frontend (web)_

- [ ] Ficha do cliente `/clients/{id}`: seção de dados editáveis inline; botão "Salvar" visível apenas quando há mudanças
- [ ] Seção "Histórico de OS" com tabs: Todas / Abertas / Concluídas / Canceladas
- [ ] Cada linha do histórico: tipo, status badge colorido, técnico, data de abertura e encerramento
- [ ] Clique na OS navega para detalhes completos da OS
- [ ] Paginação do histórico com `?page=N` na URL
- [ ] Campo de busca global no header com autocomplete de clientes (atalho `Cmd+K`)

_Testes_

- [ ] `PUT` com campo não enviado não zera o valor existente (semantics corretas)
- [ ] Busca por e-mail retorna cliente correto sem vazar dados de outro tenant

---

### US-006 · Cadastro de equipamentos do cliente

**Como** gestor
**Quero** registrar os equipamentos de um cliente com nome, modelo, data de instalação e periodicidade de manutenção preventiva
**Para que** eu saiba qual equipamento foi atendido em cada OS e quando ele precisa de retorno

**Critérios de aceite:**

- Um cliente pode ter múltiplos equipamentos
- Campos: nome (obrigatório), modelo, número de série, data de instalação, `prevention_days` (opcional — periodicidade em dias para manutenção preventiva)
- `prevention_days = null` significa sem preventiva automática para aquele equipamento
- Equipamento pode ser vinculado opcionalmente a uma OS
- Listagem de equipamentos na ficha do cliente com histórico de OS por equipamento
- Card do equipamento exibe badge de periodicidade ("A cada 90 dias" ou "Sem preventiva")

**Notas técnicas:**

- `prevention_days` pertence ao equipamento, não ao tipo de serviço. Cada equipamento tem seu próprio ciclo porque o desgaste varia por capacidade, uso e ambiente. Exemplo: ar-cond. 9k BTUs pode ter ciclo diferente do ar-cond. 24k BTUs, mesmo que ambos recebam o mesmo tipo de OS ("Manutenção Preventiva"). O tipo de serviço define _o que fazer_; o equipamento define _de quanto em quanto tempo_.
- Ao encerrar uma OS vinculada a um equipamento com `prevention_days` definido, o `PREVENTION_SCHEDULE` é gerado com base no `equipment.prevention_days` (ver US-012).

**Atividades:**

_Backend_

- [ ] Migration: tabela `EQUIPMENT` com FK `client_id`, `prevention_days` (nullable int); isolamento por tenant via join com CLIENT (RLS na tabela mãe)
- [ ] Endpoint `POST /clients/{clientId}/equipments` — `name` obrigatório; `prevention_days` opcional
- [ ] Endpoint `GET /clients/{clientId}/equipments` — lista com a última OS vinculada a cada equipamento
- [ ] Endpoint `PUT /equipments/{id}` — edição de qualquer campo; alterar `prevention_days` não recalcula schedules já criados — regra comentada explicitamente no service
- [ ] Campo `equipment_id` nullable já presente em `SERVICE_ORDER` (sem migration adicional)

_Frontend (web)_

- [ ] Seção "Equipamentos" na ficha do cliente: lista de cards com nome, modelo, número de série e badge de periodicidade
- [ ] Card exibe última OS vinculada: tipo + status + data
- [ ] Botão "+ Adicionar equipamento" abre formulário inline na ficha
- [ ] Formulário: campos nome, modelo, número de série, data de instalação + campo numérico "Manutenção preventiva a cada X dias" (opcional)
- [ ] Componente `PreventionCyclePreview` renderizado no formulário quando `prevention_days` tem valor (ver US-008)
- [ ] Ao abrir OS: select opcional "Equipamento" filtrado pelos equipamentos do cliente selecionado

_Testes_

- [ ] `POST` sem `name` retorna 422
- [ ] `prevention_days = null` salvo corretamente; nenhum schedule gerado ao encerrar OS deste equipamento
- [ ] Equipamentos de outro tenant não aparecem no select ao abrir OS

---

## Épico 3 — Tipos de serviço e regras preventivas

### US-007 · Cadastro de tipos de serviço

**Como** gestor
**Quero** cadastrar os tipos de serviço que minha empresa presta
**Para que** eu possa categorizá-los ao abrir uma OS

**Critérios de aceite:**

- Campo obrigatório: nome do serviço
- Exemplos pré-cadastrados no onboarding: "Manutenção preventiva", "Manutenção corretiva", "Instalação", "Visita técnica"
- Usuário pode editar ou excluir tipos de serviço

**Notas técnicas:**

- Tabela `SERVICE_TYPE` com `tenant_id` FK
- `prevention_days` **não pertence ao tipo de serviço** — pertence ao equipamento (veja US-006). O tipo define _o que fazer_; o equipamento define _de quanto em quanto tempo_. Dois equipamentos do mesmo tipo (ex: ar-cond. 9k BTUs e 24k BTUs) podem ter periodicidades completamente diferentes.

**Atividades:**

_Backend_

- [ ] Migration: tabela `SERVICE_TYPE` com `tenant_id`, `name`, `checklist_template` (jsonb), `is_example` (boolean), `deleted_at` (nullable — soft delete)
- [ ] Job `seed-example-data` insere 4 tipos padrão com `is_example = true`: "Manutenção preventiva", "Manutenção corretiva", "Instalação", "Visita técnica"
- [ ] Endpoint `POST /service-types`
- [ ] Endpoint `PUT /service-types/{id}`
- [ ] Endpoint `DELETE /service-types/{id}` — soft delete via `deleted_at`; rejeitar (409) se houver OS abertas vinculadas ao tipo
- [ ] Endpoint `GET /service-types` — exclui registros com `deleted_at IS NOT NULL` por padrão

_Frontend (web)_

- [ ] Página `/settings/service-types`: lista de tipos com nome
- [ ] Formulário de criação/edição: campo nome

_Testes_

- [ ] `DELETE` de tipo vinculado a OS aberta retorna 409
- [ ] Seed de onboarding inserido exatamente uma vez por tenant

---

### US-008 · Visualização do ciclo preventivo

**Como** gestor
**Quero** ver uma simulação visual do ciclo preventivo ao configurar um equipamento
**Para que** eu entenda como a periodicidade daquele equipamento específico vai funcionar na prática

**Critérios de aceite:**

- Ao inserir `prevention_days` no formulário do equipamento, exibir timeline: "OS encerrada → +X dias → próxima manutenção agendada"
- Texto de confirmação ao salvar: "Toda OS encerrada com este equipamento criará automaticamente o próximo agendamento"
- Campo editável sem restrições; mudança não afeta agendamentos já criados para este equipamento

**Notas técnicas:**

- `prevention_days` vive no equipamento, não no tipo de serviço. Dois equipamentos do mesmo tipo (ex: ar-cond. 9k BTUs e 24k BTUs) têm periodicidades diferentes porque o esforço e o desgaste são diferentes. O tipo de serviço define _o que fazer_; o equipamento define _de quanto em quanto tempo_.

**Atividades:**

_Frontend (web)_ — lógica inteiramente client-side; nenhum endpoint novo

- [ ] Componente `PreventionCyclePreview`: renderizado no formulário do equipamento quando `prevention_days` tem valor
- [ ] Timeline visual com três nós: "OS encerrada" → "+{N} dias" → "Próxima manutenção agendada"
- [ ] Data de exemplo calculada e exibida: `hoje + N dias` formatado em pt-BR
- [ ] Preview atualiza em tempo real enquanto o usuário digita (sem chamada à API)
- [ ] Texto fixo abaixo da timeline: "Toda OS encerrada com este equipamento criará automaticamente o próximo agendamento"
- [ ] Aviso discreto ao editar `prevention_days` de equipamento existente: "Esta alteração não afeta agendamentos já criados"

_Backend_

- [ ] Endpoint `PUT /equipments/{id}` persiste a mudança de `prevention_days` sem recalcular schedules existentes — regra comentada explicitamente no service

_Testes_

- [ ] Preview renderiza corretamente para N = 30, N = 90 e N = 365
- [ ] Alterar `prevention_days` de equipamento existente não altera `due_date` de `PREVENTION_SCHEDULE` já criados

---

## Épico 4 — Ordem de serviço (OS)

### US-009 · Abertura de OS

**Como** gestor ou técnico
**Quero** abrir uma OS em menos de 30 segundos com apenas 3 campos
**Para que** eu registre um atendimento sem interromper o fluxo do trabalho

**Critérios de aceite:**

- Campos obrigatórios: `client_id` (busca por nome/telefone), `service_type_id` (select)
- Campo opcional: `description` (texto livre)
- OS criada com `status = 'open'` e `opened_at = now()`
- OS aparece no dashboard imediatamente após criação
- Evento `first_service_order_created` disparado na primeira OS real do tenant
- Fluxo completo: ≤ 30 segundos do clique em "Nova OS" até OS salva

**Notas técnicas:**

- `SERVICE_ORDER` criada com `tenant_id` do JWT
- Busca de cliente com debounce de 300ms, retorna até 8 resultados

**Atividades:**

_Backend_

- [ ] Migration: tabela `SERVICE_ORDER` com todos os campos do schema; índices compostos `(tenant_id, status)` e `(tenant_id, assigned_to)` criados com `CREATE INDEX CONCURRENTLY`
- [ ] Implementar `CreateOrderUseCase` em `src/application/use-cases/create-order/` — controller só recebe e delega; nenhuma lógica de negócio no controller
- [ ] Schema Zod `CreateServiceOrderSchema` em `packages/shared/schemas/service-order.schema.ts` com `clientId`, `serviceTypeId`, `description?`, `assignedTo?`, `scheduledAt?` — importado pelo NestJS e pelo React Hook Form sem duplicação
- [ ] Erros tipados: `ClientNotFoundError extends DomainError` (404), `ServiceTypeNotFoundError extends DomainError` (404) — retornados pelo use case, convertidos pelo `DomainExceptionFilter`
- [ ] OS criada com `status = 'open'` e `opened_at = now()`
- [ ] Ao criar primeira OS real: disparar evento usando constante `EVENTS.FIRST_SERVICE_ORDER_CREATED`

_Frontend (web)_

- [ ] Botão "Nova OS" fixo e destacado no dashboard e na lista de OS; atalho de teclado `N`
- [ ] Modal/drawer de abertura: 3 campos visíveis — Cliente (autocomplete), Tipo de serviço (select), Descrição (textarea opcional)
- [ ] Validação usando `CreateServiceOrderSchema` de `packages/shared/schemas/` — sem schema duplicado no frontend
- [ ] Autocomplete de cliente: debounce 300ms, mínimo 2 chars, dropdown com até 8 resultados
- [ ] Submit com loading state; OS aparece na lista imediatamente via optimistic update ou refetch
- [ ] Registro interno do tempo entre clique em "Nova OS" e OS salva (log para validar meta ≤ 30s no QA)

_Frontend (mobile)_

- [ ] Botão "Nova OS" acessível pelo FAB fixo no bottom da tela (≥ 48px)
- [ ] Mesmos 3 campos; teclado numérico disponível na busca por telefone de cliente

_Testes_

- [ ] **Unitário** (`CreateOrderUseCase`): `client_id` não encontrado → `ClientNotFoundError`; criação bem-sucedida → OS com `status = 'open'` e `opened_at` preenchido
- [ ] **Unitário**: `first_service_order_created` emitido somente na primeira OS sem `is_example`
- [ ] **Integração**: `client_id` de outro tenant retorna 404 (RLS bloqueando)
- [ ] **Performance**: endpoint responde em < 500ms com 10.000 OS no banco do tenant

---

### US-010 · Atribuição de técnico e agendamento

**Como** gestor
**Quero** atribuir um técnico responsável e definir data/horário de atendimento
**Para que** a equipe saiba quem vai onde e quando

**Critérios de aceite:**

- Campos opcionais na OS: `assigned_to` (select com técnicos do tenant) e `scheduled_at` (date + time picker)
- Pode ser preenchido na abertura ou editado depois
- Técnico atribuído recebe notificação interna (banner no próximo login no app mobile)

**Atividades:**

_Backend_

- [ ] Endpoint `PUT /service-orders/{id}` — campos `assigned_to` e `scheduled_at` atualizáveis
- [ ] Validação: `assigned_to` deve ser `USER` com `role = 'technician'` do mesmo tenant
- [ ] Ao definir `assigned_to`: enfileirar job `notify-technician-assignment` que insere notificação interna para o técnico
- [ ] Migration: tabela `USER_NOTIFICATION` com `user_id`, `message`, `order_id`, `read_at` (nullable)
- [ ] Endpoint `GET /users?role=technician` — lista técnicos do tenant para popular o select

_Frontend (web)_

- [ ] Na ficha da OS: select "Técnico responsável" e date+time picker "Data de atendimento" editáveis inline
- [ ] Disponíveis no modal de abertura e na tela de detalhes da OS
- [ ] Feedback visual ao salvar (spinner no campo + toast de confirmação)

_Frontend (mobile)_

- [ ] Ao abrir o app com conexão: `GET /users/me/notifications` para checar notificações pendentes
- [ ] Banner no topo da lista de OS: "Você tem X novas OS atribuídas" — toque navega para a OS
- [ ] Notificação marcada como lida ao abrir o card da OS correspondente

_Testes_

- [ ] `assigned_to` com UUID de usuário `role = 'admin'` retorna 422
- [ ] `assigned_to` de técnico de outro tenant retorna 404
- [ ] Notificação criada após atribuição e visível no próximo request do técnico

---

### US-011 · Acompanhamento de status da OS

**Como** gestor ou técnico
**Quero** atualizar o status da OS conforme o andamento
**Para que** todos saibam em que etapa está cada atendimento

**Critérios de aceite:**

- Status possíveis: `open` → `in_progress` → `done` | `cancelled`
- Transição de status registra `updated_at` e usuário que alterou
- Status `done` exige confirmação com opção de desfazer por 5 segundos (toast)
- Ao marcar como `done`, campo `closed_at = now()` e `closed_by = user_id` preenchidos automaticamente
- Mudança de status reflete imediatamente no dashboard sem reload
- Evento `first_service_order_closed` disparado na primeira conclusão real

**Atividades:**

_Backend_

- [ ] Implementar `CloseOrderUseCase` em `src/application/use-cases/close-order/` (Single Responsibility: este use case só fecha a OS; a geração de preventiva é responsabilidade do worker via evento)
- [ ] Lógica de validação de transição de status encapsulada no método `order.transitionTo(newStatus)` na entidade `ServiceOrder` em `src/domain/entities/` — regra de negócio no domínio, não no controller
- [ ] Transições permitidas: `open → in_progress`, `in_progress → done`, `in_progress → cancelled`, `open → cancelled`; qualquer outra lança `InvalidStatusTransitionError extends DomainError` (422)
- [ ] `CloseOrderUseCase` emite evento `EVENTS.ORDER_CLOSED` via `IEventPort` (interface) — sem import direto de BullMQ no use case; BullMQ é detalhe de infraestrutura
- [ ] Ao marcar `done`: preencher `closed_at = now()` e `closed_by = userId`; enfileirar job via `IEventPort`
- [ ] Disparar evento `EVENTS.FIRST_SERVICE_ORDER_CLOSED` na primeira conclusão real do tenant
- [ ] Emitir evento via Server-Sent Events (SSE) no canal `dashboard:{tenantId}:order_updated`

_Frontend (web)_

- [ ] Botões de transição de status na ficha da OS — apenas transições válidas são exibidas (derivadas do status atual)
- [ ] Ao clicar "Concluir": toast de 5 segundos com botão "Desfazer" e countdown visual
- [ ] Badge de status colorido: `open` (cinza), `in_progress` (azul), `done` (verde), `cancelled` (vermelho)
- [ ] Dashboard atualiza contadores e cores via SSE sem reload de página

_Frontend (mobile)_

- [ ] Técnico pode atualizar status na tela de detalhes da OS
- [ ] Mesma lógica de toast de 5 segundos com desfazer

_Testes_

- [ ] **Unitário** (`CloseOrderUseCase` com `InMemoryOrderRepository`): transição `open → done` (pulando `in_progress`) lança `InvalidStatusTransitionError`; transição `in_progress → done` preenche `closed_at` e `closed_by`; `IEventPort` recebe `ORDER_CLOSED`
- [ ] **Unitário**: entidade `ServiceOrder.transitionTo()` — todas as 4 transições válidas passam; todas as inválidas lançam erro
- [ ] **Integração**: evento SSE emitido após mudança de status; dashboard atualiza sem reload
- [ ] **Integração**: `first_service_order_closed` disparado exatamente uma vez por tenant

---

### US-012 · Geração automática de preventiva ao encerrar OS

**Como** sistema
**Quero** criar automaticamente um `PREVENTION_SCHEDULE` quando uma OS é encerrada
**Para que** o gestor nunca perca o prazo de retorno ao cliente

**Critérios de aceite:**

- Ao encerrar OS vinculada a um equipamento com `equipment.prevention_days != null`: criar `PREVENTION_SCHEDULE` com `due_date = closed_at + equipment.prevention_days`
- `status = 'pending'`, `notified_at = null`
- Se já existe `PREVENTION_SCHEDULE` `pending` para o mesmo `client_id + equipment_id`: atualizar `due_date` em vez de criar duplicata
- Agendamento visível imediatamente na seção "Preventivas vencendo" do dashboard
- OS sem `equipment_id` vinculado não gera schedule, independentemente do tipo de serviço

**Notas técnicas:**

- A fonte de `prevention_days` é o **equipamento**, não o tipo de serviço. Cada equipamento tem seu próprio ciclo. Se a OS não tiver equipamento vinculado, nenhum schedule é gerado.
- Lógica executada em job BullMQ disparado no evento de `status → done`; não bloqueante para o usuário
- Índice composto em `(tenant_id, client_id, equipment_id, status)` para verificação de duplicata eficiente

**Atividades:**

_Backend_

- [ ] Migration: tabela `PREVENTION_SCHEDULE` com todas as colunas do schema; RLS policy ativa; índice composto `(tenant_id, client_id, equipment_id, status)` criado com `CREATE INDEX CONCURRENTLY`
- [ ] Criar `PreventionDomainService.scheduleNextPrevention(order: ServiceOrder): PreventionSchedule | null` em `src/domain/services/` — **fonte única da verdade** para a regra de cálculo do próximo agendamento; lê `order.equipment.preventionDays`; retorna `null` se OS não tem equipamento ou se `equipment.prevention_days` é nulo; qualquer ponto do sistema usa este método, nunca reimplementa a lógica
- [ ] Worker BullMQ `GeneratePreventionScheduleWorker` em `src/infrastructure/queue/`: escuta `EVENTS.ORDER_CLOSED`, carrega a OS (com equipamento) via repositório e chama `PreventionDomainService.scheduleNextPrevention(order)` — não duplica a lógica de cálculo
- [ ] `IPreventionScheduleRepository.upsert()`: cria novo schedule se não existe `pending` para `(client_id, equipment_id)`; atualiza `due_date` se já existe — decisão de upsert é do repositório, não do worker
- [ ] Configurar job com retry: 3 tentativas, backoff exponencial (`delay: 5000`); após 3 falhas, mover para dead letter queue e alertar via Sentry
- [ ] SSE ou refetch disparado após job concluído para atualizar dashboard

_Testes_

- [ ] **Unitário** (`PreventionDomainService`): OS com equipamento de `prevention_days = 90` retorna schedule com `due_date = closedAt + 90`; OS sem equipamento retorna `null`; OS com equipamento de `prevention_days = null` retorna `null` — testar o domain service isoladamente, sem banco
- [ ] **Unitário** (`GeneratePreventionScheduleWorker`): chamar worker com OS válida → `PreventionDomainService` chamado uma vez com a OS correta; resultado passado para `IPreventionScheduleRepository.upsert()`
- [ ] **Integração**: encerrar OS com equipamento de `prevention_days = 90` → schedule criado no banco com `due_date` correto; encerrar segunda OS do mesmo `(client_id, equipment_id)` → `due_date` atualizado sem duplicata
- [ ] **Integração**: encerrar OS sem equipamento vinculado → nenhum schedule criado
- [ ] **Integração**: job falha → retry executado; após 3 falhas, entra na dead letter queue
- [ ] `source_order_id` aponta para a OS que originou o schedule

---

### US-013 · Histórico de OS por cliente

**Como** gestor
**Quero** ver todas as OS de um cliente em ordem cronológica
**Para que** eu tenha contexto completo antes de um novo atendimento

**Critérios de aceite:**

- Ficha do cliente exibe histórico de OS com: tipo, status, técnico, data de abertura e encerramento
- Filtro por status (abertas / concluídas / canceladas)
- Clique em OS abre detalhes completos
- Histórico paginado (20 por página)

**Atividades:**

_Backend_

- [ ] Endpoint `GET /clients/{id}/orders?status=&page=` — paginado (20 por página), ordenado por `opened_at DESC`
- [ ] Filtro `status` aceita valor único ou múltiplos separados por vírgula
- [ ] Response inclui: `service_type.name`, `status`, `assigned_to.name`, `opened_at`, `closed_at`
- [ ] Total de registros retornado no header `X-Total-Count` para paginação no frontend

_Frontend (web)_

- [ ] Seção "Histórico de OS" na ficha do cliente com tabs: Todas / Abertas / Concluídas / Canceladas
- [ ] Cada linha: tipo, status badge colorido, técnico, data abertura e encerramento
- [ ] Clique na linha navega para `/orders/{id}` (tela de detalhes da OS)
- [ ] Paginação: "Carregar mais" ou navegação numérica com `?page=N` na URL

_Testes_

- [ ] Histórico retorna apenas OS do cliente correto dentro do tenant correto
- [ ] Filtro `status=done` exclui OS `open` e `cancelled` da resposta
- [ ] Paginação: página 2 retorna itens 21–40 na ordem correta

---

### US-014 · Desfazer encerramento de OS

**Como** técnico
**Quero** reabrir uma OS encerrada por engano
**Para que** eu corrija o erro sem precisar abrir uma nova OS

**Critérios de aceite:**

- Dentro de 5 segundos do encerramento: toast com botão "Desfazer" reverte status para `in_progress`
- Após 5 segundos: opção "Reabrir OS" disponível no menu da OS, requer confirmação
- Reabertura registra no histórico: `reopened_at` e usuário que reabriu
- `PREVENTION_SCHEDULE` gerado pelo encerramento é cancelado (`status = 'cancelled'`) ao reabrir

**Atividades:**

_Backend_

- [ ] Migration: adicionar colunas `reopened_at` (timestamptz nullable) e `reopened_by` (uuid nullable FK para USER) em `SERVICE_ORDER`
- [ ] Endpoint `PATCH /service-orders/{id}/reopen` — disponível para OS com `status = 'done'` a qualquer momento
- [ ] Lógica: `status = 'in_progress'`, `reopened_at = now()`, `reopened_by = userId`, limpar `closed_at` e `closed_by`
- [ ] Cancelar schedule gerado: `UPDATE prevention_schedule SET status = 'cancelled' WHERE source_order_id = ? AND status = 'pending'`
- [ ] `PATCH /reopen` em OS com `status != 'done'` retorna 422

_Frontend (web/mobile)_

- [ ] Toast de 5 segundos após marcar done: "OS concluída. [Desfazer]" — toque/clique chama `PATCH /reopen` diretamente
- [ ] Após 5 segundos: opção "Reabrir OS" no menu de ações (...) da OS com modal de confirmação antes de executar
- [ ] Após reabertura: badge de status atualiza para `in_progress` sem reload

_Testes_

- [ ] Reabrir OS com `status = 'done'` → status `in_progress`, `reopened_at` e `reopened_by` preenchidos
- [ ] Reabrir OS cancela o `PREVENTION_SCHEDULE` com `source_order_id` correspondente
- [ ] Reabrir OS com `status = 'open'` retorna 422

---

## Épico 5 — Dashboard e visão de urgências

### US-015 · Dashboard de urgências do gestor

**Como** gestor
**Quero** ver ao abrir o sistema o que precisa de atenção imediata
**Para que** eu priorize meu dia em menos de 10 segundos

**Critérios de aceite:**

- Três métricas em destaque no topo: "OS em aberto hoje", "Preventivas vencendo em 7 dias", "Concluídas este mês"
- Lista de OS em andamento com barra colorida lateral de urgência (vermelho/amarelo/verde)
- Lista de preventivas vencendo em 7 dias com contador de dias e cor correspondente
- Atualização em tempo real ao mudar status de qualquer OS (sem reload de página)

**Atividades:**

_Backend_

- [ ] Endpoint `GET /dashboard/summary` retornando:
  - `open_today`: OS com `opened_at::date = today` e `status IN ('open', 'in_progress')`
  - `prevention_due_7days`: count de `PREVENTION_SCHEDULE` com `due_date <= today + 7` e `status = 'pending'`
  - `closed_month`: OS com `closed_at >= início do mês atual`
- [ ] Endpoint `GET /dashboard/orders` — OS em aberto com campo calculado `urgency_level`:
  - `'red'`: OS sem `updated_at` por mais de 24h, ou `scheduled_at < now()`
  - `'yellow'`: `scheduled_at` hoje ou amanhã
  - `'green'`: em andamento dentro do prazo
- [ ] Endpoint `GET /dashboard/preventions` — schedules com `due_date <= today + 7` e `status = 'pending'`, com campo `days_until_due = due_date - today`
- [ ] SSE endpoint `GET /dashboard/events` — stream no canal `dashboard:{tenantId}` emitindo evento ao mudar status de qualquer OS

_Frontend (web)_

- [ ] Três cards de métrica no topo com número grande e label descritivo
- [ ] Lista de OS com barra colorida lateral (classe CSS por `urgency_level`), ordenada por urgência decrescente
- [ ] Lista de preventivas com contador "Vence em X dias" e cor correspondente
- [ ] Conexão SSE client-side: ao receber `order_updated`, refetch dos endpoints de dashboard sem reload

_Testes_

- [ ] OS aberta há 25 horas sem movimentação retorna `urgency_level = 'red'`
- [ ] Schedule com `due_date = today + 3` aparece na lista com `days_until_due = 3`
- [ ] Evento SSE emitido após mudança de status em qualquer OS do tenant

---

### US-016 · Visão de OS do técnico no app mobile

**Como** técnico em campo
**Quero** ver apenas minhas OS do dia em cards grandes e claros
**Para que** eu organize meu trabalho sem usar o painel completo do gestor

**Critérios de aceite:**

- Lista filtrada por `assigned_to = meu ID` e `scheduled_at = hoje`
- Cada card: nome do cliente, tipo de serviço, horário agendado e barra de cor de urgência
- Botão "Abrir nova OS" destacado no bottom da tela
- Toque no card abre detalhes: endereço do cliente (com link para Maps), descrição e campo para atualizar status
- Layout 100% mobile-first: botões ≥ 48px, fontes ≥ 14px, sem tabelas

**Atividades:**

_Backend_

- [ ] Endpoint `GET /orders/my-day?date=YYYY-MM-DD` — filtra `assigned_to = userId` do JWT e `scheduled_at::date = date`
- [ ] Response inclui: `client.name`, `client.phone`, `client.address`, `service_type.name`, `scheduled_at`, `urgency_level`
- [ ] Endpoint `PATCH /service-orders/{id}/status` reutilizado (já existente em US-011)

_Frontend (mobile)_

- [ ] Tela inicial do técnico: lista de cards para o dia; data selecionável no topo (default: hoje)
- [ ] Card: nome do cliente, tipo, horário, barra de urgência colorida (altura mínima 80px, botões ≥ 48px, fontes ≥ 14px)
- [ ] Toque no card → tela de detalhes: endereço com deep link `maps://` (Google Maps / Apple Maps), descrição, botões de status
- [ ] FAB "Nova OS" fixo no bottom com ícone + (≥ 48px)
- [ ] Sem tabelas em nenhuma tela — apenas cards e listas verticais

_Testes_

- [ ] Técnico só vê OS com `assigned_to = seu ID` (RLS por papel)
- [ ] Toque no endereço abre aplicativo de mapas nativo com o endereço correto
- [ ] Layout testado em iPhone SE (375px) e Android com tela de 360px

---

### US-017 · Filtros e busca de OS

**Como** gestor
**Quero** filtrar e buscar OS por cliente, técnico, status e período
**Para que** eu encontre qualquer atendimento rapidamente

**Critérios de aceite:**

- Filtros: status, técnico atribuído, tipo de serviço, período (data de abertura)
- Busca por nome do cliente ou número da OS
- Combinação de múltiplos filtros simultaneamente
- Resultados atualizados em tempo real enquanto digita (debounce 300ms)
- Estado dos filtros persistido na URL (compartilhável e navegável com botão voltar)

**Atividades:**

_Backend_

- [ ] Endpoint `GET /service-orders?status=&assigned_to=&service_type_id=&date_from=&date_to=&q=&page=`
- [ ] Schema Zod de query params: `limit` máximo de 100 (nunca retornar mais que isso independente do que o cliente enviar); `page` mínimo de 1
- [ ] `q` busca por `client.name ILIKE` ou `service_order.id::text ILIKE`
- [ ] Filtros combinados com `AND`; paginado em 20 por página com `total` no response
- [ ] Índices compostos em `(tenant_id, status, assigned_to)` e `(tenant_id, service_type_id)` criados com `CREATE INDEX CONCURRENTLY`

_Frontend (web)_

- [ ] Barra de filtros acima da lista: checkboxes/dropdown de status, select de técnico, select de tipo, date range picker
- [ ] Campo de busca com debounce 300ms; lista atualiza enquanto digita
- [ ] Estado dos filtros serializado na URL: `?status=open&assigned_to=uuid&q=silva`
- [ ] Botão "Limpar filtros" com badge indicando quantidade de filtros ativos
- [ ] Botão "voltar" do browser restaura estado anterior dos filtros (URL driven)

_Testes_

- [ ] **Unitário**: `limit > 100` no query param é truncado para 100 — proteção contra abuso
- [ ] **Integração**: `status=open&assigned_to=uuid` retorna apenas OS abertas do técnico correto
- [ ] **Integração**: busca por nome de cliente não retorna resultados de outros tenants (RLS)

---

## Épico 6 — Funcionamento offline (mobile)

### US-018 · Consulta offline de OS atribuídas

**Como** técnico em campo sem sinal
**Quero** consultar minhas OS do dia e ver endereços dos clientes
**Para que** eu trabalhe normalmente mesmo sem internet

**Critérios de aceite:**

- App sincroniza OS do dia e dados dos clientes ao abrir com conexão
- Offline: lista de OS e ficha do cliente (nome, telefone, endereço) acessíveis sem conexão
- Indicador de status offline visível mas não intrusivo (banner discreto no topo)
- Dados offline válidos por 24 horas

**Atividades:**

_Frontend (mobile) — infraestrutura offline_

- [ ] Instalar e configurar `expo-sqlite` para persistência local estruturada
- [ ] Ao abrir o app com conexão: buscar `GET /orders/my-day` + dados dos clientes vinculados e persistir em SQLite com `cached_at = now()`
- [ ] Tabelas locais: `cached_orders` e `cached_clients` com todos os campos necessários para uso offline
- [ ] Camada de abstração de dados: funções que leem de SQLite quando `NetInfo.isConnected = false`, da API quando online
- [ ] TTL de 24 horas: ao carregar do cache, verificar `cached_at + 24h`; se expirado, exibir aviso de dados possivelmente desatualizados
- [ ] Detector de conectividade: `@react-native-community/netinfo` monitorando mudanças em tempo real
- [ ] Banner offline (altura máx 36px, cor neutra): "Offline — dados de {hora da última sincronização}"
- [ ] Banner desaparece automaticamente ao reconectar

_Testes_

- [ ] Ativar modo avião após sync → OS do dia e ficha do cliente acessíveis com dados corretos
- [ ] Cache com mais de 24h exibe aviso de dados possivelmente desatualizados
- [ ] Banner offline aparece e desaparece ao alternar conectividade

---

### US-019 · Atualização de status offline

**Como** técnico em campo sem sinal
**Quero** atualizar o status de uma OS mesmo sem internet
**Para que** eu registre a conclusão na hora, sem esperar sinal

**Critérios de aceite:**

- Mudanças de status realizadas offline são enfileiradas localmente
- Ao reconectar, as mudanças são sincronizadas automaticamente em background
- Toast de confirmação: "X ações sincronizadas" após reconexão
- Conflito (gestor alterou a mesma OS enquanto offline): ação mais recente do técnico prevalece, log de conflito registrado

**Atividades:**

_Frontend (mobile)_

- [ ] Tabela `pending_actions` no SQLite: `id`, `order_id`, `new_status`, `occurred_at`, `synced` (boolean)
- [ ] Mudança de status offline: atualiza SQLite local imediatamente (UX responsiva) + insere em `pending_actions`
- [ ] Listener de reconexão (`NetInfo`): ao conectar, processar `pending_actions` em ordem de `occurred_at`
- [ ] Para cada ação pendente: chamar `PATCH /service-orders/{id}/status` com header `X-Offline-Occurred-At: {occurred_at}`
- [ ] Marcar `synced = true` após sucesso; toast "X ações sincronizadas com sucesso" ao final
- [ ] Tratamento de conflito (409 da API): exibir aviso discreto "OS {id} foi alterada — sua versão foi aplicada"

_Backend_

- [ ] Endpoint `PATCH /service-orders/{id}/status` aceita header `X-Offline-Occurred-At`
- [ ] Lógica de conflito: se `service_order.updated_at > X-Offline-Occurred-At`, registrar em `CONFLICT_LOG` e aplicar status do técnico (técnico prevalece)
- [ ] Migration: tabela `CONFLICT_LOG` com `order_id`, `technician_action`, `technician_occurred_at`, `conflicting_value`, `created_at`

_Testes_

- [ ] 3 mudanças de status offline → após reconexão, todas aplicadas na ordem de `occurred_at`
- [ ] Conflito: gestor cancela OS enquanto técnico a conclui offline → status `done` após sync, conflito registrado em `CONFLICT_LOG`
- [ ] `synced = true` marcado corretamente em `pending_actions` após sync bem-sucedido

---

## Épico 7 — Onboarding guiado

### US-020 · Dados de exemplo no primeiro acesso

**Como** novo usuário
**Quero** ver o sistema já preenchido com dados de exemplo ao fazer meu primeiro login
**Para que** eu entenda o produto antes de qualquer configuração

**Critérios de aceite:**

- Dashboard com 3 clientes fictícios, 4 OS abertas em status variados e 2 preventivas vencendo
- Banner no topo: "Você está vendo dados de exemplo. Adicione seu primeiro cliente real para começar."
- Dados de exemplo removidos automaticamente quando o usuário cria o primeiro registro real de cada tipo
- Dados de exemplo nunca aparecem em relatórios nem exportações

**Atividades:**

_Backend_

- [ ] Job BullMQ `seed-example-data` (disparado em US-001 após criação do tenant): inserir com `is_example = true`:
  - 3 clientes fictícios com nomes e telefones realistas
  - 4 OS com status variados: 1 `open`, 2 `in_progress`, 1 `done` (com tipos de serviço de exemplo)
  - 2 `PREVENTION_SCHEDULE` com `due_date` nos próximos 5 e 7 dias, `status = 'pending'`
- [ ] Job `cleanup-example-data` disparado progressivamente por evento:
  - `first_real_client_created` → remover clientes de exemplo
  - `first_service_order_created` → remover OS de exemplo
- [ ] Todos os endpoints de relatório e exportação filtram `is_example = false` por padrão (cláusula adicionada no repositório base)
- [ ] Endpoint `GET /tenants/me` inclui flag `has_example_data` para controle do banner

_Frontend (web)_

- [ ] Banner azul-claro no topo do dashboard enquanto `has_example_data = true`: "Você está vendo dados de exemplo. Adicione seu primeiro cliente real para começar."
- [ ] Botão de ação no banner leva direto ao modal de novo cliente
- [ ] Banner desaparece automaticamente após `first_real_client_created` sem precisar recarregar a página

_Testes_

- [ ] Dados de exemplo não aparecem em `GET /dashboard/summary` (contadores zerados para tenant novo sem dados reais)
- [ ] Criar primeiro cliente real → clientes de exemplo removidos; banner desaparece
- [ ] Dados de exemplo com `is_example = true` excluídos de relatórios e exportações

---

### US-021 · Banners de progresso do onboarding

**Como** novo usuário
**Quero** ser guiado passo a passo pelas ações mais importantes
**Para que** eu chegue ao momento 'aha' sem precisar de suporte

**Critérios de aceite:**

- Sequência de 4 banners contextuais ativados por eventos de ativação
- Cada banner tem botão de ação direta e botão "Pular"
- Progresso de onboarding visível como barra no topo (passos 1/4, 2/4...)
- Banners não reaparecem após dispensados

**Atividades:**

_Backend_

- [ ] Migration: tabela `ONBOARDING_PROGRESS` com `tenant_id`, flags `step1_done` a `step4_done` (boolean), e `dismissed_steps` (jsonb array)
- [ ] Endpoint `GET /onboarding/status` — retorna etapa atual ativa e steps dispensados
- [ ] Endpoint `POST /onboarding/dismiss/{step}` — marca step como dispensado no `dismissed_steps`
- [ ] Os eventos de ativação em US-023 atualizam os flags de `ONBOARDING_PROGRESS` automaticamente

_Frontend (web)_

- [ ] Componente `OnboardingBanner` renderizado condicionalmente no topo do dashboard
- [ ] 4 banners sequenciais com texto, CTA direto e botão "Pular":
  1. "Cadastre seu primeiro cliente real" → abre modal de novo cliente
  2. "Abra uma OS para este cliente" → abre modal de nova OS
  3. "Configure quando este serviço deve ser repetido" → navega para `/settings/service-types`
  4. "Conclua a OS para ver a preventiva gerada automaticamente" → abre OS mais recente
- [ ] Barra de progresso no topo: segmentos coloridos com texto "Passo X de 4"
- [ ] Clicar "Pular" chama `POST /onboarding/dismiss/{step}` e avança para o próximo banner
- [ ] Banner não reaparece após dispensado (estado persistido via API)

_Testes_

- [ ] Após `first_real_client_created`: step 1 marcado como `done`, banner 2 exibido
- [ ] Clicar "Pular" no step 2 → step 2 dispensado, step 3 não exibido até evento correspondente
- [ ] Banner não reaparece após reload da página

---

### US-022 · E-mail de boas-vindas com vídeo

**Como** novo usuário
**Quero** receber um e-mail de boas-vindas com orientações claras
**Para que** eu saiba o que fazer nos primeiros dias

**Critérios de aceite:**

- E-mail disparado imediatamente após cadastro
- Conteúdo: link para vídeo de 90 segundos mostrando o fluxo principal
- Link direto para o dashboard sem precisar fazer login novamente (token de sessão na URL com validade de 24h)
- Sequência de ativação iniciada: 7 e-mails em 14 dias, cada um ativado por evento de progresso

**Atividades:**

_Backend_

- [ ] Template de e-mail HTML criado com React Email (Resend): saudação com nome do usuário e empresa, link para vídeo, botão "Acessar meu painel" com token de 24h
- [ ] Migration: tabela `SESSION_TOKEN` com `token` (UUID), `user_id`, `expires_at = now() + 24h`, `used_at` (nullable)
- [ ] Endpoint `GET /auth/session-token/{token}` — valida token não expirado e não usado; retorna JWT completo; marca `used_at`; redireciona para `/dashboard`
- [ ] Token expirado ou já usado retorna 410 Gone com página de expiração e link para `/login`
- [ ] Job BullMQ `send-welcome-email` disparado após criação de tenant: gera token de sessão + envia e-mail via Resend
- [ ] Sequência de 7 e-mails: jobs agendados com `delay` correspondente ao evento de progresso (D+2, D+4, D+7, D+9, D+11, D+13, D+14); cada job verifica o evento ativador antes de enviar

_Testes_

- [ ] E-mail enviado com conteúdo correto após cadastro (mock do Resend no CI com asserção de payload)
- [ ] Token de sessão de 24h autentica usuário em `/dashboard` sem login
- [ ] Token expirado retorna 410 com mensagem clara

---

## Épico 8 — Rastreamento de eventos de ativação

### US-023 · Instrumentação de eventos críticos

**Como** produto
**Quero** registrar os 8 eventos de ativação de cada usuário
**Para que** a equipe saiba onde cada tenant está no funil e intervenha quando necessário

**Critérios de aceite:**

- 8 eventos rastreados: `first_login`, `prevention_feature_viewed`, `first_real_client_created`, `first_service_order_created`, `prevention_rule_configured`, `team_member_invited`, `first_service_order_closed`, `trial_converted_to_paid`
- Cada evento registra: `tenant_id`, `user_id`, `event_name`, `occurred_at`, metadados relevantes
- Painel interno lista tenants com tempo desde cada evento
- Alerta automático: tenant em E3 sem chegar em E5 em 72 horas → notificação para o fundador

**Atividades:**

_Backend_

- [ ] Migration: tabela `ACTIVATION_EVENT` com `id`, `tenant_id`, `user_id`, `event_name`, `occurred_at`, `metadata` (jsonb)
- [ ] Serviço `ActivationService.track(tenantId, userId, eventName, metadata)` — usado em todos os pontos abaixo
- [ ] Instrumentação dos 8 eventos nos pontos corretos:
  - `first_login` → middleware de auth no primeiro request bem-sucedido do tenant
  - `prevention_feature_viewed` → `GET /service-types/{id}` quando tipo tem `prevention_days != null`
  - `first_real_client_created` → `ClientService.create()` após primeiro cliente com `is_example = false`
  - `first_service_order_created` → `OrderService.create()` após primeira OS com `is_example = false`
  - `prevention_rule_configured` → `ServiceTypeService.update()` quando `prevention_days` é definido pela primeira vez no tenant
  - `team_member_invited` → `InviteService.create()`
  - `first_service_order_closed` → `OrderService.updateStatus()` quando `status → done` pela primeira vez
  - `trial_converted_to_paid` → webhook Stripe `customer.subscription.created`
- [ ] Painel interno (rota protegida por `role = 'internal_admin'`): `GET /internal/activation-funnel` — lista todos os tenants com `tenant_name`, `created_at` e `occurred_at` de cada evento (null se ainda não disparado)
- [ ] Job CRON diário `activation-alert` às 9h: buscar tenants onde `first_real_client_created` foi disparado mas `prevention_rule_configured` não existe e `first_real_client_created.occurred_at < now() - 72h`
- [ ] Notificação do alerta via webhook para Slack ou WhatsApp do fundador com `tenant_name`, `created_at` e link para painel interno

_Testes_

- [ ] Todos os 8 eventos registrados ao completar o fluxo de onboarding do início ao fim
- [ ] `first_real_client_created` não é disparado para clientes com `is_example = true`
- [ ] Alerta D+72 disparado corretamente para tenant no estágio correto (E3 sem E5)
- [ ] Painel interno retorna dados de todos os tenants sem vazar dados entre eles

---

### US-047 · Controle de funcionalidades por feature flag

**Como** administrador da plataforma ManutençãoPRO
**Quero** ativar e desativar funcionalidades por tenant, usuário ou globalmente
**Para que** eu possa fazer rollouts graduais, oferecer betas e reverter problemas em produção sem novo deploy

**Critérios de aceite:**

- Administrador da plataforma pode criar flags com nome, descrição e estado padrão (enabled/disabled)
- Cada flag pode ter escopo: `GLOBAL` | `PER_TENANT` | `PER_USER`
- Flag com escopo `PER_TENANT` aceita lista explícita de `tenant_id` habilitados; tenants não listados recebem o valor padrão da flag
- Flag com escopo `PER_USER` aceita lista de `user_id`; demais usuários recebem o valor do tenant ou global
- Gestor de cada tenant pode visualizar quais flags estão ativas para o seu tenant (somente leitura — não altera flags)
- Backend retorna 403 imediatamente se a feature flag estiver desligada para o tenant da requisição (não chega ao use case)
- Frontend **remove do DOM** os elementos de UI vinculados a uma flag desligada (não apenas `display:none` — previne feature leak via DevTools)
- Alteração de uma flag propaga em ≤ 5 segundos sem reiniciar o servidor (cache invalidado via Redis pub/sub)
- Toda alteração de flag é auditada: registra quem alterou, quando e o estado anterior

**Notas técnicas:**

- Tabela `FEATURE_FLAG` e `FEATURE_FLAG_OVERRIDE` (overrides por tenant/user) no schema Prisma; ambas fora do RLS — acesso via service role interno, nunca via tenant token
- SDK gerado como `packages/feature-flags/` e consumido tanto pelo backend (NestJS guard) quanto pelo frontend (React hook)
- Precedência de avaliação: `USER > TENANT > GLOBAL`; flag inexistente retorna `false`
- Estratégia de cache: `Redis HSET tenant:{id}:flags flag-key 1`; TTL de 60s com invalidação antecipada via `PUBLISH flags:invalidate tenant:{id}`
- Nomes das flags em `config/constants.ts` como `FEATURE_FLAGS` const — nunca strings literais espalhadas no código

**Atividades:**

_Backend_

- [ ] Migration: criar tabelas `FEATURE_FLAG` (`key`, `description`, `scope`, `enabled_by_default`) e `FEATURE_FLAG_OVERRIDE` (`flag_key`, `tenant_id` nullable, `user_id` nullable, `enabled`)
- [ ] Criar entidades `FeatureFlag` e `FeatureFlagOverride` em `src/domain/entities/` — sem imports de Prisma; domínio puro
- [ ] Criar interface `IFeatureFlagRepository` em `src/domain/ports/`
- [ ] Implementar `EvaluateFeatureFlagUseCase` em `src/application/use-cases/`: recebe `{ flagKey, tenantId, userId }`, avalia precedência `USER > TENANT > GLOBAL` e retorna `boolean`
- [ ] Implementar `PrismaFeatureFlagRepository` em `src/infrastructure/`
- [ ] Implementar `FeatureFlagGuard` usando `EvaluateFeatureFlagUseCase`; retorna 403 com `FeatureDisabledError extends DomainError` (httpStatus 403, code `'FEATURE_DISABLED'`)
- [ ] Decorator `@RequiresFlag(key: string)` aplicado ao nível do controller; lido pelo guard via `Reflector`
- [ ] Endpoint `GET /feature-flags/me` → retorna mapa `{ [key]: boolean }` para o tenant+usuário autenticado (lido do cache Redis)
- [ ] Endpoints admin `POST /admin/feature-flags` e `PATCH /admin/feature-flags/:key/overrides` — protegidos por role `platform_admin` (fora do tenant guard)
- [ ] Publicar evento `flags:invalidate` no Redis ao salvar override; subscriber invalida cache do tenant afetado
- [ ] Adicionar `FEATURE_FLAGS` em `config/constants.ts` com as keys tipadas como `const`

_Frontend (web)_

- [ ] Criar `FeatureFlagContext` que carrega `GET /feature-flags/me` no bootstrap da sessão e popula `Map<string, boolean>`
- [ ] Hook `useFeatureFlag(key: FeatureFlagKey): boolean` — lê do contexto, sem fetch adicional por render
- [ ] Componente `<FeatureGuard flagKey="...">` que remove filhos do DOM quando a flag está desligada
- [ ] Página `/settings/features` (visível para role `admin` do tenant): lista flags habilitadas para o tenant (somente leitura)

_Testes_

- [ ] **Unitário** (`EvaluateFeatureFlagUseCase`): usar `InMemoryFeatureFlagRepository`; cobrir precedência `USER > TENANT > GLOBAL`; flag inexistente retorna `false`
- [ ] **Unitário** (`FeatureFlagGuard`): flag desligada → 403; flag ligada → chama handler; flag inexistente → 403
- [ ] **Integração**: criar flag global `false`, criar override de tenant `true`, avaliar — confirmar que tenant com override recebe `true`
- [ ] **Integração (isolamento)**: override criado para tenant A não vaza para tenant B
- [ ] **Integração (cache)**: alterar override invalida cache Redis; próxima leitura reflete novo valor em ≤ 5s

**Lições aprendidas (QA):**

- (a preencher após a primeira execução)

---

## Definição de pronto (DoD) — Fase 1

Toda história está pronta quando:

**Código e arquitetura**

- [ ] Lógica de negócio concentrada em use cases e domain services — controllers só recebem e delegam; repositórios só persistem e recuperam
- [ ] Nenhuma lógica de domínio duplicada — se a mesma regra existe em dois lugares, extrair para um service compartilhado antes de fazer merge
- [ ] Constantes de configuração (nomes de fila, eventos) referenciadas de `config/constants.ts` — nenhuma string literal de nome de fila ou evento no código
- [ ] Erros de domínio tipados (`DomainError`) — nenhum `throw new Error(...)` genérico em use cases ou domain services
- [ ] Schemas Zod definidos em `packages/shared/schemas/` e reutilizados por NestJS e frontend — nenhum schema duplicado

**Testes (pirâmide 70/20/10)**

- [ ] Use cases cobertos por testes **unitários** com repositórios em memória (`InMemoryXRepository`) — sem banco real, execução < 1ms
- [ ] Repositórios Prisma cobertos por testes de **integração** com banco real (Postgres de teste ou SQLite em memória)
- [ ] Fluxos críticos E2E: pelo menos o caminho `abrir OS → encerrar → PREVENTION_SCHEDULE gerado` verificado via API HTTP real
- [ ] RLS verificado em teste de integração: query autenticada como tenant A não retorna dados do tenant B em nenhuma tabela nova

**Segurança e dados**

- [ ] Toda query de repositório recebe `tenantId` como parâmetro obrigatório — RLS no banco + validação na aplicação (defesa em profundidade)
- [ ] Parâmetros de paginação com `limit` máximo rígido (≤ 100) validado no schema Zod
- [ ] Nenhum segredo ou chave de API no código-fonte — variáveis de ambiente validadas no startup via `config/env.validation.ts`
- [ ] Migrations novas testadas em staging com dump real do banco antes de ir para produção; índices criados com `CREATE INDEX CONCURRENTLY`

**Pull request**

- [ ] PR com menos de 400 linhas de diff — se maior, dividir por camada (migration → domain → application → presentation)
- [ ] Título no imperativo descrevendo exatamente o que a mudança faz (ex: "Adiciona CloseOrderUseCase com geração automática de preventiva")
- [ ] Descrição inclui: o que mudou, por que mudou, como testar localmente
- [ ] Checklist do autor: sem `console.log`, sem TODO sem número de ticket, sem segredos hardcoded, migrations testadas em staging

**Produto**

- [ ] Código revisado em pull request com pelo menos 1 aprovação
- [ ] Funciona offline (mobile) para os fluxos marcados como offline-first
- [ ] Responsivo: testado em viewport de 375px (iPhone SE) e 1440px (desktop)
- [ ] Feedback visual implementado: loading, sucesso e erro para cada ação
- [ ] Evento de ativação correspondente instrumentado (quando aplicável)
- [ ] Sem regressão nos dados de exemplo (verificar que `is_example` não vaza em relatórios nem no dashboard)

---

## Sequência de desenvolvimento recomendada

```
Semanas 1–2    Infraestrutura base (Postgres RLS, Keycloak, NestJS, Railway + Vercel)
Semanas 3–4    E1 (US-001 a 003) + E2 (US-004 a 006) + E3 (US-007 a 008)
Semanas 5–7    E4 (US-009 a 014) ← épico mais crítico do produto inteiro
Semanas 8–9    E5 (US-015 a 017) + E7 (US-020 a 022)
Semanas 10–11  E6 (US-018 a 019) + E8 (US-023)
Semana 12      Buffer: bugs relatados pelos 20 tenants piloto + validação dos critérios de saída
```

---

## Estimativas de esforço

| Épico                       | Histórias        | Esforço estimado   |
| --------------------------- | ---------------- | ------------------ |
| 1 — Autenticação e tenant   | US-001 a US-003  | 5 dias             |
| 2 — Clientes e equipamentos | US-004 a US-006  | 4 dias             |
| 3 — Tipos de serviço        | US-007 a US-008  | 3 dias             |
| 4 — Ordem de serviço        | US-009 a US-014  | 8 dias             |
| 5 — Dashboard e visão       | US-015 a US-017  | 5 dias             |
| 6 — Offline mobile          | US-018 a US-019  | 4 dias             |
| 7 — Onboarding guiado       | US-020 a US-022  | 4 dias             |
| 8 — Eventos de ativação     | US-023           | 2 dias             |
| 9 — Feature flags           | US-047           | 3 dias             |
| **Total**                   | **24 histórias** | **~38 dias úteis** |

---

## Critérios de saída da Fase 1

| Métrica   | Critério                                                                                                          |
| --------- | ----------------------------------------------------------------------------------------------------------------- |
| NPS       | Média ≥ 40 com os 20 tenants beta, coletado via pesquisa no app no D+30                                           |
| Uso       | Taxa de abertura de OS por tenant ativo ≥ 5 por semana durante 2 semanas consecutivas                             |
| Retenção  | Churn de tenants beta < 10% no período de 3 meses (máximo 2 abandonos)                                            |
| Ativação  | Evento `prevention_rule_configured` disparado em ≥ 60% dos tenants beta                                           |
| Qualidade | Zero bugs críticos em produção (crash de app ou perda de dados) por 2 semanas consecutivas antes do lançamento V2 |

---

_ManutençãoPRO · Backlog Fase 1 · Abril 2026_
