# Métodos: a lente escolhe, o autor corta — fim da designação pelo orquestrador (motor `graph`)

Feature: `api-ai-squad-v4-metodos-escolha-da-lente` · 2026-10-21 · tamanho **Large** (motor, prompts, migration `orch_*`, admin, Estúdio) · **Status: implementada no backend (AD-30, 21/10/2026); MET-16 (cartão da fase no Estúdio, `apps/web`) pendente**

Corrige um desvio da `api-ai-squad-v4-convocacao-da-fase` (AD-26) em relação ao vault (`~/Projetos/obsidium/V3`). Decisões do discuss em [context.md](context.md).

## Problem Statement

Desde a AD-26, na convocação de cada fase, o orquestrador do motor `graph` **escolhe os métodos** que cada especialista convocado vai usar (CONV-06..09). A lente só enxerga os métodos que recebeu, e convocar alguém sem método nenhum faz a lente trabalhar sem método.

O vault diz outra coisa, e sem ambiguidade:

- **Quem escolhe o método é o especialista.** No passo **Receber**, *"cada especialista trabalha isolado, **escolhe método do repertório**, consulta recortes, devolve contribuição estruturada"* (`00-arquitetura/arquitetura.md:120`). Na mesma linha, a chain de execução registra que *"a escolha de método é do modelo"* (`30-chains/03-execucao.md:151`).
- **Quantos métodos entram na fase é decisão do autor.** A chain de injeção pergunta *"o que entra no prompt — e quem decidiu?"* e responde *"`leitura:` · a fase decide"*. `leitura.metodos` aceita três valores: ausente = **tudo** o que o card declara, `false` = **nada**, N = **os N primeiros** (`30-chains/04-injecao.md:12, 27, 57`; `20-chaves/chaves-da-fase.md:48`).
- **A fase não declara o método** (`10-entidades/fase.md:58`), e o orquestrador decide *movimentos* (abrir fase, refazer, aprofundar, perguntar, encerrar), não material (`10-entidades/orquestrador.md:51`).

A AD-26 reconheceu a troca de forma explícita: *"A designação faz o papel de `leitura.metodos`, decidida pelo orquestrador em vez de autorada"*. O motivo foi que a `leitura:` não existia na v4 (D-10 do motor `graph`). Esta feature desfaz a troca: o corte por fase volta a ser **autorado**, e a escolha do método volta à **lente**.

## Conceitos do vault que esta spec segue

| Conceito (nota do vault) | Como a feature o aplica |
|---|---|
| **Receber: o especialista escolhe o método do repertório** (`arquitetura.md:120`) | A lente recebe o repertório do agente (já cortado pela fase) e abre o que a tarefa pede, com a instrução de catálogo da v2 ("escolha do seu repertório"), não a de "use estes" |
| **O repertório é do agente; a fase decide quanto entra** (`04-injecao.md`, `chaves-da-fase.md:48`) | Nova chave autorada da fase, `inject_methods`, com os três valores do vault: ausente/`null` = tudo, `0` = nada, N = até N |
| **Não achatar tri-estado em booleano** (`04-injecao.md:64`: *"a mistura de `bool` e `int` é DESENHO"*) | Um único inteiro anulável preserva os três sentidos (`null` · `0` · `N`) |
| **A fase não declara o método** (`fase.md:58`) | O corte é só de **quantidade**, na ordem do card. Nenhum campo de fase lista métodos |
| **O orquestrador escolhe movimentos legítimos, não material** (`orquestrador.md:51`) | A convocação continua escolhendo **assentos** (CONV-01..05 intactos), mas não pede nem aceita métodos |
| **Registrar: autoria e métodos preservados** (`arquitetura.md:122`) | O artefato da fase passa a registrar os métodos que cada lente **de fato abriu**, no lugar dos "designados" |
| **Dados só do que o admin grava** (D-4 do motor `graph`) | O corte é gravado pelo admin (`/api/v1/admin/squads`) e pelo painel do Estúdio. Nada é lido do `crew_data` |

