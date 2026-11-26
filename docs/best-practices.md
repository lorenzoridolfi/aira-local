# Aira Plataform — Boas Práticas

Documento de referência para o desenvolvimento no monorepo `aira-plataform`.
Atualize sempre que uma decisão arquitetural for tomada e validada.

---

## 1. Estrutura do monorepo

```
aira-plataform/
├── apps/
│   ├── web/                            React 18 + Vite + TypeScript     (porta 5173)
│   ├── api-gateway/                    Fastify + TypeScript             (porta 3000)
│   ├── api-app/                        NestJS + TypeScript              (porta 3001)
│   ├── api-auth/                       NestJS + TypeScript              (porta 3002)
│   └── api-personas-sinteticas-quali-legacy/  FastAPI + Python (uv)            (porta 8000)
├── packages/
│   ├── tsconfig/                       Bases TypeScript compartilhadas
│   ├── eslint-config/                  Regras ESLint compartilhadas
│   ├── shared-types/                   DTOs/contratos TS entre apps
│   └── web/
│       ├── aira-ui/                    Componentes do design system (`@aira/ui`)
│       └── aira-design-tokens/         Tokens de design (`@aira/design-tokens`)
├── infra/
│   └── cdk/                            AWS CDK (deploy de staging/prod)
├── docker/                             Dockerfiles auxiliares (postgres, keycloak)
├── docs/                               Documentação (este arquivo)
└── docker-compose.yml                  Stack local completa
```

Responsabilidades por app:

- **web** — UI da plataforma. Consome **somente** o `api-gateway`. Nunca chama os backends diretamente.
- **api-gateway** — BFF / borda. Autenticação edge, rate limit, proxy/roteamento. Não tem regra de negócio.
- **api-auth** — Autenticação. Emite e renova tokens (Keycloak), orquestra Authorization Code Flow para SSO Google e provisiona papéis. Detalhes em [auth-flow.md](./auth-flow.md).
- **api-app** — API de negócio. Persistência, regras de domínio, casos de uso da plataforma.
- **api-personas-sinteticas-quali-legacy** — Serviços de IA / personas sintéticas (Python/FastAPI). Consumido pelo gateway via `/api/personas/*`.

---

## 2. Convenções de nomenclatura

### TypeScript

| Tipo                | Convenção                                                        | Exemplo                          |
| ------------------- | ---------------------------------------------------------------- | -------------------------------- |
| Arquivos            | `kebab-case.ts`                                                  | `user-repository.ts`             |
| Classes / Tipos     | `PascalCase`                                                     | `UserRepository`, `HealthStatus` |
| Funções e variáveis | `camelCase`                                                      | `getUserById`                    |
| Constantes globais  | `SCREAMING_SNAKE_CASE`                                           | `MAX_PAGE_SIZE`                  |
| Enums               | `PascalCase` (membros também)                                    | `OrderStatus.Pending`            |
| Interfaces vs types | `interface` para objetos extensíveis; `type` para uniões/utility |
| Imports de tipo     | `import type { ... }` (regra do ESLint)                          |                                  |

### Python (api-personas-sinteticas-quali-legacy)

| Tipo                | Convenção              | Exemplo           |
| ------------------- | ---------------------- | ----------------- |
| Arquivos / módulos  | `snake_case.py`        | `user_service.py` |
| Classes             | `PascalCase`           | `UserService`     |
| Funções e variáveis | `snake_case`           | `get_user_by_id`  |
| Constantes          | `SCREAMING_SNAKE_CASE` | `MAX_PAGE_SIZE`   |

---

## 3. Arquitetura por camadas (api-app)

Aplicar Clean Architecture quando a complexidade justificar (CRUD trivial não precisa).

```
src/
├── domain/         # Entidades, value objects, regras puras. ZERO frameworks.
├── application/    # Use cases. Dependem APENAS de interfaces (ports).
├── infrastructure/ # Adapters: Prisma, HTTP clients, filas, Keycloak.
└── presentation/   # Controllers Nest. Recebem, delegam, retornam.
```

Regras:

- `domain/` não importa nada de `@nestjs/*`, Prisma ou bibliotecas externas.
- `application/` define **ports** (interfaces) consumidas; quem implementa vive em `infrastructure/`.
- `infrastructure/repositories/*` apenas persiste/recupera. **Sem** lógica de negócio.
- `presentation/controllers/*` zero lógica de negócio. Só validação de input + chamada de use case.

---

## 4. Erros tipados

Erros de negócio **não** lançam `Error` genérico. Use uma hierarquia tipada:

```typescript
// src/domain/errors/domain-error.ts
export abstract class DomainError extends Error {
  abstract readonly code: string;
  abstract readonly httpStatus: number;
}

export class NotFoundError extends DomainError {
  readonly code = 'NOT_FOUND';
  readonly httpStatus = 404;
}

export class ValidationError extends DomainError {
  readonly code = 'VALIDATION_ERROR';
  readonly httpStatus = 422;
}
```

Um exception filter do Nest converte `DomainError` em resposta HTTP padronizada.
Erros não esperados viram 500 e são logados com stack completa.

