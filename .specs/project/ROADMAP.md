# Roadmap — Módulo Admin

## Status

| Onda | Feature | US | Status |
|---|---|---|---|
| 1 | [Gerenciar Plano de Assinatura](../features/gerenciar-plano-assinatura/spec.md) | US-007 | Done ✓ (pendente: migration + integration tests) |
| 1 | [Gerenciar Conta do Cliente](../features/gerenciar-conta-cliente/spec.md) | US-001 | Done ✓ (inclui edição cadastral — GCC-US-04; pendente: migration + integration tests) |
| 2 | [Gerenciar Membros do Cliente](../features/gerenciar-membros-cliente/spec.md) | US-002 | Done ✓ (pendente: migration + integration tests) |
| 2 | [Gerenciar Membros MJV Associados ao Cliente](../features/gerenciar-membros-mjv-cliente/spec.md) | US-004 | Done ✓ (pendente: migration + integration tests) |
| 3 | [Gerenciar Feature Flags](../features/gerenciar-feature-flags/spec.md) | US-003 | Spec |
| 4 | [Visualizações do Membro MJV](../features/visualizacoes-membro-mjv/spec.md) | US-005 | Spec |
| 4 | [Visualizar Consumo e Auditoria Funcional](../features/consumo-auditoria-funcional/spec.md) | US-006 | Spec |
| 5 | [Status da Conta e Informações de Cobrança](../features/status-conta-cobranca/spec.md) | US-008 | Spec · pós 01/06 |
| 5 | [Migração de Personas Sintéticas e Espaços](../features/migracao-personas-espacos/spec.md) | US-009 | Spec · pós 01/06 |

Legend: `Spec` → spec escrita, aguardando design/tasks · `Design` → design.md criado · `Tasks` → tasks.md criado · `In Progress` → em implementação · `Done` → implementado e verificado

---

## Onda 1 — Fundação

Bloqueadora para todas as demais ondas. Define as entidades centrais: plano e conta de cliente.

```
US-007: Gerenciar Plano de Assinatura
   └─> US-001: Gerenciar Conta do Cliente (depende de plano)
```

### US-007 — Gerenciar Plano de Assinatura
- **Perfis:** `mjv-admin`
- **Épico:** Planos e Acessos
- **Entrega:** MVP
- **Spec:** `.specs/features/gerenciar-plano-assinatura/spec.md`

### US-001 — Gerenciar Conta do Cliente
- **Perfis:** `mjv-admin`
- **Épico:** Administração de Clientes
- **Entrega:** MVP
- **Depende de:** US-007
- **Spec:** `.specs/features/gerenciar-conta-cliente/spec.md`

---

## Onda 2 — Gestão de Membros

Depende da Onda 1. Define os atores que utilizam a plataforma dentro de cada conta.

```
US-001
  ├─> US-002: Gerenciar Membros do Cliente
  └─> US-004: Gerenciar Membros MJV Associados ao Cliente
```

### US-002 — Gerenciar Membros do Cliente
- **Perfis:** `mjv-admin`, `customer-admin`
- **Épico:** Administração de Membros do Cliente
- **Entrega:** MVP
- **Depende de:** US-001
- **Spec:** `.specs/features/gerenciar-membros-cliente/spec.md`

### US-004 — Gerenciar Membros MJV Associados ao Cliente
- **Perfis:** `mjv-admin`, `mjv-member`
- **Épico:** Administração de Associação MJV x Cliente
- **Entrega:** MVP
- **Depende de:** US-001
- **Spec:** `.specs/features/gerenciar-membros-mjv-cliente/spec.md`

---

## Onda 3 — Controle de Acesso

Depende de planos (US-007) e membros (US-002) estarem definidos para que as feature flags façam sentido.

```
US-007 + US-002
   └─> US-003: Gerenciar Feature Flags
```

### US-003 — Gerenciar Feature Flags
- **Perfis:** `mjv-admin`, `customer-admin`
- **Épico:** Controle de Acessos por Feature Flag
- **Entrega:** MVP
- **Depende de:** US-007, US-002
- **Spec:** `.specs/features/gerenciar-feature-flags/spec.md`

---

## Onda 4 — Visualizações e Relatórios

Depende das ondas 1 e 2 para existirem dados a visualizar.

```
US-001 + US-002 + US-004
   ├─> US-005: Visualizações do Membro MJV
   └─> US-006: Visualizar Consumo e Auditoria Funcional
```

### US-005 — Visualizações do Membro MJV
- **Perfis:** `mjv-member`
- **Épico:** Acompanhamento Interno MJV
- **Entrega:** MVP
- **Depende de:** US-001, US-002, US-004
- **Spec:** `.specs/features/visualizacoes-membro-mjv/spec.md`

### US-006 — Visualizar Consumo e Auditoria Funcional
- **Perfis:** `mjv-admin`, `customer-admin`, `mjv-member`
- **Épico:** Relatórios e Auditoria de Uso
- **Entrega:** MVP
- **Depende de:** US-001, US-002
- **Spec:** `.specs/features/consumo-auditoria-funcional/spec.md`

