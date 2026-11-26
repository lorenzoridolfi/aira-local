# Email Template Management — Specification

## Problem Statement

A plataforma AIRA possui ~30 cenários de e-mail transacional documentados em `docs/planning/email-templates-automaticos.md`. O admin "Envios de e-mail" em `/settings?tab=invite-template` já tem UI completa — editor TipTap, locale switcher, acordeões por categoria — mas tudo persiste em `localStorage` sem backend real. Não há como salvar customizações, pausar cenários ou criar novos sem perder os dados ao limpar o browser.

## Goals

- [ ] Admin MJV consegue listar, pausar/reativar e deletar cenários de e-mail
- [ ] Admin MJV consegue criar cenários custom com ID e label próprios
- [ ] Admin MJV consegue editar subject, body e CTA de qualquer cenário por locale (PT-BR / EN / ES)
- [ ] Admin MJV consegue resetar um cenário editado para o copy default do catálogo
- [ ] Frontend conectado à API real, sem uso de `localStorage` para persistência

## Out of Scope

| Feature | Motivo |
|---|---|
| Motor de renderização de variáveis (`{{nome}}`) no envio | Já existe inline em `ses-mailer.client.ts`; fora desta feature |
| Autenticação/autorização dos endpoints | Guard MJV-admin já existe; apenas aplica |
| Preview HTML renderizado do e-mail | UI já tem preview; sem alterações nesta feature |
| Histórico de versões de templates | Complexidade desnecessária para MVP |
| Envio de e-mail em si | Apenas gestão de templates; envio é responsabilidade dos use cases de cada domínio |

---

## Decisão Arquitetural — Persistência

`api-auth` não possui banco de dados relacional (usa apenas Redis + Keycloak). Os modelos `EmailScenario` e `EmailMessage` serão adicionados ao schema Prisma de `api-app` (`apps/api-app/prisma/schema.prisma`), pois é onde está o banco PostgreSQL já configurado.

Os endpoints REST ficarão em `api-app` (não em `api-auth`), seguindo o padrão do monorepo onde `api-app` é o app principal de CRUD.

**Justificativa:** templates de e-mail são dados da plataforma (não dados de autenticação). Colocar em `api-app` evita adicionar Prisma a `api-auth`, mantendo a separação de responsabilidades.

---

## Entidades de Domínio

### EmailScenario

Representa um cenário de envio de e-mail (ex.: `auth.password.reset`).

| Campo | Tipo | Regras |
|-------|------|--------|
| `id` | `string` | PK; formato `[a-z0-9._-]+`; max 32 chars; único global |
| `label` | `string` | Nome legível para UI |
| `section` | `'notifications' \| 'security' \| 'billing' \| 'template'` | Categoria para agrupamento |
| `applicableProfiles` | `string[]` | `customer-admin`, `customer-member`, `mjv-admin`, `mjv-member` |
| `paused` | `boolean` | `false` por padrão; cenário pausado não dispara envio |
| `isCustom` | `boolean` | `false` para cenários do catálogo estático |
| `deletedAt` | `DateTime?` | Soft-delete para cenários estáticos; hard-delete para custom |

### EmailMessage

Override de copy editado pelo admin para um (scenarioId, locale) específico.

| Campo | Tipo | Regras |
|-------|------|--------|
| `scenarioId` | `string` | FK → EmailScenario.id |
| `locale` | `'pt-BR' \| 'en' \| 'es'` | Idioma |
| `subject` | `string` | Linha de assunto |
| `bodyHtml` | `string` | Corpo em HTML (gerado pelo TipTap) |
| `ctaLabel` | `string` | Label do botão CTA |
| `updatedAt` | `DateTime` | Auto-updated |
| PK | `(scenarioId, locale)` | Composta |

Se não houver override, `GET /admin/email-messages` retorna o copy default do seed.

---

## User Stories

### ETM-US-01 — Listar e filtrar cenários (P1) ⭐ MVP

**User Story:** Como admin MJV, quero ver a lista de cenários de e-mail organizados por categoria e perfil, para entender o que está ativo no sistema.

**Acceptance Criteria:**

