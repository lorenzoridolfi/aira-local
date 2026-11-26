# Corrigir os achados mecânicos que travam o gate remoto — Especificação

**Feature:** `sonar-frontend-mechanical-fixes` · **Data:** 2026-07-30
**Tamanho:** Medium — 27 achados, 3 regras, tudo mecânico. Sem design, sem tasks.md formal (ver
"Passos atômicos" abaixo).
**Relacionado:** [`sonar-overall-conditions`](../sonar-overall-conditions/spec.md) — spec Large que
ataca o mesmo gate no Sonar **local** (onde há admin para marcar Falso Positivo/hotspot). Esta spec
é o recorte menor que dá para fechar **sem nenhuma permissão extra**, medido direto no `sonarlab`
(remoto, o que o CodeBuild realmente usa). Os números daquela spec (88 HIGH/297 MEDIUM, 29/07) já
não valem — o remoto de hoje mostra 1 HIGH/29 MEDIUM, sinal de que grande parte do trabalho já foi
mergeada.

## Problem Statement

O pipeline `FRONTEND` (CodeBuild) está com o estágio `deploy` desabilitado desde 2026-07-30 14:15
("resolução de problema do sonar") e o build mais recente falhou no `sonar-scanner` por
`QUALITY GATE STATUS: FAILED`. Das 16 condições do gate `Sonar way (legacy)`, **6 reprovam** hoje
no `Aira-Platform-Dev-Frontend` (medido via `/api/qualitygates/project_status`):

| Condição | Limite | Atual | Fecha com código? |
| --- | :-: | ---: | :-: |
| `software_quality_high_issues` | 0 | 1 | ✅ esta spec |
| `new_software_quality_medium_issues` | 0 | 1 | ✅ esta spec (é o mesmo item do bloco Overall) |
| `software_quality_medium_issues` | 0 | 29 | ⚠️ parcial — 26 de 29 |
| `software_quality_reliability_rating` | A | C (3) | ❌ os 3 `css:S4662` restantes exigem marcação de Falso Positivo, negada no remoto (403 medido em `sonar-overall-conditions`/D1) |
| `security_hotspots_reviewed` | 100% | 0% | ❌ exige *Administer Security Hotspots*, negado |
| `coverage` (Overall) | 80% | 55,6% | ❌ campanha própria — gap de ~5.600 unidades |

**Esta spec fecha só o que é 100% código**, sem depender de nenhuma permissão de terceiro:
1 HIGH (`typescript:S4123`) + 26 das 29 MEDIUM (`typescript:S6479` ×16, `typescript:S6819` ×10).

⚠️ **Isso NÃO deixa o gate verde.** Depois desta spec sobram 4 condições vermelhas: os 3
`css:S4662` residuais, os 20 hotspots, e a cobertura. Decisão do usuário: atacar só o código agora;
permissão e cobertura ficam para depois.

## Goals

- [ ] `software_quality_high_issues`: 1 → **0**
- [ ] `new_software_quality_medium_issues`: 1 → **0**
- [ ] `software_quality_medium_issues`: 29 → **3** (só os `css:S4662` sobram, fora de alcance)
- [ ] Zero regressão: `pnpm --filter web test` com o mesmo conjunto de passes (1388/1388 hoje) e
      `pnpm --filter web build` verde
- [ ] Nenhuma mudança visual ou de comportamento — são correções de tipagem e semântica de
      acessibilidade, não redesenho

## Out of Scope

| Item | Razão |
| --- | --- |
| Os 3 `css:S4662` (`@reference`/`@source` do Tailwind v4) | Falso positivo do parser CSS; só sai marcando FP, negado no remoto (403) |
| Os 20 hotspots (`S5852`, `S2245`, `S2068`, `S1523`) | Exige *Administer Security Hotspots*, negado; inventário já existe em `sonar-overall-conditions/hotspots-inventario.md` |
| Cobertura 55,6% → 80% | Campanha própria ("onda 2"), ~5.600 unidades |
| Reabilitar o estágio `deploy` do pipeline | Depende das 4 condições acima também fecharem |
| Alterar `sonar-project.properties` ou o buildspec | Fora do escopo de código; buildspec exige `codebuild:UpdateProject`, negado à role SSO |

---

## Os 27 achados (fonte: `/api/issues/search`, `sonarlab`, medido 2026-07-30)

### `typescript:S4123` — 1 item — `await` de valor que não é Promise

| Arquivo:linha |
| --- |
| `src/features/workspaces/hooks/use-workspaces.ts:86` |

**Correção:** remover o `await` desnecessário **ou** corrigir a tipagem da função chamada, conforme
o que o código realmente faz — ler antes de decidir qual dos dois é o bug real.

### `typescript:S6479` — 16 itens — índice de array usado como `key` do React