---

## Onda 5 — Pós 01/06/2026

Funcionalidades condicionadas à data de 01/06/2026. Specs escritas agora; implementação após a data.

### US-008 — Visualizar Status da Conta e Informações de Cobrança
- **Perfis:** `customer-admin`
- **Épico:** Conta do Cliente e Cobrança
- **Entrega:** Parcial MVP + pós 01/06 (cobrança)
- **Depende de:** US-001, US-007
- **Spec:** `.specs/features/status-conta-cobranca/spec.md`

### US-009 — Migrar Personas Sintéticas e Espaços entre Clientes
- **Perfis:** `mjv-admin`
- **Épico:** Migração de Dados entre Clientes
- **Entrega:** Pós 01/06/2026
- **Depende de:** US-001
- **Spec:** `.specs/features/migracao-personas-espacos/spec.md`

---

## Pontos de Refinamento Pendentes (para todas as features)

Itens do documento que precisam ser confirmados antes de design/tasks:

| Ponto | Feature(s) afetadas | Status |
|---|---|---|
| Qual perfil cria planos de assinatura (além de associar)? | US-007 | Pendente |
| Quais informações específicas compõem a visualização de cobrança? | US-008 | Pós 01/06 |
| Quais campos mínimos para criar conta de cliente? | US-001 | Resolvido ✓ — `name` obrigatório; identidade/contato/endereço/admin opcionais (GCC-US-04) |
| Quais feature flags existem e em qual granularidade (plano/cliente/grupo/membro)? | US-003, US-007 | Pós MVP |
| Quais informações devem aparecer na auditoria além de uso por membros? | US-006 | Pós MVP |
| Quais validações são necessárias na migração de personas e espaços? | US-009 | Pós 01/06 |

---

## Qualidade — SonarQube do `apps/web`

### SQG Onda 1 — Destravar o deploy e fechar as condições de New Code ✅ (2026-07-29)
- **Spec:** `.specs/features/sonar-quality-gate-conditions/`
- **Entregue:** `lcov` publicado (coverage relatado 0,0% → ~37,7%) · suíte de 12 falhas → 0 ·
  os 14 achados de código novo · `home-legacy` e `aira-squad-legacy` removidos (14 400 ncloc de
  código morto) · `sonar-project.properties` versionado · `S7767` (único HIGH de reliability)
- **Pendente de terceiros:** aplicar `buildspec.patch.yml` no CodeBuild `FRONTEND`
  (`codebuild:UpdateProject`) · classificar os 27 hotspots (*Administer Security Hotspots*)

### SQG Onda 2 — Gate verde nas 16 condições
- **Depende de:** Onda 1 aplicada e medida (T13)
- **Meta de cobertura: > 82%** (definida pelo usuário; o limite do gate é 80% e os 2 pontos
  são margem). Ponto de partida medido em 2026-07-29: **37,7%** pela fórmula do Sonar.
- **Tamanho real do gap: 10 155 unidades** (linhas + condições) a cobrir. Onde estão — os 14
  primeiros diretórios concentram 13 380 das 14 286 descobertas:

  | Diretório | Descobertas | % atual |
  |---|---:|---:|
  | `features/workspaces` | 2 793 | 11,8% |
  | `features/aira-squad` | 2 471 | 59,8% |
  | `features/settings` | 2 401 | 15,2% |
  | `features/tenants` | 952 | 27,5% |
  | `features/research` | 668 | 49,2% |
  | `features/knowledge` | 565 | 6,9% |
  | `components/shared` | 553 | 32,0% |
  | `features/synthetic-users` | 546 | 27,6% |
  | `lib` | 541 | 40,0% |
  | `components` | 499 | 58,6% |
  | `features/review` · `admin` · `users` · `providers` | 1 391 | 11–60% |

  **Só os três primeiros valem 7 665 unidades — 75% do que falta para 82%.** Uma onda 2 que
  ataque `workspaces`, `settings` e `aira-squad` nessa ordem chega perto do alvo antes de tocar
  no resto.

- **Demais condições da onda 2:**
  - `software_quality_high_issues`: **90** → 0 (`S3776` 45 · `S2004` 23 · `S3735` 10 · `S7761` 5)
  - `software_quality_medium_issues`: **368** → 0 (`S3358` 131 · `S4624` 37 · `S6479` 33 · `S6478` 30)
  - `software_quality_reliability_rating`: C → **A** (exige zerar as 108 issues com impacto de
    reliability, não só o HIGH que a onda 1 tirou)
  - `security_hotspots_reviewed`: 0% → 100% (27 hotspots — bloqueado por permissão)
- **Última tarefa, obrigatória:** reintroduzir `-Dsonar.qualitygate.wait=true` no buildspec.
  Enquanto ela não acontecer, nada impede uma regressão de entrar — a flag foi removida na onda 1
  para destravar o deploy (decisão D3).
