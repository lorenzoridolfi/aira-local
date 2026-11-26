# Design — Times sugeridos pela LLM na triagem do aira-squad

## Estado atual (verificado no código)

| Ponto | Arquivo:linha | O que faz hoje |
| --- | --- | --- |
| "Sugestão" do time | `apps/web/src/features/aira-squad/lib/use-triage-agent.ts:108` | `selectSquad(state.prompt, squads)` — ranking por keywords no navegador |
| Default do ranking | `lib/select-squad.ts:11,46` | `DEFAULT_SQUAD_ID = "squad-innovation-v3"`; só perde para score estritamente maior |
| Avanço das fases | `lib/triage-agent.ts` + `use-triage-agent.ts:88` | `setTimeout(900ms)` por passo; `mockErrorRate()` injeta falha |
| Executar (triagem) | `TriageView.tsx:207` | `catalog.engineSlugOf(displaySquad.id) ?? DEFAULT_ENGINE_SQUAD` |
| Executar (canvas) | `CanvasView.tsx:437,607,696` | mesmo `?? DEFAULT_ENGINE_SQUAD`; parâmetro com valor default |
| Rodar de novo | `library/SquadSessionsActivity.tsx:350` | `createSquadSession(s.challenge, DEFAULT_ENGINE_SQUAD, …)` embora `s.squad` exista |
| Nome de sessão | `CanvasView.tsx:124,359` | `MOCK_SESSION_NAMES` por squadId |
| Backend | `apps/api-ai-squad/src/routes/` | `catalog.py`, `sessions.py`, `squads.py`, `health.py` — **nenhuma rota de sugestão** |

Fonte de dados já real e reaproveitável: `GET /squad/catalog/squads` devolve `keywords[]` e
`engineSlug` por time (`store_catalog._squad_dict:126-146`).

---

## Arquitetura da solução

```
TriageView ──confirmCheckpoint──▶ use-triage-agent ──▶ lib/triage-suggest.ts
                                                            │ apiFetch (Bearer)
                                                            ▼
                                      POST /squad/triage/suggest   (routes/triage.py)
                                                            │
                                            store_catalog.list_squads("live")
                                            filtra engineSlug != null
                                                            │
                                            get_llm_provider().structured(...)
                                                            │
                                            valida ids ∈ catálogo, dedup, corta em `limit`
                                                            ▼
                                      { suggestions: [{squadId, engineSlug, name, rationale}] }
                                                            │
TriageView ◀── ranking ── use-triage-agent ◀────────────────┘
     │
     └── Executar ──▶ createSquadSession(challenge, <engineSlug do selecionado>, {hitl}, token)
```

Sem novo serviço, sem nova env obrigatória, sem mudança no `CreateSession`.

---

## Backend — `apps/api-ai-squad`

### Novo módulo `src/routes/triage.py` (montado sob `/squad`, ver `main.py`)

```python
class SuggestRequest(BaseModel):
    challenge: str
    # Default DE CONTRATO (mesma natureza do `hitl` em CreateSession), não default de
    # comportamento de config: governa tamanho de lista, não qual time roda.
    limit: int = Field(default=3, ge=1, le=5)

class SquadSuggestion(BaseModel):
    squadId: str
    engineSlug: str
    name: str
    rationale: str

class SuggestResponse(BaseModel):
    suggestions: list[SquadSuggestion]
    model: str          # ex.: "azure:gpt-5.4" — rastreabilidade de quem decidiu
```

`POST /squad/triage/suggest`:

1. `challenge.strip()` vazio ⇒ **422** (validator do pydantic).
2. `limit` fora de 1..5 ⇒ **422** (pelo `Field`).
3. Candidatos = `await store_catalog.list_squads("live")` filtrado por `engineSlug` não nulo,
   embrulhado no `_guard` de `routes/catalog.py` (`OperationalError`/`InterfaceError` ⇒ **503**).
   → o `_guard` sai de `catalog.py` para um módulo compartilhado (`routes/_guard.py`) e os dois
   passam a importá-lo, para não duplicar a regra do 503.
