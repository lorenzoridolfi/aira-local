# Entidade e Repositório Prisma — Eventos de Auditoria Interna

## Problem Statement

O accordion de Auditoria na tela `/settings/internals` exibe eventos sensíveis da plataforma (quem acessou, quem alterou permissões, etc.), mas os dados ainda vêm de um mock em memória. A entidade não existe no banco de dados e o repositório não usa Prisma, impedindo o registro persistente de eventos reais.

## Goals

- [x] Modelo `InternalAudit` criado no Prisma (schema + migration)
- [x] Entidade de domínio `InternalAudit` com `create()` e `reconstitute()`
- [x] Repositório `PrismaInternalAuditRepository` com `save()` e `findPaginated()`
- [x] Endpoint `GET /admin/internals/audit-events` busca dados via repositório Prisma (sem mock)

## Out of Scope

| Feature | Motivo |
|---|---|
| Criação automática de eventos de auditoria nos fluxos existentes | Escopo separado |
| Paginação exposta via query params no endpoint | Frontend ainda usa shape fixo `{ items }` |
| Filtros por severity / actor | Pós MVP |

## Dados do Accordion (campos mapeados do frontend)

| Campo | Tipo DB | Obrigatório | Descrição |
|-------|---------|-------------|-----------|
| `id` | UUID | Sim | Identificador único |
| `event` | String | Sim | Nome descritivo do evento |
| `actor` | String | Sim | Quem disparou (ex: "Bruno Lima (MJV)") |
| `actorRole` | String | Sim | Role do ator no momento da ação (ex: `mjv-admin`) — adicionado por `internos-auditoria-paginacao` |
| `detail` | String? | Não | Detalhe contextual adicional |
| `severity` | String | Sim | `'info'` \| `'warning'` \| `'critical'` |
| `timestamp` | DateTime | Sim | Quando o evento ocorreu |
| `created_at` | DateTime | Sim | Data de registro no banco (usado para ordenação) |

## Requirement Traceability

| ID | Requisito | Status |
|----|-----------|--------|
| IAE-01 | Modelo Prisma `InternalAudit` com os 7 campos acima | Done |
| IAE-02 | Migration SQL criada e aplicável | Done |
| IAE-03 | Entidade de domínio `InternalAudit` com `create()`/`reconstitute()` | Done |
| IAE-04 | Interface `InternalAuditRepository` com `save()` e `findPaginated()` | Done |
| IAE-05 | `PrismaInternalAuditRepository` implementando a interface | Done |
| IAE-06 | `INTERNAL_AUDIT_REPOSITORY` registrado no `PersistenceModule` | Done |
| IAE-07 | `InternalsModule` usa Prisma (sem mock) via `PersistenceModule` | Done |
| IAE-08 | `GetInternalAuditUseCase` usa `findPaginated(1, 10)` | Done → substituído por paginação dinâmica (IAP-07) |

> **Feature concluída.** Criação de eventos nos fluxos de negócio (ex: criar/atualizar cliente) é escopo separado — ver `.specs/features/audit-log-clientes/`.
>
> **Extensões aplicadas por features posteriores:**
> - `internos-auditoria-paginacao` (2026-06-06): campo `actorRole` adicionado ao model, entidade e repositório; `findPaginated` filtrado por `actorRole LIKE 'mjv-%'`; endpoint paginado; infinite scroll na UI.