1. WHEN admin chama `GET /admin/email-scenarios` THEN sistema SHALL retornar lista com todos os cenários não deletados
2. WHEN cenário tem override salvo para ao menos um locale THEN resposta SHALL incluir `hasOverride: true`
3. WHEN cenário está com `deletedAt` preenchido THEN não SHALL aparecer na lista
4. THEN resposta SHALL incluir campos: `id`, `label`, `section`, `applicableProfiles`, `paused`, `isCustom`, `hasOverride`

---

### ETM-US-02 — Pausar/reativar cenário (P1) ⭐ MVP

**User Story:** Como admin MJV, quero pausar um cenário, para que o sistema não envie esse e-mail enquanto estou revisando.

**Acceptance Criteria:**

1. WHEN admin chama `PATCH /admin/email-scenarios/:id` com `{ paused: true }` THEN sistema SHALL atualizar `paused=true` e retornar 200
2. WHEN admin chama `PATCH /admin/email-scenarios/:id` com `{ paused: false }` THEN sistema SHALL reativar e retornar 200
3. WHEN `id` não existe THEN sistema SHALL retornar 404

---

### ETM-US-03 — Deletar cenário (P1) ⭐ MVP

**User Story:** Como admin MJV, quero remover um cenário que não faz mais sentido, para manter o catálogo limpo.

**Acceptance Criteria:**

1. WHEN admin deleta cenário estático (`isCustom=false`) THEN sistema SHALL preencher `deletedAt` (soft-delete) e retornar 204
2. WHEN admin deleta cenário custom (`isCustom=true`) THEN sistema SHALL remover da base (hard-delete) e retornar 204
3. WHEN `id` não existe THEN sistema SHALL retornar 404

---

### ETM-US-04 — Criar cenário custom (P1) ⭐ MVP

**User Story:** Como admin MJV, quero criar um cenário com nome e categoria próprios, para e-mails específicos do meu contexto.

**Acceptance Criteria:**

1. WHEN admin cria com `id` válido e único THEN sistema SHALL persistir e retornar 201 com o cenário criado
2. WHEN `id` não segue o formato `[a-z0-9._-]+` (max 32) THEN sistema SHALL retornar `SCENARIO_ID_INVALID` (422)
3. WHEN `id` já existe THEN sistema SHALL retornar `SCENARIO_ID_TAKEN` (422)
4. WHEN `section` não é um dos 4 valores válidos THEN sistema SHALL retornar 422

---

### ETM-US-05 — Editar copy de mensagem (P1) ⭐ MVP

**User Story:** Como admin MJV, quero editar o subject, body e CTA de um cenário em um idioma, para personalizar o tom da comunicação.

**Acceptance Criteria:**

1. WHEN admin chama `PUT /admin/email-messages?scenario=X&locale=Y` com body válido THEN sistema SHALL upsert a mensagem e retornar 200
2. WHEN cenário `X` não existe THEN sistema SHALL retornar 404
3. WHEN locale não é `pt-BR`, `en` ou `es` THEN sistema SHALL retornar 422

---

### ETM-US-06 — Consultar mensagem editada (P1) ⭐ MVP

**User Story:** Como admin MJV (e como sistema de envio interno), quero consultar a mensagem atual de um cenário em um idioma, para saber o que será enviado.

**Acceptance Criteria:**

1. WHEN existe override para `(scenario, locale)` THEN sistema SHALL retornar o override com campo `isDefault: false`
2. WHEN não existe override THEN sistema SHALL retornar o copy default do seed com campo `isDefault: true`
3. WHEN cenário não existe THEN sistema SHALL retornar 404

---

### ETM-US-07 — Resetar mensagem para default (P1) ⭐ MVP

**User Story:** Como admin MJV, quero resetar o copy de um cenário para o texto original, para desfazer customizações.

**Acceptance Criteria:**

1. WHEN admin chama `DELETE /admin/email-messages/:scenario/:locale` THEN sistema SHALL remover o override e retornar 204
2. WHEN não há override (já está no default) THEN sistema SHALL retornar 204 sem erro
3. WHEN cenário não existe THEN sistema SHALL retornar 404

---

### ETM-US-08 — Frontend conectado à API (P1) ⭐ MVP

**User Story:** Como admin MJV, quero que as edições feitas na UI sejam persistidas no servidor, para não perder customizações ao limpar o browser.

**Acceptance Criteria:**

