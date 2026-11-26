# Iniciar Entrevista v2 — perguntas estruturadas por bloco

> ⚠️ **Atualização (2026-06-19):** o **transporte** deste endpoint migrou de **multipart**
> (`arquivo`/`Form`) para **corpo JSON** `{ nome, questionario, persona_ids }` e o v2 passou a ser
> **JSON-only** (caminho de arquivo/legado removido). Ver feature [`entrevista-v2-json-body`](../entrevista-v2-json-body/spec.md).
> O comportamento SSE (`iniciada`/`progress`/`done`/`error`) e a normalização por bloco permanecem.


> **Origem:** análise *"o processo de entrevista via endpoints × o script `generate_interview_responses_v2.py`"*
> (`.specs/HANDOFF.md`) + spec [`interview-responses-v2-flow`](../interview-responses-v2-flow/spec.md).
> A entrada do endpoint diverge da entrada do script: o endpoint usa um parser regex que **achata**
> os blocos; o script recebe perguntas **estruturadas** validadas por Pydantic. Esta feature alinha a
> **entrada** do endpoint à do script, **num novo endpoint v2**, de forma **aditiva**.

## Problem Statement

O fluxo de criação de entrevista (`POST /api/entrevistas/iniciar` → `services/entrevista.py:202`
`iniciar_entrevista`) depende de `utils/roteiro.parse_roteiro` (`utils/roteiro.py:5`), um parser
**heurístico por regex**:

- Detecta blocos só por `#`, `BLOCO:` ou `TEMA:` e perguntas só por `?` ou numeração (`1.`, `2)`).
- **Achata** o resultado numa lista plana `[{bloco, pergunta}]` (perde a estrutura explícita de bloco).
- É frágil: perguntas sem `?` viram texto ignorado; títulos de bloco fora do padrão viram "Geral";
  roteiros já estruturados (JSON `{blocos:[...]}`) são serializados linha a linha e re-parseados na marra.

O script `generate_interview_responses_v2.py` já resolveu isso recebendo perguntas estruturadas
(`PerguntasInput = {blocos:[{titulo_bloco, perguntas:[str]}]}`) validadas por Pydantic — preservando
blocos e títulos sem heurística. Hoje não há caminho no endpoint para enviar perguntas nesse formato.

**Objetivo:** criar um **endpoint v2** de iniciar entrevista que (a) aceite o formato estruturado por
bloco (igual ao script), preservando o agrupamento, e (b) **responda via SSE** — streamando o
progresso do processamento em tempo real (como `sintetizar_entrevista_stream`), em vez do modelo
"dispara thread em background + polling de `/progresso`" do v1 — **sem quebrar** o endpoint atual nem
os roteiros legados (PDF/TXT/JSON heurístico).

## Goals

- [ ] Expor um **novo endpoint** (v2) para iniciar entrevista que aceite perguntas estruturadas `{blocos:[{titulo_bloco, perguntas:[str]}]}`
- [ ] Preservar o **título e o agrupamento de bloco** vindos do payload estruturado (sem heurística)
- [ ] **Responder via SSE** (`text/event-stream`): streamar o progresso por persona em tempo real (`progress`/`done`/`error`), seguindo o padrão de `sintetizar_entrevista_stream`
- [ ] Ser **aditivo**: o v2 também aceita os roteiros legados (PDF/TXT/JSON) caindo no `parse_roteiro` atual
- [ ] Manter o endpoint `POST /api/entrevistas/iniciar` **inalterado** (zero regressão)
- [ ] Reaproveitar `_processar_uma_persona`, `criar_entrevista` e a persistência **sem alteração** — apenas trocando o disparo em background (`_processar_entrevista_job`) por um **generator SSE** que processa as personas e emite eventos
- [ ] Normalizar a entrada estruturada para a representação interna existente `[{bloco, pergunta}]` (cada item já carrega seu `bloco`), garantindo compatibilidade do downstream

## Out of Scope

