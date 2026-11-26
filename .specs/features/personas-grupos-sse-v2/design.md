# Contexto + SSE v2 para lista de grupos de personas — Design

**Spec**: `.specs/features/personas-grupos-sse-v2/spec.md`
**Status**: Draft

---

## Architecture Overview

Duas pernas novas, ligadas por Redis: (1) o backend expõe um endpoint de emissão de ticket + um endpoint SSE de longa duração que assina um canal Redis Pub/Sub por `user_id`; (2) as três rotas que hoje mutam grupos (`criar_grupo`/`atualizar_grupo`/`deletar_grupo`) passam a publicar nesse canal após a escrita no Postgres. No frontend, um novo `PersonaGruposProvider` (montado uma única vez, na raiz autenticada da SPA) abre e mantém o `EventSource`, e os três consumidores (`HomePersonasView`, `QualiResearchView`, `SyntheticUsersGrid`) passam a ler dali em vez de chamar `usePersonaGrupos` diretamente.

```mermaid
graph TD
    subgraph Frontend [apps/web]
        App[App.tsx: Provider montado 1x na raiz autenticada]
        Ctx[PersonaGruposProvider / EventSource]
        HPV[HomePersonasView]
        QRV[QualiResearchView / PersonasStep]
        SUG[SyntheticUsersGrid]
        App --> Ctx
        Ctx --> HPV
        Ctx --> QRV
        Ctx --> SUG
    end

    subgraph Backend [api-personas-sinteticas-quali]
        TicketEP["POST /personas/grupos/stream/ticket"]
        StreamEP["GET /personas/grupos/stream?ticket=..."]
        Mutations["POST/PATCH/DELETE /personas/grupos/*"]
        DB[(Postgres)]
        TicketEP --> DB
        Mutations --> DB
    end

    subgraph Redis [ElastiCache Redis]
        Channel["Pub/Sub: personas_grupos:{user_id}"]
        UsedTickets["SET NX: sse_ticket_used:{jti}"]
    end

    Ctx -- "1. POST ticket (Bearer)" --> TicketEP
    Ctx -- "2. EventSource GET ?ticket=" --> StreamEP
    StreamEP -- valida uso único --> UsedTickets
    StreamEP -- snapshot inicial + re-query --> DB
    StreamEP -- subscribe --> Channel
    Mutations -- publish (best-effort) --> Channel
    Channel -- notifica todas as tasks assinantes --> StreamEP
```

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
|---|---|---|
| `db.listar_grupos(user_id)` | `apps/api-personas-sinteticas-quali/db.py:402-435` | Reusado tal qual para o snapshot inicial e para cada re-query após evento — nenhuma duplicação de query. |
| `db.criar_grupo` / `db.atualizar_grupo` / `db.deletar_grupo` | `db.py:439,459,507` | Inalterados; só ganham uma chamada de publish **depois** do commit bem-sucedido, nas rotas que os chamam. |
| `get_current_user_id` | `auth_dependency.py:42-75` | Reusado sem alteração para autenticar o endpoint de emissão de ticket (POST convencional). |
| Cliente Redis já wired | `routes/orquestracao.py:11,40-41` (`get_redis_client`), `config.REDIS_HOST`/`REDIS_PORT` | O client **síncrono** existente é reusado no lado de publish (mutações, chamada rápida fire-and-forget). O lado de stream usa um client **assíncrono** novo (`redis.asyncio`), ver Tech Decisions — mesmo host/porta, biblioteca já é dependência (`redis>=5.0.0`). |
| `PyJWT` | `requirements.txt:14` (`PyJWT==2.9.0`, hoje sem nenhum uso no projeto) | Primeira utilização — assina/valida o ticket de curta duração (HS256). |
| Padrão `INTERNAL_ORCHESTRATION_TOKEN` em `config.py` | `config.py:69,83` | Modelo a seguir para declarar os novos campos de config (`SSE_TICKET_SECRET` etc.), mesmo padrão dual Secret Manager / env. |
| `StreamingResponse(..., media_type="text/event-stream")` | `services/persona.py:396+`, várias rotas de `routes/personas.py` | Convenção de resposta SSE já usada — reaproveitada, mas com generator **assíncrono** em vez de síncrono (ver Tech Decisions, motivo: long-lived vs. finito). |
| `apiFetch` | `apps/web/src/lib/api.ts:27,39-40` | Reusado para o `POST /personas/grupos/stream/ticket` (é um request comum, não SSE). |
| Convenção de Context | `apps/web/src/providers/ReviewContext.tsx:152-334` | Modelo estrutural do novo `PersonaGruposProvider` (createContext + Provider + hook com throw). |
| `PersonaGroup` (tipo) | `apps/web/src/features/synthetic-users/types.ts:18-35` | Reusado como o tipo do array recebido em cada evento SSE — mesmo shape do v1. |

