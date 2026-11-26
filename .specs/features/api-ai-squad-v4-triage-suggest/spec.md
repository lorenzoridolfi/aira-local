# api-ai-squad-v4 — sugestão de times em `/squad/v1/session/suggestions`

Escopo: **Large** (rota com LLM + leitura do `ai_crew`). Continua `api-ai-squad-v4-triage-script`
(TRI-01, `GET /squad/v1/session/triage`).

## Contexto

Em `http://localhost:5173/canvas/triage`, o botão **Continuar** chama
`suggestSquads()` (`apps/web/src/features/aira-squad/lib/triage-suggest.ts`) →
`POST /squad/triage/suggest`, servido pelo legado `apps/api-ai-squad` (`src/routes/triage.py`):

1. lê os squads `live` do catálogo e descarta os sem `engineSlug`;
2. sem candidato → 502 **antes** de gastar LLM;
3. uma chamada de saída estruturada (`{choices: [{squad_id, rationale}]}`) com a lista
   `id | nome | missão | keywords`;
4. valida as escolhas contra o catálogo: id desconhecido é descartado, duplicado também, corta em
   `limit`; `name`/`engineSlug` vêm do banco, só `rationale` é texto do modelo;
5. nada válido → 502; falha do provider → 502 com mensagem fixa (o erro vai só para o log).

Contrato (front `SquadSuggestion`):

```json
// request
{"challenge": "…", "limit": 3}
// 200
{"suggestions": [{"squadId": "…", "engineSlug": "…", "name": "…", "rationale": "…"}]}
```

Nenhum campo de provider/modelo na resposta (regra "nunca expor a LLM ao cliente").

## Decisões

- **Módulo `orchestration`**, ao lado do `triage-script` (TRI-01): a triagem é a porta de entrada
  de uma execução. Usa o `LlmGateway`/`LlmRateLimiter` do próprio módulo, sem ponte no bootstrap.
- **Path `POST /squad/v1/session/suggestions`** (padrão dos compat do v4: `/squad/v1/*`, fora do
  OpenAPI). O v4 não serve `/squad/triage/suggest`.
- **Candidatos = squads que `start_run` consegue executar**: visíveis ao tenant efetivo (D-4), a linha
  do tenant vence a compartilhada pelo slug (`tenant_first`, como `resolve_squad`), e só entram as que
  têm versão publicada. Nome e missão vêm da **versão publicada**. No v4 `engineSlug` = `squadId` =
  slug (como o `SquadCard` da biblioteca); `keywords` não existe no `ai_crew` e sai do prompt.
- **Escopo `runs:write`**: a chamada gasta token e precede o início da execução.
- **Novo `LlmCallRole.TRIAGE`**: decide (não responde como agente do catálogo) → deployment e
  esforço de raciocínio do orquestrador, como `AUTHORING`. O fake determinístico escolhe os primeiros
  `limit` times da lista.
- Prompt, schema, leitura tolerante e validação ficam no **domínio** (`domain/triage_suggestion.py`),
  como o elenco do Studio (`admin/domain/cast.py`).

## Requisitos

| ID | Requisito |
|---|---|
| TSG-01 | `POST /squad/v1/session/suggestions` `{challenge, limit=3}` → 200 `{suggestions: [{squadId, engineSlug, name, rationale}]}`, na ordem do modelo (a ordem é o ranking) |
| TSG-02 | Sem token → 401; sem `runs:write` → 403 |
| TSG-03 | `challenge` vazio/só espaços ou `limit` fora de 1..5 → 422 |
| TSG-04 | ~~Candidatos = squads publicados visíveis ao tenant (precedência do tenant). Nenhum → 502 `catálogo sem time executável`, sem chamar a LLM~~ — **substituído por TST-01/02** (`api-ai-squad-v4-triage-suggest-tenant`, 14/10/2026): só squads do próprio tenant; nenhum → 200 `[]` |
| TSG-05 | Falha do provider → 502 `não foi possível sugerir times agora`; o erro só no log |
| TSG-06 | Escolhas validadas: id fora dos candidatos descartado, duplicado descartado, corte em `limit`; `name`/`engineSlug` do banco; nada válido → 502 `a triagem não indicou nenhum time válido do catálogo` |
| TSG-07 | Resposta sem provider/modelo; deployment, tokens, custo e latência só no log |
| TSG-08 | `POST /squad/triage/suggest` e `POST /squad/v1/session/triage/suggest` (caminho anterior, renomeado em 09/10/2026) não servidos (404); rota fora do OpenAPI |
| TSG-09 | Front: `suggestSquads` chama `/squad/v1/session/suggestions` |

## Implementação (padrão do v4)

| Camada | Arquivo |
|---|---|
| Domínio | `orchestration/domain/triage_suggestion.py` — `TriageCandidate`, `SquadSuggestion`, `SYSTEM_PROMPT`, `user_prompt`, `CHOICES_SCHEMA`, `parse_choices`, `validate_choices` |
| Porta LLM | `ports/outbound/llm.py` — `LlmCallRole.TRIAGE` |
| Porta outbound | `ports/outbound/triage.py` — `TriageCandidateReader.for_tenant` |
| Porta inbound | `ports/inbound/triage.py` — `SuggestSquads` |
| Caso de uso | `use_cases/triage.py` — `SuggestSquadsUseCase` (exige `RUNS_WRITE`) |
| Leitor SQL | `infrastructure/persistence/triage_candidates.py` — `SqlAlchemyTriageCandidateReader` |
| LLM | `azure_openai.py` (`_DECIDING_ROLES` + `TRIAGE`), `fake_gateway.py` (`_triage`) |
| Wiring | `bootstrap/container.py` + `OrchestrationApi` (`interfaces/http/dependencies.py`) |
| Router | `compat_triage_router.py` — `SUGGEST_PATH`, `TriageSuggestIn`, `TriageSuggestOut` |
| Testes | unit domínio + caso de uso + fake gateway, integração do leitor, e2e da rota |

## Rastreabilidade

| Requisito | Status |
|---|---|
| TSG-01..08 backend | ✅ unit (domínio, caso de uso, fake, Azure) + integração do leitor + e2e (17) |
| TSG-09 front | ✅ `triage-suggest.ts` (+ teste) na árvore, não commitado |
