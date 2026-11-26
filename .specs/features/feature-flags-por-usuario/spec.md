# Feature Flags por Usuário — Especificação

## Problem Statement

A página de settings de cliente (`/settings/tenant/:id`) possui um painel de feature flags globais (TenantToolsPanel) que controla Personas e Pesquisa Quali a nível de tenant, e um componente de toggle por usuário (FeatureToggleMatrix) que ainda usa dados mock sem persistência. O problema é que não existe camada de persistência: nem o backend armazena as flags por usuário, nem os endpoints expõem essa operação. Como consequência, qualquer alteração feita na interface é perdida ao recarregar a página.

## Goals

- [ ] Adicionar campo `feature_flags Json?` nas tabelas `users` e `mjv_customer_assignments` no banco de dados
- [ ] Criar endpoints de API para ler e atualizar feature flags individuais por usuário
- [ ] Conectar o `FeatureToggleMatrix` ao backend, eliminando os mocks
- [ ] Garantir que a flag global do tenant (TenantToolsPanel) continue sendo pré-condição: quando uma tool está OFF no tenant, o toggle individual fica desabilitado na UI

## Out of Scope

| Feature | Reason |
|---------|--------|
| Feature flags para Aira Insights e Radar Trends | Estão marcados como "coming soon" no código; fora de escopo desta entrega |
| Auditoria de quem alterou qual flag | Infraestrutura de audit-log separada |
| Herança automática (copiar flags do plano para usuário no cadastro) | Iteração futura |
| API pública para o próprio usuário gerenciar suas flags | Apenas admins MJV gerenciam |

---

## Contexto Técnico

### Modelo de dados atual (sem persistência)

| Tabela | Campo | Status |
|--------|-------|--------|
| `tenants` | `tools_enabled` | ❌ Não existe no DB (mock no frontend) |
| `users` | `feature_flags` | ❌ Não existe |
| `mjv_customer_assignments` | `feature_flags` | ❌ Não existe |

### Fluxo de autorização existente (frontend)

```
Tenant tools_enabled (global) → se OFF → toggle do usuário fica forced OFF
                                → se ON  → toggle individual do usuário prevalece
```

### Formato JSON acordado

```json
[
  { "name": "Personas", "enable": true },
  { "name": "Pesquisa Quali", "enable": false }
]
```

### Separação de tabelas por tipo de usuário

- **Usuário do cliente** (`appRole: customer-admin | customer-member`): flag salva em `users.feature_flags` — pois pertence a um único tenant
- **Usuário MJV** (`appRole: mjv-admin | mjv-member`): flag salva em `mjv_customer_assignments.feature_flags` — pois um MJV pode estar em múltiplos clientes com permissões diferentes por cliente

---

## User Stories

### P1: Persistir feature flags de usuário do cliente ⭐ MVP

**User Story**: Como admin MJV, quero habilitar ou desabilitar Personas/Pesquisa Quali individualmente para cada usuário do cliente, e que essa configuração seja persistida no banco de dados.

**Why P1**: É o núcleo da feature. Sem persistência, nenhum outro item tem valor.

**Acceptance Criteria**:

1. WHEN admin MJV aciona o toggle de uma feature flag de um usuário do cliente THEN sistema SHALL chamar `PATCH /admin/customers/:customerId/members/:memberId/feature-flags`
2. WHEN a requisição é processada THEN sistema SHALL salvar `[{ name: 'Personas', enable: <valor> }]` em `users.feature_flags`
3. WHEN a página é recarregada THEN sistema SHALL exibir o estado persistido para cada usuário
4. WHEN o endpoint retorna sucesso THEN sistema SHALL atualizar o estado local do componente sem reload
5. WHEN o endpoint retorna erro THEN sistema SHALL reverter o toggle visualmente e exibir toast de erro

**Independent Test**: Alterar toggle de Personas de um usuário, recarregar a página, verificar que o toggle mantém o estado.

