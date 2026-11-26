# Visualizações do Membro MJV — Specification

> **US-005** · Épico: Acompanhamento Interno MJV · Perfis: `mjv-member` · Onda 4 · Depende de: US-001, US-002, US-004

## Problem Statement

O Membro MJV precisa de acesso a visualizações consolidadas para acompanhar os clientes sob sua responsabilidade: clientes associados, membros desses clientes (com filtro por nome), outros membros MJV e registros de auditoria. Sem essas visualizações, o membro interno da MJV não tem visibilidade operacional do seu escopo de trabalho.

## Goals

- [ ] Membro MJV consegue visualizar os clientes associados a ele
- [ ] Membro MJV consegue visualizar membros de um cliente
- [ ] Membro MJV consegue filtrar membros do cliente por nome (MVP)
- [ ] Membro MJV consegue visualizar membros MJV
- [ ] Membro MJV consegue visualizar auditoria

## Out of Scope

| Feature | Motivo |
|---|---|
| Criação, edição ou remoção de clientes pelo Membro MJV | Não citado nas anotações |
| Gestão administrativa de membros pelo Membro MJV | Não citado nas anotações |
| Filtros além de nome para membros no MVP | Não citado nas anotações para MVP |

---

## Regras de Negócio

| Código | Regra |
|---|---|
| RN-VMM-001 | O Membro MJV pode visualizar os clientes associados a ele. |
| RN-VMM-002 | O Membro MJV pode visualizar membros do cliente. |
| RN-VMM-003 | A visualização de membros do cliente deve permitir filtro por nome no MVP. |
| RN-VMM-004 | O Membro MJV pode visualizar membros MJV. |
| RN-VMM-005 | O Membro MJV pode visualizar auditoria. |

---

## User Stories

### VMM-US-01 — Visualizar clientes associados

**História:** Como Membro MJV, quero visualizar os clientes associados a mim para acompanhar os clientes sob minha responsabilidade.

**Acceptance Criteria:**

1. GIVEN que sou Membro MJV WHEN acesso a área de clientes THEN devo visualizar os clientes associados a mim.
2. WHEN nenhum cliente está associado a mim THEN lista deve ser retornada vazia.
3. WHEN acesso clientes de outro Membro MJV que não são meus THEN sistema SHALL retornar apenas os clientes do meu escopo.

---

### VMM-US-02 — Visualizar e filtrar membros do cliente

**História:** Como Membro MJV, quero visualizar os membros de um cliente com filtro por nome para localizar membros rapidamente.

**Acceptance Criteria:**

1. GIVEN que sou Membro MJV WHEN visualizo os membros de um cliente THEN devo ver a lista de membros do cliente.
2. GIVEN que sou Membro MJV WHEN informo um nome no filtro THEN devo visualizar apenas os membros correspondentes ao nome pesquisado.
3. WHEN o cliente não está associado a mim THEN sistema SHALL retornar 403.
4. WHEN o cliente não existe THEN sistema SHALL retornar 404.

---

### VMM-US-03 — Visualizar membros MJV

**História:** Como Membro MJV, quero visualizar os membros MJV para conhecer os demais membros internos da MJV.

**Acceptance Criteria:**

1. GIVEN que sou Membro MJV WHEN acesso a visualização de membros MJV THEN devo visualizar os membros MJV disponíveis conforme meu acesso.
2. WHEN nenhum membro MJV existe THEN lista deve ser retornada vazia.

---

### VMM-US-04 — Visualizar auditoria

**História:** Como Membro MJV, quero visualizar as informações de auditoria permitidas para o meu perfil.

**Acceptance Criteria:**

1. GIVEN que sou Membro MJV WHEN acesso a visualização de auditoria THEN devo visualizar as informações de auditoria permitidas para meu perfil.
2. WHEN não há registros de auditoria THEN lista deve ser retornada vazia.

---

## Permissões e Perfis

| Perfil | Permissão |
|---|---|
| `mjv-member` | Pode visualizar clientes associados, membros do cliente (com filtro por nome), membros MJV e auditoria. |
| `mjv-admin` | Possui histórias administrativas próprias (US-001, US-002, US-004, US-006). |
| `customer-admin` | Sem permissão nesta história. |
| `customer-member` | Sem permissão nesta história. |

---

## Requirement Traceability

| ID | Requisito | Story |
|---|---|---|
| VMM-01 | Membro MJV vê apenas clientes associados a ele (não todos os clientes) | VMM-US-01 |
| VMM-02 | Lista de membros do cliente suporta filtro por nome no MVP | VMM-US-02 |
| VMM-03 | Acesso a membros de cliente não associado retorna 403 | VMM-US-02 |
| VMM-04 | Visualização de membros MJV disponível para Membro MJV | VMM-US-03 |
| VMM-05 | Visualização de auditoria restrita ao escopo do Membro MJV | VMM-US-04 |

---

## Pontos Pendentes de Refinamento

- Quais informações específicas de auditoria o Membro MJV visualiza (escopo de US-006)?
- O Membro MJV vê todos os membros MJV da plataforma ou apenas os associados aos seus clientes?
- Filtros adicionais para membros do cliente serão adicionados pós-MVP?
- Paginação nas listas de clientes e membros: necessária no MVP?
