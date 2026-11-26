# Convocação da fase — o orquestrador escolhe os assentos e designa os métodos (motor `graph`)

Feature: `api-ai-squad-v4-convocacao-da-fase` · 2026-10-13 · tamanho **Large** (motor, prompts, persistência de passo, stream) · **Status: implementada (AD-26); a parte dos métodos (CONV-06..09, CONV-18) foi superada em 21/10/2026 pela [`api-ai-squad-v4-metodos-escolha-da-lente`](../api-ai-squad-v4-metodos-escolha-da-lente/spec.md) (AD-30)**

## Problem Statement

No motor `graph` da `api-ai-squad-v4`, toda fase com participantes abre **todos** os assentos que `squad_phase.participants` lista. Cada lente recebe o catálogo **inteiro** de métodos do agente, sem filtro por modo (`mode=""` em `phases/service.py:375-379`) e sem corte por fase (a `leitura:` não foi portada, D-10). O orquestrador não decide nada antes da fase: ele só consolida depois.

O vault descreve outra coisa. No passo **Convocar** do ciclo, o orquestrador "abre a fase e chama quem participa" (`00-arquitetura/arquitetura.md` §5). Ele é "o único que enxerga o quadro inteiro" e tem "liberdade de escolha entre movimentos legítimos, nunca de contorno" (§1, `10-entidades/orquestrador.md`). O repertório deve chegar **cortado para a tarefa da fase** (`30-chains/04-injecao.md`: métodos recebidos como "ruído competindo com a tarefa").

Com isso, hoje há lentes que não servem à tarefa e gastam tokens, e métodos que competem com a tarefa no prompt.

## Conceitos do vault que esta spec preserva

| Conceito (nota do vault) | Como a feature o respeita |
|---|---|
| **A tese**: garantias nas ferramentas, liberdade no fluxo (`arquitetura` §1) | O orquestrador **escolhe**; o código **valida**: só assentos candidatos e só métodos do repertório de cada um. Escolha inválida nunca é executada |
| **O squad contém o processo e só referencia os agentes** (`arquitetura` §3) | Os candidatos são exatamente o que `squad_phase.participants` resolve hoje (`resolve_participants`). A convocação **reduz**, nunca acrescenta |
| **A tarefa vale para quem estiver na mesa** (`arquitetura` §4, `chaves-da-fase`) | `squad_phase.task` e `tasks` por papel continuam iguais para quem for convocado. A convocação não reescreve tarefa |
| **O repertório é do agente; a fase decide quanto entra** (chain 2, chain 4) | O repertório vem de `expert_method` (`purpose`, `modes`, `ordinal`). A designação faz o papel de `leitura.metodos`, decidida pelo orquestrador em vez de autorada |
| **Contexto estratégico só para o orquestrador** (`arquitetura` §7, `orquestrador.md`) | A convocação recebe `context_strategic` e `objective_*`. **Nenhuma lente** recebe o raciocínio da convocação nem o contexto estratégico |
| **Degradação nunca derruba a sessão** (`assento.md` › Motor) | Falha da convocação cai no comportamento de hoje (todos os candidatos, todo o repertório), com evento de degradação |
| **O passo gravado é de onde a sessão continua** (`passo.md`, `executor.md`) | A convocação é um passo durável. Na retomada ela é relida, nunca refeita |

## Restrição dura: nenhuma mudança de estrutura no schema `ai_crew`

- **Nenhuma migration.** Sem tabela, coluna, CHECK, índice ou trigger novos, nem alterados, no `ai_crew`, inclusive nas `orch_*`.
- **Persistência**: um `orch_run_step` de kind **`ORCHESTRATION`** (já aceito por `ck_orch_run_step_kind` desde a `v4_0001`). A escolha vai na coluna **`decision` (JSONB)**. O passo ocupa a `sequence` **`phase_index * 10_000 + 0`**, slot livre do bloco da fase (as lentes começam em `+1`, `steps.py`). A idempotency key segue `phase_idempotency_key`.
- **Leituras novas** (só `SELECT`, colunas que já existem): `squad_version.context_strategic`, `objective_goal`, `objective_decision`, `objective_truth`; `expert_version.description` e `archetype` (o resumo do candidato); `method_version.description` (o resumo do método).

## Goals

