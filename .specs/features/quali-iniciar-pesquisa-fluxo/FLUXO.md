# Fluxo: botão "Iniciar pesquisa" (QualiFormsView) → geração de respostas

> Documento de fluxo (não é uma spec de implementação). Mapeia o caminho do
> clique em **"Iniciar pesquisa"** no componente `QualiFormsView` até a geração
> das respostas de entrevista, incluindo todas as requisições HTTP disparadas e
> o fluxo de geração no script `generate_interview_responses_v2.py`.
>
> Gerado em 2026-06-24.

---

## 0. Resumo executivo

O botão "Iniciar pesquisa" do `QualiFormsView` dispara o **fluxo de backend
integrado** (`POST /personas/entrevistas/v2/iniciar`), que processa as personas
em paralelo via LLM e devolve o progresso por **stream SSE**. Ao terminar,
encadeia automaticamente a **síntese** (`POST /personas/entrevistas/{id}/sintetizar`)
e navega para a tela de resultados.

⚠️ **Há dois fluxos de geração distintos** que compartilham conceito mas têm
implementações desacopladas:

| | Fluxo do produto (o que o botão usa) | Script `generate_interview_responses_v2.py` |
|---|---|---|
| Onde | `apps/api-personas-sinteticas-quali/services/entrevista.py` | `apps/api-personas-sinteticas-quali/metodologia_testes/generate_interview_responses_v2.py` |
| Invocação | HTTP, disparado pelo frontend | CLI manual (pesquisador/dev) |
| LLM | Configurado em DB (`llm_model`) | OpenAI / Azure OpenAI (CLI arg, default `gpt-4o`) |
| Persistência | RDS (`entrevistas`, `entrevistas_respostas`) | Arquivo JSON em disco |
| Concorrência | Paralelo (`ThreadPoolExecutor`) | Sequencial (loop) |

O script `_v2.py` é uma **ferramenta de metodologia/testes**, não um serviço
deployado. As seções 1–4 documentam o fluxo do produto; a seção 5 documenta o
script conforme solicitado.

---

## 1. Componente e botão

**Arquivo:** `apps/web/src/features/forms/QualiFormsView.tsx`

- Botão desktop: `QualiFormsView.tsx:130-142` — `<Button onClick={handleStartResearch}>` com ícone `PlayCircle`, rótulo **"Iniciar pesquisa"**.
- Botão mobile (flutuante): `QualiFormsView.tsx:248-260` — mesmo handler.
- **Desabilitado** quando `!validation.ok || isStarting` (sem participantes selecionados ou questionário sem perguntas).

**Handler:** `handleStartResearch` (`QualiFormsView.tsx:105-117`)

```typescript
const handleStartResearch = () => {
  if (!validation.ok) return;
  // Bump de phase para "interviews" libera a tab Resultado no header.
  if (review) setReview({ ...review, phase: "interviews" });
  iniciar({
    blocks: questionnaireBlocks,
    scope: group.id,
    nome: review?.name ?? group.label,
    personaIds: [...selectedParticipants],
  });
};
```

Passos:
1. Valida participantes + perguntas (`validation.ok`).
2. `setReview({ phase: "interviews" })` — desbloqueia a aba de resultados.
3. Chama `iniciar(...)` do hook `useIniciarPesquisa`.

---

## 2. Hook orquestrador: `useIniciarPesquisa`

**Arquivo:** `apps/web/src/features/forms/hooks/use-iniciar-pesquisa.ts:38-119`

Dependências: `useAuth()` (accessToken), `useReview()` (`setEntrevistaId`,
`beginProcessing`, `updateProcessing`, `endProcessing`), `useNavigate()`,
`iniciarEntrevistaV2()`, `sintetizarEntrevista()`, `blocksToRoteiro()`.

Fluxo de `iniciar(args)`:

```
1. Guard anti-duplo-disparo: if (runningRef.current) return
2. Cria AbortController (cancela streams em unmount)
3. Monta body:
   { nome, questionario: blocksToRoteiro(blocks, scope), persona_ids }
4. beginProcessing("interviews")  → isProcessing = true (loading global)
5. Stream SSE de iniciarEntrevistaV2():
     "iniciada" → setEntrevistaId(entrevista_id)
     "progress" → updateProcessing(pct, { personaAtual, totalPersonas, personaNome })
     "done"     → segue para síntese
     "error"    → toast
6. Stream SSE de sintetizarEntrevista(entrevistaId):
     "progress" → updateProcessing(pct, { subEtapaLabel: "Sintetizando…" })
     "error"    → toast (NÃO bloqueia — respostas brutas já existem)
7. endProcessing()  → isProcessing = false
8. navigate("/quali/research")
```

**Transformação blocos → roteiro** (`apps/web/src/features/forms/lib/blocks-to-roteiro.ts:14-23`):

```typescript
function blocksToRoteiro(blocks, scope): RoteiroEstruturado {
  return {
    blocos: blocks
      .filter((b) => b.scope === scope)
      .map((b) => ({ titulo_bloco: b.label, perguntas: b.questions })),
  };
}
```

---

## 3. Requisições HTTP disparadas

Base URL: `${VITE_API_URL}` (default `http://localhost:3000`). Auth: `Bearer {accessToken}`.

| # | Método | Endpoint | Disparado por | Tipo |
|---|--------|----------|---------------|------|
| 1 | GET | `/personas` | `usePersonas(group.id)` (no mount) | JSON |
| 2 | POST | `/personas/entrevistas/v2/iniciar` | `handleStartResearch` → `iniciar()` | SSE |
| 3 | POST | `/personas/entrevistas/{id}/sintetizar` | evento `done` do #2 | SSE |

### 3.1 GET `/personas` (carregamento prévio)

`apps/web/src/features/synthetic-users/hooks/use-personas.ts:21-38`. Popula a aba
"Participantes". Filtra por `clusterId === grupoId` (campo legado `grupo`).
Expõe `personasLoading`, `personasError`, `refetchPersonas()`.

> Nota: `useEnsureGroupQuestionnaire` (`.../hooks/use-ensure-group-questionnaire.ts:32-58`)
> popula o questionário **sem requisição HTTP** — usa mocks locais
> (`MOCK_BLOCKS_BY_GROUP`) ou seed de blocos vazios, idempotente por `groupId`.

### 3.2 POST `/personas/entrevistas/v2/iniciar`

**Serviço:** `apps/web/src/features/research/services/entrevistas-v2-sse.ts` — `iniciarEntrevistaV2(body, opts)` (async generator).

Body (JSON):
```json
{
  "nome": "Pesquisa X",
  "questionario": {
    "blocos": [
      { "titulo_bloco": "Rotina", "perguntas": ["P1", "P2"] }
    ]
  },
  "persona_ids": ["p1", "p2"]
}
```

Eventos SSE (`data: {json}` newline-delimited):

| Evento | Dados |
|--------|-------|
| `iniciada` | `{ entrevista_id, perguntas_encontradas, blocos[], total_personas }` |
| `progress` | `{ persona_id?, persona_nome?, ok?, current, total, pct }` |
| `done` | `{ total, processadas }` |
| `error` | `{ detail }` |

Erros: HTTP não-ok (ex. 422) → `ApiError(status, text)` → `mensagemDeErro()` → toast. Unmount → `signal.aborted` → retorno silencioso.

### 3.3 POST `/personas/entrevistas/{id}/sintetizar`

**Serviço:** `apps/web/src/features/research/services/entrevistas-sintetizar-sse.ts` — `sintetizarEntrevista(entrevistaId, opts)`. POST **sem corpo**.

| Evento | Dados |
|--------|-------|
| `progress` | `{ step: "bloco" \| "pergunta", bloco?, pergunta?, current, total, pct }` |
| `done` | `{ sinteses: Record<string,string>, sinteses_perguntas: [{bloco, pergunta, sintese}] }` |
| `error` | `{ detail }` (tolerante — não bloqueia navegação) |

---

## 4. Estado global (ReviewContext) e backend do produto

**ReviewContext** (`src/providers/ReviewContext.tsx`) controla o loading global:

| Estado | Origem | Transição |
|--------|--------|-----------|
| `review.phase` | `setReview` (QualiFormsView:108) | `"audience"` → `"interviews"` |
| `review.entrevistaId` | `setEntrevistaId` (SSE `iniciada`) | `null` → id |
| `isProcessing` / `processingKind` | `beginProcessing("interviews")` / `endProcessing()` | `false` ↔ `true` |
| `processingProgress` / `processingMeta` | `updateProcessing(pct, meta)` | 0 → 100 + meta |