| Item | Motivo |
|---|---|
| Alterar `_processar_uma_persona` (prompt 7 grupos, structured output, Responses API) | É o caminho "alinhamento completo"; **não** escolhido. Fica para feature futura |
| Mudar o parser regex `parse_roteiro` existente | Aditivo — o legado continua como está; v2 só adiciona o caminho estruturado |
| Síntese SSE, PDF, listagem | Não tocados; reaproveitados como estão |
| Endpoint `GET /progresso` | Não alterado; continua válido (entrevista é persistida). O v2 só **adiciona** progresso ao vivo via SSE durante o processamento |
| Deprecar/remover o endpoint `iniciar` v1 | Coexistência; deprecação é decisão posterior |
| Schema de saída das respostas (lista plana `[{bloco, pergunta, resposta}]`) | Inalterado; downstream segue igual |

---

## User Stories

### P1: Iniciar entrevista com perguntas estruturadas por bloco ⭐ MVP

**User Story**: Como cliente da API, eu quero enviar as perguntas já estruturadas por bloco
(`{blocos:[{titulo_bloco, perguntas:[...]}]}`) ao iniciar uma entrevista, para que os blocos e
títulos sejam preservados exatamente como enviei, sem depender da heurística de regex.

**Why P1**: É o núcleo da feature — alinhar a entrada do endpoint com a do script e eliminar a
fragilidade do parser. Sem isso, nada muda.

**Acceptance Criteria**:

1. WHEN o cliente chama o endpoint v2 com um payload estruturado válido `{blocos:[{titulo_bloco, perguntas:[str]}]}` THEN o sistema SHALL validar o payload (schema equivalente a `PerguntasInput`) e iniciar a entrevista
2. WHEN o payload estruturado é aceito THEN o sistema SHALL preservar `titulo_bloco` como o `bloco` de cada pergunta na representação interna `[{bloco, pergunta}]`, na ordem recebida
3. WHEN a entrevista é criada via v2 THEN o sistema SHALL persistir o roteiro (`criar_entrevista`) e processar as personas reusando `_processar_uma_persona` **sem alteração** (mesma persistência de respostas e status por persona do v1)
4. WHEN o endpoint v2 responde THEN o sistema SHALL retornar uma resposta **SSE** (`text/event-stream`, headers `Cache-Control: no-cache` e `X-Accel-Buffering: no`), e **não** uma resposta JSON única

**SSE — fluxo de eventos:**

5. WHEN o stream abre THEN o sistema SHALL emitir um primeiro evento de início contendo `entrevista_id`, `perguntas_encontradas` e `blocos` (os `titulo_bloco` enviados) — equivalente ao payload de retorno do v1, agora como primeiro evento
6. WHEN cada persona termina de ser processada THEN o sistema SHALL emitir um evento `progress` com o progresso acumulado (`current`/`total`/`pct`) e a identificação da persona (sucesso ou erro)
7. WHEN todas as personas forem processadas THEN o sistema SHALL emitir um evento `done` com o resumo (`total`, `processadas`)
8. WHEN um bloco vem com lista de `perguntas` vazia OU o conteúdo parece estruturado mas falha o schema THEN o sistema SHALL rejeitar com **HTTP 422** **antes de abrir o stream** (a validação ocorre síncrona no handler; perguntas em branco dentro de bloco válido são descartadas)

**Independent Test**: enviar `{blocos:[{titulo_bloco:"Rotina", perguntas:["P1","P2"]},{titulo_bloco:"Consumo", perguntas:["P3"]}]}` ao v2; consumir o stream e verificar: (a) primeiro evento traz `perguntas_encontradas=3` e `blocos=["Rotina","Consumo"]`; (b) eventos `progress` por persona; (c) evento `done` final; (d) o roteiro persistido contém os 3 itens com o `bloco` correto.

---

### P2: Compatibilidade aditiva com roteiros legados

**User Story**: Como usuário que já envia roteiros em PDF/TXT/JSON solto, eu quero que o endpoint v2
continue aceitando esses formatos, para não precisar converter nada de imediato.

**Why P2**: Garante adoção sem breaking change e permite migração gradual.

**Acceptance Criteria**:

1. WHEN o cliente envia ao v2 um arquivo/roteiro **não** estruturado (PDF, TXT, ou JSON que não case com `{blocos:[...]}`) THEN o sistema SHALL extrair as perguntas via `parse_roteiro` atual e, em seguida, processar e responder **via SSE** (mesmo formato de resposta do caminho estruturado)
2. WHEN o conteúdo é um JSON estruturado válido `{blocos:[...]}` THEN o sistema SHALL usar o caminho estruturado (P1), **não** o regex
3. WHEN nenhuma pergunta é extraída por nenhum dos caminhos THEN o sistema SHALL retornar **HTTP 422** (antes de abrir o stream) com a mensagem de orientação existente
4. WHEN o endpoint v1 `POST /api/entrevistas/iniciar` é chamado THEN seu comportamento SHALL permanecer **idêntico** ao atual (background + polling, nenhuma alteração de código no caminho v1)