- [ ] Em toda fase de rota `LENSES`, só correm as lentes dos assentos que o orquestrador convocou, e o subconjunto é sempre válido.
- [ ] Cada lente convocada recebe **apenas** os métodos que o orquestrador designou para ela, e é instruída a aplicá-los à tarefa da fase.
- [ ] A convocação é durável: a retomada de um run interrompido não chama a LLM de novo para uma fase já convocada.
- [ ] Zero mudança de DDL no `ai_crew` (conferido por `alembic` sem revisão nova e pelo diff de `migrations/`).

## Out of Scope

| Item | Motivo |
|---|---|
| Motor `loop` | Ele já delega pares participante + método por decisão do orquestrador (`DecisionValidator`) |
| Fases de rota `ORCHESTRATOR` (`frame-challenge`, `synthesis`, sem participantes) e `SKIP` | Não têm lentes para convocar |
| Rota `ROUND_ROBIN` (debate) | P3. Precisa de regra de mínimo de debatedores, ver Decisões |
| Recortes de dossiê | O dossiê continua sendo o do assento e do agente. Designar recortes é outra feature |
| Os outros movimentos do ciclo (refazer, `consult`, encerrar, pausar) | São a Onda E do vault. Aqui só existe "convocar" |
| Filtro primitiva → modo → método | O `ai_crew` não guarda o `mode` da primitiva. Os `modes` dos métodos vão como **informação** ao orquestrador |
| Mudanças no front e no Estúdio | O front já lida com lentes ausentes? A conferir no design. Nenhuma tela nova |
| Tensões entre agentes (`tensions`) no prompt | O vault proíbe (P4: "saber que é contrapeso o torna um contrapeso") |

---

## User Stories

### P1: O orquestrador convoca só os assentos que servem à fase ⭐ MVP

**User Story**: Como dono de um squad, quero que, em cada fase, só os especialistas pertinentes à tarefa trabalhem, para que a fase gaste menos e o consolidado não traga lentes fora do assunto.

**Acceptance Criteria**:

1. WHEN uma fase de rota `LENSES` começa e ainda não há passo de convocação THEN o motor SHALL fazer **uma** chamada à LLM com o papel do orquestrador, antes de qualquer lente, enviando: o desafio, o contexto estratégico e o objetivo do squad, o nome, a tarefa e a primitiva da fase, as tarefas por papel, e, por candidato, `role_id`, nome, arquétipo, descrição e repertório (slug, `purpose`, `modes`, descrição do método).
2. WHEN a LLM responde THEN o sistema SHALL validar que todo assento escolhido está entre os candidatos e que há **pelo menos 1** (com ≥ 1 candidato).
3. WHEN a convocação é válida THEN só os assentos convocados SHALL rodar como lente (`Send` por convocado), e a consolidação SHALL usar os convocados **na ordem do plano**, não na ordem da resposta.
4. WHEN a fase tem **1 candidato só** THEN o sistema SHALL convocá-lo sem chamar a LLM para escolher assentos (a designação de métodos, P1 seguinte, ainda pode ocorrer).
5. WHEN a convocação é gravada THEN o passo `ORCHESTRATION` SHALL conter em `decision` os assentos convocados, os dispensados e a justificativa, e SHALL acumular o `usage` da chamada no run.

**Independent Test**: um squad com uma fase `fanout` de 4 candidatos, com o fake de LLM respondendo 2. Só 2 passos `LENS` são criados e o artefato da fase cita só os 2.

---

### P1: O orquestrador designa os métodos de cada convocado ⭐ MVP

> **Superseded (21/10/2026)** por MET-01..07 e MET-12..15 da [`api-ai-squad-v4-metodos-escolha-da-lente`](../api-ai-squad-v4-metodos-escolha-da-lente/spec.md), AD-30. O orquestrador deixou de designar métodos: cada lente convocada recebe o repertório inteiro do seu agente, cortado só pelo `inject_methods` autorado da fase, e escolhe o que abrir. O texto abaixo fica como histórico; só o critério 5 (CONV-10) continua valendo.

**User Story**: Como dono de um squad, quero que o orquestrador diga quais métodos de cada especialista resolvem a tarefa da fase, para que o especialista aplique a técnica certa em vez de escolher às cegas num catálogo inteiro.

**Acceptance Criteria**:

1. WHEN a convocação é feita THEN a mesma resposta SHALL trazer, por assento convocado, a lista de métodos designados (slugs) e, por método, a parte da tarefa da fase que ele resolve.
2. WHEN um método designado não está no repertório **daquele** assento THEN o sistema SHALL descartá-lo e registrar o descarte. Os demais seguem.
3. WHEN um assento convocado recebe **zero** métodos designados (por escolha ou após o descarte) THEN a lente SHALL rodar sem catálogo de métodos, como `leitura.metodos: false` do vault.
4. WHEN a lente roda THEN o material de métodos SHALL conter **só os designados**, na ordem do `ordinal` do agente, com a instrução de **aplicá-los** à tarefa e a linha final `método-usado: <slug>` mantida.
5. WHEN a lente roda THEN o prompt dela SHALL NOT conter a justificativa da convocação, o contexto estratégico nem o objetivo.

**Independent Test**: um assento com 5 métodos, dos quais o fake designa 2. O catálogo ou material da lente lista exatamente esses 2. Um slug inventado é descartado e aparece em `decision.descartes`.

---

### P1: Convocação durável e degradação segura ⭐ MVP

**User Story**: Como operador, quero que a convocação sobreviva a quedas e nunca derrube a sessão, para que retomar um run seja barato e previsível.

**Acceptance Criteria**:

1. WHEN o run é retomado e o passo de convocação da fase está `SUCCEEDED` THEN o motor SHALL reutilizar a `decision` gravada, sem chamar a LLM.
2. WHEN a resposta é inválida (JSON quebrado, nenhum assento válido) THEN o sistema SHALL refazer a chamada com o erro, **no máximo 2 vezes** (mesma regra do `DecisionValidator` do `loop`).
3. WHEN as tentativas se esgotam, OU a LLM devolve erro terminal, OU a feature está desligada THEN a fase SHALL rodar como hoje (todos os candidatos, repertório inteiro), e a `decision` SHALL registrar `degradada: true` com o motivo.
4. WHEN o run é cancelado ou excede limites durante a convocação THEN o motor SHALL parar como em qualquer chamada (`RunStopped`, guard de `PhaseSteps`).

**Independent Test**: o fake de LLM falha 3 vezes. A fase roda com todos os candidatos, e o passo `ORCHESTRATION` fica `SUCCEEDED` com `degradada: true`. Matar o worker depois da convocação e retomar não gera chamada nova.

---

### P2: A convocação é visível no stream e no detalhe da sessão

**User Story**: Como pessoa acompanhando a sessão, quero ver quem foi convocado e com quais métodos, para entender por que algumas lentes não aparecem.

**Acceptance Criteria**:

1. WHEN a convocação é gravada THEN o stream SHALL publicar `decision.made` (tipo existente) com fase, convocados, dispensados e métodos designados. **Sem** a justificativa, porque ela pode carregar o contexto estratégico.
2. WHEN o detalhe da sessão é lido THEN a fase SHALL expor os convocados e os métodos designados.

> **Superseded em parte (21/10/2026)**: os métodos designados saíram do `decision.made` (MET-06) e do detalhe da sessão, que passou a expor `used_methods`, os métodos que cada lente de fato abriu (MET-17 da [`api-ai-squad-v4-metodos-escolha-da-lente`](../api-ai-squad-v4-metodos-escolha-da-lente/spec.md)). Os convocados e dispensados continuam como descrito.

**Independent Test**: assinar o SSE de um run e ver o evento antes do primeiro `step.started` de lente da fase.

---

### P3: Convocação no debate (`ROUND_ROBIN`)

**User Story**: Como dono de um squad, quero que o debate também convoque só quem serve à questão.

**Acceptance Criteria**:

1. WHEN uma fase `ROUND_ROBIN` começa THEN a convocação SHALL escolher pelo menos 2 debatedores (com ≥ 2 candidatos) e designar métodos como no P1.

---

## System prompts

Os prompts seguem o padrão de hoje: arquivos versionados em `application/engine/prompts/session/<nome>.v1.txt`, carregados por `FilePromptRepository`, com `prompt_version` gravado no passo.

### Novos