### Integration Points

| System | Integration Method |
|---|---|
| `routes/personas.py` (rotas de mutação de grupo) | Após `db.criar_grupo`/`atualizar_grupo`/`deletar_grupo` retornarem com sucesso, chamar `persona_grupos_stream.publicar_mudanca(user_id)` (best-effort, nunca lança). |
| `routes/interno.py::concluir_orquestracao` | **Fora do MVP** (P2/PGSSE-18) — quando implementado, chama o mesmo `publicar_mudanca(user_id)` após persistir personas no Postgres. |
| Redis (ElastiCache) | Canal Pub/Sub `personas_grupos:{user_id}` (fan-out) + chaves `sse_ticket_used:{jti}` (SET NX, uso único). Mesma instância já provisionada para a orquestração — nenhum recurso de infra novo. |
| `App.tsx` | `PersonaGruposProvider` envolve o elemento `<AppLayout />` (não `<Routes>` inteiro, para não ativar em `/login`/`/forgot-password` sem sessão) — ver Tech Decisions #6. |

---

## Components

### Backend — `services/persona_grupos_stream.py` (novo)

- **Purpose**: Emitir/validar tickets SSE, publicar mudanças de grupo no Redis, e fornecer o generator assíncrono consumido pela rota de stream.
- **Location**: `apps/api-personas-sinteticas-quali/services/persona_grupos_stream.py`
- **Interfaces**:
  - `emitir_ticket(user_id: str, tab_id: str | None) -> dict` — retorna `{"ticket": str, "expires_in": int}`. Assina JWT HS256 (`config.SSE_TICKET_SECRET`) com claims `{sub, jti, tab, iat, exp}`.
  - `validar_ticket(ticket: str, *, redis_client) -> str` — decodifica/valida assinatura e expiração (`jwt.decode`, `PyJWT`), verifica uso único via `redis_client.set(f"sse_ticket_used:{jti}", "1", nx=True, ex=...)`; levanta `TicketInvalido` (exceção própria) em qualquer falha. Retorna o `user_id` (claim `sub`) se válido.
  - `publicar_mudanca(user_id: str) -> None` — `redis.Redis(...).publish(f"personas_grupos:{user_id}", "changed")`, com `try/except redis.exceptions.RedisError: logger.warning(...)` (nunca propaga — mutação de grupo não pode falhar por causa do Redis).
  - `stream_eventos(user_id: str, *, redis_async_client) -> AsyncGenerator[str, None]` — generator assíncrono: emite snapshot inicial (`await run_in_threadpool(db.listar_grupos, user_id)`), assina `personas_grupos:{user_id}` via `redis_async_client.pubsub()`, e faz loop: `await pubsub.get_message(timeout=HEARTBEAT_INTERVAL)`; se mensagem → re-query snapshot e `yield _sse_data(snapshot)`; se timeout (`None`) → `yield ": ping\n\n"`. Sai do loop quando `await request.is_disconnected()`.
- **Dependencies**: `PyJWT`, `redis.asyncio` (novo import), `config`, `db.listar_grupos`, `starlette.concurrency.run_in_threadpool`.
- **Reuses**: `db.listar_grupos`, formatação `data: {json}\n\n` (mesmo padrão de `services/persona.py::_sse`, extraído/reaproveitado).

### Backend — `POST /grupos/stream/ticket` em `routes/personas.py`

