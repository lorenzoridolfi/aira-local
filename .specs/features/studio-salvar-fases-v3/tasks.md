# Tarefas — studio-salvar-fases-v3

Branch: `feat/studio-salvar-fases-v3` (de develop `e6863127`). Antes de T1, registrar a baseline dos gates.

## Backend (`apps/api-ai-squad`)

**T1 — Migration `squad_phase`** (SF-04)
- Onde: `alembic/versions/<rev>_ai_crew_squad_phase_campos_da_fase.py`, com `down_revision = "a7c3e9f1b2d4"`.
- Faz: adiciona `task`, `budget` (+CHECK), `consolidate` e `writer`. Troca `hitl` para TEXT via `USING CASE`, com
  default `'nunca'` e CHECK. O downgrade é o inverso.
- Pronto quando: `upgrade head` e `downgrade -1` rodam no banco de teste e a conversão é verificada por um teste `-m pg`.

**T2 — Model** (SF-04) · depende de T1
- `src/ai_crew/models.py:SquadPhase`: as 4 colunas novas; `hitl: Mapped[str]` com `CheckConstraint`.
- Pronto quando: `test_pg_ai_crew_schema.py` passa (o schema do model bate com o da migration).

**T3 — Contrato v3** (SF-05) · [P]
- `src/v3/schemas.py:FaseDoSquad`: `task`, `budget: int | None = Field(None, ge=0)`, `consolidate`, `writer` e
  `hitl: Literal[...] = "nunca"`.
- Testes: unitários do schema (aceita, recusa `budget` negativo e `hitl` inválido).

**T4 — Escrita e leitura v3** (SF-02/03/05) · depende de T2 e T3
- `src/ai_crew/escrita.py:454` (INSERT com as colunas novas) e `leitura.py:145` (o `json_build_object` com as colunas novas).
- Testes `-m pg`: PUT→GET round-trip, `inalterado` no 2º PUT, fase omitida some.

**T5 — Escritores legados** (SF-06) · depende de T2
- `src/ai_crew/writer.py:389` e `:616`: `hitl` = `'manual' if f.hitl else 'nunca'`.
- Testes: `test_pg_ai_crew_ingest.py` / `test_pg_ai_crew_gravar_squad.py` verdes, mais uma asserção do valor em texto.

## Front (`apps/web`, `features/aira-squad/studio`)

**T6 — `quemEscreve` puro** (SF-10) · [P]
- Extrair a regra de `PhaseSection.tsx:125-137` para `compose/phase-writer.ts`
  (`quemEscreveDaFase(spec, occupants, orchestratorTitle)` → `{ slug | "orchestrator", nome, avatarSrc }`).
  O `PhaseSection` passa a usá-la.
- Testes: `phase-writer.test.ts` (1 participante com `none` → agente; os demais casos → orquestrador).

**T7 — Mapeamento ida e volta** (SF-02/05/07) · depende de T6
- `lib/squad-ficha-v3.ts`: tipo da ficha com os campos novos. `faseDaFicha` lê `task`, `budget` e `consolidate`, e
  converte `hitl` texto → `setPausa` (preenche `participation`/`hitl`/`gateRequired`). A função nova
  `faseParaFicha(fase, occupants, orchestratorTitle)` faz o caminho inverso.
- Testes: `squad-ficha-v3.test.ts` com os 3 valores de HITL e round-trip.

**T8 — Gravador** (SF-03/08/09, D-5) · depende de T7
- `lib/use-salvar-fases-v3.ts`: `salvarFases(slug, recipe, occupants, orchestratorTitle)` →
  `apiFetch GET` → troca `phases` → remove metadado → `apiFetch PUT`. Devolve `ok | erro(mensagem)`.
- Testes com `apiFetch` mockado: corpo do PUT (só `phases` muda, sem chave de metadado) e erro propagado.

**T9 — `Continuar` do bloco 3** (SF-01/08/09) · depende de T8
- `PlanContent`: prop opcional `onSalvarProcesso?: () => Promise<boolean>`. O `Avancar` do bloco 3 recebe um
  `antes` assíncrono (desabilitado + spinner durante a gravação; só rola se voltar `true`). O `ComposeView` passa o
  gravador, exceto para squad `local`. Toast de erro via o `toast` já usado no Studio.
- Testes: `PlanContent.test.tsx` (grava e rola; erro não rola; blocos 2/4 não chamam). O `ComposeView.test.tsx`
  segue verde.

## Fechamento

**T10 — Gates + UAT**
- Gates default e `-m pg` do `api-ai-squad` e o `pnpm test` do Studio + `tsc -b`, comparados à baseline.
- Migration no RDS dev: **o usuário roda via `!`** (o auto mode recusa DDL no RDS compartilhado):
  `CREW_DB_SCHEMA=crew AI_CREW_DB_SCHEMA=ai_crew .venv/bin/alembic upgrade head`.
- UAT no navegador na URL do pedido e `SELECT` em `ai_crew.squad_phase`.
