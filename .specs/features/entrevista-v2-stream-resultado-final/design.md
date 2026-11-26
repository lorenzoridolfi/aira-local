# Design: endpoint SSE de geração de entrevista com resultado final consolidado

**Spec**: `./spec.md`
**Status**: Draft — aguardando aprovação antes de Tasks
**Base de internals**: levantamento real de `apps/api-personas-sinteticas-quali` (2026-06-24)

---

## Architecture Overview

Um novo endpoint `POST /personas/entrevistas/v2/gerar` orquestra, em um único
stream SSE, três etapas que hoje são chamadas separadas: **geração** das
respostas → **síntese** por bloco/pergunta → **síntese geral** (`sintese_geral`).
Ao final, emite o evento `resultado` com o payload completo de apresentação.

Para reusar a lógica existente **sem duplicar** e **sem alterar o comportamento**
dos endpoints legados, refatoramos os dois generators de SSE atuais para emitirem
**dicts** (eventos puros), mantendo os generators de string atuais como
adaptadores finos. O novo orquestrador consome os dicts, re-etiqueta `fase`,
captura o `entrevista_id` e adiciona a etapa de síntese geral.

```mermaid
sequenceDiagram
    participant FE as Frontend (useGerarPesquisa)
    participant R as routes/entrevistas.py
    participant G as gerar_entrevista_stream
    participant GE as _iniciar_entrevista_v2_events
    participant SE as _sintetizar_entrevista_events
    participant SG as _sintese_geral (novo)
    participant DB as db / RDS

    FE->>R: POST /v2/gerar { nome, objetivo, questionario, persona_ids }
    R->>G: StreamingResponse(sse(d) for d in gerar_entrevista_stream(...))
    G->>GE: itera eventos de geração
    GE->>DB: cria entrevista + insere respostas
    GE-->>G: {type:iniciada, entrevista_id}  (captura id)
    G-->>FE: sse iniciada
    GE-->>G: {type:progress} (por persona)
    G-->>FE: sse progress(fase:"geracao")
    G->>SE: _sintetizar_entrevista_events(entrevista_id, user_id, provider)
    SE->>DB: salva sínteses bloco/pergunta
    SE-->>G: {type:progress} (bloco/pergunta)
    G-->>FE: sse progress(fase:"sintese")
    G->>SG: gera sintese_geral (objetivo + sínteses + personas)
    SG->>DB: salva_sintese_geral(entrevista_id, payload)
    G-->>FE: sse progress(fase:"sintese_geral")
    G->>DB: _agregar_resultados(entrevista_id) + get_sintese_geral
    G-->>FE: sse resultado { ...ResultadosApi, sintese_geral }
```

---

## Code Reuse Analysis

### Existing Components to Leverage

| Componente | Local | Como usar |
|---|---|---|
| `iniciar_entrevista_v2_stream` | `services/entrevista.py:243` | **Refatorar** em `_iniciar_entrevista_v2_events` (yield dict); manter wrapper string |
| `sintetizar_entrevista_stream` | `services/entrevista.py:425` | **Refatorar** em `_sintetizar_entrevista_events` (yield dict); manter wrapper string |
| `_agregar_resultados` / `resultados_entrevista` | `services/entrevista.py:340/385` | Estender p/ incluir `sintese_geral`; reusar no evento final |
| `_llm_call` | `services/entrevista.py:413` | Base p/ o novo `_llm_call_json` (structured output) |
| `_persona_info_from_dados` | `services/entrevista.py:180` | Reuso direto (info de persona p/ payload) |
| `roteiro.perguntas_de_roteiro_estruturado` | `services/roteiro.py` | Reuso na rota (igual `/v2/iniciar`) |
| Deps `get_llm_provider`/`get_current_user_id`/`get_resolved_tenant_id` | `routes/entrevistas.py` | Reuso direto na nova rota |
| Padrão SSE `sse(d)=f"data: {json}\n\n"` + headers `no-cache`/`X-Accel-Buffering` | `routes`/`services` | Reuso idêntico |
| Padrão DB (`get_session`, tabelas por bloco) | `db.py`, `models.py` | Espelhar `SinteseEntrevista` → `SinteseGeralEntrevista` |

### Integration Points