---

### P1: Persistir feature flags de usuário MJV por cliente ⭐ MVP

**User Story**: Como admin MJV, quero habilitar ou desabilitar Personas/Pesquisa Quali individualmente para cada membro MJV dentro de um cliente específico, salvo no assignment daquele cliente.

**Why P1**: Um MJV pode ter Personas habilitado em um cliente e desabilitado em outro — o vínculo correto é no assignment.

**Acceptance Criteria**:

1. WHEN admin MJV aciona o toggle de uma feature flag de um usuário MJV no contexto de um cliente THEN sistema SHALL chamar `PATCH /admin/customers/:customerId/mjv-members/:mjvMemberId/feature-flags`
2. WHEN a requisição é processada THEN sistema SHALL salvar `[{ name: 'Personas', enable: <valor> }]` em `mjv_customer_assignments.feature_flags`
3. WHEN a página é recarregada THEN sistema SHALL exibir o estado persistido para aquele MJV naquele cliente
4. WHEN o endpoint retorna sucesso THEN sistema SHALL atualizar o estado local sem reload
5. WHEN o endpoint retorna erro THEN sistema SHALL reverter o toggle e exibir toast de erro

**Independent Test**: Alterar toggle de Pesquisa Quali de um membro MJV, recarregar a página, verificar que o toggle mantém o estado.

---

### P1: Incluir feature_flags na resposta dos endpoints de listagem ⭐ MVP

**User Story**: Como frontend, quero que os endpoints de listagem de membros (clientes e MJV) retornem o campo `feature_flags` para poder renderizar o estado correto dos toggles sem chamadas adicionais.

**Why P1**: Sem isso, o FeatureToggleMatrix não consegue mostrar o estado inicial correto.

**Acceptance Criteria**:

1. WHEN `GET /admin/customers/:customerId/members` é chamado THEN sistema SHALL incluir `feature_flags` em cada membro retornado
2. WHEN `GET /admin/customers/:customerId/mjv-members` é chamado THEN sistema SHALL incluir `feature_flags` em cada assignment retornado
3. WHEN um usuário ainda não tem flags configuradas THEN sistema SHALL retornar `feature_flags: null` ou `[]`

**Independent Test**: Chamar GET /members após configurar flags e verificar que os dados aparecem na resposta.

---

### P2: Desabilitar toggle individual quando a flag global do tenant está OFF

**User Story**: Como admin MJV, quero que o toggle individual de um usuário fique desabilitado (visualmente bloqueado) quando a feature está desativada globalmente no tenant, refletindo que a restrição global prevalece.

**Why P2**: Regra de negócio visual já existe no frontend — agora precisa se basear em dados reais do backend.

**Acceptance Criteria**:

1. WHEN `tenant.tools_enabled.personas_sinteticas === false` THEN sistema SHALL exibir o toggle de Personas de cada usuário como `disabled` e `checked: false`
2. WHEN `tenant.tools_enabled.pesquisa_quali === false` THEN sistema SHALL exibir o toggle de Pesquisa Quali de cada usuário como `disabled` e `checked: false`
3. WHEN a flag global é reabilitada no TenantToolsPanel THEN sistema SHALL restaurar os toggles individuais para o estado persistido

**Independent Test**: Desabilitar Personas no TenantToolsPanel e verificar que todos os toggles individuais ficam cinza/disabled.

---

## Edge Cases

