# Visualizar Status da Conta e Informações de Cobrança — Specification

> **US-008** · Épico: Conta do Cliente e Cobrança · Perfis: `customer-admin` · Onda 5 · Depende de: US-001, US-007 · **Parcial pós 01/06/2026**

## Problem Statement

O Admin Cliente precisa visualizar o status atual da sua conta (trial, plano ativo, desativado) para acompanhar sua situação na plataforma. Após 01/06/2026, também precisará visualizar informações de cobrança. Sem essa visibilidade, o cliente não sabe em qual estado sua conta está nem tem acesso a dados de faturamento quando disponíveis.

## Goals

- [ ] Admin Cliente consegue visualizar o status da conta como trial
- [ ] Admin Cliente consegue visualizar o status da conta como plano ativo
- [ ] Admin Cliente consegue visualizar o status da conta como desativado
- [ ] Admin Cliente consegue visualizar informações de cobrança (pós 01/06/2026)

## Out of Scope

| Feature | Motivo |
|---|---|
| Alteração de plano pelo Admin Cliente | Não citado nas anotações da reunião |
| Pagamento e cobrança automática | Não citado nas anotações |
| Emissão de nota fiscal | Não citado nas anotações |

---

## Regras de Negócio

| Código | Regra |
|---|---|
| RN-SCC-001 | O Admin Cliente pode visualizar o status da sua conta. |
| RN-SCC-002 | O status da conta deve contemplar trial, plano ativo e desativado. |
| RN-SCC-003 | O Admin Cliente pode visualizar informações de cobrança após 01/06/2026. |

---

## User Stories

### SCC-US-01 — Visualizar status da conta

**História:** Como Admin Cliente, quero visualizar o status da minha conta para acompanhar a situação da minha conta na plataforma.

**Acceptance Criteria:**

1. GIVEN que sou Admin Cliente E minha conta está em trial WHEN acesso o status da conta THEN devo visualizar que a conta está em trial.
2. GIVEN que sou Admin Cliente E minha conta possui plano ativo WHEN acesso o status da conta THEN devo visualizar que a conta está com plano ativo.
3. GIVEN que sou Admin Cliente E minha conta está desativada WHEN acesso o status da conta THEN devo visualizar que a conta está desativada.
4. WHEN o status não corresponde a nenhum dos três estados esperados THEN sistema SHALL registrar inconsistência (comportamento a definir em refinamento).

---

### SCC-US-02 — Visualizar informações de cobrança (pós 01/06/2026)

**História:** Como Admin Cliente, quero visualizar as informações de cobrança da conta após a funcionalidade estar disponível em 01/06/2026.

**Acceptance Criteria:**

1. GIVEN que sou Admin Cliente E a funcionalidade de cobrança está disponível após 01/06/2026 WHEN acesso as informações de cobrança THEN devo visualizar as informações de cobrança da conta.
2. WHEN a funcionalidade de cobrança não está habilitada (antes de 01/06/2026) THEN área de cobrança não deve ser exibida.

---

## Permissões e Perfis

| Perfil | Permissão |
|---|---|
| `customer-admin` | Pode visualizar status da conta e informações de cobrança após 01/06/2026. |
| `mjv-admin` | Possui outras histórias administrativas relacionadas à conta do cliente (US-001). |
| `mjv-member` | Sem permissão para cobrança. |
| `customer-member` | Sem permissão para cobrança. |

---

## Requirement Traceability

| ID | Requisito | Story |
|---|---|---|
| SCC-01 | Status da conta exibe três estados: trial, ativo, desativado | SCC-US-01 |
| SCC-02 | Admin Cliente vê apenas o status da sua própria conta | SCC-US-01 |
| SCC-03 | Informações de cobrança disponíveis somente após 01/06/2026 | SCC-US-02 |

---

## Pontos Pendentes de Refinamento

- Quais informações específicas compõem a visualização de cobrança (pós 01/06)?
- Como o trial exibe o prazo restante? Há contador de dias?
- O Admin Cliente pode solicitar upgrade de plano a partir desta tela?
- Status "desativado" exibe motivo da desativação?