| Sistema | Integração |
|---|---|
| RDS (schema `personas`) | Nova tabela `sinteses_gerais_entrevista` (1:1 com entrevista); demais tabelas inalteradas |
| LLM (`LLMProvider` de DB) | Novo passo `sintese_geral` usa o mesmo `provider.client`/`model` |
| Frontend `ResearchView` | Passa a renderizar a partir do evento `resultado`; `GET /resultados` continua válido (fallback/retrocompat) |

---

## Components

### Backend

#### `_iniciar_entrevista_v2_events` (refactor)
- **Purpose**: lógica de geração emitindo **dicts** (sem encode SSE).
- **Location**: `services/entrevista.py`
- **Interface**: `def _iniciar_entrevista_v2_events(perguntas, nome, persona_ids, user_id, tenant_id, *, provider, questionario_json) -> Iterator[dict]`
- **Reuses**: corpo atual de `iniciar_entrevista_v2_stream` (ThreadPoolExecutor, status, etc.).
- **Nota**: `iniciar_entrevista_v2_stream` passa a ser `(sse(d) for d in _iniciar_entrevista_v2_events(...))` — comportamento idêntico p/ `/v2/iniciar`.

#### `_sintetizar_entrevista_events` (refactor)
- **Purpose**: síntese por bloco/pergunta emitindo **dicts**.
- **Location**: `services/entrevista.py`
- **Interface**: `def _sintetizar_entrevista_events(entrevista_id, user_id, *, provider) -> Iterator[dict]`
- **Reuses**: corpo atual de `sintetizar_entrevista_stream`. Wrapper string mantido.

#### `_llm_call_json` (novo helper)
- **Purpose**: chamada LLM com saída estruturada (JSON) + fallback de parse manual.
- **Location**: `services/entrevista.py`
- **Interface**: `def _llm_call_json(client, model, system, user, schema: type[BaseModel], max_tokens=1200) -> BaseModel`
- **Dependencies**: `provider.client`, Pydantic.
- **Reuses**: padrão de `_llm_call` + estratégia structured/fallback do script `metodologia_testes/generate_interview_responses_v2.py` (`_llm_call_structured`). Usa `response_format={"type":"json_object"}` quando suportado; senão, regex/`json.loads`. Compatível com reasoning models (sem `temperature`, `max_completion_tokens`).

#### `_gerar_sintese_geral` (novo)
- **Purpose**: produzir `sintese_geral` ancorada em `persona_id` reais.
- **Location**: `services/entrevista.py`
- **Interface**: `def _gerar_sintese_geral(entrevista_id, user_id, objetivo, *, provider) -> dict`
- **Dependencies**: `db.get_sinteses_entrevista`, `db.get_sinteses_perguntas`, `db.get_respostas_entrevista_por_persona` (p/ lista de personas id+nome+info), `_llm_call_json`, `db.salvar_sintese_geral`.
- **Reuses**: leituras já existentes; persiste via nova função DB.

#### `gerar_entrevista_stream` (novo orquestrador)
- **Purpose**: orquestra geração → síntese → síntese geral → resultado em um stream.
- **Location**: `services/entrevista.py`
- **Interface**: `def gerar_entrevista_stream(perguntas, nome, persona_ids, objetivo, user_id, tenant_id, *, provider, questionario_json) -> Iterator[dict]`
- **Comportamento**:
  1. `for ev in _iniciar_entrevista_v2_events(...)`: captura `entrevista_id` no `iniciada`; re-emite `iniciada` cru; converte `progress` → `progress` com `fase:"geracao"`; **descarta** `done` interno.
  2. `for ev in _sintetizar_entrevista_events(entrevista_id, ...)`: re-emite `progress` com `fase:"sintese"`; descarta `done` interno. Falha → `error{fase:"sintese"}` e segue (FR-08).
  3. `_gerar_sintese_geral(...)` com `progress{fase:"sintese_geral"}`. Falha → `error{fase:"sintese_geral"}` e segue (FR-08).
  4. `resultado = resultados_entrevista(entrevista_id, user_id)` (já com `sintese_geral`); emite `{type:"resultado", **resultado}`.
- **Reuses**: tudo acima. Não duplica geração/síntese/agregação.

#### Rota `POST /entrevistas/v2/gerar`
- **Location**: `routes/entrevistas.py`
- **Interface**: handler async espelhando `/v2/iniciar` + deps idênticas; body `GerarEntrevistaBody`.
- **Reuses**: `roteiro.perguntas_de_roteiro_estruturado`, headers SSE, `StreamingResponse(sse(d) for d in gerar_entrevista_stream(...))`.