- WHEN feature_flags no DB está `null` THEN sistema SHALL tratar como todos habilitados (comportamento default permissivo)
- WHEN o payload enviado ao backend contém apenas uma feature THEN sistema SHALL fazer merge com as flags existentes, não sobrescrever todo o array
- WHEN dois admins alteram o mesmo toggle simultaneamente THEN sistema SHALL aplicar o último PUT (last-write-wins, sem conflito de concorrência)
- WHEN memberId não pertence ao customerId na URL THEN sistema SHALL retornar 404
- WHEN usuário não tem appRole que permite essa operação THEN sistema SHALL retornar 403

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
|----------------|-------|-------|--------|
| FF-01 | P1: Persistir flags usuário cliente — PATCH endpoint | Design | Pending |
| FF-02 | P1: Persistir flags usuário cliente — migration users | Design | Pending |
| FF-03 | P1: Persistir flags usuário MJV — PATCH endpoint | Design | Pending |
| FF-04 | P1: Persistir flags usuário MJV — migration mjv_customer_assignments | Design | Pending |
| FF-05 | P1: GET members retorna feature_flags | Design | Pending |
| FF-06 | P1: GET mjv-members retorna feature_flags | Design | Pending |
| FF-07 | P1: Frontend conecta FeatureToggleMatrix ao backend (customer) | Design | Pending |
| FF-08 | P1: Frontend conecta FeatureToggleMatrix ao backend (MJV) | Design | Pending |
| FF-09 | P1: Otimismo UI com rollback em erro | Design | Pending |
| FF-10 | P2: Disable visual quando global OFF | Design | Pending |

**Coverage:** 10 total, 0 mapeados a tasks, 10 unmapped ⚠️

---

## Success Criteria

- [ ] Toggle de Personas/Pesquisa Quali por usuário persiste após reload da página
- [ ] Usuários MJV têm flags independentes por cliente (assignment)
- [ ] Nenhum mock de feature flags é usado em produção (MOCK_FEATURE_REVOKES removido)
- [ ] Endpoints retornam 200 em menos de 500ms
- [ ] Sem erros 500 em cenários de flags null/vazias

---

# Incremento 2 — Cascata da flag global do tenant

## Problem Statement

O painel de feature flags **global** do tenant (`TenantToolsPanel`) controla Personas e Pesquisa Quali a nível de tenant via `tools_enabled`. Ao investigar, descobriu-se que:

1. `tools_enabled` **não é persistido no backend** — não há coluna no model `Tenant`, e o `TenantsProvider.update()` descarta o patch (não está em `persistableFields`). A mudança vive só no estado local e se perde no reload.
2. Desligar a flag global **não propaga** para os `feature_flags` individuais dos usuários do tenant — o efeito atual é apenas um override **visual** no `FeatureToggleMatrix`, sem persistência.

O usuário espera que desabilitar uma flag global **dispare a desativação persistida** daquela feature em todos os usuários relacionados ao tenant.

## Decisões de produto (capturadas via discuss)

| Decisão | Escolha |
|---------|---------|
| Escopo da cascata | Customer members **+** MJV assignments do tenant |
| Re-habilitação da flag global | Restaura **todos** para habilitado (`enable: true`) — perde opt-outs manuais |
| Onde executa | **Backend**, endpoint dedicado que persiste `tools_enabled` no tenant **e** cascateia numa única requisição |

## Regras

- Apenas tools **revogáveis** cascateiam: `personas_sinteticas → "Personas"` e `pesquisa_quali → "Pesquisa Quali"`. `aira_insights`/`radar_trends` (coming soon) não têm flag individual.
- **Diff-based**: só os tools que **mudaram de estado** cascateiam. Toggle de Personas não deve sobrescrever opt-outs manuais de Pesquisa Quali.
- Cascata define, em cada usuário, o `enable` da feature = novo valor do tool (false ao desligar, true ao religar), preservando as demais features no array.

## User Stories

### P3: Cascata da flag global para feature_flags dos usuários

**User Story**: Como admin MJV, quero que desabilitar (ou reabilitar) uma feature global no `TenantToolsPanel` persista `tools_enabled` no tenant e propague aquele estado para os `feature_flags` de todos os usuários do tenant (cliente + MJV), numa única requisição.

**Acceptance Criteria**:

1. WHEN admin MJV alterna um tool no `TenantToolsPanel` THEN sistema SHALL chamar `PATCH /admin/customers/:customerId/tools` com o `toolsEnabled` completo
2. WHEN a requisição é processada THEN sistema SHALL persistir `tools_enabled` na tabela `tenants`
3. WHEN um tool revogável muda de `true → false` THEN sistema SHALL setar `enable: false` para a feature correspondente em **todos** os `users.feature_flags` e `mjv_customer_assignments.feature_flags` do tenant
4. WHEN um tool revogável muda de `false → true` THEN sistema SHALL setar `enable: true` para a feature correspondente em todos os usuários do tenant
5. WHEN apenas um tool muda THEN sistema SHALL NOT alterar as flags das demais features (diff-based)
6. WHEN a página recarrega THEN sistema SHALL refletir tanto o `tools_enabled` quanto os `feature_flags` cascateados
7. WHEN `feature_flags` de um usuário é `null` THEN sistema SHALL criar a entrada apenas para a feature cascateada (demais permanecem implicitamente habilitadas)

**Independent Test**: Desligar Personas no TenantToolsPanel; verificar no banco que todos os usuários do tenant têm `{name:'Personas', enable:false}`; recarregar e confirmar persistência; religar e confirmar `enable:true`.

## Requirement Traceability (Incremento 2)

| Requirement ID | Story | Phase | Status |
|----------------|-------|-------|--------|
| FF-11 | Schema: coluna `tools_enabled` em `tenants` + migration | Tasks | Pending |
| FF-12 | Domain: `CustomerAccount.updateTools` + `setFeatureFlag` em CustomerMember/MjvAssignment | Tasks | Pending |
| FF-13 | Use case: `UpdateTenantToolsUseCase` com cascata diff-based | Tasks | Pending |
| FF-14 | HTTP: `PATCH /admin/customers/:id/tools` + DTO + módulo | Tasks | Pending |
| FF-15 | Frontend: `TenantsProvider` roteia `tools_enabled` para o endpoint | Tasks | Pending |
| FF-16 | Frontend: refresh das listas de membros após cascata | Tasks | Pending |

## Success Criteria (Incremento 2)

- [ ] Desligar tool global persiste `tools_enabled` e sobrevive ao reload
- [ ] Cascata grava `feature_flags` em customer members **e** mjv assignments do tenant
- [ ] Diff-based: alterar um tool não mexe nas flags de outro
- [ ] Religar restaura `enable: true` para todos
- [ ] Uma única requisição HTTP a partir do frontend

---

# Incremento 3 — Override individual independente da flag global

## Problem Statement

O Incremento 1 (P2 / FF-10) estabeleceu a flag global do tenant como **teto** (ceiling):
quando uma tool está OFF no `TenantToolsPanel`, o toggle individual de cada membro fica
`disabled` + `checked:false` (`FeatureToggleMatrix.tsx:110-112`), impedindo qualquer ajuste
por membro. Isso bloqueia o caso de uso reportado pelo usuário:

> "Quando habilito/desabilito uma feature flag do cliente, o sistema deve aplicar a todos os
> membros associados (cascata — já funciona). **Contudo, o sistema deve permitir habilitar ou
> desabilitar um membro específico** — hoje não está permitindo."

**Decisão de produto (confirmada com o usuário):** o toggle do cliente passa a ser
**aplicação em massa** (bulk apply via cascata, mantida do Incremento 2), e cada membro pode
ser **sobrescrito individualmente em qualquer direção, independente do estado global**. A flag
global deixa de ser teto e vira apenas um atalho de aplicação em lote.

**Isto SUBSTITUI a regra P2 / FF-10** ("disable visual quando global OFF").

## Contexto Técnico

