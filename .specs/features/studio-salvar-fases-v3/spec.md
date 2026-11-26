# Salvar as fases do Workflow na v3 ao clicar `Continuar` (bloco Processo)

**Status:** Implementado (branch `feat/studio-salvar-fases-v3`: `ac80d6ac` backend, `affab2bb` front; não pushada) — migration no RDS dev e UAT pendentes · **Data:** 28/09/2026 · **Tamanho:** Large (spec + context + tasks; design inline)

## Pedido

> Na página `http://localhost:5173/canvas/studio/squads/comite-de-crise-comportamento-do-consumidor/workflow`,
> quando o usuário clicar no botão continuar, o sistema deve enviar para a requisição do squad as fases que
> estão carregadas. Em cada fase deve ser salvo o nome da fase, a tarefa da fase, os participantes da fase, a
> opção HITL, o teto de palavras (numérico) e quem escreve. Os dados devem ser persistidos na estrutura do squad
> dos endpoints da versão 3, nas tabelas do schema `ai_crew`.

## Estado atual (verificado)

| Fato | Onde |
|---|---|
| O Workflow é o `PlanContent`. O `Continuar` do bloco 3 ("O processo") só rola até o Entregável (`scrollToPlanBlock`), sem gravar nada | `studio/plan/PlanContent.tsx:763`, `:1240-1251` |
| O squad aberto vem de `GET /squad/v3/squads/{slug}` e hidrata a loja **uma vez** (deps `[slug, accessToken]`). Gravar não dispara nova leitura | `studio/lib/use-squad-do-banco.ts:45-75` |
| `PUT /squad/v3/squads/{slug}` já existe: recebe o corpo **inteiro** (`SquadCorpo`, `extra="forbid"`), só `mjv-admin`, e grava vN+1 **published**. Se nada mudou, responde `acao="inalterado"` | `api-ai-squad/src/v3/routes/_crud.py:98-106`, `src/v3/schemas.py:204` |
| `ai_crew.squad_phase` tem `name`, `participants`, `tasks` (por assento) e `hitl BOOLEAN`. **Não tem** a tarefa da fase, o teto, `consolidate` nem quem escreve | `src/ai_crew/models.py:582-612` |
| A hidratação zera `task`, `budget` e `consolidate`, porque o banco não os guarda | `studio/lib/squad-ficha-v3.ts:106-125` |
| O HITL na tela tem 3 respostas (`nunca`/`manual`/`sempre`), derivadas de `participation`+`hitl`+`gateRequired` | `studio/compose/phase-run-mode.ts:66-84` |
| "Quem escreve" é **calculado**: um só participante com `consolidate === "none"` escreve; senão, o orquestrador | `studio/compose/sections/PhaseSection.tsx:125-137` |
| `squad_phase` tem 3 escritores (v3 `escrita.py:454`, ingestor `writer.py:389`, PUT do Studio `writer.py:616`) e 1 leitor (`leitura.py:145`) | grep |

## Requisitos

| ID | Requisito |
|---|---|
| **SF-01** | O clique no `Continuar` do bloco 3 ("O processo") grava as fases do rascunho aberto no squad da v3 e **só depois** rola até o Entregável. Os `Continuar` dos blocos 2 e 4 não mudam. |
| **SF-02** | Cada fase enviada leva: `phase_id`, `ordinal`, `name`, `task` (tarefa da fase), `participants`, `hitl` (`nunca`\|`manual`\|`sempre`), `budget` (inteiro ≥ 0 ou nulo) e `writer` (slug do agente que escreve, ou `orchestrator`). Leva também `consolidate`, de onde o `writer` é derivado, e os campos que a v3 já guarda (`primitive`, `tasks`, `rounds`, `slots`, `artifact`, `variant`, `gate`). |
| **SF-03** | As fases enviadas **substituem** as fases do squad (fase apagada no rascunho some da versão nova). Os demais campos do squad (papéis, membros, contexto, objetivo, rubrica, readout…) são os da ficha **atual do banco**. O `Continuar` grava as fases e nada mais. |
| **SF-04** | Migration no schema `ai_crew`: `squad_phase` ganha `task TEXT`, `budget INTEGER` (CHECK `>= 0`), `consolidate TEXT` e `writer TEXT`. A coluna `hitl` passa de `BOOLEAN` para `TEXT NOT NULL DEFAULT 'nunca'` com CHECK `IN ('nunca','manual','sempre')`. Os dados existentes convertem com `true→'manual'` e `false→'nunca'`. O downgrade volta `hitl` a booleano, com `'nunca'→false` e o resto `→true`. |
| **SF-05** | Contrato v3 (`FaseDoSquad` e a ficha): novos `task`, `budget` (`>= 0`), `consolidate` e `writer`, todos opcionais. `hitl` vira `Literal["nunca","manual","sempre"]` (default `"nunca"`). |
| **SF-06** | Os outros dois escritores de `squad_phase` (ingestor e PUT do Studio em `writer.py`) passam a gravar `hitl` em texto: o booleano do `RecipePhaseDoc` vira `'manual'`/`'nunca'`. As colunas novas ficam nulas nesses caminhos. |
| **SF-07** | Ida e volta sem perda: reabrir o squad (F5) mostra as mesmas fases, com nome, tarefa, participantes, HITL nas 3 respostas, teto e `consolidate` (portanto o mesmo "Quem escreve"). |
| **SF-08** | Enquanto grava, o botão fica desabilitado e com indicação de progresso. Com erro (403, 404, 409, 422, rede), um toast mostra a mensagem, a tela fica no bloco 3 e o rascunho não se perde. No sucesso não há toast; a própria rolagem confirma. Com `inalterado`, também só rola. |
| **SF-09** | Squad desta aba (`estado: 'local'`, nunca veio do banco) não tem o que atualizar na v3. Nele o `Continuar` só rola, como hoje. |
| **SF-10** | A regra de "quem escreve" fica em **uma** função pura, usada pelo painel (`PhaseSection`) e pelo mapeamento de gravação. Assim o que se grava é o que a tela mostra. |