#### Camada DB (novas funções)
- `salvar_sintese_geral(entrevista_id, payload_json)` — upsert (1 linha/entrevista). Local: `db.py` (padrão `get_session`).
- `get_sintese_geral(entrevista_id, user_id=None) -> dict | None` — leitura, retorna o JSON desserializado.

### Frontend

#### `gerarPesquisa` (novo service SSE)
- **Location**: `apps/web/src/features/research/services/entrevistas-gerar-sse.ts`
- **Interface**: async generator espelhando `entrevistas-v2-sse.ts`; consome eventos `iniciada | progress | resultado | error`.

#### `useIniciarPesquisa` (alteração)
- **Location**: `apps/web/src/features/forms/hooks/use-iniciar-pesquisa.ts`
- **Mudança**: trocar o encadeamento `iniciarEntrevistaV2 → sintetizarEntrevista` por **um** consumo de `gerarPesquisa`. `iniciada` → `setEntrevistaId`; `progress` → `updateProcessing` (usa `fase` p/ rótulo); `resultado` → guarda no estado (ver abaixo) antes de `navigate("/quali/research")`.

#### `ResearchView` / `use-entrevista-resultados` (alteração)
- **Mudança**: consumir o `resultado` recebido pelo stream (via `ReviewContext` — novo campo `entrevistaResultado` — ou cache do hook), evitando `GET /resultados` quando já presente; manter `GET /resultados` como fallback (refetch / acesso direto à rota).

#### Tipos (alteração)
- `ResultadosApi` em `services/entrevistas-api.ts`: adicionar `sintese_geral?` (shape §6 da spec).
- `mapResultados`: mapear `api.sintese_geral` (hoje fixo `undefined`) → `EntrevistaResultado.sintese_geral`.

---

## Data Models

### Nova tabela `SinteseGeralEntrevista`
```python
class SinteseGeralEntrevista(Base):
    __tablename__ = "sinteses_gerais_entrevista"
    __table_args__ = {"schema": "personas"}
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    entrevista_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True, index=True)
    payload: Mapped[Optional[str]] = mapped_column(MediumText, nullable=True)  # JSON do SinteseGeral
    criado_em: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
```
**Relação**: 1:1 lógico com `entrevistas` (1 linha por `entrevista_id`; upsert).
**Por que tabela e não coluna**: espelha o padrão `SinteseEntrevista`/`SintesePergunta`, mantém escrita **aditiva** e não altera a tabela `entrevistas` (hot path de criação/listagem).

### Schema Pydantic de saída (`_llm_call_json`)
```python
class SinteseGeralNumero(BaseModel):
    valor: str
    rotulo: str
    icone: Optional[Literal["clock","users","percent","currency","chart","check"]] = None

class SinteseGeralCitacao(BaseModel):
    texto: str
    persona_id: str            # DEVE ser um persona_id real da entrevista

class SinteseGeralHighlight(BaseModel):
    texto: str
    bloco_origem: Optional[str] = None

class SinteseGeralOut(BaseModel):
    resposta_objetivo: str
    highlights: List[SinteseGeralHighlight]
    divergencias: Optional[List[str]] = None
    citacao_destaque: Optional[SinteseGeralCitacao] = None
    numeros: Optional[List[SinteseGeralNumero]] = None
```
Pós-validação: descartar `citacao_destaque` se `persona_id` não existir na entrevista (evita avatar quebrado no frontend).

### Body Pydantic da rota
```python
class GerarEntrevistaBody(IniciarEntrevistaV2Body):
    objetivo: Optional[str] = None   # alimenta sintese_geral.resposta_objetivo
```
(herda `nome`, `questionario`, `persona_ids` de `IniciarEntrevistaV2Body`, `schemas.py:92`).

---

## Prompt da síntese geral (D3)

System: `"Você é um analista de pesquisa qualitativa. Produza uma síntese executiva fiel às evidências, sem inventar dados."`

