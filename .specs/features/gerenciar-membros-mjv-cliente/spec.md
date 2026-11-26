# Gerenciar Membros MJV Associados ao Cliente — Specification

> **US-004** · Épico: Administração de Associação MJV x Cliente · Perfis: `mjv-admin`, `mjv-member` · Onda 2 · Depende de: US-001

## Problem Statement

O Admin MJV precisa controlar quais membros internos da MJV estão associados ao atendimento de cada cliente. O Membro MJV precisa visualizar quais outros membros MJV existem. Sem essa capacidade, não há rastreabilidade de qual membro interno está responsável por qual conta de cliente.

## Goals

- [ ] Admin MJV consegue visualizar membros MJV internos associados a um cliente
- [ ] Admin MJV consegue adicionar membro MJV à conta do cliente
- [ ] Membro MJV consegue visualizar membros MJV disponíveis

## Out of Scope

| Feature | Motivo |
|---|---|
| Remoção de membro MJV da conta do cliente | Não citada nas anotações da reunião |
| Edição cadastral de membro MJV | Não citada nas anotações da reunião |

---

## Regras de Negócio

| Código | Regra |
|---|---|
| RN-GMMC-001 | O Admin MJV pode visualizar membros MJV internos associados ao cliente. |
| RN-GMMC-002 | O Admin MJV pode adicionar membro MJV à conta do cliente. |
| RN-GMMC-003 | O Membro MJV pode visualizar membros MJV. |

---

## User Stories

### GMMC-US-01 — Visualizar membros MJV associados ao cliente

**História:** Como Admin MJV, quero visualizar os membros MJV internos associados ao cliente para que eu saiba quais membros internos estão atendendo a conta.

**Acceptance Criteria:**

1. GIVEN que sou Admin MJV WHEN acesso a conta do cliente THEN devo visualizar os membros MJV internos associados ao cliente.
2. WHEN nenhum membro MJV está associado ao cliente THEN lista deve ser retornada vazia.
3. WHEN o cliente não existe THEN sistema SHALL retornar 404.

---

### GMMC-US-02 — Adicionar membro MJV à conta do cliente

**História:** Como Admin MJV, quero adicionar um membro MJV à conta do cliente para que o membro MJV fique associado ao cliente.

**Acceptance Criteria:**

1. GIVEN que sou Admin MJV WHEN adiciono um membro MJV à conta do cliente THEN o membro MJV deve ficar associado ao cliente.
2. WHEN o membro MJV já está associado ao cliente THEN operação deve ser idempotente.
3. WHEN o membro MJV não existe THEN sistema SHALL retornar 404.
4. WHEN o cliente não existe THEN sistema SHALL retornar 404.

---

### GMMC-US-03 — Visualizar membros MJV como Membro MJV

**História:** Como Membro MJV, quero visualizar os membros MJV disponíveis para acompanhar os membros internos da MJV.

**Acceptance Criteria:**

1. GIVEN que sou Membro MJV WHEN acesso a visualização de membros MJV THEN devo visualizar os membros MJV disponíveis conforme meu acesso.
2. WHEN nenhum membro MJV existe no sistema THEN lista deve ser retornada vazia.

---

## Permissões e Perfis

| Perfil | Permissão |
|---|---|
| `mjv-admin` | Pode visualizar e adicionar membros MJV associados ao cliente. |
| `mjv-member` | Pode visualizar membros MJV. |
| `customer-admin` | Sem permissão nesta história. |
| `customer-member` | Sem permissão nesta história. |

---

## Requirement Traceability

| ID | Requisito | Story |
|---|---|---|
| GMMC-01 | Admin MJV visualiza membros MJV internos de um cliente | GMMC-US-01 |
| GMMC-02 | Admin MJV adiciona membro MJV à conta do cliente | GMMC-US-02 |
| GMMC-03 | Membro MJV visualiza membros MJV (lista) | GMMC-US-03 |
| GMMC-04 | Adição é idempotente se membro já associado | GMMC-US-02 |

---

## Pontos Pendentes de Refinamento

- Escopo da lista que o Membro MJV visualiza: todos os membros MJV da plataforma ou apenas os associados a clientes que ele já atende?
- Remoção de membro MJV de uma conta será adicionada em versões futuras?