## Fora de escopo

- **O motor não lê `ai_crew`.** Gravar aqui persiste o dado, mas não muda a execução: o motor lê `crew.crew_*`. Ver a memória `project_dois_schemas_crew_e_ai_crew`.
- O ingestor não preenche `task`/`budget`/`consolidate` a partir do `crew_data` (as colunas ficam nulas nos squads ingeridos). Também não entra aqui a pendência R-1, em que o ingestor sobrescreve as edições da v3.
- Gravar o resto do plano (agentes, entregável, contexto) — spec `studio-persistir-squad-autorado`.
- Publicar como rascunho: a v3 publica direto (decisão da `squad-v3-crud-ai-crew`).
- Rodar a migration em homolog/prod.

## Verificação

- **Backend** (`api-ai-squad`):
  - `tests/test_v3_schemas*.py`: `FaseDoSquad` aceita os campos novos, recusa `budget < 0` e `hitl` fora do vocabulário.
  - `-m pg`: PUT → GET devolve `task`/`budget`/`consolidate`/`writer`/`hitl='sempre'`; um segundo PUT idêntico dá `inalterado`; fase omitida some; `writer.py` grava `hitl` em texto.
  - Migration: `alembic upgrade head` e `downgrade -1` no banco de teste, com a conversão bool↔texto verificada.
  - Gates default e `-m pg` contra a baseline (17 e 59 falhas, os MESMOS nós).
- **Front** (`apps/web`):
  - `lib/squad-ficha-v3.test.ts`: ficha → `PhaseSpec` (3 valores de `hitl` → `pausaDaFase`, `task`, `budget`, `consolidate`) e `PhaseSpec` → corpo de fase (inclui `writer`). O round-trip fecha.
  - `plan/PlanContent.test.tsx`: `Continuar` do bloco 3 chama o gravador e só rola no sucesso. Com erro não rola. Blocos 2/4 não gravam.
  - Gates: `pnpm test` (Studio) e `tsc -b` contra a baseline de develop.
- **UAT manual** em `/canvas/studio/squads/comite-de-crise-comportamento-do-consumidor/workflow`: editar tarefa, teto e HITL=Sempre, clicar Continuar, dar F5 e ver os valores de volta. `SELECT` em `ai_crew.squad_phase` da versão nova.

## Resultado (28/09)

| Gate | Baseline (develop `e6863127`) | Depois |
|---|---|---|
| `api-ai-squad` default | 17 failed / 1728 passed | 17 failed / 1740 passed — **mesmos 17 nós** |
| `api-ai-squad` `-m pg` | 59 failed / 363 passed | 59 failed / 373 passed — **mesmos 59 nós** |
| web, Studio (`vitest run src/features/aira-squad/studio`) | 640 passed | 668 passed |
| web `tsc -b` | 0 erros | 0 erros |

Fora do Studio, `library/SquadSessionCard.test.tsx` falha em 2 casos ("Ideation workshop"), também isolado. Não
importa nada do Studio: é anterior a esta entrega. O `ComposeView.test.tsx` falhou 1 caso só na rodada do
`aira-squad` inteiro, sob carga; isolado, passa 96/96.

Desvio de desenho: o teste `test_pg_ai_crew_arquivamento_schema.py::test_downgrade_remove_sem_tocar_linhas` descia
com `-1` e passaria a desfazer esta migration; agora desce até `c9f2a7d31b04` pelo id.
