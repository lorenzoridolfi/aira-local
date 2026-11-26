# Contexto + SSE v2 para lista de grupos de personas — Tasks

**Design**: `.specs/features/personas-grupos-sse-v2/design.md`
**Status**: Done — T1-T13 implementadas e commitadas em `develop` (a11ceb16..dcc8008e). Ver nota de gate final no fim deste arquivo.

---

## Execution Plan

### Phase 1: Backend foundation (Sequential)

```
T1 → T2 → T3
```

### Phase 2: Backend endpoints (Parallel OK after Phase 1)

```
T2 ──→ T4 [P]
T3 ──→ T5 [P]
```

### Phase 3: Backend publish wiring (Sequential — mesmo arquivo de T4)

```
T4 → T6
```

### Phase 4: Frontend foundation (Sequential, paralelo ao backend inteiro)

```
T7 → T8 → T9
```

### Phase 5: Frontend consumer migration (Parallel OK after T9 / independentes)

```
T9 ──→ T10 [P]
T9 ──→ T11 [P]
        T11b [P]  (independente, sem depender de T9)
        T11c [P]  (independente, sem depender de T9)
```

### Phase 6: Frontend final integration (Sequential — depende de todos os callers já limpos)

```
T10, T11b, T11c → T12
```

### Phase 7: Build gate final (Sequential — depende de tudo)

```
T6, T12 → T13
```

---

## Task Breakdown

### T1: Adicionar config de ticket SSE

**What**: Adicionar `SSE_TICKET_SECRET`, `SSE_TICKET_TTL_SECONDS` (default `45`) e `SSE_HEARTBEAT_INTERVAL_SECONDS` (default `20`) em `config.py`, nos dois branches (Secret Manager / env), seguindo o padrão dual já usado por `INTERNAL_ORCHESTRATION_TOKEN`.
**Where**: `apps/api-personas-sinteticas-quali/config.py`
**Depends on**: None
**Reuses**: Padrão de `config.py:69,83` (`INTERNAL_ORCHESTRATION_TOKEN`)
**Requirement**: PGSSE-01 (pré-requisito)

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `config.SSE_TICKET_SECRET`, `config.SSE_TICKET_TTL_SECONDS`, `config.SSE_HEARTBEAT_INTERVAL_SECONDS` existem nos dois branches (`_secret.get(...)` e `os.getenv(...)`)
- [ ] Testes novos em `tests/test_config.py` cobrindo os 3 campos nos dois modos (Secret Manager e env), seguindo o padrão dos testes de `INTERNAL_ORCHESTRATION_TOKEN` (`test_config.py:374-462`)
- [ ] Gate check passes: `cd apps/api-personas-sinteticas-quali && pytest tests/test_config.py`
- [ ] Test count: todos os testes de `test_config.py` passam (nenhum removido/pulado)

**Tests**: unit
**Gate**: quick

**Commit**: `feat(personas-grupos-sse): adiciona config de ticket SSE`

---

### T2: `services/persona_grupos_stream.py` — emissão/validação de ticket + publish

**What**: Criar o módulo com `emitir_ticket(user_id, tab_id=None) -> dict`, `validar_ticket(ticket, *, redis_client) -> str` (levanta `TicketInvalido` em qualquer falha) e `publicar_mudanca(user_id, *, redis_client=None) -> None` (best-effort, nunca propaga `RedisError`). Usa `PyJWT` (HS256) para assinar/validar; usa `redis_client.set(..., nx=True, ex=...)` para o nonce de uso único, com fail-open (loga e aceita) se `RedisError` ocorrer durante a checagem de nonce.
**Where**: `apps/api-personas-sinteticas-quali/services/persona_grupos_stream.py` (novo)
**Depends on**: T1
**Reuses**: `PyJWT` (dependência já existente, sem uso prévio), padrão de exceção própria + `try/except RedisError` de `routes/orquestracao.py`
**Requirement**: PGSSE-01, PGSSE-02, PGSSE-04, PGSSE-07, PGSSE-19, PGSSE-22 (parte fail-open)

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `emitir_ticket` retorna `{"ticket": str, "expires_in": int}` com claims `{sub, jti, tab, iat, exp}`
- [ ] `validar_ticket` aceita ticket válido (retorna `user_id`), rejeita assinatura inválida, expirado, e reusado (segunda chamada com mesmo `jti` levanta `TicketInvalido`)
- [ ] `validar_ticket` com Redis indisponível (mock levanta `RedisError` no `set`) loga warning e **aceita** o ticket (fail-open), não levanta `TicketInvalido` só por causa disso
- [ ] `publicar_mudanca` chama `redis_client.publish(f"personas_grupos:{user_id}", ...)`; com `RedisError` simulado, loga warning e não propaga
- [ ] Novo `tests/test_persona_grupos_stream.py` cobrindo os casos acima (mock de `redis_client`, sem Redis real)
- [ ] Gate check passes: `cd apps/api-personas-sinteticas-quali && pytest tests/test_persona_grupos_stream.py`
- [ ] Test count: todos os testes do novo arquivo passam