No Python (api-personas-sinteticas-quali-legacy), análogo: subclasses de uma `DomainError` própria e handler global do FastAPI.

---

## 5. Validação de variáveis de ambiente

**Obrigatório** validar no startup. Falhar rápido é melhor que comportamento estranho em produção.

- **TS apps**: `src/config/env.ts` com schema **zod**, `process.exit(1)` se inválido.
- **Python (api-personas-sinteticas-quali-legacy)**: `app/config/settings.py` com `pydantic-settings`.

Nenhum app deve ler `process.env.X` diretamente fora de `config/env.ts`.

---

## 6. Logging — padronizado para CloudWatch

Todos os serviços emitem logs em **JSON estruturado em stdout** com os mesmos campos base:

```json
{
  "timestamp": "2026-04-13T22:09:36.464Z",
  "level": "info",
  "service": "api-gateway",
  "msg": "request completed",
  "req": { "id": "...", "method": "GET", "url": "/health" },
  "res": { "statusCode": 200 },
  "responseTime": 1.2
}
```

Implementação por app:

- **api-gateway** (Fastify): `pino` nativo do Fastify com `formatters.level` + `timestamp` ISO.
- **api-auth** (NestJS): `nestjs-pino` com a mesma config.
- **api-app** (NestJS): `nestjs-pino` com a mesma config.
- **api-personas-sinteticas-quali-legacy** (FastAPI): `python-json-logger` em [logging_config.py](../apps/api-personas-sinteticas-quali-legacy/app/logging_config.py).

O **CloudWatch Logs Agent** (ou Fluent Bit em containers) coleta `stdout` sem transformação.
**Não** logue PII, senhas, tokens ou conteúdo de payloads sensíveis.

---

## 7. Pirâmide de testes (70/20/10)

| Tipo       | % da suite | Onde                                              | Acesso a recursos externos        |
| ---------- | ---------- | ------------------------------------------------- | --------------------------------- |
| Unitários  | ~70%       | `*.spec.ts` / `tests/test_*.py` ao lado do código | **Nenhum** — usar fakes/in-memory |
| Integração | ~20%       | `*.integration.spec.ts` / `tests/integration/`    | Banco real (SQLite/Postgres test) |
| E2E        | ~10%       | `e2e/` na raiz do app                             | Stack completa via docker-compose |

Frameworks por app:

- **web**: Vitest + @testing-library/react (jsdom)
- **api-gateway**: Vitest + `app.inject()` do Fastify
- **api-auth**: Jest + @nestjs/testing + supertest
- **api-app**: Jest + @nestjs/testing + supertest
- **api-personas-sinteticas-quali-legacy**: pytest + httpx TestClient

Comandos:

```bash
pnpm test                                              # roda todos via Turbo
pnpm --filter web test
pnpm --filter api-gateway test
pnpm --filter api-auth test
pnpm --filter api-app test
pnpm --filter api-personas-sinteticas-quali-legacy test
```

Regras:

- Cubra happy path **e** cenários de erro.
- Teste comportamento, não implementação.
- Nunca `console.log` em testes que ficam no commit.
- Todo repositório novo deve ter teste de **isolamento** (tenant/org se aplicável).
- Nenhum teste depende da ordem dos demais.

---

## 8. Segurança

- Segredos via variável de ambiente, **nunca** no código ou git.
- Validação de input no backend com `zod` (TS) ou `pydantic` (Python). Frontend valida por DX, backend valida por segurança.
- Paginação com `limit ≤ 100` (rígido).
- Uploads validados por tipo MIME e tamanho **no backend**.
- Autenticação via Keycloak (realm `aira`); clients confidenciais (`aira-auth`, `aira-gateway`, `aira-admin-cli`) usam client secret; `aira-web` é public client SPA com PKCE.
- CORS: `CORS_ORIGIN` específico em produção, nunca `*`.

---

## 9. Padrão de PR

- Título no **imperativo**, em português ou inglês, ≤ 70 caracteres. Ex: `add proxy de api-personas-sinteticas-quali-legacy no gateway`.
- PR ≤ 400 linhas alteradas. Acima disso, quebre por camada/feature.
- Descrição deve responder: **o quê**, **por quê**, **como testar**.
- Sem `console.log`, sem TODO sem ticket, sem código morto.
- Build, lint, typecheck e testes passando antes de pedir review.

---

## 10. Comandos úteis

```bash
# desenvolvimento local
pnpm dev                                    # turbo dev em paralelo (todos)
pnpm --filter <app> dev                     # só um app

# qualidade
pnpm typecheck && pnpm lint && pnpm test

# stack completa em containers
docker compose up -d --build
docker compose logs -f api-gateway

# limpeza
pnpm clean
docker compose down -v                      # remove volumes (perde dados do postgres)
```

---

## 11. Quando atualizar este documento

- Decidiu adotar uma nova lib transversal (logger, ORM, HTTP client) → registre.
- Mudou convenção de nomenclatura ou arquitetura → registre.
- Adicionou um padrão de teste novo → registre.
- Removeu uma prática listada aqui → remova daqui também.

Manter este arquivo verdadeiro é responsabilidade de quem faz o PR.
