# Entrevista v2 — contrato JSON (nome + questionário + persona_ids)

**Status:** ✅ Implementada (2026-06-19) — 4/4 tasks na branch `feature/iniciar-pesquisa-frontend-v2`.
**Tamanho:** Large (backend api-personas + frontend web, mudança simétrica de contrato)
**Origem:** Pedido do usuário — "O endpoint precisa receber o nome da pesquisa, o questionário no formato de JSON e a lista de ids de personas que irão participar da entrevista."

> **Supersede de transporte:** ajusta o contrato do endpoint criado em
> [`iniciar-entrevista-v2-blocos`](../iniciar-entrevista-v2-blocos/spec.md) (backend, multipart) e o
> wiring de [`iniciar-pesquisa-frontend-v2`](../iniciar-pesquisa-frontend-v2/spec.md) (frontend, FormData).
> Ambos foram entregues na branch `feature/iniciar-pesquisa-frontend-v2` (não mergeada) — esta feature
> **evolui a mesma branch** para o contrato final JSON.

## Problem Statement

Hoje `POST /personas/entrevistas/v2/iniciar` aceita **multipart/form-data**: `arquivo` (UploadFile com o
roteiro como `.json` ou PDF/TXT legado), `nome` (Form) e `persona_ids` (Form, **string CSV**). O frontend
serializa o questionário num `File` e envia os ids como `"p1,p2"`.

Isso é mais complexo do que precisa: o fluxo quali sempre tem o questionário **estruturado em memória** e
a seleção de personas como **lista**. O contrato desejado é um **corpo JSON** idiomático:

```json
POST /personas/entrevistas/v2/iniciar
{
  "nome": "Pesquisa Ouvintes",
  "questionario": { "blocos": [ { "titulo_bloco": "Rotina", "perguntas": ["P1", "P2"] } ] },
  "persona_ids": ["p1", "p2"]
}
```

**Decisão (confirmada):** v2 passa a ser **JSON-only** — o caminho de upload de arquivo legado
(PDF/TXT/JSON-em-arquivo) é **removido do v2**. O v1 (`/entrevistas/iniciar`) permanece **inalterado**
(continua multipart, para quem ainda usa upload).

## Goals

- [ ] `POST /personas/entrevistas/v2/iniciar` aceita um **corpo JSON** `{ nome, questionario, persona_ids }`
      validado por Pydantic, mantendo a resposta **SSE** (`iniciada`/`progress`/`done`/`error`).
- [ ] `questionario` é o roteiro estruturado `{ blocos: [{ titulo_bloco, perguntas[] }] }`
      (schema `RoteiroEstruturadoInput` existente) — validação inválida ⇒ **HTTP 422** (automático do FastAPI).
- [ ] `persona_ids` é uma **lista de strings** (`[]` = todas as personas do usuário).
- [ ] Remover do v2 o caminho de arquivo/legado (`extrair_perguntas_v2`, `_extrair_texto`, `_tentar_json`)
      e seus testes; **manter** `parse_roteiro` (usado pelo v1) e os utils de normalização reusados.
- [ ] Persistir a entrevista normalmente: serializar o `questionario` num arquivo `.json` gerado
      (`file_path` em `db.criar_entrevista`) — sem alterar o schema do banco nem o downstream.
- [ ] Frontend envia **JSON** (não FormData): service vira `iniciarEntrevistaV2(body, opts)`;
      remover `roteiroToFile`/FormData; `use-iniciar-pesquisa` monta `{ nome, questionario, persona_ids }`.
- [ ] **Zero regressão** no v1 e no restante do fluxo (resultados/listagem/edição).

## Out of Scope

| Item | Motivo |
|---|---|
| Alterar o endpoint v1 `POST /entrevistas/iniciar` | Permanece multipart, intacto |
| Upload de PDF/TXT no v2 | Removido por decisão (v2 JSON-only) |
| Mudar o schema do banco / `db.criar_entrevista` | Reusado como está; só muda a origem do `file_path` |
| Schema de saída (resultados `[{bloco,pergunta,resposta}]`) | Inalterado |
| Resultados reais por `entrevista_id` na ResearchView (P3 da feature anterior) | Continua deferido |

---

## User Stories

### P1: Endpoint v2 com corpo JSON ⭐ MVP (backend)