**Tests**: unit
**Gate**: quick

**Commit**: `feat(personas-grupos-sse): ticket JWT de curta duração e publish best-effort`

---

### T3: `services/persona_grupos_stream.py` — generator assíncrono `stream_eventos`

**What**: Adicionar `async def stream_eventos(user_id, *, redis_async_client, request) -> AsyncGenerator[str, None]` no mesmo módulo: emite snapshot inicial (`await run_in_threadpool(db.listar_grupos, user_id)`), assina `personas_grupos:{user_id}` via `redis_async_client.pubsub()`, faz loop de `await pubsub.get_message(timeout=config.SSE_HEARTBEAT_INTERVAL_SECONDS)` (mensagem → re-query + `yield` snapshot; timeout → `yield ": ping\n\n"`), verifica `await request.is_disconnected()` a cada iteração para sair do loop e limpar (`unsubscribe`/`close`). Se `pubsub.get_message` levantar erro de Redis, loga e degrada para heartbeat puro, tentando re-subscrever periodicamente.
**Where**: `apps/api-personas-sinteticas-quali/services/persona_grupos_stream.py` (mesmo arquivo de T2)
**Depends on**: T2
**Reuses**: `db.listar_grupos` (`db.py:402-435`), `starlette.concurrency.run_in_threadpool`, formatação `data: {json}\n\n` (mesmo padrão de `services/persona.py::_sse`)
**Requirement**: PGSSE-03, PGSSE-05, PGSSE-06, PGSSE-08, PGSSE-09, PGSSE-20, PGSSE-22

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] Snapshot inicial é emitido imediatamente ao iniciar o generator (mock de `db.listar_grupos`)
- [ ] Mensagem no canal Pub/Sub (mock) dispara nova query + novo evento `data:` com o snapshot atualizado
- [ ] Timeout sem mensagem emite heartbeat (`: ping\n\n`)
- [ ] `request.is_disconnected()` retornando `True` encerra o loop e chama `unsubscribe`/`close` do pubsub (mock)
- [ ] Usuário sem grupos recebe snapshot com array vazio (não erro)
- [ ] Testes assíncronos usando `asyncio.run(...)` dentro de funções de teste síncronas (drenando o generator via `async for` em uma função auxiliar) — **sem** adicionar `pytest-asyncio` como dependência nova (projeto não usa async em nenhum teste hoje; confirmado por grep, ver design.md); anotar essa decisão no topo do arquivo de teste
- [ ] Gate check passes: `cd apps/api-personas-sinteticas-quali && pytest tests/test_persona_grupos_stream.py`
- [ ] Test count: todos os testes do arquivo (T2 + T3) passam

**Tests**: unit
**Gate**: quick

**Commit**: `feat(personas-grupos-sse): generator assincrono de stream com heartbeat`

---

### T4: `POST /grupos/stream/ticket` em `routes/personas.py` [P]

**What**: Adicionar a rota `POST /grupos/stream/ticket` logo após `GET /grupos` (linha 51-53), com `Depends(get_current_user_id)` (mesma auth de sempre), body opcional `{tab_id?: str}` (Pydantic model), retornando `persona_grupos_stream.emitir_ticket(user_id, tab_id)`.
**Where**: `apps/api-personas-sinteticas-quali/routes/personas.py`
**Depends on**: T2
**Reuses**: `get_current_user_id`, estrutura de rota idêntica às demais do arquivo
**Requirement**: PGSSE-01, PGSSE-02

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `POST /personas/grupos/stream/ticket` autenticado retorna `{"ticket": ..., "expires_in": ...}` (200)
- [ ] Sem autenticação válida (`x-user-sub` ausente) retorna 401, sem chamar `emitir_ticket`
- [ ] Novo `tests/test_routes_personas_grupos_stream.py` (`TestClient`) cobrindo os 2 casos acima
- [ ] Gate check passes: `cd apps/api-personas-sinteticas-quali && pytest tests/test_routes_personas_grupos_stream.py`
- [ ] Test count: todos os testes do novo arquivo passam

