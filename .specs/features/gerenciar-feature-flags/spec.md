# Gerenciar Feature Flags — Specification

> **US-003** · Épico: Controle de Acessos por Feature Flag · Perfis: `mjv-admin`, `customer-admin` · Onda 3 · Depende de: US-007, US-002

## Problem Statement

A plataforma precisa de um mecanismo de controle de acesso granular por feature flag, que permita habilitar ou desabilitar funcionalidades para grupos de membros (todos os membros do cliente) ou para membros individuais. Sem esse mecanismo, não é possível controlar quais funcionalidades cada cliente ou membro pode usar de forma independente dos planos.

## Goals

- [ ] Admin MJV consegue editar feature flag para todos os membros de um cliente
- [ ] Admin MJV consegue editar feature flag para um membro individual do cliente
- [ ] Admin MJV consegue editar feature flag para membros MJV
- [ ] Admin Cliente consegue editar feature flag para todos os seus membros
- [ ] Admin Cliente consegue editar feature flag para um membro individual

## Out of Scope

| Feature | Motivo |
|---|---|
| Criação de novos perfis ou grupos customizados | Não citado nas anotações |
| Definição de quais feature flags existem no catálogo | Fora do escopo durante MVP (a definir em refinamento) |
| Aplicação de feature flag no nível de plano | Coberto em US-007 (Gerenciar Plano de Assinatura) |

---

## Regras de Negócio

| Código | Regra |
|---|---|
| RN-GFF-001 | O Admin MJV pode editar feature flags para todos os membros do cliente ou para um membro individual. |
| RN-GFF-002 | O Admin MJV pode editar feature flags para membros MJV. |
| RN-GFF-003 | O Admin Cliente pode editar feature flags para todos os seus membros ou para um membro individual. |
| RN-GFF-004 | A aplicação da feature flag deve respeitar o público selecionado: todos os membros ou membro individual. |

---

## User Stories

### GFF-US-01 — Aplicar feature flag para todos os membros do cliente

**História:** Como usuário administrador autorizado, quero editar uma feature flag para todos os membros para que a configuração seja aplicada ao grupo de membros selecionado.

**Acceptance Criteria:**

1. GIVEN que sou Admin MJV ou Admin Cliente WHEN edito uma feature flag para todos os membros permitidos para meu perfil THEN a configuração deve ser aplicada ao grupo de membros selecionado.
2. WHEN a feature flag informada não existe no catálogo THEN sistema SHALL retornar erro de validação.
3. WHEN o cliente não possui membros THEN operação deve ser aceita (aplicação sem efeito visível imediato).

---

### GFF-US-02 — Aplicar feature flag para membro individual

**História:** Como usuário administrador autorizado, quero editar uma feature flag para um membro individual para que a configuração seja aplicada apenas ao membro selecionado.

**Acceptance Criteria:**

1. GIVEN que sou Admin MJV ou Admin Cliente WHEN edito uma feature flag para um membro individual permitido para meu perfil THEN a configuração deve ser aplicada apenas ao membro selecionado.
2. WHEN o membro não pertence ao escopo do Admin Cliente THEN sistema SHALL retornar 403.
3. WHEN o membro não existe THEN sistema SHALL retornar 404.

---

### GFF-US-03 — Aplicar feature flag para membros MJV

**História:** Como Admin MJV, quero editar uma feature flag para membros MJV para que a configuração seja aplicada aos membros MJV selecionados.

**Acceptance Criteria:**

1. GIVEN que sou Admin MJV WHEN edito uma feature flag para membros MJV THEN a configuração deve ser aplicada aos membros MJV selecionados.
2. WHEN o membro MJV não existe THEN sistema SHALL retornar 404.

---

## Permissões e Perfis

| Perfil | Permissão |
|---|---|
| `mjv-admin` | Pode editar feature flags de membros do cliente (todos ou individual) e membros MJV. |
| `customer-admin` | Pode editar feature flags de todos os seus membros ou de um membro individual. |
| `mjv-member` | Sem permissão de edição de feature flags nesta história. |
| `customer-member` | Sem permissão de edição de feature flags nesta história. |

---

## Requirement Traceability

| ID | Requisito | Story |
|---|---|---|
| GFF-01 | Aplicação de feature flag para todos os membros do cliente | GFF-US-01 |
| GFF-02 | Aplicação de feature flag para membro individual | GFF-US-02 |
| GFF-03 | Aplicação de feature flag para membros MJV (somente Admin MJV) | GFF-US-03 |
| GFF-04 | Admin Cliente restrito aos seus próprios membros | GFF-US-01, GFF-US-02 |
| GFF-05 | Feature flag inválida retorna erro de validação | GFF-US-01 |

---

## Pontos Pendentes de Refinamento

- Quais feature flags existem no catálogo? Como são nomeadas?
- Feature flag pode ser habilitada/desabilitada por nível hierárquico (plano > cliente > grupo > membro)? Qual sobrepõe qual?
- Aplicação em massa (todos os membros): é atômica ou pode ser parcial?
- Histórico de alterações de feature flags é necessário?