4. Lista vazia ⇒ **502** (`catálogo sem time executável`) **antes** de chamar a LLM.
5. LLM: `get_llm_provider().structured(system, user, _LlmChoice)` — o provider de fases já
   configurado e validado no boot; **nenhuma env nova**.
6. Pós-processamento (a parte que impede alucinação de virar execução):
   - descarta `squadId` fora do índice de candidatos;
   - deduplica preservando a primeira posição;
   - corta em `limit`;
   - preenche `engineSlug` e `name` **do catálogo**, nunca do texto da LLM.
7. Nada válido sobrou ⇒ **502** com detalhe.

### Prompt (determinístico e auditável)

- **system**: papel de orquestrador de triagem; regra dura de escolher **apenas** entre os ids
  fornecidos; proibição de inventar id; justificativa em PT-BR, 1 frase, sem CAPSLOCK.
- **user**: o desafio + o catálogo serializado como linhas `id | nome | missão | keywords`.
  Só `id`, `name`, `mission`, `keywords` entram — membros e `knowledgeIds` são ruído de contexto.
- **schema de saída**: `{"choices": [{"squad_id": str, "rationale": str}]}` ordenado do mais para o
  menos aderente. `structured()` já cobre Azure/OpenAI strict, Ollama/Groq e o fallback JSON manual;
  `StubProvider` mantém o caminho de teste offline.

### Testes (`tests/test_routes_triage.py`)

| Caso | Espera |
| --- | --- |
| desafio válido + catálogo stub | 200, ids ⊂ catálogo, ordem preservada |
| LLM devolve id inexistente + um válido | 200, só o válido |
| LLM devolve só id inexistente | 502 |
| LLM devolve id repetido | 200, deduplicado |
| catálogo sem time com `engineSlug` | 502 sem chamar a LLM (provider espião não é tocado) |
| `store_catalog` levanta `OperationalError` | 503 |
| `challenge: "   "` | 422 |
| `limit: 0` e `limit: 9` | 422 |
| `limit: 2` com LLM devolvendo 4 | 200 com 2 |

---

## Front — `apps/web/src/features/aira-squad`

### Novo `lib/triage-suggest.ts`

```ts
export interface SquadSuggestion { squadId: string; engineSlug: string; name: string; rationale: string }
export function suggestSquads(challenge: string, token: string | null, limit = 3): Promise<SquadSuggestion[]>
```
`apiFetch("/squad/triage/suggest", { method: "POST", token, body })` — mesmo transporte de
`squad-catalog.ts`/`squad-engine.ts` (Bearer + retry no 401).

### `lib/triage-agent.ts` (reducer puro)

- `TriageState` ganha `suggestions: SquadSuggestion[]`, `selectedSquadId: string | null`,
  `errorMessage: string | null`; perde nada do que já existe além do papel do timer.
- Eventos novos: `MATCH_START`, `MATCH_OK { suggestions }`, `MATCH_FAIL { message }`,
  `SELECT_SUGGESTION { squadId }`, `FINALIZE_START`, `FINALIZE_FAIL { message }`.
- `CHECKPOINT_CONFIRM` deixa de carregar `squadId` (o front não escolhe mais): vira o gatilho de
  `MATCH_START`. Quando há escolha manual (`/`), o hook despacha `MATCH_OK` com a sugestão
  sintetizada a partir do catálogo, sem chamar o backend.
- `ADVANCE`/`FAIL`/`RETRY` deixam de ser dirigidos por timer: `RETRY` reexecuta a operação da fase
  que falhou (match ou finalize).

### `lib/use-triage-agent.ts`

- Remove `selectSquad`, `mockErrorRate`, `STEP_DURATION_MS` e o `useEffect` do timer.
- `confirmCheckpoint()` → `MATCH_START` + `suggestSquads(...)`; guarda de obsolescência por
  `requestIdRef` (novo desafio durante requisição em voo descarta a resposta antiga).
- `finalize(run)` → `FINALIZE_START` + executa a promise de criação de sessão; erro ⇒ `FINALIZE_FAIL`.
- `phase()` passa a derivar `activeIndex` do estado real: fase em voo mostra todos os passos com o
  último ativo; concluída, sem ativo.