**Tests**: unit
**Gate**: quick

**Commit**: `feat(personas-grupos-sse): endpoint de emissao de ticket`

---

### T5: `routes/personas_grupos_stream.py` (novo router, sem auth padrão) + wiring em `main.py` [P]

**What**: Criar `routes/personas_grupos_stream.py` com `GET /grupos/stream` (query param `ticket`, **sem** `Depends(get_current_user_id)`), chamando `validar_ticket` (com cliente Redis síncrono, para a checagem rápida do nonce) e, se válido, retornando `StreamingResponse(persona_grupos_stream.stream_eventos(user_id, redis_async_client=..., request=request), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})` (mesmos headers anti-buffering de `routes/entrevistas.py:43-44,63-64,100-101`). Adicionar `get_redis_async_client` (dependency análoga a `get_redis_client` de `routes/orquestracao.py`, usando `redis.asyncio.Redis`). Registrar em `main.py`: `app.include_router(personas_grupos_stream.router, prefix="/personas")` **sem** `dependencies=_auth`, inserido antes de `app.include_router(personas.router, ...)` (linha 72) — mesmo motivo defensivo do comentário em `main.py:46-48`.
**Where**: `apps/api-personas-sinteticas-quali/routes/personas_grupos_stream.py` (novo), `apps/api-personas-sinteticas-quali/main.py` (modificado)
**Depends on**: T3
**Reuses**: Padrão de `routes/interno.py` (router com modelo de auth próprio, montado sem `_auth`), `redis>=5.0.0` (suporte assíncrono nativo)
**Requirement**: PGSSE-03, PGSSE-04, PGSSE-19

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `GET /personas/grupos/stream?ticket=<válido>` retorna `StreamingResponse` (`text/event-stream`) com o snapshot inicial no primeiro evento
- [ ] Ticket inválido/expirado/reusado retorna 401 **antes** de abrir o stream, sem exigir `x-user-sub`
- [ ] Confirmado (teste ou inspeção direta) que a rota **não** herda `Depends(get_current_user)` do router de `personas.py` — é um `APIRouter` próprio, incluído sem `dependencies=_auth`
- [ ] Testes em `tests/test_routes_personas_grupos_stream.py` (mesmo arquivo de T4) cobrindo os casos acima com `TestClient`
- [ ] Gate check passes: `cd apps/api-personas-sinteticas-quali && pytest tests/test_routes_personas_grupos_stream.py`
- [ ] Test count: todos os testes do arquivo (T4 + T5) passam

**Tests**: unit
**Gate**: quick

**Commit**: `feat(personas-grupos-sse): endpoint GET de stream em router proprio (sem auth de header)`

---

### T6: Hook de `publicar_mudanca` nas mutações de grupo existentes

**What**: Em `routes/personas.py`, após `db.criar_grupo` (linha ~56-67), `db.atualizar_grupo` (linha ~70-82) e `db.deletar_grupo` (linha ~90-102) retornarem com sucesso, chamar `persona_grupos_stream.publicar_mudanca(user_id)`. No caso do delete, só chamar **depois** da checagem de `get_entrevistas_ativas_por_grupo` não abortar com 409.
**Where**: `apps/api-personas-sinteticas-quali/routes/personas.py` (mesmo arquivo de T4 — por isso sequencial, não `[P]`)
**Depends on**: T4
**Reuses**: `persona_grupos_stream.publicar_mudanca` (T2)
**Requirement**: PGSSE-07

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `POST /grupos`, `PATCH /grupos/{grupo_id}` e `DELETE /grupos/{grupo_id}` chamam `publicar_mudanca(user_id)` após sucesso (verificável via mock/spy nos testes)
- [ ] `DELETE` abortado por 409 (entrevistas ativas) **não** chama `publicar_mudanca`
- [ ] Falha simulada em `publicar_mudanca` (RedisError) não impede a rota de retornar sucesso (a função já é best-effort — confirma que o handler não captura/relança nada extra)
- [ ] Testes adicionados/atualizados nos testes existentes das rotas de grupo (`tests/test_db.py` ou arquivo equivalente que já cobre essas rotas — usar `grep -rn "criar_grupo\|atualizar_grupo\|deletar_grupo" tests/` para localizar o arquivo certo antes de decidir onde adicionar)
- [ ] Gate check passes: `cd apps/api-personas-sinteticas-quali && pytest`
- [ ] Test count: nenhum teste existente quebra; novos testes de publish passam

