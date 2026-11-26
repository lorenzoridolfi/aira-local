# Tools do cliente: Espaços e AI Squads — Summary

**Branch:** `feat/tools-cliente-workspaces-ai-squad` (de `develop`)
**Spec:** `spec.md` · **Design:** `design.md` · **Tasks:** `tasks.md` · **Decisões:** `context.md`
**Runbook:** `RUNBOOK.md` — 🔴 **NÃO EXECUTADO**
**Data:** 2026-09-17

---

## O que entrou

Port do `aira-squad-mock/apps/web` (commit `c9c5559`) **mais** o backend, que o
mock não tinha (só `dist/`, e velho).

1. **Espaços e AI Squads viraram tools revogáveis**; `aira_insights` e
   `radar_trends` saíram. O breakdown de consumo com esses nomes ficou intocado.
2. **Uma string só por tool.** A chave da tool é o nome da feature flag
   individual, gravada igual pelo toggle do membro e pela cascata do cliente, e
   lida com esse mesmo nome pelo gate.
3. **Ponte de leitura para o vocabulário antigo** (não existe no mock) — sem ela,
   o deploy devolveria acesso a quem teve Personas revogada.
4. **`mjv-*` sem cliente** não é mais barrado pelas tools do cliente.

## O defeito que isto fecha

A flag individual e a chave da tool nunca foram a mesma string:

| Quem | Gravava / lia |
|---|---|
| `FeatureToggleMatrix` | `'Personas'` (o rótulo) |
| `UpdateTenantToolsUseCase` | `'Personas'` (o rótulo) |
| `useCanUseFeature` | `generate_personas` (a FeatureKey) |

Quem lia procurava `generate_personas`, não achava, caía no default-on e
liberava. **Revogar Personas ou Quali, no membro ou no cliente, nunca bloqueou
nada na navegação.** O toggle mostrava o estado certo porque relia o array que
ele mesmo escreveu — o gate é que nunca viu.

Dois menores, no mesmo caminho:
- `FeatureToggleMatrix.toggle()` reescrevia o array inteiro e **apagava
  `demo_febraban`** a cada clique.
- `?? DEFAULT_TOOLS_ENABLED` era tudo-ou-nada: tool nova num JSON antigo lia
  `undefined`.

## Achados durante a execução

- **O `tsc -b` pegou 14 arquivos que os testes não pegaram** — `CurrentPlanCard`,
  `MemberAuditPanel`, `PlansProvider` e 5 fixtures. A suíte passava sem eles.
- **`plans.feature_flags` é uma quarta gravação do vocabulário antigo**, e é
  `TEXT[]`, não JSON. Não estava no levantamento inicial; entrou no runbook.
- **O audit log não pode ser migrado.** O `feature_key` de um evento é histórico:
  as chaves antigas ficaram no `FEATURE_LABEL` do `MemberAuditPanel` **para
  sempre**, com teste que prova.
- **`AuthProvider` ↔ `TenantProvider` viraram import circular** (o mock tem o
  mesmo). Resolve em runtime — ambos só se chamam em tempo de render —, mas é
  uma fragilidade nova, registrada abaixo.
- **O DS renderiza `tooltip` como Radix Tooltip oculto**, não como `title`: o
  teste do `AppSidebarMVP` só passa com `getByTitle` porque lá o DS está mockado.

## Gates

| Gate | Baseline (develop) | Depois |
|---|---|---|
| `apps/web` `pnpm test` | 279 arq., 3451 testes, **2 falhas** em `SquadSessionCard.test.tsx` | **280 arq., 3485 testes, as MESMAS 2 falhas** |
| `apps/web` `pnpm exec tsc -b` | 0 erros | **0 erros** |
| `apps/api-app` `pnpm test` | 1698 testes, 0 falhas | **1707 testes, 0 falhas** |
| `apps/api-app` `pnpm typecheck` | **138 erros** (inclui testes; nunca foi verde) | 138, os mesmos |

As 2 falhas do `SquadSessionCard` são **pré-existentes** — vermelhas também em
isolamento, sem relação com esta feature.

## O que falta

- [ ] **Executar o runbook** em dev → homolog → prod (`RUNBOOK.md`).
- [ ] **Tirar a ponte de leitura** depois dos três ambientes (passo 5 do runbook).
- [ ] **MR para `develop`** com os dois apps juntos — o web **não** pode ir sem o
      api-app: o zod novo e o payload novo são o mesmo contrato, e separá-los
      deixa o salvar de tools quebrado.
- [ ] **MR `develop` → `homolog`** depois que a primeira mergear.
- [ ] **UAT manual** (T14, itens de app rodando): salvar tools sem 400; revogar
      AI Squads e ver a entrada desabilitada; revogar Personas num membro e ver
      o gate finalmente barrar; `mjv-admin` sem cliente com Espaços habilitado.

## Dívida registrada

- **Import circular `AuthProvider` ↔ `TenantProvider`.** `useCanUseFeature`
  passou a chamar `useTenant()`, e o `TenantProvider` já importava `useAuth`.
  Funciona porque os dois só se chamam em tempo de render, mas o dia em que
  algum deles usar o outro em tempo de módulo, quebra. A saída seria extrair o
  contexto de tenant para um terceiro módulo.
- **A ponte de leitura tem data de validade** e está documentada em três
  arquivos + o passo 5 do runbook. Deixá-la para sempre esconde dados sujos.