- **Purpose**: Expor o endpoint de emissão de ticket (handshake convencional, autenticado do jeito de sempre).
- **Location**: `apps/api-personas-sinteticas-quali/routes/personas.py`, logo após o `GET /grupos` existente (linha 51-53).
- **Interfaces**:
  - `POST /grupos/stream/ticket` (dependências: `Depends(get_current_user_id)`, mesma auth de sempre) — body opcional `{tab_id?: str}`, retorna `persona_grupos_stream.emitir_ticket(user_id, tab_id)`.
- **Dependencies**: `persona_grupos_stream`.
- **Reuses**: estrutura de rota idêntica às demais em `routes/personas.py`.

### Backend — `routes/personas_grupos_stream.py` (**novo router**, correção sobre a primeira versão deste design)

> ⚠️ **Correção**: uma primeira versão deste documento colocava `GET /grupos/stream` dentro de `routes/personas.py`. Isso é **incorreto** — `main.py:72` monta `personas.router` com `app.include_router(personas.router, prefix="/personas", dependencies=_auth)`, e `dependencies` passado a `include_router` se aplica a **toda rota registrada naquele `APIRouter`**, inclusive as adicionadas depois. Colocar o endpoint de stream ali faria `Depends(get_current_user)` (que lê `x-user-sub` cegamente) rodar **antes** da validação do ticket — exatamente o que a spec pede para evitar (Decisão #2: "não depende apenas da confiança em headers `x-user-sub`"). O endpoint de stream precisa estar num `APIRouter` próprio, montado **sem** `dependencies=_auth`.

- **Purpose**: Expor `GET /grupos/stream`, o único endpoint desta feature que não pode depender de `get_current_user`/`x-user-sub`.
- **Location**: `apps/api-personas-sinteticas-quali/routes/personas_grupos_stream.py` (novo arquivo).
- **Interfaces**:
  - `GET /grupos/stream` (**sem** `Depends(get_current_user_id)`, e o router é incluído em `main.py` **sem** `dependencies=_auth`) — query param `ticket: str`; chama `validar_ticket`, responde 401 se inválido (mensagem genérica, sem detalhar motivo), senão retorna `StreamingResponse(persona_grupos_stream.stream_eventos(user_id, redis_async_client=...), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})` (mesmos headers anti-buffering já usados em `routes/entrevistas.py:43-44,63-64,100-101`).
- **Dependencies**: `persona_grupos_stream`, cliente Redis assíncrono (novo `get_redis_async_client` dependency, análogo a `get_redis_client` mas usando `redis.asyncio.Redis`), cliente Redis síncrono (para a checagem de nonce em `validar_ticket`, que é uma operação rápida e não precisa ser assíncrona).
- **Reuses**: estrutura de rota análoga a `routes/interno.py` — mesmo precedente de "router com modelo de auth próprio, mounted sem a lista `_auth` padrão" (`main.py:70`, comentário nas linhas 67-69 explicando por que `interno.router` foge do padrão).

### Backend — `main.py` (modificado)

- **Purpose**: Registrar o novo router de stream, sem a dependência de auth padrão.
- **Location**: `apps/api-personas-sinteticas-quali/main.py`.
- **Change**: adicionar `from routes import personas_grupos_stream` ao bloco de imports (linhas 18-28) e `app.include_router(personas_grupos_stream.router, prefix="/personas")` (**sem** `dependencies=_auth`) — inserido antes de `app.include_router(personas.router, ...)` (linha 72), pelo mesmo motivo defensivo já documentado no comentário de `main.py:46-48` (rotas com curinga registradas por último).
- **Reuses**: mesmo padrão de `app.include_router(interno.router, prefix="/personas/interno")` (linha 70, também sem `_auth`).

### Backend — hook de publish nas mutações existentes

- **Purpose**: Disparar `publicar_mudanca(user_id)` após cada mutação bem-sucedida.
- **Location**: `routes/personas.py` — dentro de `POST /grupos` (linha ~56-67), `PATCH /grupos/{grupo_id}` (linha ~70-82) e `DELETE /grupos/{grupo_id}` (linha ~90-102), **depois** da chamada a `db.criar_grupo`/`atualizar_grupo`/`deletar_grupo` ter retornado sem exceção. No caso do delete, depois da checagem de `get_entrevistas_ativas_por_grupo` (não publicar se a exclusão foi abortada por 409).
- **Dependencies**: `persona_grupos_stream.publicar_mudanca`.
- **Reuses**: nenhuma alteração de assinatura das funções de `db.py` — só uma linha adicional em cada handler de rota.

### Backend — `config.py` (novos campos)

- `SSE_TICKET_SECRET` — segredo HS256 (Secret Manager em prod, `.env` local), mesmo padrão dual de `INTERNAL_ORCHESTRATION_TOKEN`.
- `SSE_TICKET_TTL_SECONDS` — default `45`.
- `SSE_HEARTBEAT_INTERVAL_SECONDS` — default `20` (menor que o idle timeout observado do ALB/proxy no caminho — validar o valor real configurado antes de finalizar; ver Edge Cases da spec).

### Frontend — `providers/PersonaGruposProvider.tsx` (novo)

- **Purpose**: Context React que possui o `EventSource`, expõe a lista de grupos e o estado de carregamento/erro para toda a árvore autenticada.
- **Location**: `apps/web/src/providers/PersonaGruposProvider.tsx` (mesma pasta de `ReviewContext.tsx`, `TenantProvider.tsx` — segue a convenção existente em vez de abrir um precedente novo dentro de `features/**`).
- **Interfaces**:
  - `PersonaGruposProvider({ children }): JSX.Element`
  - `usePersonaGruposContext(): { grupos: PersonaGroup[]; loading: boolean; error: string | null }` — lança erro se usado fora do Provider (mesmo padrão de `useReview()`).
  - `PersonaGruposRouteProvider(): JSX.Element` — wrapper para uso como `element` de `<Route>` (`return <PersonaGruposProvider><Outlet/></PersonaGruposProvider>`), mesmo padrão de `RequirePhase` (`providers/ReviewGuard.tsx:28-46`). Usado em `App.tsx` como `<Route element={<PersonaGruposRouteProvider />}>` envolvendo só o bloco `personas`+`quali` (ver "Decisão final: escopo do Provider").
- **Dependencies**: `useAuth()` (token para o POST de ticket), `fetchGrupoStreamTicket` (novo service), `EventSource` nativo.
- **Reuses**: convenção estrutural de `ReviewContext.tsx` (createContext + Provider + hook com throw, setters via `useCallback`, `useRef` para o `EventSource`/timer de backoff).

Comportamento interno (não é uma nova rota pública, é a lógica do componente):
1. No mount: busca ticket (`POST /personas/grupos/stream/ticket`, com `tab_id` gerado uma vez via `crypto.randomUUID()` em uma `useRef`, não em `sessionStorage`), abre `new EventSource(url)`.
2. `onmessage`: `JSON.parse(event.data)` → `setState({ grupos, loading: false })`.
3. `onerror`: fecha a instância atual (`eventSource.close()` — impede o auto-retry nativo do browser de reusar a URL com ticket já consumido), agenda novo ciclo de "buscar ticket → abrir EventSource" com backoff (ex. 1s, 2s, 5s, capado em 15s, com jitter).
4. Cleanup (`useEffect` return): fecha o `EventSource` — só executa de fato quando o Provider desmonta (raiz autenticada, ver Tech Decisions #6), não a cada navegação entre páginas.

### Frontend — `services/persona-grupos-ticket.ts` (novo)

- **Purpose**: Isolar a chamada HTTP de emissão de ticket, fora do componente de Context.
- **Location**: `apps/web/src/features/synthetic-users/services/persona-grupos-ticket.ts`
- **Interfaces**: `fetchGrupoStreamTicket(tabId: string, token: string): Promise<{ ticket: string; expires_in: number }>`
- **Dependencies**: `apiFetch`.
- **Reuses**: mesmo padrão de outros arquivos em `features/synthetic-users/services/`.

### Frontend — migração dos 3 consumidores

- `HomePersonasView.tsx`: troca `usePersonaGrupos().loadData()` (linhas 38-46) por `usePersonaGruposContext()`; remove a chamada manual `refetchGrupos()` pós-delete (linha 219) — a UI segue removendo o grupo otimisticamente da lista local (estado próprio do componente, não do Context) até o evento SSE (disparado pelo backend após o DELETE) confirmar/reconciliar o snapshot autoritativo.
- `QualiResearchView.tsx`: mesma troca (linhas 88-96), repassa `grupos`/`loading`/`error` para `PersonasStep` exatamente como hoje (a prop-drilling para `PersonasStep` não muda, só a fonte dos dados).
- `SyntheticUsersGrid.tsx`: remove o fetch próprio (linha 260) e a prop opcional `grupos`/gate `enabled` (linhas 75-83) — passa a ler sempre de `usePersonaGruposContext()` diretamente, pois o Provider agora está sempre disponível na árvore (elimina de vez a necessidade do gate condicional).
  - **Efeito colateral necessário**: `SyntheticUsersGrid` tem **4 callers** hoje, não só os 2 citados acima — `HomeQualiView.tsx:237` também renderiza `<SyntheticUsersGrid grupos={[]} .../>` (hardcoded, na tela `/quali`) e `PersonasStep.tsx:86` (`features/quali-research/steps/PersonasStep.tsx`) passa `grupos={grupos}` recebido de `QualiResearchView`. Remover a prop `grupos` da interface quebra a build do TypeScript nesses 2 pontos também — ambos precisam ter a passagem de prop removida na mesma migração (confirmado por grep: `grep -rn "SyntheticUsersGrid" apps/web/src --include="*.tsx"` retorna só esses 4 usos fora de teste). Efeito colateral positivo em `HomeQualiView.tsx`: hoje o lookup interno `apiGrupos` (`SyntheticUsersGrid.tsx:302`, resolve `research.clusterId` → grupo para os cards de pesquisa) sempre retorna `undefined` ali (porque `grupos={[]}` é fixo); ao trocar para o Context real, esse lookup passa a funcionar de verdade — não pedido explicitamente pela spec, mas decorrência inevitável de remover a prop; confirmar que é aceitável antes de implementar.

---

## Data Models

### SSE Ticket (JWT claims, HS256)

```typescript
interface SseTicketClaims {
  sub: string;   // user_id
  jti: string;   // uuid4, chave de uso único no Redis
  tab?: string;  // tab_id do frontend, só para correlação em logs
  iat: number;
  exp: number;   // iat + SSE_TICKET_TTL_SECONDS
}
```

### Evento SSE (payload de cada `data:`)

```typescript
// Idêntico ao array retornado por GET /personas/grupos (v1) — sem envelope.
type PersonaGruposSnapshot = PersonaGroup[];
```

### Redis — chaves usadas

| Chave | Tipo | TTL | Escrito por | Lido por |
|---|---|---|---|---|
| `personas_grupos:{user_id}` | Pub/Sub channel (sem persistência) | N/A | Rotas de mutação de grupo (`publicar_mudanca`) | `GET /grupos/stream` (subscribers) |
| `sse_ticket_used:{jti}` | String, `SET NX EX` | `SSE_TICKET_TTL_SECONDS + 5` | `GET /grupos/stream` (na validação) | idem (auto-expira) |

**Relationships**: nenhuma tabela nova no Postgres — a feature não introduz schema novo, só reaproveita `db.listar_grupos`.

---

## Error Handling Strategy

| Error Scenario | Handling | User Impact |
|---|---|---|
| Ticket ausente/assinatura inválida/expirado | `GET /grupos/stream` responde 401 antes de abrir o stream, mensagem genérica | Context detecta falha no `onerror`/status da conexão, busca novo ticket e reabre, com backoff |
| Ticket reusado (jti já em `sse_ticket_used`) | 401 (mesma mensagem genérica dos demais casos de ticket inválido, para não vazar detalhe de "replay detectado") | Idem acima — Context reconecta com ticket novo |
| Redis indisponível durante `validar_ticket` (SET NX falha por conexão) | **Fail-open**: loga warning e aceita o ticket com base só em assinatura+expiração (TTL curto de 45s já é uma proteção razoável) — não bloqueia a feature inteira por causa do Redis, consistente com a degradação graciosa exigida na spec (PGSSE-22) | Conexão abre normalmente; log interno registra o degradado para observabilidade |
| Redis indisponível durante `publicar_mudanca` (mutação de grupo) | `try/except RedisError`, loga warning, **não** propaga — a mutação (create/edit/delete) já foi commitada no Postgres e retorna sucesso normalmente | Usuário vê a mutação confirmada; outras abas só verão a atualização depois de uma reconexão que force novo snapshot |
| Redis indisponível durante o loop do stream (`pubsub.get_message` levanta erro) | Generator captura, loga, e degrada para heartbeat puro (sem re-subscrever automaticamente a cada iteração — tenta re-subscrever a cada N heartbeats) | Lista para de atualizar em tempo real, mas a conexão não cai; ao reconectar (ex. deploy) volta a funcionar |
| Cliente desconecta (fecha aba) | `await request.is_disconnected()` checado a cada iteração do loop → break, `pubsub.unsubscribe()`, `pubsub.close()` | N/A (recurso liberado no backend) |
| `db.listar_grupos` levanta exceção (ex. Postgres indisponível) durante snapshot inicial ou re-query | Generator deixa a exceção propagar naturalmente (Starlette encerra a stream) — **não** tenta mascarar como heartbeat, pois um snapshot corrompido/ausente é pior que a conexão cair e reconectar | Context vê a conexão cair (`onerror`) e reconecta com backoff; se o Postgres seguir indisponível, os erros se repetem até o backoff máximo, sem martelar |

---

## Tech Decisions (only non-obvious ones)

| Decision | Choice | Rationale |
|---|---|---|
| Generator síncrono vs. assíncrono para o endpoint de stream | **Assíncrono** (`async def` + `AsyncGenerator`, `redis.asyncio`) — diferente do padrão síncrono já usado em `services/persona.py` | As SSE existentes no projeto são **finitas** (segundos/minutos) e um generator síncrono é aceitável porque o Starlette roda em thread do threadpool só por aquele tempo curto. Esta conexão dura **horas** por aba — um generator síncrono prenderia uma thread do threadpool compartilhado por toda a duração de cada aba aberta, esgotando o pool sob poucos usuários simultâneos. `redis.asyncio` evita isso (a mesma versão `redis>=5.0.0` já no `requirements.txt` inclui suporte assíncrono nativo). **Flag de incerteza**: não há precedente no projeto para essa combinação (FastAPI async generator + `redis.asyncio` pubsub dentro de `StreamingResponse`); validar o comportamento exato (`pubsub.get_message(timeout=...)` sob asyncio) num spike local antes/durante a fase de Tasks — API pública bem documentada da lib, mas não verificada rodando neste projeto. |
| Chamadas síncronas (`db.listar_grupos`, SQLAlchemy) dentro do generator assíncrono | `await run_in_threadpool(db.listar_grupos, user_id)` (helper já usado internamente pelo Starlette) | Evita bloquear o event loop com uma query síncrona, sem reescrever a camada de acesso a dados. |
| Verificação de uso único do ticket | Redis `SET NX EX` por `jti`, não cache em memória (`TTLCache`, como o cache `sub→user_id` de `auth_dependency.py`) | Um ticket pode ser consumido por uma requisição que caia em uma task ECS diferente da que o emitiu (round-robin do ALB) — um cache em memória por processo não detectaria reuso entre tasks. Redis (já compartilhado entre tasks para o pub/sub) resolve isso de graça. |
| Fail-open vs. fail-closed quando Redis está indisponível na validação do ticket | **Fail-open** (aceita com base em assinatura+expiração) | Alternativa (fail-closed) tornaria a feature inteira dependente de Redis estar no ar, contradizendo o requisito de degradação graciosa (spec, Edge Cases) que diz que só a atualização em tempo real deve degradar, não a conexão base. TTL de 45s já limita a janela de exposição a replay. |
| Onde o `PersonaGruposProvider` monta em `App.tsx` | **Escopo restrito**: `PersonaGruposRouteProvider` (wrapper `<Route>`, padrão `RequirePhase`) envolve só o bloco `personas`+`quali` (`App.tsx:66-79`), não a raiz `<AppLayout />` | Ver seção "Decisão final: escopo do Provider" — julgamento de projeto tomado sem confirmação direta do usuário, apoiado no pedido original de investigação ("sem cobrir rotas não relacionadas"). Conexão fecha/reabre ao navegar para `/settings`/`/workspaces`/`/chat`; reversível a baixo custo se o usuário preferir o escopo global depois. |
| Localização do novo Context | `apps/web/src/providers/` (não dentro de `features/**`) | Seguir a convenção 100% existente no projeto (todo `createContext` hoje vive em `providers/`) em vez de abrir um precedente novo sem necessidade — reduz risco de review e mantém descoberta previsível. |
| Payload do evento SSE | Snapshot completo (array), sem envelope, idêntico ao `GET /personas/grupos` v1 | Minimiza a superfície de mudança no contrato consumido pelos componentes (mesmo shape que `usePersonaGrupos` já retorna); deltas ficam fora de escopo (spec). |
| Reconexão do `EventSource` | Fechamento manual (`eventSource.close()`) + reabertura com ticket novo, em vez de depender do auto-retry nativo do browser | O auto-retry nativo reusaria a mesma URL (mesmo ticket, já de uso único) e falharia sempre — é necessário interceptar `onerror` e trocar a URL a cada tentativa. |
| `GET /grupos/stream` em router **próprio**, não em `routes/personas.py` | Novo arquivo `routes/personas_grupos_stream.py`, incluído em `main.py` sem `dependencies=_auth` | `main.py:72` monta `personas.router` com `dependencies=[Depends(get_current_user)]` **no nível do router inteiro** — qualquer rota adicionada a esse `APIRouter`, mesmo sem declarar a dependência no decorator, herda essa checagem de `x-user-sub` no momento em que o FastAPI resolve as dependências. Isso contradiz diretamente a Decisão #2 da spec (validação do ticket **independente** de `x-user-sub`). Confirmado lendo `main.py:59-72` — corrigido nesta revisão do design (ver nota no componente correspondente). |

---

## Decisão final: escopo do Provider (resolvida)

**Decisão**: escopo **restrito** — `PersonaGruposRouteProvider` envolve apenas o bloco `personas`+`quali` em `App.tsx:66-79` (novo `<Route element={<PersonaGruposRouteProvider />}>` pai desses dois grupos de rotas), não a raiz `<AppLayout />`.

O usuário não respondeu à pergunta direta sobre este ponto; a decisão foi tomada por mim (Design) com base na evidência mais forte disponível: o próprio usuário, ao pedir a investigação de codebase que precedeu este documento, formulou o pedido como "em que nível eu poderia inserir um novo Provider para que ele cubra ambas as rotas **sem cobrir rotas não relacionadas** (ex. configurações, admin)" — uma preferência explícita pelo escopo restrito, mesmo sem confirmar a pergunta formal depois. Fica registrado como julgamento de projeto, revisável a qualquer momento: o custo de mudar para o escopo global depois é baixo (mover o `<Route>` wrapper uma linha acima em `App.tsx`; o `PersonaGruposProvider` em si não muda).

Consequência prática: a conexão SSE abre ao entrar em `/personas` ou `/quali` e fecha ao navegar para `/settings`, `/workspaces` ou `/chat` (reabrindo ao voltar) — não sobrevive à navegação para essas áreas, o que é uma leitura mais restrita do requisito original ("não pode fechar enquanto a aira estiver aberta") do que o pedido literal sugeria, mas consistente com o único sinal de preferência disponível.

## Pendência operacional (não bloqueia Tasks)

**Validar a cadência de heartbeat contra o idle timeout real do ALB/proxy em produção** — não encontrei `idleTimeout`/`IdleTimeout` configurado em `infra/`, então o valor efetivo hoje é o default da AWS (60s), não confirmado contra o Target Group real. `SSE_HEARTBEAT_INTERVAL_SECONDS=20` (default proposto) dá margem de 3x, mas deve ser tratado como valor de config ajustável (não hardcoded) para permitir correção sem novo deploy de código caso o valor real de produção seja diferente.
