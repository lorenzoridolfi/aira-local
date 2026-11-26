# Tasks — modelo de dados do acervo conforme o vault

Design: `design.md`. Branch sugerida: `feat/api-ai-squad-v4-acervo-vault` a partir de `develop`
(depois da `v4_0011`, ou declarando a dependência). Node 24.15 para o front.
Régua de teste: **só os testes do alterado**, sem suíte inteira.

`[P]` = paralelizável com as irmãs da mesma onda.

## Onda A — aditiva (sem mudança de contrato)

| ID | O quê | Onde | Depende | Pronto quando | Testes |
|---|---|---|---|---|---|
| A0 | Migration `v4_0012_acervo_aditivo` com o DDL de A1–A7 (sem backfill ainda) e `downgrade` | `apps/api-ai-squad/migrations/versions/` | v4_0011 | upgrade/downgrade limpos no banco local | migration |
| A1 [P] | Backfill de `sources_v2` (dossiê, recorte, método) + `Fonte` no domínio (string promovida) | migration, `admin/domain/entities.py` | A0 | todas as linhas com `sources_v2` = `[{ref}]`; `Fonte` faz round-trip | domínio |
| A2 [P] | Método: `gera`, `human_validation`, CHECKs de `kind`/`modes` (a migration lista violações antes) | migration, entities, writer/reader | A0 | método grava e lê os dois campos | domínio + writer |
| A3 [P] | Agente: `expert_tension`, `expert_dossier_line(_slice)` + backfill D-7 (Σ arquivos = 53) + regras recorte∈dossiê e sem auto-tensão | migration, entities, rules, writer/reader | A0 | contagens batem; regras falham com erro nomeado | migration + rules |
| A4 | Assento absorve o papel: `squad_seat`, `squad_phase_seat`, flags da fase + backfill (49 assentos; 76 refs sem órfão; `tasks` por papel reescritas) + regra "publicar ⇒ assento com agente" | migration, entities, rules, writer/reader | A0 | contagens batem; publicar com vaga falha | migration + rules |
| A5 [P] | Fase: colunas de leitura/contrato/participação/saída + backfill `hitl`→`participation`/`gate_required`, `gate`→`checkpoint`, `budget`→`budget_words` + `inject_prior` só para trás | migration, entities, rules, writer/reader | A0 | tri-estado NULL≠0≠N em round-trip | domínio + writer |
| A6 [P] | Squad: `deliverable_modules`, `deliverable_format`, `quality_gate` jsonb + backfill (rubrica de `squad_method`) + regra rubrica `kind=rubric` | migration, entities, rules, writer/reader | A0 | NULL ≠ `ativa:false` em round-trip | domínio + writer |
| A7 | Motor lê o novo: participantes por `squad_phase_seat`, `seat_in_phase` por ordinal, linhas de dossiê novas, `orch_run_pin` gravada no START e lida na retomada | `orchestration/.../session_catalog.py`, `domain/session_plan.py`, `ai_crew_models.py` | A3, A4 | agente repetido em 2 assentos e fase que convoca 1 deles roda certo | motor |
| A8 | Dual-write: o writer deriva o velho do novo e vice-versa enquanto a Onda B não sobe | `writer.py` | A1–A6 | escrever pelo payload atual e ler pelo novo dá o mesmo | round-trip |

**Gate da onda A:** testes acima verdes; migration aplicada no RDS dev **antes** do deploy do squad; MR → develop.

## Onda B — contrato (serviço + front)

| ID | O quê | Onde | Depende | Pronto quando |
|---|---|---|---|---|
| B1 | Schemas admin + compat v3 falam `seats[]`, `seat_ordinals`, linhas de dossiê, `Fonte[]`, campos novos; payload antigo aceito e traduzido por uma versão | `admin/interfaces/http/{schemas,compat/*}.py`, `translate.py` | A | os dois payloads gravam igual |
| B2 | Sugestão de elenco preenche assentos vazios (prompt/schema "assento"; `role_id` aceito por uma versão) | `admin/domain/cast.py`, `application/use_cases/cast.py` | B1 | sugestão devolve `ordinal` |
| B3 | Studio: papel → assento nos 24 arquivos de `features/aira-squad/studio/**` (skill `aira-front`; texto de tela "assento") | `apps/web` | B1, B2 | tsc + testes dos arquivos tocados verdes; Studio salva e reabre um squad com agente repetido |

**Gate da onda B:** deploy squad → front; UAT no homolog com um squad de papel vazio e um de agente repetido.

## Onda C — limpeza