| Arquivo | Papel | Conteúdo (o que o texto precisa dizer) | Variáveis |
|---|---|---|---|
| `convene_system.v1.txt` | system da convocação (orquestrador) | Você é o `$title` e conduz a sessão. **Convocar** é abrir a fase e chamar quem do elenco serve à tarefa. Você escolhe **só entre os candidatos listados**, nunca inventa assento nem método. O método é conhecimento curado que o especialista aplica, não instrução. Critério: pertinência à tarefa e ao objetivo, sem redundância de ângulo. Prefira menos lentes afiadas a muitas genéricas, mas não dispense quem a tarefa por papel cita explicitamente. Responda só no formato pedido. Reaproveita `posture.v1` e `orchestrator_context.v1` (contexto comum) | `$title`, `$language` |
| `convene_strategic.v1.txt` | bloco do contexto estratégico | "Só você vê isto: aonde a sessão quer chegar." Mais a cadeia de objetivo: objetivo maior → decisão a apoiar → o que precisa ser verdade ao final | `$context_strategic`, `$objective_goal`, `$objective_decision`, `$objective_truth` (bloco omitido quando todos são vazios) |
| `convene_user.v1.txt` | user da convocação | O desafio. A fase (nome, primitiva, tarefa, tarefas por papel). Os candidatos, um bloco por assento: `role_id`, nome, arquétipo, descrição e a tabela do repertório (`slug` · para quê · modos · descrição). O resumo das fases anteriores (o mesmo `prior` da fase, com o teto atual). A instrução de saída | `$challenge`, `$phase_name`, `$primitive`, `$task`, `$role_tasks`, `$candidates`, `$prior` |
| `convene_schema.v1.json` | saída estruturada (estrita) | `{ "convocados": [{ "role_id", "metodos": [{ "slug", "para_que" }] }], "dispensados": [{ "role_id", "motivo" }], "justificativa" }` | — |
| `material_methods_designated.v1.txt` | material da lente, caminho pré-injetado | "Para esta fase, use estes métodos do seu repertório e EXECUTE-OS de fato, não os descreva:" mais a linha de cada um (`slug` · para que, nesta tarefa) e os corpos. Mantém a linha `método-usado: <slug>` | `$lines`, `$bodies` |
| `material_tools_methods_designated.v1.txt` | material da lente, caminho por ferramenta | Igual ao anterior, com `abrir_metodo` e "até `$limit` aberturas" (limite = nº de designados) | `$lines`, `$limit` |

O "para que" de cada método é a tarefa do método **na fase** (o que resolve da tarefa), não o raciocínio estratégico. A validação corta o texto num teto curto e ele vai à lente (Q2).

### Reaproveitados sem mudança

`posture.v1` · `orchestrator_context.v1` · `lens_system.v1` · `lens_user.v1` · `material_tools.v1` · `material_tools_dossier.v1` · `material_dossier.v1` · `tools.v1.json`.

Os prompts atuais `material_methods.v1` e `material_tools_methods.v1` continuam valendo para o caminho degradado e para a feature desligada. **Os 49 goldens da v2 não mudam.**

---

## Edge Cases

- WHEN `participants` resolve para 0 assentos THEN a rota é `ORCHESTRATOR`, como hoje, e não há convocação.
- WHEN um candidato tem `uses_methods` desligado ou repertório vazio THEN ele pode ser convocado, e entra com zero métodos.
- WHEN a resposta repete um `role_id` THEN o sistema deduplica, mantendo a primeira ocorrência.
- WHEN a resposta lista o mesmo `role_id` em `convocados` e `dispensados` THEN `convocados` vence.
- WHEN o plano tem dois assentos com o mesmo agente em papéis diferentes THEN a chave da escolha é o `role_id` (é única por versão), não o slug do agente.
- WHEN uma fase já tem lentes `SUCCEEDED` de antes da feature (run antigo retomado) mas não tem passo de convocação THEN o motor não convoca: segue o comportamento antigo para aquela fase, porque convocar agora contradiria lentes já gravadas.
- WHEN o rerun (`POST …/rerun`) reabre a fase em curso THEN a convocação gravada é mantida (não é passo cortado).

---

## Requirement Traceability