**Backend que atende o endpoint #2** (referência — não é o script `_v2.py`):

- Rota: `apps/api-personas-sinteticas-quali/routes/entrevistas.py:29-45` —
  `@router.post("/entrevistas/v2/iniciar")` retorna `StreamingResponse` (`text/event-stream`).
- Serviço: `services/entrevista.py:243-330` — `iniciar_entrevista_v2_stream(...)`:
  1. Persiste entrevista no RDS (gera `entrevista_id`).
  2. Resolve personas do usuário por `persona_ids`.
  3. Emite SSE (`iniciada`/`progress`/`done`).
  4. Processa em background via `ThreadPoolExecutor` (`_processar_uma_persona`, `services/entrevista.py:29-134`): resolve `prompt_simulacao` (calibrado em DB ou genérico via `roteiro.montar_prompt_persona()`), chama `client.chat.completions.create()`, parseia, grava em `entrevistas_respostas`, atualiza `status_persona_entrevista`.

### Diagrama de sequência (fluxo do produto)

```mermaid
sequenceDiagram
    actor U as Usuário
    participant V as QualiFormsView
    participant H as useIniciarPesquisa
    participant API as api-personas (entrevista.py)
    participant LLM as LLM (config DB)
    participant DB as RDS

    U->>V: clica "Iniciar pesquisa"
    V->>V: setReview(phase="interviews")
    V->>H: iniciar({blocks, scope, nome, personaIds})
    H->>H: beginProcessing("interviews")
    H->>API: POST /personas/entrevistas/v2/iniciar (SSE)
    API->>DB: cria entrevista (entrevista_id)
    API-->>H: SSE "iniciada" (entrevista_id, total_personas)
    par por persona (ThreadPoolExecutor)
        API->>LLM: chat.completions.create(prompt persona)
        LLM-->>API: respostas
        API->>DB: insere respostas + status
        API-->>H: SSE "progress" (pct)
    end
    API-->>H: SSE "done"
    H->>API: POST /personas/entrevistas/{id}/sintetizar (SSE)
    API-->>H: SSE "progress" / "done" (sínteses)
    H->>H: endProcessing()
    H->>V: navigate("/quali/research")
```

---

## 5. Fluxo do script `generate_interview_responses_v2.py`

**Arquivo:** `apps/api-personas-sinteticas-quali/metodologia_testes/generate_interview_responses_v2.py`

Script **standalone de metodologia/testes**: gera respostas de entrevista para
personas sintéticas via LLM e salva em arquivo. Não é deployado nem invocado
pelo botão — mas é a referência conceitual do processamento por persona.

### 5.1 Entrada (CLI)

```bash
python generate_interview_responses_v2.py \
  --personas-file personas_20260526.json \
  --perguntas-file perguntas.json \
  --provider openai --model gpt-4o
# opcional: --persona-id <ID> | --persona-index <N> | --timeout 210 | --retries 2 | --sem-salvar
```

Pontos de entrada: `main()` (`:616-694`, parser CLI + handlers SIGINT/SIGTERM) →
`executar()` (`:480-609`, orquestrador).

Arquivo de **perguntas** (entrada): `{ "blocos": [ { "titulo_bloco": str, "perguntas": [str] } ] }`
— mesmo formato do `RoteiroEstruturado` que o frontend envia.

Arquivo de **personas**: `{ "grupo": str, "personas": [ {id, nome, perfil, timeline, personalidade, axiomas, motivacao_jtbd, conhecimento, mapa_ignorancia, hierarquia_midia, ancoras, perfil_voz} ] }` (aceita também legado `[{...}]`).

Env (`.env`): `LLM_PROVIDER`, `LLM_MODEL`, `OPENAI_API_KEY` ou `AZURE_OPENAI_*`.

### 5.2 Passos