1. WHEN admin salva edição de mensagem na UI THEN sistema SHALL chamar `PUT /admin/email-messages` (não localStorage)
2. WHEN admin pausa/reativa cenário THEN sistema SHALL chamar `PATCH /admin/email-scenarios/:id`
3. WHEN admin cria cenário custom THEN sistema SHALL chamar `POST /admin/email-scenarios`
4. WHEN admin deleta cenário THEN sistema SHALL chamar `DELETE /admin/email-scenarios/:id`
5. WHEN admin abre `/settings?tab=invite-template` THEN sistema SHALL carregar cenários via `GET /admin/email-scenarios`

---

## Requirement Traceability

| ID | Requisito | Story |
|----|-----------|-------|
| ETM-01 | Seed popula os ~30 cenários estáticos do catálogo no banco na primeira execução | ETM-US-01 |
| ETM-02 | `GET /admin/email-scenarios` retorna lista com campo `hasOverride` | ETM-US-01 |
| ETM-03 | Criação de custom valida formato de ID (`[a-z0-9._-]+`, max 32, único global) | ETM-US-04 |
| ETM-04 | Soft-delete para estáticos; hard-delete para custom | ETM-US-03 |
| ETM-05 | `GET /admin/email-messages` retorna override ou default do seed | ETM-US-06 |
| ETM-06 | `PUT /admin/email-messages` persiste override; retorna 404 se cenário não existe | ETM-US-05 |
| ETM-07 | `DELETE /admin/email-messages` remove override sem erro se já está no default | ETM-US-07 |
| ETM-08 | Frontend substitui `aira:email-messages:v5` por `GET/PUT /admin/email-messages` | ETM-US-08 |
| ETM-09 | Frontend substitui `aira:email-scenarios-overlay:v1` por `GET/PATCH/DELETE /admin/email-scenarios` | ETM-US-08 |
| ETM-10 | Frontend substitui `aira:invite-template:v5` pelos mesmos endpoints (section `template`) | ETM-US-08 |

---

## API Contracts

### GET /admin/email-scenarios

```
Response 200:
[
  {
    "id": "auth.password.reset",
    "label": "Redefinir senha",
    "section": "security",
    "applicableProfiles": ["customer-admin", "customer-member"],
    "paused": false,
    "isCustom": false,
    "hasOverride": true
  }
]
```

### POST /admin/email-scenarios

```
Request:
{
  "id": "aviso-manutencao",
  "label": "Aviso de manutenção",
  "section": "notifications",
  "applicableProfiles": ["customer-admin", "customer-member", "mjv-admin", "mjv-member"]
}

Response 201: { ...cenário criado }
Response 422: { "code": "SCENARIO_ID_INVALID" | "SCENARIO_ID_TAKEN" }
```

### PATCH /admin/email-scenarios/:id

```
Request: { "paused": true }
Response 200: { ...cenário atualizado }
Response 404: { "code": "SCENARIO_NOT_FOUND" }
```

### DELETE /admin/email-scenarios/:id

```
Response 204
Response 404: { "code": "SCENARIO_NOT_FOUND" }
```

### GET /admin/email-messages?scenario=X&locale=Y

```
Response 200:
{
  "scenarioId": "auth.password.reset",
  "locale": "pt-BR",
  "subject": "Redefinir senha da Aira",
  "bodyHtml": "<p>...</p>",
  "ctaLabel": "Redefinir senha",
  "isDefault": false
}
Response 404: { "code": "SCENARIO_NOT_FOUND" }
```

### PUT /admin/email-messages?scenario=X&locale=Y

```
Request:
{
  "subject": "Redefinir senha da Aira",
  "bodyHtml": "<p>...</p>",
  "ctaLabel": "Redefinir senha"
}
Response 200: { ...mensagem salva com isDefault: false }
Response 404: { "code": "SCENARIO_NOT_FOUND" }
Response 422: { "code": "LOCALE_INVALID" }
```

### DELETE /admin/email-messages/:scenario/:locale

```
Response 204
Response 404: { "code": "SCENARIO_NOT_FOUND" }
```

---

## Edge Cases

