# Migração de Personas Sintéticas e Espaços entre Clientes — Specification

> **US-009** · Épico: Migração de Dados entre Clientes · Perfis: `mjv-admin` · Onda 5 · Depende de: US-001 · **Pós 01/06/2026**

## Problem Statement

O Admin MJV precisará migrar personas sintéticas e espaços de um cliente para outro para atender ajustes operacionais entre contas. Essa funcionalidade estará disponível a partir de 01/06/2026. Sem ela, mover dados entre contas requer intervenção técnica direta no banco de dados.

## Goals

- [ ] Admin MJV consegue migrar personas sintéticas de um cliente de origem para um cliente de destino (pós 01/06/2026)
- [ ] Admin MJV consegue migrar espaços de um cliente de origem para um cliente de destino (pós 01/06/2026)

## Out of Scope

| Feature | Motivo |
|---|---|
| Regras detalhadas de validação dos itens migrados | Não especificadas nas anotações — a definir em refinamento pós 01/06 |
| Autorização por item migrado | Não especificada nas anotações |
| Logs técnicos da migração | Não especificados nas anotações |
| Rollback de migração | Não especificado nas anotações |
| Migração antes de 01/06/2026 | Fora do escopo confirmado |

---

## Regras de Negócio

| Código | Regra |
|---|---|
| RN-MPE-001 | O Admin MJV pode migrar personas sintéticas de um cliente para outro após 01/06/2026. |
| RN-MPE-002 | O Admin MJV pode migrar espaços de um cliente para outro após 01/06/2026. |
| RN-MPE-003 | A funcionalidade deve respeitar a indicação de disponibilidade após 01/06/2026. |

---

## User Stories

### MPE-US-01 — Migrar personas sintéticas após 01/06/2026

**História:** Como Admin MJV, quero migrar personas sintéticas de um cliente para outro após 01/06/2026 para que as personas sintéticas fiquem associadas ao cliente de destino.

**Acceptance Criteria:**

1. GIVEN que sou Admin MJV E a funcionalidade está disponível após 01/06/2026 WHEN migro personas sintéticas do cliente A para o cliente B THEN as personas sintéticas devem ficar associadas ao cliente B.
2. WHEN o cliente de origem não existe THEN sistema SHALL retornar 404.
3. WHEN o cliente de destino não existe THEN sistema SHALL retornar 404.
4. WHEN a funcionalidade não está disponível (antes de 01/06/2026) THEN sistema SHALL retornar 404 ou feature não exibida.

---

### MPE-US-02 — Migrar espaços após 01/06/2026

**História:** Como Admin MJV, quero migrar espaços de um cliente para outro após 01/06/2026 para que os espaços fiquem associados ao cliente de destino.

**Acceptance Criteria:**

1. GIVEN que sou Admin MJV E a funcionalidade está disponível após 01/06/2026 WHEN migro espaços do cliente A para o cliente B THEN os espaços devem ficar associados ao cliente B.
2. WHEN o cliente de origem não existe THEN sistema SHALL retornar 404.
3. WHEN o cliente de destino não existe THEN sistema SHALL retornar 404.
4. WHEN a funcionalidade não está disponível THEN sistema SHALL retornar 404 ou feature não exibida.

---

## Permissões e Perfis

| Perfil | Permissão |
|---|---|
| `mjv-admin` | Pode migrar personas sintéticas e espaços entre clientes após 01/06/2026. |
| `customer-admin` | Sem permissão para migração entre clientes. |
| `mjv-member` | Sem permissão para migração entre clientes. |
| `customer-member` | Sem permissão para migração entre clientes. |

---

## Requirement Traceability

| ID | Requisito | Story |
|---|---|---|
| MPE-01 | Migração de personas sintéticas entre clientes (pós 01/06) | MPE-US-01 |
| MPE-02 | Migração de espaços entre clientes (pós 01/06) | MPE-US-02 |
| MPE-03 | Funcionalidade condicionada à data 01/06/2026 | MPE-US-01, MPE-US-02 |

---

## Pontos Pendentes de Refinamento (a detalhar em refinamento pós 01/06)

- Quais validações são necessárias antes de migrar (ex.: capacidade do plano destino)?
- A migração é de todos os itens do cliente de origem ou seleção individual?
- O que acontece com as personas/espaços no cliente de origem após a migração (são removidos ou duplicados)?
- Rollback de migração é necessário?
- Logs de auditoria da migração devem ser criados (e visíveis onde)?