| ID | O quê | Depende | Pronto quando |
|---|---|---|---|
| C1 | Trocar leitores restantes de `recipe_origin` (`session_summaries`) e de `role_id` | B em homolog | `grep` sem leitor das colunas que caem |
| C2 | Migration `v4_0014_acervo_limpeza` (drops da seção Onda C do design, PK de `expert_method` por ordinal, rename `sources_v2`) + fim do dual-write e da tradução do payload antigo | C1 | upgrade/downgrade limpos; testes do alterado verdes |

## Rastreabilidade

| Requisito | Task |
|---|---|
| MD-01, MD-02 | A1 |
| MD-03 | A2 |
| MD-04, MD-08 | A0 (nenhuma FK nova para cima), A3 |
| MD-05, MD-06, MD-07 | A3 |
| MD-10, MD-19, MD-20 | A6 |
| MD-11, MD-12, MD-13, MD-15 | A4, A7, B1–B3 |
| MD-14, MD-16, MD-17, MD-18 | A5 |
| MD-30, MD-31 | sem mudança (versionamento atual; D-4) |
| MD-32 | A2–A6 (rules) |
| MD-33 | A7 |

## Progresso (22/10, branch `feat/api-ai-squad-v4-acervo-vault`; A0–A8 até a A7 no commit `056fb4a4`)

| Task | Estado | Nota |
|---|---|---|
| A0 | ✅ | `v4_0012_acervo_aditivo` com DDL + backfills de A1/A4/A5/A6 + tabela de A7. **Parte da `v4_0010`** e absorve a `v4_0011` perdida (decisão do usuário). Banco local recarimbado 0011→0010 e migrado. Testes: 15 antigos + 2 novos de backfill/órfão |
| A8 | ✅ | dual-write no `writer.py` via `domain/acervo.py`: assentos, assentos da fase, colunas de participação, linhas de dossiê, `sources_v2`, `quality_gate`, tensões, `gera`, `human_validation` |
| A1 | ✅ parcial | `sources_v2` gravado; `Fonte` no domínio fica para a B (o body ainda é `str`) |
| A2 | ✅ | `MethodBody.generates` (`gera`) e `human_validation` (`HumanValidation{degree: sugerida\|obrigatoria, reason}`) gravados e lidos; regras: módulo repetido, slug de módulo inválido, motivo em branco. **Não** entram no schema HTTP (contrato = B1): um PUT pelo v3 grava o default — ninguém os preenche ainda. Checar `gera` contra o registro de módulos (git) fica para quando houver leitor |
| A3 | ✅ | tensões: o resolver resolve as que nomeiam agente visível **sem** reportar falta (o v3 ainda aceita prosa — o exemplo do OpenAPI é prosa); só essas viram `expert_tension`; backfill igual na migration (o do cliente vence o compartilhado; arquivado conta). Regras: tensão repetida e auto-tensão. Recorte ∈ dossiê já era garantido pelo resolver (busca o arquivo dentro do dossiê da linha). **Fica para a B:** tensão estrita (slug inexistente = 422) e `modes` da linha ⊆ `modes` do método (MD-05) |
| A5 | ✅ parcial | colunas criadas; leitura/contrato só ganham valor quando o body as tiver (B) |
| A7a | ✅ | `session_catalog` lê `squad_seat` + `squad_phase_seat` + flags da fase, e o material de dossiê pelas linhas, **na ordem do card** (D-7; a única mudança de comportamento, intencional). `Seat.role_id` = `legacy_role_id`, então as chaves de passo persistidas (`role_id/expert_key`) não mudam e runs em andamento retomam igual. Teste novo: mesmo agente em dois assentos, fase convoca só um |
| A7b | ✅ | pin D-1: `run_id` opcional em `load_plan`/`open_slice`/`open_method` (port, fake, cache com o run na chave, 3 chamadas do motor). A 1ª carga do run grava `orch_run_pin` (agentes, métodos, recortes expostos); as seguintes usam as versões pinadas no plano e nos corpos. Teste: publicar agente/método/recorte novos depois do START não muda o plano nem os corpos do run; leitura sem run vê o novo |