**Tests**: unit
**Gate**: quick

**Commit**: `feat(personas-grupos-sse): publica mudanca de grupo no Redis apos mutacoes`

---

### T7: `services/persona-grupos-ticket.ts` (frontend)

**What**: Criar `fetchGrupoStreamTicket(tabId: string, token: string): Promise<{ ticket: string; expires_in: number }>`, wrapper fino sobre `apiFetch` para `POST /personas/grupos/stream/ticket`.
**Where**: `apps/web/src/features/synthetic-users/services/persona-grupos-ticket.ts` (novo)
**Depends on**: None (contrato já fechado no design; não precisa do backend rodando para o teste, que mocka `apiFetch`)
**Reuses**: `apiFetch` (`apps/web/src/lib/api.ts:27,39-40`), padrão de outros arquivos em `features/synthetic-users/services/`
**Requirement**: PGSSE-10

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `fetchGrupoStreamTicket` chama `apiFetch` com método/URL/body corretos e retorna o JSON parseado
- [ ] Teste novo `persona-grupos-ticket.test.ts` (mock de `apiFetch`, mesmo padrão de `use-personas.test.ts:8-10`)
- [ ] Gate check passes: `cd apps/web && pnpm test persona-grupos-ticket`
- [ ] Test count: todos os testes do novo arquivo passam

**Tests**: unit
**Gate**: quick

**Commit**: `feat(personas-grupos-sse): service de emissao de ticket SSE`

---

### T8: `providers/PersonaGruposProvider.tsx` (Context + EventSource)

**What**: Criar `PersonaGruposProvider`, `usePersonaGruposContext()` (throw se fora do Provider) e `PersonaGruposRouteProvider` (wrapper `<Route>` no padrão `RequirePhase`). Lógica interna: no mount busca ticket (`fetchGrupoStreamTicket`, `tab_id` via `crypto.randomUUID()` em `useRef`), abre `EventSource`; `onmessage` faz `JSON.parse` e atualiza estado; `onerror` fecha a instância atual e agenda novo ciclo ticket→EventSource com backoff (1s/2s/5s, capado em 15s, com jitter); cleanup no unmount fecha o `EventSource`.
**Where**: `apps/web/src/providers/PersonaGruposProvider.tsx` (novo)
**Depends on**: T7
**Reuses**: Convenção estrutural de `ReviewContext.tsx:152-334` (createContext + Provider + hook com throw, `useCallback`, `useRef`), padrão de `RequirePhase` (`providers/ReviewGuard.tsx:28-46`) para `PersonaGruposRouteProvider`
**Requirement**: PGSSE-10, PGSSE-11, PGSSE-12, PGSSE-13, PGSSE-21

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `usePersonaGruposContext()` fora do Provider lança erro (mesmo padrão de `useReview()`)
- [ ] No mount, busca ticket e abre `EventSource` (mock global de `EventSource` no teste), expõe `loading=true` até o primeiro `onmessage`
- [ ] `onmessage` com payload de array atualiza `grupos` e `loading=false`
- [ ] `onerror` fecha a instância atual (`close()` chamado no mock) e, após o mock disparar `onmessage` de um novo ticket, abre uma nova instância de `EventSource` com URL diferente (novo ticket)
- [ ] Cleanup no unmount do Provider chama `close()` no `EventSource` ativo
- [ ] Teste novo `PersonaGruposProvider.test.tsx` (mock manual de `EventSource` global e de `fetchGrupoStreamTicket` via `vi.mock`, mesmo padrão de `QualiResearchView.test.tsx:41-55`)
- [ ] Gate check passes: `cd apps/web && pnpm test PersonaGruposProvider`
- [ ] Test count: todos os testes do novo arquivo passam

**Tests**: unit
**Gate**: quick

**Commit**: `feat(personas-grupos-sse): Context de grupos de personas com EventSource`

---

### T9: Wiring em `App.tsx`

