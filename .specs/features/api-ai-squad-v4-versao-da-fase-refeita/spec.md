# Refazer a fase cria versão nova do documento (não apaga, não vai ao chat)

**Status:** Implementada 19/11 (sem commit, branch `feat/api-ai-squad-v4-versao-da-fase-refeita`; v4_0021 só no banco LOCAL), UAT pendente · **Data:** 2026-11-19 · **Escopo:** Large (squad + web + migration)
**Revisa:** D-11 da spec `api-ai-squad-v4-pausar-sessao` ("Sai do run… Sem versão nova").

## Pedido de origem (19/11)

> Na página `/canvas/{id}/arquivos`, quando o usuário informa um complemento de contexto e seleciona a opção para refazer a fase, o resultado deve criar uma nova versão do documento do resultado da fase e não apresentar o conteúdo no chat.

## Decisões do usuário (19/11)

| ID | Decisão |
|----|---------|
| D-1 | O documento anterior da fase **fica guardado como v1** e a refeita é **v2** (v3, …). Arquivos mostra um seletor de versão. A versão mais nova é a padrão e é a única que alimenta as fases seguintes e o entregável. |
| D-2 | O que hoje aparece no chat e não deve: **o texto da fase refeita** (o checklist do `ReasoningFeed` expande o texto da fase). |
| D-3 | Vale para as duas opções de refazer do card (fase atual e fase anterior K): **cada fase de K em diante ganha versão nova**; nada do documento é apagado. |

## Estado atual (código)

- `ChooseContextUseCase` (opção `refazer`) grava `rewind_from_phase = K`; o worker, sob o lease, roda `PhaseSteps.apply_rewind` → `steps.delete_for_phases(keys ≥ K + entregável)`, e o `ON DELETE CASCADE` leva o artefato `PHASE` (o documento da fase), as lentes e o gate.
- `orch_run_step` tem `idempotency_key` e `(run_id, sequence)` únicos por fase: manter os passos antigos colidiria com a fase refeita. Por isso a versão anterior é **copiada** antes de apagar, não preservada no lugar.
- A sala (`SquadFilesView`) mostra um arquivo por fase (`SquadPhase.text`); o chat (`HubChatPanel` → `ReasoningFeed`) recebe as mesmas fases e expande o texto de cada uma.

## Requisitos

### P1 — Versão no motor

1. WHEN o worker aplica um rewind desde K THEN, na mesma transação e antes de apagar, o texto do artefato `PHASE` de cada fase ≥ K que fechou SHALL ser gravado em `orch_phase_version` com o número `n` = (maior versão guardada daquela fase) + 1. Fase sem artefato `PHASE` (não fechou) não gera versão. O entregável não é versionado. (VER-01)
2. WHEN a sessão é lida (detalhe e stream) THEN cada fase fechada SHALL trazer `version` = (versões guardadas) + 1, ou seja 1 para a fase nunca refeita. (VER-02)
3. WHEN o front pede `GET /squad/v1/session/{id}/phases/{phase_id}/versions` THEN a rota SHALL devolver as versões guardadas da fase (número, texto, quando foi substituída) e a atual, se a fase está fechada, da mais nova para a mais antiga. 404 fora do tenant (regra de posse do detalhe); lista vazia para fase sem nada. (VER-03)
4. O motor SHALL continuar lendo só a versão atual (o passo vivo): as fases seguintes, o entregável e o chat de Q&A não leem versões guardadas. (VER-04)
5. WHEN o run é apagado THEN as versões SHALL ir junto (`ON DELETE CASCADE`). (VER-05)

### P1 — Sala

