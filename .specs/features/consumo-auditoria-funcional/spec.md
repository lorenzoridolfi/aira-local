# Visualizar Consumo e Auditoria Funcional — Specification

> **US-006** · Épico: Relatórios e Auditoria de Uso · Perfis: `mjv-admin`, `customer-admin`, `mjv-member` · Onda 4 · Depende de: US-001, US-002

## Problem Statement

Administradores e membros internos precisam de visibilidade sobre o consumo da plataforma (tokens por personas sintéticas, grupos criados, pesquisas rodadas) e sobre a auditoria funcional (uso por membros). Sem esses dados, não há como acompanhar o uso da plataforma por conta de cliente nem identificar padrões de utilização.

## Goals

- [ ] Admin MJV consegue visualizar consumo de tokens por personas sintéticas
- [ ] Admin MJV consegue visualizar auditoria funcional de uso por membros
- [ ] Admin Cliente consegue visualizar auditoria funcional de uso por membros da sua conta
- [ ] Membro MJV consegue visualizar auditoria
- [ ] Todos os perfis autorizados visualizam consumo por funcionalidade: número de grupos de Personas criadas e número de pesquisas rodadas

## Out of Scope

| Feature | Motivo |
|---|---|
| Conversão de tokens em R$ | Pós MVP — não citado nas anotações para esta fase |
| Total de armazenamento de documentos como relatório | Armazenamento permanece apenas como atributo de plano |
| Exportação de relatório | Não citado nas anotações |
| Consumo financeiro e faturamento | Coberto em US-008 pós 01/06 |

---

## Regras de Negócio

| Código | Regra |
|---|---|
| RN-CAF-001 | O Admin MJV pode visualizar o consumo de tokens por personas sintéticas. |
| RN-CAF-002 | O Admin MJV pode visualizar auditoria funcional de uso por membros. |
| RN-CAF-003 | O Admin Cliente pode visualizar auditoria funcional de uso por membros da sua conta. |
| RN-CAF-004 | O Membro MJV pode visualizar auditoria. |
| RN-CAF-005 | O consumo por funcionalidade deve exibir número de grupos de Personas criadas. |
| RN-CAF-006 | O consumo por funcionalidade deve exibir número de pesquisas rodadas. |

---

## User Stories

### CAF-US-01 — Admin MJV visualiza consumo por personas sintéticas

**História:** Como Admin MJV, quero visualizar o consumo de tokens por personas sintéticas para acompanhar o uso do recurso mais crítico da plataforma.

**Acceptance Criteria:**

1. GIVEN que sou Admin MJV WHEN acesso a área de consumo THEN devo visualizar o consumo de tokens por personas sintéticas.
2. WHEN não há consumo registrado THEN área deve exibir valores zerados sem erro.

---

### CAF-US-02 — Visualizar auditoria funcional por membros

**História:** Como usuário autorizado para auditoria funcional, quero visualizar o uso por membros para identificar quem utilizou quais funcionalidades.

**Acceptance Criteria:**

1. GIVEN que sou Admin MJV WHEN acesso a auditoria THEN devo visualizar o uso por membros de qualquer cliente.
2. GIVEN que sou Admin Cliente WHEN acesso a auditoria THEN devo visualizar apenas o uso por membros da minha conta.
3. GIVEN que sou Membro MJV WHEN acesso a visualização de auditoria THEN devo visualizar as informações de auditoria no escopo do meu perfil.
4. WHEN não há registros de auditoria THEN lista deve ser retornada vazia.

---

### CAF-US-03 — Visualizar consumo por funcionalidade

**História:** Como usuário autorizado para consumo, quero visualizar o consumo por funcionalidade para entender como a plataforma está sendo utilizada.

**Acceptance Criteria:**

1. GIVEN que sou usuário autorizado WHEN acesso o consumo por funcionalidade THEN devo visualizar o número de grupos de Personas criadas.
2. GIVEN que sou usuário autorizado WHEN acesso o consumo por funcionalidade THEN devo visualizar o número de pesquisas rodadas.
3. WHEN não há consumo registrado THEN valores devem ser exibidos como zero.

---

## Permissões e Perfis

| Perfil | Permissão |
|---|---|
| `mjv-admin` | Pode visualizar consumo de tokens por personas sintéticas e auditoria funcional de uso por membros (todos os clientes). |
| `customer-admin` | Pode visualizar auditoria funcional de uso por membros da sua conta. |
| `mjv-member` | Pode visualizar auditoria no escopo do seu perfil. |
| `customer-member` | Sem permissão descrita para consumo ou auditoria. |

---

## Requirement Traceability

| ID | Requisito | Story |
|---|---|---|
| CAF-01 | Admin MJV visualiza consumo de tokens por personas sintéticas | CAF-US-01 |
| CAF-02 | Admin Cliente visualiza apenas auditoria da sua conta (não outros clientes) | CAF-US-02 |
| CAF-03 | Membro MJV visualiza auditoria no seu escopo | CAF-US-02 |
| CAF-04 | Consumo exibe número de grupos de Personas criadas | CAF-US-03 |
| CAF-05 | Consumo exibe número de pesquisas rodadas | CAF-US-03 |
| CAF-06 | Conversão de tokens em R$ fora do MVP | — |

---

## Pontos Pendentes de Refinamento

- Quais informações específicas compõem a "auditoria funcional" além de uso por membros?
- Escopo de auditoria do Membro MJV: todos os clientes ou apenas os associados a ele?
- Período de tempo para os relatórios de consumo: diário, mensal, configurável?
- Granularidade do consumo de tokens: por persona, por tipo de operação?