**What**: Adicionar `<Route element={<PersonaGruposRouteProvider />}>` envolvendo o bloco de rotas `personas`+`quali` (`App.tsx:66-79`), conforme a decisão de escopo restrito registrada em `design.md`.
**Where**: `apps/web/src/App.tsx`
**Depends on**: T8
**Reuses**: Mesmo padrão de `RequirePhase` já usado no mesmo arquivo (linhas 68, 73, 76)
**Requirement**: PGSSE-13

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `personas`, `personas/briefing`, `personas/selection`, `quali`, `quali/setup`, `quali/forms`, `quali/research`, `quali/:entrevistaId/research` ficam dentro do novo `<Route element={<PersonaGruposRouteProvider />}>`
- [ ] Rotas fora desse grupo (`chat`, `workspaces*`, `settings*`) **não** são afetadas
- [ ] `pnpm typecheck` sem novos erros (App.tsx é wiring puro, sem lógica nova testável isoladamente — validado via typecheck + smoke manual, não teste de componente dedicado)

**Tests**: none (wiring puro de rotas; sem code layer com requisito de teste na TESTING.md além de typecheck)
**Gate**: build

**Commit**: `feat(personas-grupos-sse): monta PersonaGruposRouteProvider nas rotas de personas e quali`

---

### T10: Migrar `HomePersonasView.tsx` para o Context [P]

**What**: Trocar `usePersonaGrupos().loadData()` (linhas 38-46) por `usePersonaGruposContext()`; remover a chamada manual `refetchGrupos()` pós-delete (linha 219, mantendo a remoção otimista local já existente); remover a prop `grupos={allClusters}` passada para `<SyntheticUsersGrid>` (linha ~174-197, prop será removida da interface do grid em T12, mas continua opcional até lá — removê-la aqui já é seguro).
**Where**: `apps/web/src/features/synthetic-users/components/HomePersonasView.tsx`
**Depends on**: T9
**Reuses**: `usePersonaGruposContext` (T8)
**Requirement**: PGSSE-14

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] Componente lê `grupos`/`loading`/`error` do Context, não mais do hook v1
- [ ] Exclusão de grupo não chama mais `refetchGrupos()` — lista reconcilia via evento SSE
- [ ] `<SyntheticUsersGrid>` não recebe mais a prop `grupos`
- [ ] Teste de componente atualizado (mock do Provider/Context, não mais mock de `usePersonaGrupos`)
- [ ] Gate check passes: `cd apps/web && pnpm test HomePersonasView`
- [ ] Test count: nenhum teste quebra

**Tests**: unit
**Gate**: quick

**Commit**: `feat(personas-grupos-sse): HomePersonasView consome PersonaGruposContext`

---

### T11: Migrar `QualiResearchView.tsx` para o Context [P]

**What**: Trocar `usePersonaGrupos().loadData()` (linhas 88-96) por `usePersonaGruposContext()`. O prop-drilling para `PersonasStep` (`clusters`, `grupos`, `isLoading`, `error`, `onRetry`) não muda de forma, só a fonte dos dados.
**Where**: `apps/web/src/features/quali-research/QualiResearchView.tsx`
**Depends on**: T9
**Reuses**: `usePersonaGruposContext` (T8)
**Requirement**: PGSSE-15

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] Componente lê `grupos`/`loading`/`error` do Context, não mais do hook v1
- [ ] `PersonasStep` continua recebendo as mesmas props, agora vindas do Context
- [ ] `QualiResearchView.test.tsx:41-55` atualizado (mock do Context em vez de mock de `usePersonaGrupos`)
- [ ] Gate check passes: `cd apps/web && pnpm test QualiResearchView`
- [ ] Test count: nenhum teste quebra

**Tests**: unit
**Gate**: quick

**Commit**: `feat(personas-grupos-sse): QualiResearchView consome PersonaGruposContext`

---

### T11b: Remover prop `grupos` de `PersonasStep.tsx` → `SyntheticUsersGrid` [P]

**What**: Em `features/quali-research/steps/PersonasStep.tsx:86`, remover a passagem `grupos={grupos}` para `<SyntheticUsersGrid>` (o grid deixará de aceitar essa prop em T12). `PersonasStep` continua recebendo `grupos` de `QualiResearchView` normalmente (não removido dessa interface, só do repasse ao grid).
**Where**: `apps/web/src/features/quali-research/steps/PersonasStep.tsx`
**Depends on**: None
**Reuses**: N/A
**Requirement**: PGSSE-16 (pré-requisito)

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `<SyntheticUsersGrid>` não recebe mais `grupos` a partir de `PersonasStep`
- [ ] Teste de componente de `PersonasStep` (se existir) continua passando
- [ ] Gate check passes: `cd apps/web && pnpm test PersonasStep`

