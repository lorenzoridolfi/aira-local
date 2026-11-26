# Gerenciar Plano de Assinatura — Specification

> **US-007** · Épico: Planos e Acessos · Perfis: `mjv-admin` · Onda 1

## Problem Statement

A plataforma precisa de um modelo de planos de assinatura que governe os limites de uso de cada conta de cliente (assentos, tokens, armazenamento) e os acessos por feature flags. Sem esse modelo, não é possível associar clientes a limites nem controlar o acesso às funcionalidades da plataforma.

## Goals

- [ ] Criar plano de assinatura com nome, assentos, tokens, armazenamento e preços (mensal/anual)
- [ ] Associar feature flags ao plano para controle de acesso às funcionalidades
- [ ] Suportar plano do tipo trial com limite de dias
- [ ] Listar planos disponíveis para associação a clientes

## Out of Scope

| Feature | Motivo |
|---|---|
| Cobrança automática e emissão fiscal | Não citado nas anotações da reunião |
| Regras de cálculo financeiro | Não detalhadas na reunião |
| Edição ou exclusão de planos | Não citado nas anotações; confirmar em refinamento |

---

## Regras de Negócio

| Código | Regra |
|---|---|
| RN-GPA-001 | O plano de assinatura deve possuir nome. |
| RN-GPA-002 | O plano de assinatura deve possuir quantidade de assentos. |
| RN-GPA-003 | O plano de assinatura deve possuir quantidade de tokens. |
| RN-GPA-004 | O plano de assinatura deve possuir limite de armazenamento. |
| RN-GPA-005 | Os acessos do plano devem ser gerenciados por feature flags. |
| RN-GPA-006 | Trial deve ser tratado como um plano com limite de dias. |

---

## User Stories

### GPA-US-01 — Criar plano de assinatura

**História:** Como usuário autorizado para administrar planos, quero criar plano de assinatura com nome, assentos, tokens, armazenamento e acessos por feature flags, para disponibilizar planos aplicáveis às contas de clientes.

**Acceptance Criteria:**

1. GIVEN que sou usuário autorizado para administrar planos WHEN crio um plano com nome, assentos, tokens e armazenamento THEN o plano deve ficar disponível para associação a clientes.
2. WHEN não informo nome do plano THEN sistema SHALL retornar erro de validação.
3. WHEN não informo quantidade de assentos THEN sistema SHALL retornar erro de validação.
4. WHEN não informo quantidade de tokens THEN sistema SHALL retornar erro de validação.
5. WHEN não informo limite de armazenamento THEN sistema SHALL retornar erro de validação.

---

### GPA-US-02 — Gerenciar acessos do plano por feature flags

**História:** Como usuário autorizado, quero configurar feature flags do plano, para que os acessos reflitam as funcionalidades disponíveis naquele plano.

**Acceptance Criteria:**

1. GIVEN que sou usuário autorizado WHEN configuro feature flags do plano THEN os acessos do plano devem refletir as feature flags configuradas.
2. WHEN nenhuma feature flag é configurada THEN o plano deve existir sem acessos extras habilitados.

---

### GPA-US-03 — Criar plano trial

**História:** Como usuário autorizado, quero criar um plano trial com limite de dias, para disponibilizar um período de avaliação com prazo definido.

**Acceptance Criteria:**

1. GIVEN que sou usuário autorizado WHEN configuro um plano trial com limite de dias THEN o trial deve ser tratado como plano com prazo limitado.
2. WHEN o limite de dias não é informado THEN sistema SHALL retornar erro de validação.

---

## Permissões e Perfis

| Perfil | Permissão |
|---|---|
| `mjv-admin` | Pode associar cliente ao plano (US-001). Criação de plano a confirmar em refinamento. |
| `customer-admin` | Sem permissão para criar planos. |
| `mjv-member` | Sem permissão para criar planos. |
| `customer-member` | Sem permissão para criar planos. |

---

## Requirement Traceability

| ID | Requisito | Story |
|---|---|---|
| GPA-01 | Plano possui nome, assentos, tokens, armazenamento | GPA-US-01 |
| GPA-02 | Criação de plano valida campos obrigatórios | GPA-US-01 |
| GPA-03 | Feature flags associadas ao plano controlam acessos | GPA-US-02 |
| GPA-04 | Trial é um plano com campo `trialDays` obrigatório | GPA-US-03 |
| GPA-05 | Plano fica disponível para associação a clientes após criação | GPA-US-01 |

---

## Pontos Pendentes de Refinamento

- Qual perfil exatamente cria planos (além de `mjv-admin` que associa)?
- Quais feature flags existem no catálogo e como são estruturadas?
- Planos podem ser editados ou desativados?
- Há limite de planos que podem ser criados?