## Restrição: DDL só em tabela `orch_*` da v4

- **Nenhuma mudança nas tabelas do acervo** (`squad_phase`, `expert_method` etc.).
- O corte mora em **`ai_crew.orch_phase_settings`**, tabela da própria v4 que já guarda as configurações de fase do admin (`completion_criteria`, `max_delegations`) com FK para `squad_phase`. Coluna nova: `inject_methods INTEGER NULL`, com `CHECK (inject_methods IS NULL OR inject_methods >= 0)`.
- Migration nova **`v4_0009_phase_inject_methods`**, reversível (o `downgrade` remove a coluna), aplicada pelo runbook de `apps/api-ai-squad/docs/deploy.md` (`alembic upgrade head`). A v4 não migra no boot.
- Fase **sem linha** em `orch_phase_settings` = `null` = repertório inteiro, o comportamento de hoje antes da AD-26.

## Goals

- [x] Nenhuma chamada do orquestrador pede, aceita ou grava métodos por assento. O schema da convocação não tem mais `metodos`.
- [x] Toda lente convocada recebe o repertório do seu agente, cortado só pelo `inject_methods` da fase, e escolhe o que abrir.
- [ ] O autor consegue gravar, pelo admin e pelo Estúdio, os três valores do corte por fase, e o motor os respeita nos dois caminhos (ferramentas e pré-injeção). *Admin v1, painel e motor prontos; falta o controle no cartão da fase do Estúdio (MET-16).*
- [x] Execuções iniciadas antes do deploy, com designação gravada, retomam sem erro.
- [x] Única DDL: a coluna em `orch_phase_settings` (conferido pelo diff de `migrations/`).

## Out of Scope

| Item | Motivo |
|---|---|
| Escolha de **assentos** pelo orquestrador (CONV-01..05, CONV-11..14, CONV-17) | Decisão do discuss: só os métodos saem. O vault apoia o orquestrador convocar (`orquestrador.md:18`, "é ele quem convoca") |
| Filtro por **modo** (`expert_method.modes` × primitiva) | As primitivas não foram portadas (D-6), e não há mapa primitiva → modo gravado pelo admin. Vai para Ideias adiadas |
| As outras torneiras da `leitura:` (`dossie`, `anterior`, `direto`, `registro`, `lente`) | Mesma chave no vault, mas outro efeito e outra medição. Cada uma é feature própria; `leitura.dossie` é a candidata natural seguinte |
| Motor `loop` | O orquestrador do `loop` delega par especialista·método por desenho (FONTE §6). Não é o motor padrão e não segue o ciclo do vault |
| Editar o vault | O vault é a referência. A divergência só é registrada no repositório (`docs/decisions.md`) |
| Debate (`ROUND_ROBIN`) | Não usa o material da lente (`run_lens` é o único consumidor de `lens_tools`/`preinjected_material`) |

---

## User Stories

### P1: A lente escolhe o método do próprio repertório ⭐ MVP

**User Story**: Como autor de squad, quero que cada especialista convocado escolha, do próprio repertório, o método que serve à tarefa da fase, para que o motor siga o ciclo do vault (Receber) e o orquestrador não decida material.

**Why P1**: É o desvio em si. Sem isto, a convocação continua tirando métodos da lente, inclusive zerando o catálogo quando o modelo não indica nenhum.

**Acceptance Criteria**:

1. WHEN o orquestrador convoca uma fase THEN o pedido SHALL conter só a escolha de assentos (`convocados[].assento`, `dispensados`, `justificativa`). O schema estrito `CONVENE_SCHEMA` SHALL deixar de ter `metodos`, e o prompt de convocação SHALL deixar de pedir métodos ou "para quê".
2. WHEN a resposta do modelo ainda trouxer `metodos` em algum convocado THEN a validação SHALL ignorar o campo, sem descarte registrado e sem refação.
3. WHEN uma lente convocada roda THEN o catálogo de métodos dela SHALL ser o repertório publicado do agente (`expert_method`, só com `uses_methods`), na ordem do `ordinal`, cortado só pelo `inject_methods` da fase (P2), com o texto de catálogo da v2 (`material_tools_methods` no caminho de ferramentas; o bloco padrão de métodos na pré-injeção).
4. WHEN a convocação degrada (falha, flag `SESSION_CONVENE` desligada, run legado) THEN o material de métodos da lente SHALL ser o mesmo do caso normal. A degradação passa a afetar só os assentos.
5. WHEN uma execução iniciada antes do deploy é retomada e a convocação gravada tem `methods` por assento THEN `Convocation.from_json` SHALL ler o passo sem erro e o motor SHALL ignorar os métodos gravados.
6. WHEN a convocação é publicada (`decision.made`) ou gravada THEN o conteúdo SHALL deixar de trazer `methods` por assento. O formato do artefato SHALL subir para `CONVOCATION_FORMAT_VERSION = 2`.
7. WHEN o código da feature é entregue THEN SHALL sair do motor: `DesignatedMethod`, `Convocation.methods_for`, `designate()`, `para_que`/`PARA_QUE_MAX_CHARS`, os templates `material_tools_methods_designated`/`material_methods_designated`, `SessionPhaseService._designated_methods`, `_designated_by_name` e o `metodos` do fake gateway. CONV-10 continua valendo: nada da justificativa, do contexto estratégico ou do objetivo chega à lente.

**Independent Test**: Com o fake gateway, uma fase com dois assentos convocados produz lentes cujo catálogo de ferramentas tem o repertório inteiro de cada agente (enum de `abrir_metodo` = todos os slugs do `expert_method`). Uma resposta de convocação com `metodos` é aceita, e os métodos não mudam o catálogo.

---

### P1: O autor corta os métodos por fase (`inject_methods`) ⭐ MVP

**User Story**: Como autor de squad, quero declarar em cada fase quantos métodos do repertório chegam às lentes (todos, nenhum ou até N), para tirar o ruído de fases cuja tarefa não pede técnica, como o refinamento do vault.

**Why P1**: É a outra metade da troca da AD-26. Sem o corte autorado, remover a designação devolveria o catálogo inteiro a toda fase, inclusive às que o vault corta a zero (`metodos: false`, `04-injecao.md:87`).

**Acceptance Criteria**:

1. WHEN a migration `v4_0009` roda THEN `ai_crew.orch_phase_settings` SHALL ganhar `inject_methods INTEGER NULL` com `CHECK (inject_methods IS NULL OR inject_methods >= 0)`, e nenhuma outra tabela SHALL mudar. WHEN o `downgrade` roda THEN a coluna SHALL sair.
2. WHEN o admin grava um squad (`/api/v1/admin/squads`, `SquadPhaseIn`) com `inject_methods` numa fase THEN o valor SHALL ser validado (`null` ou inteiro ≥ 0; negativo → 422 com o caminho do campo), persistido em `orch_phase_settings` e devolvido na leitura da ficha.
3. WHEN o painel do Estúdio salva o squad (`PanelPhaseIn`, rota da AD-16) THEN o campo SHALL ser aceito. WHEN o painel o omite THEN o valor corrente SHALL ser mantido, a mesma mescla de `completion_criteria`. WHEN o painel envia `null` explicitamente THEN o valor SHALL voltar a "tudo".
4. WHEN o motor monta o plano (`PhaseSpec`) THEN SHALL carregar `inject_methods`, e o cache de sessão (`session_codec`) SHALL serializá-lo. Planos em cache sem o campo SHALL ler como `null`.
5. WHEN `inject_methods` é `null` THEN a lente SHALL receber o repertório inteiro.
6. WHEN `inject_methods` é `0` THEN a lente SHALL rodar sem material de métodos: sem a ferramenta `abrir_metodo` e sem o bloco de métodos na pré-injeção. O material de dossiê não muda.
7. WHEN `inject_methods` é N > 0 no caminho de ferramentas THEN o catálogo SHALL ser o repertório inteiro e o orçamento de aberturas de métodos SHALL ser N, paridade com a v2 (`toolbox._arma_metodos`). A abertura além de N SHALL receber a recusa `method_limit_reached`.
8. WHEN `inject_methods` é N > 0 no caminho de pré-injeção THEN SHALL entrar os N primeiros métodos na ordem do `ordinal`, paridade com a v2 (`methods.resolve` com `limit`), ainda sujeitos ao teto de caracteres.