- Gate de feature em **runtime ainda não existe**: `useCanUseFeature()` em
  `AuthProvider.tsx:286-291` é placeholder que sempre retorna `true`. As flags por membro hoje
  só alimentam a UI admin (`FeatureToggleMatrix`); não bloqueiam acesso real no app. Logo, esta
  mudança é **somente de UI** e não tem efeito colateral no runtime do membro.
- Backend (`UpdateCustomerMemberFeatureFlagsUseCase` / `UpdateMjvMemberFeatureFlagsUseCase`) **já
  aceita** o PATCH por membro sem checar `tools_enabled` do tenant — ou seja, já é compatível
  com o modelo de override. Nenhuma mudança de backend é necessária.
- A cascata (Incremento 2) permanece **inalterada**: toggle global continua propagando para
  todos (bulk apply).

## User Stories

### P4: Override individual permitido com a flag global OFF ⭐

**User Story**: Como admin MJV, quero habilitar ou desabilitar Personas/Pesquisa Quali para um
membro específico **mesmo quando a tool está desligada no nível do cliente**, para tratar
exceções por membro sem depender do estado global.

**Acceptance Criteria**:

1. WHEN `onFeatureFlagChange` está presente e `viewerContext !== 'mjv'` THEN o toggle individual
   de cada feature revogável SHALL ser editável (`disabled:false`), **independente** de
   `tools_enabled[tool]`
2. WHEN o admin alterna o toggle de um membro THEN o sistema SHALL persistir o novo estado via
   `PATCH /admin/customers/:id/members/:memberId/feature-flags` (comportamento atual mantido)
3. WHEN `tools_enabled[tool] === false` mas o membro tem `{name, enable:true}` THEN o toggle
   SHALL aparecer `checked:true` (reflete o estado **individual** persistido, não o global)
4. WHEN `feature_flags` do membro é `null` THEN o toggle SHALL aparecer `checked:true` (default
   permissivo, comportamento atual mantido)
5. WHEN `viewerContext === 'mjv'` THEN o toggle SHALL permanecer `checked:true` + `disabled`
   (regra §13 C1 inalterada — MJV não tem opt-out individual)
6. WHEN o admin toggla a flag global no `TenantToolsPanel` THEN a cascata SHALL continuar
   aplicando o estado a todos os membros (Incremento 2 inalterado — bulk apply)

**Independent Test**: Com Personas OFF no `TenantToolsPanel`, abrir o accordion de um membro,
confirmar que o toggle de Personas está habilitado (não cinza), alterná-lo para ON e verificar
que persiste após reload.

## Out of Scope (Incremento 3)

| Item | Razão |
|------|-------|
| Implementar o gate de runtime (`useCanUseFeature`) | Placeholder pré-existente; trabalho separado, não é o sintoma reportado |
| Mudança de backend | PATCH por membro já compatível com override |
| Indicador visual de "membro divergente do global" | Não solicitado; evitar over-engineering |

## Requirement Traceability (Incremento 3)

| Requirement ID | Story | Phase | Status |
|----------------|-------|-------|--------|
| FF-17 | P4: `FeatureToggleMatrix` — `disabled` deixa de depender de `globallyOn` | Execute | ✅ Done |
| FF-18 | P4: `FeatureToggleMatrix` — `checked` reflete só o estado individual | Execute | ✅ Done |
| FF-19 | P4: Atualizar comentários/cabeçalho do componente (regra de teto → override) | Execute | ✅ Done |
| FF-20 | P4: Teste do `FeatureToggleMatrix` cobrindo override com global OFF | Execute | ✅ Done |

> **Supersede:** FF-10 (P2) está substituído por FF-17/FF-18 (regra de teto → override individual).

## Success Criteria (Incremento 3)

- [ ] Com tool global OFF, o toggle individual fica editável e clicável
- [ ] Toggle reflete o estado persistido do membro, não o global
- [ ] Persistência por membro funciona após reload
- [ ] MJV continua checked+disabled (sem regressão)
- [ ] Cascata do toggle global inalterada (bulk apply)