```
main() → parse CLI
executar():
  ├─ carrega personas (JSON)
  ├─ carrega perguntas (JSON, valida via Pydantic PerguntasInput)
  ├─ inicializa cliente LLM (OpenAI | AzureOpenAI)
  └─ filtra personas (todas | por id | por índice)
  loop por persona:
    1. _build_prompts() → system (identidade + regras invariantes)
       + user (7 grupos: TRAJETÓRIA, PERSONALIDADE, AXIOMAS, CONHECIMENTO,
         MÍDIA, ÂNCORAS, VOZ) + perguntas
    2. _llm_call_structured() → schema Pydantic ListaDeBlocos
       ├─ tenta structured output nativo
       ├─ fallback: parse manual de JSON
       └─ retries (default 2), timeout 210s, temperature 0.8
    3. validação Pydantic (ListaDeBlocos)
    4. salva respostas_{TIMESTAMP}_{Nome}.json (a menos que --sem-salvar)
```

**Detecção de modelo:** reasoning models (`o1`/`o3`/`o4`/`gpt-5`) usam Responses API
sem `temperature`; demais usam `chat.completions.create()` com `temperature=0.8`.

**Regras invariantes** injetadas no system prompt (`:331-376`): imersão total
(nunca revelar IA), sem markdown de fala, linguagem leiga, oralidade imperfeita,
fillers esparsos, inconsistência natural, tangentes de vida real, granularidade
física, originalidade.

### 5.3 Saída

Arquivo `respostas_{TIMESTAMP}_{NomeSemEspacos}.json`:
```json
{
  "persona_id": "447438D47B6AMZ",
  "persona_nome": "João Silva",
  "grupo": "B2C - São Paulo",
  "gerado_em": "2026-06-24T13:52:11",
  "respostas": {
    "blocos": [
      { "titulo_bloco": "Rotina",
        "itens": [ { "pergunta": "...", "resposta": "..." } ] }
    ]
  }
}
```

`executar()` retorna `List[Dict]` com o mesmo conteúdo.

### 5.4 Schemas Pydantic

```python
# entrada
class BlocoPerguntas(BaseModel): titulo_bloco: str; perguntas: List[str]
class PerguntasInput(BaseModel): blocos: List[BlocoPerguntas]
# saída
class PerguntaResposta(BaseModel): pergunta: str; resposta: str
class Bloco(BaseModel): titulo_bloco: str; itens: List[PerguntaResposta]
class ListaDeBlocos(BaseModel): blocos: List[Bloco]
```

### 5.5 Dependências

`pydantic`, `openai` (OpenAI/AzureOpenAI), `python-dotenv`, built-ins
(`json`, `re`, `threading`, `datetime`). **Sem AWS** (sem S3/RDS/Bedrock/Titan).

---

## 6. Diferenças produto × script (referência rápida)

| Aspecto | Script `_v2.py` | Backend do produto |
|---|---|---|
| Invocação | CLI manual | HTTP POST (frontend) |
| Persistência | Arquivo JSON | RDS |
| Concorrência | Sequencial | `ThreadPoolExecutor` (default 10 workers) |
| Prompt | Estruturado completo (7 grupos) | `prompt_simulacao` calibrado (DB) ou genérico |
| Saída | JSON por persona | rows no DB + SSE ao cliente |
| Timeout | 210s (configurável) | 120s (hardcoded em `_llm_call`) |
| Modelo LLM | CLI arg (`gpt-4o`) | setting de DB (`llm_model`) |

---

## Apêndice — arquivos-chave

**Frontend**
- `apps/web/src/features/forms/QualiFormsView.tsx`
- `apps/web/src/features/forms/hooks/use-iniciar-pesquisa.ts`
- `apps/web/src/features/forms/lib/blocks-to-roteiro.ts`
- `apps/web/src/features/research/services/entrevistas-v2-sse.ts`
- `apps/web/src/features/research/services/entrevistas-sintetizar-sse.ts`
- `apps/web/src/features/synthetic-users/hooks/use-personas.ts`
- `apps/web/src/features/forms/hooks/use-ensure-group-questionnaire.ts`
- `src/providers/ReviewContext.tsx`

**Backend (produto)**
- `apps/api-personas-sinteticas-quali/routes/entrevistas.py`
- `apps/api-personas-sinteticas-quali/services/entrevista.py`

**Script (metodologia)**
- `apps/api-personas-sinteticas-quali/metodologia_testes/generate_interview_responses_v2.py`