**Independent Test**: Três fases do mesmo squad com `inject_methods` `null`, `0` e `1`: a primeira oferece `abrir_metodo` com o repertório inteiro, a segunda não oferece a ferramenta, e a terceira aceita uma abertura e recusa a segunda com `method_limit_reached`. Com `SESSION_SPAWN_TOOLS=false`, as mesmas fases pré-injetam tudo, nada e o primeiro método.

---

### P2: O corte no cartão da fase do Estúdio

**User Story**: Como autor no Squad Studio, quero ajustar no cartão da fase quantos métodos as lentes recebem, sem editar JSON, para que o corte seja de fato autorado.

**Why P2**: O admin e o painel já aceitam o campo (P1). A tela é o que torna a decisão do autor acessível, mas vai num MR do `apps/web`, com deploy do squad antes do front.

**Acceptance Criteria**:

1. WHEN o autor abre o cartão de uma fase com participantes (`studio/compose/sections/PhaseSection.tsx`) THEN SHALL ver o controle "Métodos que as lentes recebem", com três opções: **Todos** (padrão, `null`) · **Nenhum** (`0`) · **Até N** (inteiro ≥ 1).
2. WHEN o autor salva THEN o valor SHALL ir no `PanelPhaseIn` da fase e voltar igual na releitura.
3. WHEN a fase não tem participantes (só orquestrador) THEN o controle SHALL ficar oculto.

**Independent Test**: No Estúdio local, definir "Nenhum" numa fase, salvar, recarregar e ver "Nenhum". Na sessão seguinte, as lentes dessa fase não recebem `abrir_metodo`.

---

### P2: Registrar os métodos que cada lente usou

**User Story**: Como quem lê a sessão, quero ver quais métodos cada especialista de fato abriu na fase, para que a procedência do vault (*"autoria e métodos preservados"*) continue visível sem a designação.

**Why P2**: O campo `designated_methods` do artefato da fase (CONV-18) perde o sentido. Trocá-lo pelo que foi aberto mantém o detalhe da sessão informativo.

**Acceptance Criteria**:

1. WHEN uma lente termina THEN o passo `LENS` SHALL gravar os slugs de `MaterialInventory.opened_methods`, nos dois caminhos.
2. WHEN a fase consolida THEN `PhaseArtifactContent` SHALL trazer `used_methods` (nome do contribuinte → slugs abertos, na ordem do plano) no lugar de `designated_methods`.
3. WHEN um artefato antigo com `designated_methods` é lido THEN SHALL ser aceito, e o campo SHALL ser descartado na leitura.
4. WHEN o detalhe da sessão é montado (`session_stream`) THEN SHALL expor `used_methods` no lugar de `designated_methods`. O front de hoje não lê nenhum dos dois, então não há quebra.

**Independent Test**: Sessão fake em que uma lente abre um método: o detalhe da fase traz `used_methods: {<nome>: [<slug>]}`, e o passo `LENS` grava o mesmo slug.

---

## Edge Cases