- Expõe `suggestions`, `selectedSquad`, `selectSuggestion`, `errorMessage`.

### `TriageView.tsx`

- `displaySquad` = `catalog.squadById(state.selectedSquadId)` — some o `overrideSquadId` local.
- `handleSwitchSquad` (que pegava `alternatives[0]` do catálogo) é substituído pela lista
  **"Outros times sugeridos"**, renderizada só quando `suggestions.length > 1`; clicar seleciona.
  Cada item exibe nome, missão e o `rationale` da LLM.
- `startSquad()`:
  ```ts
  const slug = selectedSuggestion?.engineSlug ?? catalog.engineSlugOf(displaySquad.id);
  if (!slug) { setSlugError(...); return; }        // sem fallback
  await createSquadSession(state.prompt, slug, { hitl: !autoRun }, accessToken);
  ```
- Erro de sugestão: card com a mensagem + "Tentar novamente" (refaz a chamada). Sem card de time e
  **sem** botão Executar enquanto não houver sugestão.
- Copy em PT-BR sentence case (skill `aira-ux-writing`).

### `CanvasView.tsx`

- `startSquadSession(challenge, squadSlug: string, hitl: boolean)` — parâmetro obrigatório.
- `handleSend` em `idle`: com time do menu `/` → usa `catalog.engineSlugOf(selectedSquadId)`; sem
  slug ou sem time → `navigate("/canvas/triage", { state: { prompt } })`.
- Caminho `initialTriage`: `TriagePlan` ganha `engineSlug: string` (a triagem já resolveu o slug);
  ausente ⇒ toast de erro e permanece sem iniciar.
- `MOCK_SESSION_NAMES` e seu uso saem.

### `library/SquadSessionsActivity.tsx`

- `rerun` passa `s.squad` (slug persistido) em vez de `DEFAULT_ENGINE_SQUAD`; sem `s.squad`, toast
  de erro e nenhuma sessão criada. O comentário "sem o slug do time persistido" está factualmente
  errado hoje — `SquadSessionSummary.squad` existe (`squad-engine.ts:765`).

### Remoções

- `lib/select-squad.ts` + `lib/select-squad.test.ts` (arquivo inteiro).
- `DEFAULT_ENGINE_SQUAD` e `engineSquadFor` de `lib/engine-squads.ts` — `displaySquadName` e
  `SQUAD_DISPLAY_NAMES` **ficam** (normalização de exibição, sem relação com escolha de time).
- `MOCK_SESSION_NAMES` de `CanvasView.tsx`.

---

## Riscos e mitigações

| Risco | Mitigação |
| --- | --- |
| Latência: a triagem passa a esperar a LLM (antes eram 900 ms fake) | Fase em voo com spinner honesto; `limit` pequeno e prompt enxuto (só id/nome/missão/keywords) |
| LLM devolve id inventado | Validação contra o índice do catálogo no servidor (nunca confia no texto) |
| Times sem `engineSlug` no catálogo do RDS dev | Filtrados na origem; se sobrar zero, 502 explícito em vez de sugerir o que não roda |
| `/squad/*` está exposto sem auth pelo ALB (regra prio 10) | O endpoint novo herda o problema. **Não** é resolvido aqui, mas o gate de UAT testa as duas entradas e a pendência segue registrada em `project_squad_alb_bypassa_gateway_sem_auth` |
| Testes do front acoplados ao `selectSquad` | `TriageView.test.tsx` e `select-squad.test.ts` são reescritos/removidos na mesma task que remove a função |

## Alternativas descartadas

- **Sugerir no `api-app`**: o catálogo e o provider LLM vivem no `api-ai-squad`; atravessar serviço
  só para ranquear multiplicaria hop e auth sem ganho.
- **Reusar `/squad/catalog/triage-script` para carregar a sugestão**: é conteúdo de narração
  (templates), sem relação com decisão de time.
- **Fazer a sugestão dentro do `POST /squad/sessions`**: a tela precisa mostrar o ranking e receber
  a confirmação do usuário **antes** de gastar LLM de execução.
