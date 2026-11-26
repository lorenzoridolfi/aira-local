# Compor do Studio lido da v3 (`GET /squad/v3/squads/{slug}`)

**Status:** Implementado (branch `feat/studio-compor-via-v3`, não pushada) — UAT manual pendente · **Data:** 25/09/2026 · **Tamanho:** Medium (design inline, tarefas implícitas)

## Pedido

> a página `http://localhost:5173/canvas/studio/squads/synthetic-focus-group` abre o squad synthetic-* e, em vez de
> apresentar os dados do squad, mostra "Este squad não está na biblioteca · rascunhos vivem só nesta aba até a
> publicação existir no motor." **Os dados do squad devem vir SOMENTE do banco de dados.**

## Causa (verificada)

| Fato | Onde |
|---|---|
| A estante lista pela v3 (`studio-estante-via-v3`, !488); o compor segue lendo a loja semeada pela fixture `mocks/studio-corpus.json` | `compose/ComposeView.tsx:209-210`, `lib/use-studio-draft.ts:37` |
| `synthetic-focus-group` existe na fixture só como **receita**, não como squad (a fixture tem 7 squads; ele não é um deles) → `squad === null` → `StudioNotFound` | `ComposeView.tsx:530`, `node -e` sobre a fixture |
| Mesma queda para os outros 4 squads só da v3 (`decision-council`, `ideation-workshop`, `ideation-workshop-v2`, `structured-debate`) | memória `project_studio_estante_via_v3` |
| A ficha do banco tem tudo que o compor precisa para abrir: identidade, `roles`, `phases` (id, nome, primitiva, participantes, tarefas, rodadas, artefato, variante, gate, hitl), `members`, `readout_template`, `backbone` | `leitura.ficha("squad", "synthetic-focus-group")` no RDS dev: 1 papel, 5 fases, 0 membros |
| `useFetch` só devolve a mensagem de erro (perde o status), então não separa 404 de falha | `hooks/use-fetch.ts:67` |

## Requisitos

| ID | Requisito |
|---|---|
| **CV3-01** | Ao abrir `/canvas/studio/squads/:slug` (qualquer aba), o compor lê `GET /squad/v3/squads/{slug}` e mostra squad, papéis e fases **da ficha do banco**. |
| **CV3-02** | A fixture **nunca** é fonte do squad aberto: se o slug existir na fixture e no banco, vale o banco; se existir só na fixture, é "não encontrado". |
| **CV3-03** | Enquanto a ficha carrega, a tela mostra carregamento (não pisca o `StudioNotFound`). 404 → `StudioNotFound`. Outro erro → mensagem de erro, sem fallback. |
| **CV3-04** | Mapeamento ficha → `StudioSquad`: `slug`, `name`, `description`, `language`, `orchestrator_title`, `context`, `context_strategic`, `posture`, `objective_*` → `objectiveChain`, `status` → `lifecycle`, `origin` (`panel`→`panel`, resto→`git`), `quality_gate_enabled`/`quality_gate_rubric` → `qualityGate`, `members` → `members` (`agent_slug`, `role_id`, `dossier_slug`, `ordinal`), `synthesizerAgent` = membro do papel `synthesizer` ?? `synthesizer_fallback_agent_slug`. Campos que o banco não guarda (`judgeModel`, `grounding`, `samples`, `rationale`) ficam vazios/nulos. |
| **CV3-05** | Mapeamento ficha → `StudioRecipe` **própria do squad** (D-2): `roles`, `phases` (cada `phase` vira `PhaseSpec`; `fields`, `inject`, `budget`, `units`, `unit`, `unitsFrom`, `consolidate` = `null` — o banco não os guarda), `backbone`, `readout_template`. |
| **CV3-06** | Squad criado/duplicado nesta aba (na loja, fora da fixture) continua abrindo pela loja (D-3). |
| **CV3-07** | Editar e salvar na aba continua funcionando como hoje (em memória); trocar de aba do mesmo squad não descarta o salvo (D-4). |

## Decisões propostas

- **D-1 — Hidratar a loja com a ficha, e não reescrever o compor.** Nova ação `squad/hydrate` (upsert de squad+receita).
  Todo o compor (rascunho, desfazer, validação, plano) continua lendo a loja, que passa a conter o dado do banco para
  aquele slug. Reescrever os ~1.500 linhas do `ComposeView` para outra fonte é risco sem ganho.
- **D-2 — Receita própria `${slug}-receita`.** A ficha traz as fases DO SQUAD. Hidratar na receita compartilhada da
  fixture (`crisis-committee` serve 4 squads) mudaria o processo dos outros em silêncio. O nome da receita é
  `recipe_origin` (o template de onde veio).
- **D-3 — Squad só da sessão não consulta o banco.** A escrita do Studio ainda não passa pela v3; sem isso,
  "Criar squad" abriria em `StudioNotFound`.
- **D-4 — Re-hidratar só quando a ficha mudar** (`version` + `updated_at` diferentes da última hidratada para o slug).
  Voltar ao squad busca de novo; a loja só é sobrescrita se o banco tiver versão nova.

## Fora de escopo (limitação conhecida)

- **Os agentes do elenco** continuam vindo da fixture (`state.agents`). Membro cujo agente só existe no banco aparece
  sem card. (`synthetic-focus-group` tem 0 membros.) Ler agentes da v3 é a entrega seguinte.
- Salvar/publicar na v3 (`PUT`): spec `studio-persistir-squad-autorado`.
- Os avatares/fases dos cards da estante seguem enriquecidos pela loja (D-1 de `studio-estante-via-v3`).
- Backend: nenhuma mudança.

## Verificação

- `lib/squad-ficha-v3.test.ts`: mapeamento (CV3-04/05) com a ficha real de `synthetic-focus-group` como fixture de teste,
  e um caso com membros + sintetizador.
- `studio-store.test.tsx`: `squad/hydrate` insere, substitui o squad da fixture e não toca receita compartilhada.
- `ComposeView.test.tsx`: carregando / 404 / erro / abre com dados da ficha (CV3-01/02/03); squad local não busca (CV3-06).
- Gates: `pnpm test` (arquivos do Studio) e `tsc -b`, contra a baseline de develop.
- Manual: `/canvas/studio/squads/synthetic-focus-group` mostra as 5 fases.

## Resultado (25/09)

- D-1…D-4 confirmadas; agentes do elenco ficaram fora (resposta do usuário).
- Código: `lib/squad-ficha-v3.ts` (mapeamento), `lib/use-squad-do-banco.ts` (leitura + hidratação, separa 404 de erro),
  ação `squad/hydrate` + `versaoDoBancoPorSquad` na loja, e o `ComposeView` virou um invólucro que só monta o compor
  depois da hidratação — o `useStudioDraft` copia a loja no 1º render do slug e congelaria o squad da fixture.
- Testes: `squad-ficha-v3.test.ts` (5, com a ficha real do RDS dev), `use-squad-do-banco.test.tsx` (6),
  `studio-store.test.tsx` (+2 de hydrate), `ComposeView.test.tsx` (+2: carregando e erro; o hook é dublado pela loja).
- `tsc -b --force`: 0 erros. `vitest` em `features/aira-squad` + `App.routes`: 1670 passam; só as 2 falhas
  PRÉ-EXISTENTES de `SquadSessionCard`.
- UAT no navegador NÃO executada (extensão do Chrome desconectada).