| Caso | Comportamento |
|------|---------------|
| Admin tenta editar mensagem de cenário deletado | 404 |
| Admin pausa cenário já pausado | 200 (idempotente) |
| Admin reseta mensagem sem override | 204 (idempotente) |
| Locale `es` sem copy default no seed | `GET` retorna 404 com `DEFAULT_NOT_FOUND` |
| Cenário custom com mesmo ID de estático | 422 `SCENARIO_ID_TAKEN` |

---

## Requisitos de Teste

### Testes Unitários (use cases)

| ID | Requisito |
|----|-----------|
| ETM-T01 | `ListScenariosUseCase`: retorna só cenários não-deletados; `hasOverride: true` quando há override |
| ETM-T02 | `CreateScenarioUseCase`: happy path; ID inválido (regex); ID já existe (incluindo soft-deleted) |
| ETM-T03 | `UpdateScenarioUseCase`: pause e resume; cenário não encontrado |
| ETM-T04 | `DeleteScenarioUseCase`: soft-delete para estático; hard-delete para custom; cenário não encontrado |
| ETM-T05 | `GetMessageUseCase`: retorna override (isDefault: false); retorna default seed (isDefault: true); locale inválido; cenário não encontrado |
| ETM-T06 | `UpsertMessageUseCase`: persiste override; cenário não encontrado; locale inválido |
| ETM-T07 | `ResetMessageUseCase`: remove override; idempotente sem override; cenário não encontrado |

**Ferramenta:** Jest + repositórios in-memory implementando as interfaces de domínio  
**Comando:** `pnpm --filter api-app test`

---

### Testes de Integração (HTTP controller)

| ID | Requisito | Referência |
|----|-----------|-----------|
| ETM-IT01 | `GET /admin/email-scenarios` retorna 200 com lista de cenários seed | ETM-US-01, ETM-02 |
| ETM-IT02 | `POST /admin/email-scenarios` com payload válido retorna 201 | ETM-US-04 |
| ETM-IT03 | `POST /admin/email-scenarios` com ID inválido retorna 422 `SCENARIO_ID_INVALID` | ETM-US-04 AC2 |
| ETM-IT04 | `POST /admin/email-scenarios` com ID duplicado retorna 422 `SCENARIO_ID_TAKEN` | ETM-US-04 AC3 |
| ETM-IT05 | `PATCH /admin/email-scenarios/:id` com `paused: true` retorna 200 | ETM-US-02 AC1 |
| ETM-IT06 | `PATCH /admin/email-scenarios/:id` com ID inexistente retorna 404 | ETM-US-02 AC3 |
| ETM-IT07 | `DELETE /admin/email-scenarios/:id` estático retorna 204 (soft-delete) | ETM-US-03 AC1 |
| ETM-IT08 | `DELETE /admin/email-scenarios/:id` custom retorna 204 (hard-delete) | ETM-US-03 AC2 |
| ETM-IT09 | `GET /admin/email-messages?scenario=X&locale=Y` com override retorna `isDefault: false` | ETM-US-06 AC1 |
| ETM-IT10 | `GET /admin/email-messages?scenario=X&locale=Y` sem override retorna `isDefault: true` | ETM-US-06 AC2 |
| ETM-IT11 | `PUT /admin/email-messages?scenario=X&locale=Y` persiste e retorna 200 | ETM-US-05 AC1 |
| ETM-IT12 | `DELETE /admin/email-messages/:scenario/:locale` remove override, retorna 204 | ETM-US-07 AC1 |
| ETM-IT13 | `DELETE /admin/email-messages/:scenario/:locale` idempotente sem override retorna 204 | ETM-US-07 AC2 |

**Ferramenta:** Jest + `@nestjs/testing` + SuperTest + banco de teste PostgreSQL (via `DATABASE_URL` com sufixo `_test`)  
**Comando:** `pnpm --filter api-app test:integration`

---

## Success Criteria

- `GET /admin/email-scenarios` retorna os ~30 cenários seed em ambiente de dev
- Editar e salvar uma mensagem via `PUT` persiste após reiniciar api-app
- Frontend carrega cenários da API ao abrir `/settings?tab=invite-template`
- Nenhuma escrita em `localStorage` para os 4 storage keys da feature
- Todos os unit tests dos use cases passam (`pnpm --filter api-app test`)
- Todos os testes de integração do controller passam (`pnpm --filter api-app test:integration`)