6. WHEN a fase em Arquivos tem `version > 1` THEN a barra do arquivo SHALL mostrar o seletor de versão ("v2 · atual", "v1"), e o rótulo da fase na árvore SHALL dizer a versão ("· v2"). Escolher uma versão anterior SHALL mostrar o texto dela (só leitura), com o selo "Versão anterior"; trocar de arquivo ou chegar versão nova volta à atual. O zip da sessão leva só as versões atuais. (VER-06)
7. WHEN uma fase é refeita (`version > 1`) THEN o checklist do chat SHALL NOT mostrar o texto dela; a linha diz "Versão N em Arquivos" e não expande. Fases com `version = 1` seguem como hoje. (VER-07)
8. O card de contexto novo SHALL trocar o aviso "O que a fase gerou será descartado." e a descrição da opção por "A fase gera uma versão nova do documento; a anterior fica em Arquivos." (VER-08)

## Fora de escopo

- Versionar lentes, gate e entregável de uma fase refeita (continuam apagados, como em D-11).
- Restaurar uma versão anterior como atual.
- O "Refazer" pós-entrega (`ProposalChatCard`, CHT-08), que já cria uma sessão-versão nova.

## Design (inline)

- **Tabela** `ai_crew.orch_phase_version` (migration `v4_0021_phase_version`, após `v4_0020_run_context`): `id uuid uuidv7()`, `run_id uuid FK orch_run ON DELETE CASCADE`, `phase_key text`, `version int ≥ 1`, `content jsonb` (o conteúdo do artefato `PHASE`, como estava), `created_at timestamptz` (quando a versão nasceu: `finished_at` do passo), `superseded_at timestamptz now()`; `UNIQUE (run_id, phase_key, version)`.
- **Porta** `PhaseVersionRepository` no UoW (`uow.phase_versions`): `archive(run_id, phase_key, content, created_at, superseded_at)` (número calculado no INSERT … SELECT max+1), `counts(run_id) → {phase_key: n}`, `list_for_phase(run_id, phase_key)`.
- **Rewind** (`PhaseSteps.apply_rewind`): antes do `delete_for_phases`, lista os passos `PHASE` `SUCCEEDED` com artefato das chaves ≥ K e arquiva cada um.
- **Leitura**: `load_session` lê `counts`; `build_snapshot(phase_versions=…)` põe `SessionPhase.version`; `phase_data` emite `version`. O `FrameTracker` já reenvia a fase depois do rewind.
- **Rota** no `runs_router` (mesmo prefixo do detalhe), use case `ListPhaseVersionsUseCase`.
- **Front**: `SquadPhase.version?`; `listSquadPhaseVersions` no `squad-engine`; seletor na `BarraDoArquivo` do `SquadFilesView`; `ReasoningFeed` sem texto para `version > 1`; textos do `ContextChoiceChatCard`.

## Tarefas

| T | O quê | Requisitos |
|---|-------|------------|
| T1 | Migration v4_0021 + modelo `own_models` | VER-01, VER-05 |
| T2 | Porta + repositório SQLAlchemy + fake de teste | VER-01..03 |
| T3 | `apply_rewind` arquiva antes de apagar + teste | VER-01, VER-04 |
| T4 | `version` no snapshot/frame/detalhe + teste | VER-02 |
| T5 | Rota de versões + use case + teste | VER-03 |
| T6 | Front: tipo, cliente, seletor em Arquivos | VER-06 |
| T7 | Front: checklist do chat sem texto da fase refeita | VER-07 |
| T8 | Front: textos do card | VER-08 |

## Rastreabilidade

| ID | Tarefa | Status |
|----|--------|--------|
| VER-01 | T1, T2, T3 | Implementado 19/11, UAT pendente |
| VER-02 | T4 | Implementado 19/11, UAT pendente |
| VER-03 | T5 | Implementado 19/11, UAT pendente |
| VER-04 | T3 | Implementado 19/11, UAT pendente |
| VER-05 | T1 | Implementado 19/11, UAT pendente |
| VER-06 | T6 | Implementado 19/11, UAT pendente |
| VER-07 | T7 | Implementado 19/11, UAT pendente |
| VER-08 | T8 | Implementado 19/11, UAT pendente |