User (montado com): `objetivo`, sínteses por bloco (`get_sinteses_entrevista`),
sínteses por pergunta (`get_sinteses_perguntas`), e a **lista de personas**
(`persona_id`, `nome`, `info`) para ancorar citações. Instruções-chave:
- `resposta_objetivo`: 1–2 frases respondendo ao objetivo (máx ~280 chars).
- `highlights`: 3–5 achados (60–90 chars), `bloco_origem` referenciando um título de bloco existente.
- `numeros`: dados quantitativos só se sustentados pelas respostas; senão omitir.
- `citacao_destaque.persona_id`: **obrigatoriamente** um id da lista fornecida.
- Proibido fabricar números ou citações não presentes.

> Nota de incerteza: o prompt acima é proposta inicial; a calibragem fina
> (tamanho, tom) deve ser validada em UAT. Não há prompt de "síntese geral"
> pré-existente no repo — confirmado no levantamento.

---

## Error Handling Strategy

| Cenário | Tratamento | Impacto no usuário |
|---|---|---|
| Body inválido (questionário vazio) | FastAPI 422 antes do stream (validação Pydantic) | Toast de erro; sem navegação |
| Falha na geração (LLM por persona) | já tolerada: status da persona = erro, stream segue; `progress.ok=false` | Progresso mostra parcial; resultado com as personas concluídas |
| Falha total da síntese | `error{fase:"sintese"}` + segue p/ resultado com `sintese={}` | Tela mostra "síntese ainda não gerada"; respostas visíveis |
| Falha da síntese geral | `error{fase:"sintese_geral"}` + resultado sem `sintese_geral` | `SinteseGeralCard` oculto; resto renderiza |
| Entrevista não encontrada (síntese) | `error{fase:..., detail}` e encerra | Toast |
| Cliente desconecta | generator deixa de ser consumido; **threads já submetidas concluem em background** (best-effort, igual hoje) | Sem efeito visível; ver Risco R1 |

---

## Tech Decisions

| Decisão | Escolha | Racional |
|---|---|---|
| Reuso sem duplicar | Refatorar generators p/ dicts + wrappers string | Zero regressão nos endpoints legados; orquestrador consome dicts |
| Persistência `sintese_geral` (D1) | Nova tabela `sinteses_gerais_entrevista` (JSON) | Espelha padrão atual; aditivo; não toca `entrevistas` |
| `objetivo` (D2) | Campo opcional no body; **não** persistido isolado (vai dentro do payload da síntese geral) | Backend hoje não guarda objetivo; menor superfície |
| Síntese geral structured (D3) | `_llm_call_json` + Pydantic + fallback parse | Garante shape; reusa estratégia do script `_v2.py` |
| Endpoint | Novo `POST /v2/gerar`, antigos mantidos | Decisão Q3; sem quebra de consumidores |
| `sintese_geral` em `GET /resultados` | `resultados_entrevista` passa a incluí-la | Cumpre AC-06 (não exclusiva do stream) |

---

## Risks / Open

- **R1 — Cancelamento real (FR-09/AC-04): RESOLVIDO = best-effort (opção a).**
  Ao desconectar, o servidor para de emitir/consumir; as threads de persona já
  submetidas concluem em background (sem cancelamento hard). Stop cooperativo
  (estilo `_STOP_REQUESTED` do script) fica como melhoria futura.
- **R2 — Migração da nova tabela:** os testes usam `Base.metadata.create_all`, mas
  produção precisa de migração real (schema `personas`). Verificar mecanismo de
  migração do app (Alembic? script?) na fase de Tasks. Memória do projeto alerta
  para migração só "create-only" não aplicada em runtime.
- **R3 — Custo/latência LLM:** +1 chamada LLM por entrevista (síntese geral).
  Aceitável (1 call vs. N personas). Sem novo limite hardcoded sem log (NFR-04).

---

## Testing Approach

- pytest + fixture `v2_env`/`isolated_db` (`tests/conftest.py`, `tests/test_entrevista_iniciar_v2.py`), LLM mockado, `_parse_sse_text`.
- Novos testes: ordem dos eventos do `/v2/gerar` (iniciada → progress(geracao) → progress(sintese) → progress(sintese_geral) → resultado); tolerância a falha de síntese/síntese geral (FR-08/AC-02); `resultado` == `GET /resultados` + `sintese_geral`; descarte de `citacao_destaque` com `persona_id` inexistente.
- Frontend: teste do hook (espelhar `use-iniciar-pesquisa.test.tsx`) — consumo de stream único e `resultado` populando o estado sem `GET /resultados`.
- Comando do app backend: `pytest` (runner do app; requer `DATABASE_URL` PostgreSQL real).