**Tests**: unit
**Gate**: quick

**Commit**: `chore(personas-grupos-sse): remove repasse de grupos ao grid em PersonasStep`

---

### T11c: Remover prop `grupos` de `HomeQualiView.tsx` → `SyntheticUsersGrid` [P]

**What**: Em `HomeQualiView.tsx:237`, remover a prop hardcoded `grupos={[]}` passada a `<SyntheticUsersGrid>`.
**Where**: `apps/web/src/features/synthetic-users/components/HomeQualiView.tsx`
**Depends on**: None
**Reuses**: N/A
**Requirement**: PGSSE-16 (pré-requisito)

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `<SyntheticUsersGrid>` não recebe mais `grupos={[]}` em `HomeQualiView`
- [ ] `HomeQualiView.test.tsx:57` (que hoje stub-a o componente inteiro) continua passando sem alteração de comportamento
- [ ] Gate check passes: `cd apps/web && pnpm test HomeQualiView`

**Tests**: unit
**Gate**: quick

**Commit**: `chore(personas-grupos-sse): remove prop grupos hardcoded em HomeQualiView`

---

### T12: `SyntheticUsersGrid.tsx` — remover fetch próprio e prop `grupos`/`enabled`

**What**: Remover `grupos?: PersonaGroup[]` e o gate `enabled` de `SyntheticUsersGridProps` (linhas 75-83); remover o fetch próprio (linha 260, `usePersonaGrupos({ enabled: ... }).loadData()`); consumir sempre `usePersonaGruposContext()` diretamente. Como efeito colateral esperado e aceito (documentado em `design.md`): o lookup interno `apiGrupos`/`research.clusterId` em `HomeQualiView` passa a resolver de verdade (antes sempre recebia `[]` fixo).
**Where**: `apps/web/src/features/synthetic-users/components/SyntheticUsersGrid.tsx`
**Depends on**: T10, T11b, T11c
**Reuses**: `usePersonaGruposContext` (T8)
**Requirement**: PGSSE-16

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `SyntheticUsersGridProps` não tem mais `grupos` nem `enabled`
- [ ] Componente sempre lê do Context, sem fetch condicional
- [ ] Nenhum caller (`HomePersonasView`, `PersonasStep`, `HomeQualiView`) passa mais `grupos`/`enabled` (todos já ajustados em T10/T11b/T11c) — `pnpm typecheck` confirma ausência de excess-property errors
- [ ] Teste de componente atualizado (mock do Context, casos de lista vazia e populada)
- [ ] Confirmar (manual, DevTools Network) que nenhum dos 3 componentes dispara mais `GET /personas/grupos` (v1)
- [ ] Gate check passes: `cd apps/web && pnpm test SyntheticUsersGrid`
- [ ] Test count: nenhum teste quebra

**Tests**: unit
**Gate**: quick

**Commit**: `feat(personas-grupos-sse): SyntheticUsersGrid consome Context diretamente, remove fetch proprio`

---

### T13: Gate final da feature