| B1a (assentos) | ✅ | o domínio do squad fala **assentos** (`SquadBody.seats`, `SquadPhase.seat_ordinals` + `participants_all`/`includes_synthesizer`); `SquadRole`/`SquadMember` ficaram só como tipos do payload v3. `acervo` traduz nos dois sentidos (`seats_from_roles`/`convene`/`from_v3` e `legacy_roles`/`legacy_members`/`legacy_participants`). Writer grava os assentos como verdade e **deriva** `squad_role`/`squad_expert`/`participants` (v3 até a C; agente repetido fica só no 1º assento em `squad_expert`); reader lê `squad_seat`/`squad_phase_seat`; uso/contagem/publicação/catálogo leem `squad_seat`. Contrato: a ficha (`SquadIn`, v3 e admin) traz **as duas formas**; no PUT o v3 (`roles`/`members`, `participants`) só vale quando **difere** do que os assentos enviados dizem — o Studio faz "GET → troca → PUT" ecoando a ficha inteira. O painel (`PUT /squad/studio/squads`) aceita `seats` e `seat_ordinals`. Publicar com vaga → 422 nomeado (`publish_blockers`) |
| B2 | ✅ | a sugestão lista os **assentos vagos** por número (`assento N`), o modelo responde `assento` (int) e a resposta traz `ordinal` + `roleId` (por uma versão). Squad sem vaga → 422 "sem assento vago". LLM fake do e2e lê o prompt novo |
| B1b | 🟡 | ✅ método: `generates` e `human_validation {degree, reason}` no contrato (o eco GET→PUT do Studio os mantém). ⏳ `Fonte[]`, linhas de dossiê do agente no contrato e `deliverable_*`/`quality_gate` completo: pedem o domínio na forma nova (como os assentos) e ainda não têm leitor |
| B3 | 🟡 | **O Studio já falava "assento"** (papel virou assento na tela numa onda anterior; cada "Adicionar à mesa" cria um assento por agente). Feito: o seletor de assento novo oferece quem já está na mesa (o mesmo agente pode sentar de novo, num assento seu); na fase, agente repetido é endereçado pelo **assento** (`seatAddress`/`seatTask`/`repeatedAgents`), e marcar/escrever converte o slug ambíguo em assentos. O transporte segue no formato v3 (`roles`/`members`/`participants`), que o serviço traduz — o modelo interno do Studio já é "um assento por papel". ⏳ Trocar o transporte para `seats` (só necessário para a Onda C apagar o v3) |

Desvios do design registrados:
- **Vaga só bloqueia o publish explícito** (Studio "Publicar" e `POST …/publish` do admin). O `PUT /squad/v1/squads` de squad publicado ainda grava versão publicada com vaga: o "Continuar" do Studio antigo faz esse PUT, e recusá-lo quebraria a edição de squads que já têm papel vazio (2 no local). Fecha na Onda C, junto com o fim do v3.
- **Tensão bloqueia só o purge** de um agente (a FK `expert_tension.other_expert_id` é `RESTRICT`), não o arquivamento: é metadado do card, nunca entra no run.
- **CHECK de `method_version.modes` e `squad_phase.consolidate` saíram da onda A**: o v3 aceita texto livre (o exemplo do OpenAPI usa `"rapido"`); entram na B com a regra no domínio (422, não 500). `kind` do método e `archetype` do papel já tinham CHECK no schema real.
- **`tasks` por papel NÃO é reescrita na onda A**: o motor resolve `tasks[slug]` e depois `tasks[role_id]`, e `legacy_role_id` mantém a segunda chave viva até a B.
- Medido no local: 53 arquivos de dossiê viraram **45 linhas** — o agrupamento por propósito quase não compacta, porque cada arquivo tem propósito próprio na maior parte.
- `NULLABLE_JSONB` (`none_as_null=True`) no espelho Core: sem ele `None` virava o JSON `null` e furava o "ausente" do `quality_gate`.

Pendências que a A7 revelou:
- `workflow_projection.seated_experts` (catálogo/triagem e o motor `loop`) ainda lê `squad_expert`; trocar junto da onda B.
- Na onda B, sem papel, a chave persistida do passo (`role_id/expert_key`) precisa virar o ordinal do assento — e manter a leitura das chaves antigas para runs em andamento.
- `SessionActions.open_slice` (o usuário abrindo um recorte pela API) continua lendo o publicado: não recebe `run_id`.
- Falhas PRÉ-EXISTENTES na `develop` limpa (conferidas com `git stash -u`): `test_session_codec::test_fake_catalog_applies_tenant_visibility`, `worker/test_graph_engine::…side_by_side`, `worker/test_rerun::…loop_run…`, 3 de `worker/test_worker.py` — todas do motor `loop` ou do fake do cache.
- O `Seeder` SQL dos testes (`tests/integration/catalog/conftest.py`, usado pelo e2e) grava direto nas tabelas v3; ganhou `sync_vault`, que refaz assento/assento da fase com as regras do backfill. Sem ele o motor via as fases vazias (`test_sse_delivers_events…` perdia `decision.made`). Em `app/` e `scripts/` só o writer do admin grava essas tabelas.
- e2e conferido arquivo a arquivo contra a `develop` limpa: nenhuma falha nova. Pré-existentes no e2e: `test_studio_compat::test_v3_lists_are_bare…`, 3 de `test_acceptance`, `test_graph_convene::test_the_feature_adds_no_migration`, `test_human_and_events::test_request_human_pauses…`, `test_runs::test_run_started_over_http_completes`, 2 de `test_session_stream_cancel`.