**User Story**: Como cliente da API (o frontend quali), quero enviar `{ nome, questionario, persona_ids }`
como JSON ao iniciar a entrevista v2, para um contrato simples e tipado, sem multipart nem arquivo.

**Why P1**: É o núcleo do pedido. Sem o backend aceitar JSON, o frontend não tem o que consumir.

**Acceptance Criteria**:

1. WHEN o cliente faz `POST /entrevistas/v2/iniciar` com corpo JSON `{ nome, questionario:{blocos:[...]}, persona_ids:[...] }` válido THEN o sistema SHALL validar via Pydantic e responder **SSE** (`text/event-stream`, headers `Cache-Control: no-cache` + `X-Accel-Buffering: no`).
2. WHEN o `questionario` falha o schema (`blocos` vazio, bloco sem `titulo_bloco`, bloco sem perguntas válidas) THEN o sistema SHALL retornar **HTTP 422** (validação automática do FastAPI, **antes** do stream).
3. WHEN o corpo é válido THEN o sistema SHALL normalizar `questionario` para `[{bloco, pergunta}]` (via `perguntas_de_roteiro_estruturado`), preservando ordem e títulos, e persistir a entrevista (`criar_entrevista`) com o questionário serializado como `file_path`.
4. WHEN `persona_ids` é uma lista não-vazia THEN o sistema SHALL processar **apenas** essas personas; WHEN é `[]`/omitido THEN SHALL processar todas as personas do usuário (igual ao comportamento atual com CSV vazio).
5. WHEN o stream abre THEN o sistema SHALL emitir `iniciada` (`entrevista_id`, `perguntas_encontradas`, `blocos`, `total_personas`), depois `progress` por persona, depois `done` — **idêntico ao atual** (só muda a entrada).
6. WHEN não há personas THEN o sistema SHALL emitir `error` e encerrar (igual ao atual).

**Independent Test**: `POST` JSON `{nome, questionario:{blocos:[{titulo_bloco:"Rotina",perguntas:["P1","P2"]}]}, persona_ids:["p1"]}` → consumir stream: `iniciada` com `perguntas_encontradas=2`/`blocos=["Rotina"]` → `progress` → `done`; entrevista persistida e consultável. Enviar `{blocos:[]}` → **422**.

---

### P2: Remoção do caminho de arquivo/legado no v2 (backend)

**User Story**: Como mantenedor, quero remover do v2 o código de extração de arquivo/legado agora morto,
para o serviço ficar coeso e sem caminhos não exercidos.

**Why P2**: Higiene — evita código morto e testes que validam um caminho dropado.

**Acceptance Criteria**:

1. WHEN o v2 é migrado para JSON THEN o sistema SHALL remover `extrair_perguntas_v2`, `_extrair_texto`, `_tentar_json` de `services/entrevista.py` e os testes dedicados (`TestExtrairPerguntasV2`).
2. WHEN a remoção é feita THEN `parse_roteiro` (usado pelo v1) e `perguntas_de_roteiro_estruturado` (reusado pelo v2) SHALL permanecer; nenhum import quebrado.
3. WHEN a suíte roda THEN SHALL passar sem os testes removidos e **sem regressão** no v1 (`test_v1_inalterado`) nem nos demais.

**Independent Test**: `grep` confirma ausência das 3 funções; `pytest` verde; v1 segue retornando JSON `{entrevista_id, perguntas_encontradas, blocos}` e disparando background.

---

### P3: Frontend envia JSON (web)

**User Story**: Como usuário do `/quali/forms`, quero que "Iniciar pesquisa" envie o contrato JSON novo,
mantendo o progresso SSE e a captura do `entrevista_id`.

**Why P3**: Fecha a ponta — o frontend precisa falar o novo contrato; é o único consumidor do v2.

**Acceptance Criteria**:

1. WHEN o usuário clica em **Iniciar pesquisa** THEN o frontend SHALL enviar `POST /personas/entrevistas/v2/iniciar` com **`Content-Type: application/json`** e corpo `{ nome, questionario:{blocos:[...]}, persona_ids:[...] }`.
2. WHEN o service consome a resposta THEN SHALL parsear os eventos SSE como hoje (`iniciada`/`progress`/`done`/`error`) — **sem mudança** na lógica de stream nem no `use-iniciar-pesquisa` além da montagem do corpo.
3. WHEN o corpo é montado THEN `questionario` = `blocksToRoteiro(blocks, scope)` (`{blocos:[{titulo_bloco,perguntas}]}`) e `persona_ids` = array dos selecionados; `roteiroToFile`/`FormData` SHALL ser removidos.
4. WHEN há erro 422/rede/evento `error` THEN o comportamento SHALL ser idêntico ao atual (toast + encerra loading, sem navegar).