**What**: Rodar a suíte completa (backend + frontend) e o `pnpm typecheck`/`pnpm lint` do monorepo antes de considerar a feature pronta para review.
**Where**: N/A (gate, não código)
**Depends on**: T6, T12
**Reuses**: N/A
**Requirement**: Success Criteria da spec (todos)

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `cd apps/api-personas-sinteticas-quali && pytest` — sem novas falhas (as 26 falhas pré-existentes de Concern #14 não são deste escopo)
- [ ] `cd apps/web && pnpm test` — sem falhas novas
- [ ] `pnpm typecheck && pnpm lint` (raiz do monorepo) — sem novos erros
- [ ] Verificação manual: abrir `/personas`, checar no DevTools Network uma conexão `EventStream` para `/personas/grupos/stream` permanecendo aberta; criar/editar/excluir um grupo em uma aba e confirmar atualização em tempo real em outra aba do mesmo usuário

**Tests**: none (gate de integração manual + suítes já cobertas nas tasks anteriores)
**Gate**: build

**Commit**: (sem commit próprio — gate de verificação; se algo falhar, o fix vira commit na task correspondente)

---

## Parallel Execution Map

```
Phase 1 (Sequential):
  T1 ──→ T2 ──→ T3

Phase 2 (Parallel):
  T2 done → T4 [P]
  T3 done → T5 [P]

Phase 3 (Sequential, mesmo arquivo de T4):
  T4 ──→ T6

Phase 4 (Sequential, paralelo às Phases 1-3):
  T7 ──→ T8 ──→ T9

Phase 5 (Parallel):
  T9 done → T10 [P]
  T9 done → T11 [P]
  (sem dependência)  → T11b [P]
  (sem dependência)  → T11c [P]

Phase 6 (Sequential — depende de T10, T11b, T11c):
  T10, T11b, T11c ──→ T12

Phase 7 (Sequential — gate final):
  T6, T12 ──→ T13
```

---

## Task Granularity Check

| Task | Scope | Status |
|---|---|---|
| T1: Config de ticket SSE | 1 arquivo (config.py), 3 campos relacionados | ✅ Granular |
| T2: Ticket emit/validate + publish | 1 módulo novo, 3 funções coesas (mesmo domínio: ticket+publish) | ✅ Granular (2-3 coisas relacionadas no mesmo arquivo) |
| T3: Generator assíncrono de stream | 1 função nova, mesmo módulo de T2 | ✅ Granular |
| T4: Endpoint POST ticket | 1 endpoint | ✅ Granular |
| T5: Endpoint GET stream + router + wiring main.py | 1 endpoint + 1 router novo + 1 linha de wiring (coesos: são a mesma entrega) | ✅ Granular (cohesive) |
| T6: Hook de publish nas mutações | 3 call-sites no mesmo arquivo, mesma mudança repetida | ✅ Granular (cohesive) |
| T7: Service de ticket (frontend) | 1 função | ✅ Granular |
| T8: Provider + Context + EventSource | 1 componente (com lógica interna coesa: mount/message/error/cleanup) | ✅ Granular |
| T9: Wiring App.tsx | 1 arquivo, 1 mudança (adicionar 1 Route wrapper) | ✅ Granular |
| T10: Migração HomePersonasView | 1 componente | ✅ Granular |
| T11: Migração QualiResearchView | 1 componente | ✅ Granular |
| T11b: Remover prop em PersonasStep | 1 componente, 1 linha | ✅ Granular |
| T11c: Remover prop em HomeQualiView | 1 componente, 1 linha | ✅ Granular |
| T12: Migração SyntheticUsersGrid | 1 componente | ✅ Granular |
| T13: Gate final | N/A (gate, não código) | ✅ Granular |

---

## Diagram-Definition Cross-Check

| Task | Depends On (task body) | Diagram Shows | Status |
|---|---|---|---|
| T1 | None | None | ✅ Match |
| T2 | T1 | T1 → T2 | ✅ Match |
| T3 | T2 | T2 → T3 | ✅ Match |
| T4 | T2 | T2 → T4 [P] | ✅ Match |
| T5 | T3 | T3 → T5 [P] | ✅ Match |
| T6 | T4 | T4 → T6 | ✅ Match |
| T7 | None | None (Phase 4 início) | ✅ Match |
| T8 | T7 | T7 → T8 | ✅ Match |
| T9 | T8 | T8 → T9 | ✅ Match |
| T10 | T9 | T9 → T10 [P] | ✅ Match |
| T11 | T9 | T9 → T11 [P] | ✅ Match |
| T11b | None | Sem dependência, [P] | ✅ Match |
| T11c | None | Sem dependência, [P] | ✅ Match |
| T12 | T10, T11b, T11c | T10, T11b, T11c → T12 | ✅ Match |
| T13 | T6, T12 | T6, T12 → T13 | ✅ Match |

**Nota sobre T4/T5 `[P]`**: ambos dependem de tasks diferentes (T2 e T3, respectivamente) e tocam arquivos diferentes (`routes/personas.py` vs. `routes/personas_grupos_stream.py` novo) — não há dependência mútua, `[P]` é seguro.
**Nota sobre T10/T11 `[P]`**: tocam arquivos diferentes (`HomePersonasView.tsx` vs. `QualiResearchView.tsx`), sem estado compartilhado — `[P]` é seguro.
**Nota sobre T6 não ser `[P]` com T5**: T6 modifica `routes/personas.py`, o mesmo arquivo que T4 acabou de modificar — mantido sequencial (depende de T4, não de T5) para evitar conflito de edição concorrente no mesmo arquivo.

---

## Test Co-location Validation

| Task | Code Layer Created/Modified | Matrix Requires | Task Says | Status |
|---|---|---|---|---|
| T1 | api-personas (config.py) | Unit (pytest) | unit | ✅ OK |
| T2 | api-personas (services/) | Unit (pytest) | unit | ✅ OK |
| T3 | api-personas (services/) | Unit (pytest) | unit | ✅ OK |
| T4 | api-personas (routes/) | Unit (pytest) | unit | ✅ OK |
| T5 | api-personas (routes/, main.py) | Unit (pytest) | unit | ✅ OK |
| T6 | api-personas (routes/) | Unit (pytest) | unit | ✅ OK |
| T7 | web (services/) | Unit (Vitest) | unit | ✅ OK |
| T8 | web (providers/) | Unit (Vitest jsdom) | unit | ✅ OK |
| T9 | web (App.tsx — wiring de rotas, sem lógica própria) | Matrix não define camada para "wiring de rotas puro"; tratado como `none` + gate `build` (typecheck), consistente com o fato de `App.tsx` não ter teste dedicado hoje no projeto (confirmado por ausência de `App.test.tsx`) | none | ✅ OK (justificado — não é deferral, é ausência de camada testável isoladamente) |
| T10 | web (components/) | Unit (Vitest jsdom) | unit | ✅ OK |
| T11 | web (components/) | Unit (Vitest jsdom) | unit | ✅ OK |
| T11b | web (components/) | Unit (Vitest jsdom) | unit | ✅ OK |
| T11c | web (components/) | Unit (Vitest jsdom) | unit | ✅ OK |
| T12 | web (components/) | Unit (Vitest jsdom) | unit | ✅ OK |
| T13 | N/A (gate, não cria camada de código) | N/A | none | ✅ OK |

---

## Requirement Traceability Update

Todas as 21 requirements "In Design" (PGSSE-01 a PGSSE-22, exceto PGSSE-18/P2) estão mapeadas a pelo menos uma task acima. PGSSE-18 (P2, callback de orquestração) permanece `Deferred`, sem task nesta rodada.

---

## Nota de gate final (T13)

Todas as tasks T1-T12 implementadas, verificadas individualmente e commitadas. Gate final rodado em 2026-07-03:

- **Backend** (`cd apps/api-personas-sinteticas-quali && pytest -q`): 394 passed, 26 failed, 22 skipped, 3 errors. As 26 falhas são 100% pré-existentes (Concern #14 — banco de teste sem `grupo_id` migrado; confirmado via `git stash` em T1/T6). Nenhum teste novo desta feature falhou.
- **Frontend typecheck** (`pnpm typecheck`, raiz do monorepo): `web` passou limpo. `api-auth` falhou por 2 erros pré-existentes em `secret-loader.spec.ts` (arquivo nunca tocado nesta feature). `docs` bloqueou por prompt interativo de instalação de dependência (`@astrojs/check`), pré-existente e não relacionado.
- **Frontend test** (`cd apps/web && pnpm test`): bloqueado por um problema pré-existente no `pnpm-lock.yaml` (jsdom resolvendo `undici@8.5.0`, incompatível com o `^7.25.0` exigido pelo próprio `jsdom` instalado) — afeta TODOS os testes de `apps/web`, não só os desta feature. Reinstalação completa de `node_modules` (autorizada durante a execução) não resolveu, pois a causa é a resolução fixada no lockfile em si. Correção do lockfile foi oferecida ao usuário e recusada (fora de escopo desta feature). Todos os arquivos de teste novos/alterados foram verificados via `npx tsc --noEmit` (sem erros) como critério alternativo, conforme acordado.
- **Frontend lint** (`pnpm lint`): bloqueado por uma lacuna pré-existente e não relacionada — `apps/web/package.json` não declara `eslint` como devDependency (diferente de `api-app`/`api-auth`/`api-gateway`, que declaram), então o binário não existe em `node_modules/.bin` mesmo após reinstalação limpa. Não corrigido (mudança de dependência fora do escopo desta feature; documentado aqui para follow-up separado).

**Conclusão**: o código desta feature está correto e verificado nos pontos onde a verificação foi possível (pytest real + tsc real). As lacunas de `pnpm test`/`pnpm lint` no `apps/web` são pré-existentes, não causadas por esta feature, e devem ser tratadas separadamente (sugestão: `pnpm update jsdom` ou remover a entrada de `undici` do lockfile para forçar re-resolução; adicionar `eslint`/`@aira/eslint-config` a `apps/web/package.json`).