**Independent Test**: (a) enviar o mesmo PDF usado hoje ao v2 → resultado equivalente ao v1; (b) enviar um `.json` `{blocos:[...]}` ao v2 → usa caminho estruturado; (c) rodar a suíte do v1 → sem regressão.

---

## Edge Cases

- WHEN o payload estruturado tem `titulo_bloco` duplicado em blocos diferentes THEN o sistema SHALL preservar ambos (o downstream agrupa por valor de `bloco`; duplicar título funde os grupos — comportamento esperado e documentado)
- WHEN uma `pergunta` no array é string vazia/espaços THEN o sistema SHALL descartá-la (consistente com o `clean` do parser atual) e não contá-la em `perguntas_encontradas`
- WHEN o JSON enviado é "quase" estruturado (ex.: falta `titulo_bloco`) THEN o sistema SHALL falhar a validação e retornar **HTTP 422** (estrito — **sem** fallback legado), antes de abrir o stream
- WHEN `persona_ids` vem vazio THEN o sistema SHALL processar todas as personas do usuário (igual ao v1)
- WHEN o cliente desconecta no meio do stream SSE THEN o sistema SHALL tolerar o encerramento do generator; as respostas já persistidas em `ps_respostas_entrevista` permanecem (entrevista consultável via `/resultados`)

---

## Decisões (resolvidas — detalhe em [`design.md`](./design.md))

1. **Transporte**: ✅ **multipart com detecção de conteúdo** (mantém suporte a PDF/TXT no mesmo endpoint; detecta `{blocos:[...]}` no conteúdo).
2. **Path**: ✅ **`POST /api/entrevistas/v2/iniciar`**.
3. **Bloco com perguntas vazias / JSON parcial**: ✅ **422 estrito** — se o conteúdo parece estruturado e falha o schema, retorna 422 (sem fallback); perguntas em branco dentro de bloco não-vazio são descartadas.
4. **Formato de resposta**: ✅ **SSE** (`text/event-stream`) — o v2 streama o processamento por persona (`progress`/`done`/`error`), seguindo o padrão de `sintetizar_entrevista_stream`. A validação/extração ocorre **antes** de abrir o stream, para preservar o **HTTP 422** real. Substitui o disparo em background (`_processar_entrevista_job`) do v1 por um generator; `_processar_uma_persona` e a persistência permanecem inalterados.

---

## Traceability

| Req | Componente provável (detalhado em `design.md`) |
|---|---|
| P1.1–P1.2 | Novo schema Pydantic de entrada + normalizador para `[{bloco, pergunta}]` (espelha `PerguntasInput`/`BlocoPerguntas` do script) |
| P1.3 | Generator SSE reusa `_processar_uma_persona` + `criar_entrevista` (sem alterar persistência) |
| P1.4–P1.7 | Handler em `routes/entrevistas.py` retorna `StreamingResponse` (`text/event-stream`); generator `iniciar_entrevista_v2_stream` emite eventos início/`progress`/`done` |
| P1.8 | Validação/extração síncrona no handler → **HTTP 422** antes de abrir o stream |
| P2.1–P2.2 | Detecção de formato (estruturado vs legado) antes de processar; ambos respondem via SSE |
| P2.4 | Nenhuma alteração no caminho v1 |

## Referências `arquivo:linha`

- Handler v1: `routes/entrevistas.py:13` (`iniciar_entrevista`)
- Serviço v1: `services/entrevista.py:202` (`iniciar_entrevista`) → dispara `_processar_entrevista_job:138`
- Parser legado: `utils/roteiro.py:5` (`parse_roteiro`)
- Schemas do script (referência de formato estruturado): `metodologia_testes/generate_interview_responses_v2.py:122-130` (`BlocoPerguntas`, `PerguntasInput`)
- Análise comparativa: `.specs/HANDOFF.md` — seção *"Análise: o processo de entrevista via endpoints × o script"*