| # | Arquivo:linha |
| --- | --- |
| 1 | `src/components/ProfileHelpers.tsx:39` |
| 2 | `src/components/shared/PersonaProfileSections.tsx:142` |
| 3 | `src/components/shared/PersonaProfileSections.tsx:301` |
| 4 | `src/features/aira-squad/components/DecisionCouncilReadout.tsx:167` |
| 5 | `src/features/aira-squad/components/IdeationReadout.tsx:232` |
| 6 | `src/features/aira-squad/components/PersonaUserPreview.tsx:54` |
| 7 | `src/features/aira-squad/components/readout-viz.tsx:263` |
| 8 | `src/features/forms/QualiFormsView.tsx:140` |
| 9 | `src/features/research/components/SinteseGeralCard.tsx:167` |
| 10 | `src/features/review/components/GroupHeader.tsx:208` |
| 11 | `src/features/settings/components/dashboard/AdminDashboard.tsx:25` |
| 12 | `src/features/synthetic-users/components/SyntheticUsersGrid.tsx:322` |
| 13 | `src/features/synthetic-users/components/persona-card-helpers.tsx:87` |
| 14 | `src/features/users/UsersView.tsx:291` |
| 15 | `src/features/users/components/GroupQuestionsPanel.tsx:200` |
| 16 | `src/features/workspaces/components/WorkspacesView.tsx:69` |

**Correção:** trocar `key={index}` por um identificador estável do próprio item (`item.id` ou
equivalente). ⚠️ Se o item da lista não tiver id estável, **não inventar um** — reportar como caso à
parte em vez de compor `${index}-${algo}` (isso só disfarça a issue, não resolve o risco de
remontagem que a regra aponta).

### `typescript:S6819` — 10 itens — role ARIA onde existe elemento HTML nativo equivalente

| # | Arquivo:linha | Troca sugerida |
| --- | --- | --- |
| 1 | `src/features/aira-squad/library/SquadSessionsActivity.tsx:194` | `role="presentation"` → `<img alt=...>` |
| 2 | `src/components/shared/EntityCard.tsx:140` | role de botão → `<button>` |
| 3 | `src/features/aira-squad/components/ExpandableCard.tsx:55` | role de botão → `<button>` |
| 4 | `src/features/aira-squad/components/readout-viz.tsx:367` | `role="img"` → `<img alt=...>` |
| 5 | `src/features/research/components/QualiCard.tsx:331` | role de botão → `<button>` |
| 6 | `src/features/synthetic-users/components/PersonaListItem.tsx:47` | role de botão → `<button>` |
| 7 | `src/features/workspaces/components/ChatSessionsPanel.tsx:96` | role de botão → `<button>` |
| 8 | `src/features/workspaces/components/SlashMenu.tsx:35` | `role="listbox"` → `<select>`/`<datalist>` |
| 9 | `src/features/workspaces/components/SlashMenu.tsx:42` | `role="option"` → `<option>` |
| 10 | `src/features/workspaces/components/UploadRowsList.tsx:29` | `role="status"` → `<output>` |

**Correção:** trocar o elemento pelo nativo indicado pela mensagem exata da issue (ler cada uma —
a tabela acima resume, o Sonar às vezes lista 2 alternativas). ⚠️ Onde o elemento tiver estilização
própria via CSS/classe amarrada à tag atual, verificar que a troca não quebra o layout — não é
"trocar cego", é troca de tag com o mesmo visual.

---

## Requisitos

| ID | Requisito | Critério de aceite |
| --- | --- | --- |
| SONARFIX-01 | `S4123` corrigido | issue não aparece mais em `issues/search?resolved=false&rules=typescript:S4123` |
| SONARFIX-02 | As 16 `S6479` corrigidas | zero ocorrências da regra no `apps/web/src` após novo scan |
| SONARFIX-03 | As 10 `S6819` corrigidas | zero ocorrências da regra no `apps/web/src` após novo scan |
| SONARFIX-04 | Sem regressão de teste | `pnpm --filter web test` — mesmo total de passes (1388) ou mais, zero falhas novas |
| SONARFIX-05 | Sem regressão de build | `pnpm --filter web build` verde |
| SONARFIX-06 | Sem regressão visual | qualquer elemento trocado por `S6819` mantém a aparência (checagem visual dos 10 pontos, não só teste automatizado) |
| SONARFIX-07 | Gate remoto medido pós-fix | novo `sonar-scanner` no `sonarlab` confirma `high_issues=0`, `medium_issues=3`, `new_*medium_issues=0` |

## Edge Cases

- WHEN um item de lista (`S6479`) não tiver id estável no dado que a API retorna THEN a correção
  SHALL usar o campo mais próximo de um identificador (nunca compor com o próprio índice) e, se não
  existir nenhum, SHALL ser reportado como caso à parte antes de "resolver" com um id fabricado
- WHEN a troca de role (`S6819`) estiver em um componente com testes existentes THEN os testes
  SHALL continuar passando sem alteração de seletor — se precisarem mudar, é sinal de que o
  comportamento (não só a semântica) mudou, e isso é regressão
- WHEN o novo scan no `sonarlab` mostrar contagem diferente do previsto (0 HIGH / 3 MEDIUM) THEN
  SHALL investigar antes de declarar a spec concluída — não presumir que "melhorou" é suficiente

## Success Criteria

- [ ] Os 27 achados fecham exatamente como listado (SONARFIX-01 a 03)
- [ ] `SONARFIX-04`/`05`/`06` verdes
- [ ] `SONARFIX-07` medido no `sonarlab` (não só localmente) — é o remoto que bloqueia o deploy
- [ ] Relatório final explícito: quais das 4 condições continuam vermelhas e por quê (herda de
      `sonar-overall-conditions`, não precisa remedir hotspot/cobertura aqui)