- WHEN `inject_methods` = N maior que o repertório THEN SHALL valer o repertório inteiro, sem erro.
- WHEN o agente tem `uses_methods = false` ou repertório vazio THEN SHALL não haver material de métodos, qualquer que seja o `inject_methods`.
- WHEN a fase tem um único candidato (CONV-04) THEN a convocação continua automática, e o material segue as mesmas regras.
- WHEN o admin grava `inject_methods` numa fase sem participantes THEN SHALL aceitar e persistir. O motor não usa o valor, porque não há lente.
- WHEN o admin grava uma fase com `inject_methods` definido e `completion_criteria` nulo THEN a linha de `orch_phase_settings` SHALL ser criada mesmo assim. Hoje o writer só insere a linha quando `completion_criteria` não é nulo (`admin/infrastructure/persistence/writer.py:399-408`), e a condição passa a ser "algum dos dois definido".
- WHEN uma nova `squad_version` é gravada THEN o `inject_methods` SHALL vir do corpo gravado, como as demais configurações de fase. O writer reescreve `orch_phase_settings` por versão a partir do corpo (`writer.py:258`), e no painel a mescla da AD-16 preenche o valor omitido com o corrente.
- WHEN a migration ainda não foi aplicada e o serviço novo sobe THEN a leitura do plano SHALL falhar alto no primeiro acesso, como hoje com coluna ausente. O runbook manda migrar antes do deploy.

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
|---|---|---|---|
| MET-01 | P1 lente escolhe | Execute | Implemented |
| MET-02 | P1 lente escolhe | Execute | Implemented |
| MET-03 | P1 lente escolhe | Execute | Implemented |
| MET-04 | P1 lente escolhe | Execute | Implemented |
| MET-05 | P1 lente escolhe | Execute | Implemented |
| MET-06 | P1 lente escolhe | Execute | Implemented |
| MET-07 | P1 lente escolhe | Execute | Implemented |
| MET-08 | P1 corte autorado | Execute | Implemented |
| MET-09 | P1 corte autorado | Execute | Implemented |
| MET-10 | P1 corte autorado | Execute | Implemented |
| MET-11 | P1 corte autorado | Execute | Implemented |
| MET-12 | P1 corte autorado | Execute | Implemented |
| MET-13 | P1 corte autorado | Execute | Implemented |
| MET-14 | P1 corte autorado | Execute | Implemented |
| MET-15 | P1 corte autorado | Execute | Implemented |
| MET-16 | P2 Estúdio | Tasks | In Tasks |
| MET-17 | P2 métodos usados | Execute | Implemented |
| MET-18 | Transversal | Execute | Implemented |

Mapeamento:

- **MET-01..07**: critérios 1–7 de "A lente escolhe".
- **MET-08**: migration `v4_0009` (critério 1 do corte).
- **MET-09**: admin v1 (critério 2).
- **MET-10**: painel do Estúdio (critério 3).
- **MET-11**: `PhaseSpec` + cache (critério 4).
- **MET-12..15**: semântica `null` · `0` · N com ferramentas · N com pré-injeção (critérios 5–8).
- **MET-16**: P2 Estúdio.
- **MET-17**: P2 métodos usados.
- **MET-18**: documentação. Registrar em `apps/api-ai-squad/docs/decisions.md` a revisão da AD-26 (nova AD) e atualizar `docs/metodos-e-dossies.md`. Marcar CONV-06..09 e CONV-18 como **Superseded** na spec da convocação, com link para esta.

**Coverage:** 18 requisitos; 18 mapeados para tasks (ver `tasks.md` › Requirement → Task); 17 implementados (MET-01..15, MET-17, MET-18). MET-16 (Estúdio) segue **In Tasks**: vai num MR do `apps/web` (T14), com deploy do squad antes do front.

---

## Success Criteria

- [ ] Zero ocorrências de `metodos`/`para_que` no schema, no prompt e no domínio da convocação (grep).
- [ ] Os testes unitários cobrem MET-01..15 com fakes, e os goldens de prompt da v2 continuam intactos (o texto de catálogo da lente volta a ser o da v2).
- [ ] Um e2e retoma uma execução com convocação gravada no formato 1, com `methods`, sem erro (MET-05).
- [ ] O diff de `migrations/` tem só a `v4_0009`, tocando só `orch_phase_settings`.