**Independent Test**: clicar → requisição `application/json` com o corpo correto (Network/teste com fetch mock); progresso SSE e navegação no `done` mantidos.

---

## Edge Cases

- WHEN `persona_ids` contém ids com espaços/vazios THEN o backend SHALL ignorar entradas em branco (igual ao tratamento do CSV atual).
- WHEN `nome` é omitido THEN o backend SHALL usar o default `"Pesquisa sem nome"`.
- WHEN o corpo não é JSON válido / `Content-Type` errado THEN o FastAPI SHALL retornar 422 (não abre stream).
- WHEN o cliente desconecta no meio do stream THEN as respostas já persistidas permanecem (igual ao atual).
- **Deploy em lockstep**: por ser mudança de contrato, backend e frontend SHALL ir juntos (v2 só tem o frontend como consumidor; sem terceiros).

---

## Requirement Traceability

| Requirement ID | Story | Fase | Status |
| -------------- | ----- | ---- | ------ |
| EVJ-01 | P1: body Pydantic `IniciarEntrevistaV2Body` | Design | Pending |
| EVJ-02 | P1: handler JSON → SSE (422 via Pydantic) | Design | Pending |
| EVJ-03 | P1: stream aceita `persona_ids:list` + persiste questionário-arquivo | Design | Pending |
| EVJ-04 | P1: normalização/blocos/eventos inalterados | Design | Pending |
| EVJ-05 | P2: remover `extrair_perguntas_v2`/`_extrair_texto`/`_tentar_json` + testes | Design | Pending |
| EVJ-06 | P2: manter `parse_roteiro` (v1) e utils reusados; v1 intacto | Design | Pending |
| EVJ-07 | P3: service front envia JSON (`Content-Type: application/json`) | Design | Pending |
| EVJ-08 | P3: `use-iniciar-pesquisa` monta `{nome,questionario,persona_ids}`; remove `roteiroToFile`/FormData | Design | Pending |
| EVJ-09 | P3: erro/SSE/captura `entrevista_id` inalterados | Design | Pending |

**ID format:** `EVJ-NN`. **Status:** Pending → In Design → In Tasks → Implementing → Verified.
**Coverage:** 9 total, 0 mapeados a tasks (Design/Tasks a seguir).

---

## Success Criteria

- [ ] `POST /entrevistas/v2/iniciar` aceita JSON e responde SSE; corpo inválido → 422.
- [ ] Nenhuma referência a `arquivo`/`UploadFile`/`Form` no handler v2; v1 intacto.
- [ ] Código morto do caminho de arquivo removido; `pytest` verde sem regressão.
- [ ] Frontend envia `application/json`; sem `FormData`/`roteiroToFile`; progresso SSE e `entrevista_id` mantidos.
- [ ] Gates: backend `pytest` verde; web `vitest`+`typecheck` verdes (lint do web indisponível no ambiente — ver nota da feature anterior).

---

## Referências `arquivo:linha`

- Handler v2 atual (multipart): `apps/api-personas-sinteticas-quali/routes/entrevistas.py:30-55`
- Stream v2: `services/entrevista.py:303-...` (`iniciar_entrevista_v2_stream`)
- Glue legado a remover: `services/entrevista.py:244-258` (`extrair_perguntas_v2`/`_extrair_texto`/`_tentar_json`)
- Schemas reusados: `schemas.py:72-89` (`BlocoRoteiroInput`/`RoteiroEstruturadoInput`)
- Normalização reusada: `utils/roteiro.py` (`perguntas_de_roteiro_estruturado`)
- Persistência: `db.py:588` (`criar_entrevista(... arquivo_path, ..., roteiro_json, ...)`)
- v1 inalterado: `routes/entrevistas.py:14-27`, `services/entrevista.py:261-300`
- Front service (FormData→JSON): `apps/web/src/features/research/services/entrevistas-v2-sse.ts`
- Front mapper (remover `roteiroToFile`): `apps/web/src/features/forms/lib/blocks-to-roteiro.ts`
- Front hook: `apps/web/src/features/forms/hooks/use-iniciar-pesquisa.ts:55-90`
</content>