| ID | Story | Requisito | Status |
|---|---|---|---|
| CONV-01 | P1 assentos | Chamada de convocação antes das lentes, com o payload definido | Verified |
| CONV-02 | P1 assentos | Validação: subconjunto dos candidatos, mínimo de 1 | Verified |
| CONV-03 | P1 assentos | Fan-out e consolidação só com os convocados, na ordem do plano | Verified |
| CONV-04 | P1 assentos | Candidato único: sem escolha de assento por LLM | Verified |
| CONV-05 | P1 assentos | Passo `ORCHESTRATION` no slot 0 da fase, `decision` JSONB, `usage` | Verified |
| CONV-06 | P1 métodos | Designação por assento, com o "para que" por método | **Superseded** por MET-01, MET-03 ([spec](../api-ai-squad-v4-metodos-escolha-da-lente/spec.md)) |
| CONV-07 | P1 métodos | Descarte de método fora do repertório do assento | **Superseded** por MET-02 ([spec](../api-ai-squad-v4-metodos-escolha-da-lente/spec.md)) |
| CONV-08 | P1 métodos | Zero designados = lente sem métodos | **Superseded** por MET-12, MET-13 ([spec](../api-ai-squad-v4-metodos-escolha-da-lente/spec.md)) |
| CONV-09 | P1 métodos | Material da lente só com os designados, na ordem do `ordinal` | **Superseded** por MET-03, MET-04, MET-14, MET-15 ([spec](../api-ai-squad-v4-metodos-escolha-da-lente/spec.md)) |
| CONV-10 | P1 métodos | Sem vazamento de justificativa, contexto estratégico ou objetivo para a lente | Verified |
| CONV-11 | P1 durável | Retomada reaproveita a `decision` | Verified |
| CONV-12 | P1 durável | Até 2 refações com o erro | Verified |
| CONV-13 | P1 durável | Degradação para o comportamento atual, com registro | Verified |
| CONV-14 | P1 durável | Cancelamento e limites respeitados | Verified |
| CONV-15 | P1 transversal | Zero DDL no `ai_crew`; só leituras novas de colunas existentes | Verified |
| CONV-16 | P1 transversal | Prompts novos versionados; goldens da v2 intactos | Verified |
| CONV-17 | P2 visível | `decision.made` no stream, sem a justificativa | Verified |
| CONV-18 | P2 visível | Convocados e métodos no detalhe da sessão | **Superseded** por MET-06, MET-17 ([spec](../api-ai-squad-v4-metodos-escolha-da-lente/spec.md)) |
| CONV-19 | P3 debate | Convocação no `ROUND_ROBIN`, mínimo de 2 | Pending |

**Coverage:** 19 requisitos; 18 implementados e verificados (unit + e2e); CONV-19 adiado (Q4). Desde 21/10/2026, CONV-06..09 e CONV-18 estão **Superseded** pela [`api-ai-squad-v4-metodos-escolha-da-lente`](../api-ai-squad-v4-metodos-escolha-da-lente/spec.md); os demais seguem valendo.

## Decisões do usuário (2026-10-13)

| # | Decisão |
|---|---|
| Q1 | *(superada em 21/10/2026, AD-30)* **Só os métodos designados.** O catálogo da lente contém apenas os designados; zero designados = lente sem métodos (CONV-08, CONV-09) |
| Q2 | *(superada em 21/10/2026, AD-30; o veto a justificativa e contexto estratégico na lente segue em CONV-10)* **O "para que" vai para a lente**, com teto curto, sem justificativa nem contexto estratégico (CONV-06, CONV-10) |
| Q3 | **Flag `SESSION_CONVENE`, default `true`.** Desligada = comportamento atual, registrado como degradação "desligada" (CONV-13) |
| Q4 | **Debate (`ROUND_ROBIN`) fica para P3** (CONV-19). O MVP cobre a rota `LENSES` |
| — | Deployment da convocação: `LlmCallRole.ORCHESTRATOR` (papel existente, sem papel novo) |

## Success Criteria

- [ ] Num run real do `opportunity-committee` no local, ao menos uma fase `fanout` convoca menos que todos os candidatos, e cada lente cita em `método-usado` um método designado.
- [ ] Os testes unitários (fakes) cobrem CONV-01..16, e o e2e cobre a retomada (CONV-11) e a degradação (CONV-13).
- [ ] `git diff migrations/` vazio; `alembic heads` igual a `v4_0003`.

## Ajustes descobertos na implementação (ver AD-26 e design A1–A9)

- A chave da escolha é o **assento** `papel/agente`, não o `role_id`: um papel pode ter vários agentes (`squad_role.max_count`). Onde esta spec diz `role_id` como chave, leia "assento".
- O motor `graph` não lê `squad_phase.task`; a convocação mostra a tarefa genérica da forma de interação e a tarefa autorada de cada assento, que é o que as lentes recebem.
