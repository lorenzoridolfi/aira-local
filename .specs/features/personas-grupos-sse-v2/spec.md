# Contexto + SSE v2 para lista de grupos de personas — Specification

> Escopo: **Large/Complex**. Decisões de arquitetura confirmadas pelo usuário — spec pronta para avançar ao Design.

## Problem Statement

Hoje, `GET /personas/grupos` (`apps/api-personas-sinteticas-quali/routes/personas.py:51-53`) é um endpoint síncrono request/response, consumido de forma independente por múltiplos componentes (`HomePersonasView`, `SyntheticUsersGrid`, `PersonasStep` dentro de `QualiResearchView`, `UsersView`) via o hook `usePersonaGrupos`. Cada consumidor faz sua própria chamada HTTP e não há nenhum estado compartilhado entre eles nem atualização em tempo real: se um grupo é criado, editado ou excluído (inclusive por conclusão de um job assíncrono de geração — ver `.specs/features/personas-orquestracao-assincrona/spec.md`), as telas já abertas só veem a mudança após um refetch manual/reload.

Esta feature substitui essa busca pontual por um **Context React** (o primeiro dentro de `apps/web/src/features/**` — hoje `createContext` só existe em `apps/web/src/providers/`) que mantém uma conexão **SSE (`EventSource` nativo do browser)** aberta com um **novo endpoint v2** no backend, recebendo a lista de grupos atualizada em tempo real enquanto a aba estiver aberta — sem depender de polling nem de reload manual.

## Goals

- [ ] Um Context (`PersonaGruposProvider`/`usePersonaGruposContext`, nome exato a definir em Design) expõe a lista de grupos de personas para qualquer componente descendente, compartilhado entre a página de personas e a página de pesquisa (quali).
- [ ] Dentro do Context, um `EventSource` nativo conecta a um novo endpoint `GET /personas/grupos/stream` (rota exata a definir em Design) que serve a lista via SSE.
- [ ] A conexão SSE permanece aberta **até a aba do browser ser fechada** — não é uma stream finita como as SSE existentes (`gerar-direto`, etc.), reconectando automaticamente em caso de queda (rede, deploy, idle timeout de proxy) enquanto a aba seguir aberta.
- [ ] Toda mudança real na lista de grupos do usuário (criação, edição, exclusão) é propagada como um novo evento SSE com o snapshot completo da lista atualizada, sem exigir refetch manual do cliente.
- [ ] Autenticação da conexão SSE resolvida via **ticket de curta duração emitido por um endpoint autenticado convencional**, validado de forma independente pelo endpoint de stream (não depende apenas da confiança em headers `x-user-sub` injetados por gateway/ALB — fecha, para este endpoint específico, a lacuna de segurança já registrada na memória do projeto sobre bypass do gateway pelo ALB em `/personas/*`).
- [ ] Cada aba do browser mantém sua **própria conexão SSE independente** (uma instância de Context por aba, sem `BroadcastChannel`/`SharedWorker` compartilhando uma única conexão entre abas).

## Out of Scope

| Item | Motivo |
|---|---|
| Integração com a conclusão de jobs da `personas-orquestracao-assincrona` | Essa spec já está **parcialmente implementada** (routers `orquestracao`/`interno`, `persona_job_store`, Redis client já commitados — ver Referências), mas o disparo de evento de grupo por conclusão de job continua **futuro** (P2) nesta spec — o MVP cobre apenas mutações diretas de grupo (criar/editar/excluir) via os endpoints já existentes. |
| ~~Migração de `UsersView.tsx` para o Context~~ | **Revertido pós-entrega (2026-07-03).** Decisão original: `UsersView` não é página de personas nem de pesquisa, ficaria em `usePersonaGrupos`/`GET /personas/grupos` v1. Na prática, `UsersView` é a tela (`/personas/selection`) para onde o fluxo de geração de personas navega ao concluir — o fetch legado disparava logo após a geração terminar, duplicando o que o SSE de grupos já mantém atualizado. Migrada para `usePersonaGruposContext()` a pedido explícito do usuário; `usePersonaGrupos` (hook v1) foi removido de `use-personas.ts` por ficar sem nenhum consumidor. |
| Remoção do endpoint v1 (`GET /personas/grupos`) | O endpoint HTTP v1 continua existindo no backend (não removido — outros clientes/scripts podem depender dele), mesmo sem consumidores no frontend após a migração de `UsersView`. Esta feature é aditiva no backend. |
| Payload incremental/diff nos eventos SSE | Cada evento carrega o **snapshot completo** da lista (mesmo formato do v1), igual ao contrato hoje consumido pelo `usePersonaGrupos`. Deltas ficam fora de escopo. |
| Redis Streams/Consumer Groups (garantia de entrega) | Fan-out usa Redis **Pub/Sub** simples (at-most-once, sem persistência de mensagens perdidas com o subscriber offline) — ver Decisão #4. Garantia de entrega mais forte (Streams) fica fora de escopo; o snapshot inicial via GET/reconexão já cobre o caso de uma mensagem perdida. |

---

## Decisões (✅ todas confirmadas pelo usuário)

1. **Gatilho dos eventos SSE** → ✅ Mudanças reais na lista de grupos (criação/edição/exclusão via endpoints existentes) disparam um novo evento com o snapshot completo. Conclusão de job assíncrono de geração (orquestração) é gatilho **futuro** (P2), não MVP.
2. **Autenticação do `EventSource` nativo** → ✅ **Ticket de curta duração via query string.** Como `EventSource` não permite headers customizados, um endpoint convencional (autenticado via `Authorization: Bearer` normal) emite um ticket assinado, efêmero (30–60s de validade, uso único para *abrir* a conexão) e vinculado ao `user_id`. O `EventSource` conecta em `/personas/grupos/stream?ticket=<ticket>`. O ticket só precisa ser válido no momento do handshake HTTP inicial — uma vez a conexão SSE aberta (resposta HTTP em streaming), ela permanece viva independente da validade posterior do ticket. A validação do ticket é feita pelo próprio endpoint de stream, com assinatura própria (HMAC/JWT interno), **não** dependendo da confiança cega em `x-user-sub` — mitigação adicional para o cenário de bypass do gateway pelo ALB.
3. **Expiração do access token durante conexão de longa duração** → ✅ O Context monitora a validade do ticket/token e solicita um **novo ticket antes de expirar**, reconectando (novo `EventSource`) de forma transparente ao consumidor. Reconexão automática nativa do `EventSource` (mesma URL) **não é suficiente** por si só, pois o ticket é de uso único — o Context precisa interceptar falhas de conexão (`onerror`) e, nesses casos, buscar um novo ticket e criar uma nova instância de `EventSource` apontando para a nova URL.
4. **Fan-out entre réplicas** → ✅ **Redis Pub/Sub** (decisão revisada — ver nota abaixo). Reaproveita o client Redis **já wired** nesta mesma api-personas pela pipeline de orquestração (`routes/orquestracao.py::get_redis_client`, `config.REDIS_HOST`/`REDIS_PORT`, commits `7c2a7cba`..`c2371b1a`). Cada task ECS assina um canal por `user_id` (ex. `personas_grupos:{user_id}`) e republica para suas conexões SSE locais; mutações processadas por qualquer task chegam a todas as réplicas via o Redis compartilhado. *Nota: a decisão original (Specify) tinha sido event bus in-process, com a justificativa de que Redis "adicionaria uma dependência nova". Essa premissa estava desatualizada — o client Redis já existe no serviço — e o usuário revisou a decisão em Design para Pub/Sub.*
5. **Escopo de consumidores frontend** → ✅ `HomePersonasView` e `PersonasStep` (dentro de `QualiResearchView`) consomem o Context diretamente; `SyntheticUsersGrid` (filho de `HomePersonasView`) também passa a consumir do Context (sem fetch próprio), eliminando de vez a duplicação que a spec `personas-grupos-fetch-unico` já mitigou parcialmente. `UsersView.tsx` **[revertido pós-entrega]** também migrada — ver nota em Out of Scope.
6. **Isolamento por aba** → ✅ Cada aba tem sua própria árvore React e, portanto, sua própria instância do Context/`EventSource` — não há necessidade de `BroadcastChannel`/`SharedWorker` para "compartilhar" uma conexão entre abas; a independência é natural da arquitetura. Um `tabId` (UUID gerado em memória no mount do Provider, **não** em `sessionStorage`, para evitar herdar o mesmo id em abas duplicadas) é enviado na emissão do ticket apenas para fins de correlação/observability em logs, sem função de segurança.

Spec pronta para avançar ao Design.

---

## User Stories

### P1: Emissão de ticket de curta duração para abertura da conexão SSE ⭐ MVP

**User Story**: Como frontend, quero solicitar um ticket efêmero autenticado antes de abrir a conexão `EventSource`, para que a conexão SSE possa ser autenticada sem exigir headers customizados (que o `EventSource` nativo não suporta).

**Why P1**: Sem o ticket não há como abrir a conexão com segurança — é o pré-requisito de tudo mais.

**Acceptance Criteria**:

1. WHEN o frontend chama o novo endpoint de emissão de ticket (autenticado normalmente via `Authorization: Bearer`, mesma convenção de hoje) THEN o backend SHALL retornar um ticket assinado (HMAC/JWT interno) vinculado ao `user_id`, com expiração curta (30–60s) e validade de uso único.
2. WHEN o `user_id` do ticket não corresponde a um usuário autenticado válido no momento da emissão THEN o endpoint SHALL responder 401, sem emitir ticket.
3. WHEN o ticket é emitido THEN SHALL conter apenas os dados mínimos necessários para a validação subsequente (sem PII além do `user_id`).

**Independent Test**: Chamar o endpoint de emissão com um Bearer válido e verificar que o ticket retornado é aceito pelo endpoint de stream dentro da janela de validade, e rejeitado fora dela ou após um segundo uso.

---

### P1: Endpoint v2 SSE serve a lista de grupos e mantém a conexão aberta ⭐ MVP

**User Story**: Como frontend, quero conectar via `EventSource` a um endpoint que valida o ticket, envia o snapshot inicial da lista de grupos, e mantém a conexão aberta indefinidamente (até eu fechar a aba), para acompanhar mudanças em tempo real sem polling.

**Why P1**: É o núcleo da feature — sem a conexão de longa duração, não há diferença prática para o v1.

**Acceptance Criteria**:

1. WHEN o cliente conecta em `GET /personas/grupos/stream?ticket=<ticket>` com um ticket válido THEN o backend SHALL validar a assinatura/expiração/uso único do ticket, abrir uma `StreamingResponse` (`media_type=text/event-stream`) e emitir imediatamente um evento com o snapshot completo da lista de grupos daquele `user_id` (mesmo formato de dados do `GET /personas/grupos` v1).
2. WHEN o ticket é inválido, expirado ou já utilizado THEN o endpoint SHALL responder 401/403 antes de abrir o stream (sem vazar detalhes do motivo da rejeição no corpo da resposta).
3. WHEN a conexão está aberta e nenhum evento de dados ocorre THEN o backend SHALL emitir um comentário SSE de heartbeat (`: ping\n\n`) em intervalo menor que o idle timeout de proxies/ALB no caminho (cadência a definir em Design, ex. a cada 15–30s), para evitar que a conexão seja encerrada por inatividade.
4. WHEN o cliente fecha a aba (o browser encerra a conexão TCP/HTTP) THEN o backend SHALL detectar a desconexão (ex. `request.is_disconnected()`) e liberar os recursos associados (remover a conexão do registro in-process), sem manter generators órfãos.

**Independent Test**: Abrir uma conexão de teste (`TestClient` com stream) com um ticket válido mockado, verificar o evento inicial com o snapshot esperado, e verificar heartbeats subsequentes em um teste com tempo controlado/mockado.

---

### P1: Propagação em tempo real de mutações de grupo ⭐ MVP

**User Story**: Como usuário com a tela de personas ou pesquisa aberta, quero ver a lista de grupos atualizada automaticamente quando um grupo é criado, editado ou excluído (por mim ou por outra aba/sessão minha), sem precisar recarregar a página.

**Why P1**: É o valor central da feature — sem isso, o SSE seria apenas um fetch inicial mais complicado que o v1.

**Acceptance Criteria**:

1. WHEN um grupo é criado, editado ou excluído (pelos endpoints/serviços já existentes que hoje alteram grupos) THEN o backend SHALL publicar uma mensagem no canal Redis Pub/Sub associado ao `user_id` dono do grupo (ex. `personas_grupos:{user_id}`), reaproveitando o client Redis já wired em `routes/orquestracao.py::get_redis_client`.
2. WHEN essa mensagem é publicada THEN toda task ECS com conexões SSE abertas para aquele `user_id` (assinante do canal) SHALL receber a notificação e emitir um novo evento de dados com o snapshot completo e atualizado da lista de grupos para suas conexões locais.
3. WHEN o usuário tem múltiplas abas abertas, possivelmente atendidas por tasks ECS diferentes (múltiplas conexões SSE para o mesmo `user_id`) THEN todas SHALL receber o mesmo evento de atualização via Redis, de forma independente (sem uma aba "vencer" ou cancelar a conexão da outra).
4. WHEN o Redis está indisponível no momento da publicação THEN a operação de mutação do grupo (criar/editar/excluir) SHALL ter sucesso normalmente (publicação de evento é best-effort, não bloqueia o caminho crítico de escrita) — o erro de publicação SHALL ser logado, e conexões SSE só verão a atualização em uma reconexão futura (novo snapshot).

**Independent Test**: Com 2 conexões de stream simuladas (uma delas mockando uma "task ECS diferente" via um segundo subscriber Redis) abertas para o mesmo `user_id`, disparar uma mutação de grupo e verificar que ambas recebem o evento com o snapshot atualizado; simular Redis indisponível e verificar que a mutação ainda retorna sucesso.

---

### P1: Context React consome o EventSource e reconecta com ticket novo ⭐ MVP

**User Story**: Como frontend, quero um Context que abstrai a abertura/reconexão do `EventSource` (incluindo renovação do ticket antes de expirar ou após falha de conexão), para que os componentes consumidores só leiam a lista de grupos do estado do Context, sem lidar com detalhes de SSE/auth.

**Why P1**: É a interface que os componentes de UI realmente usam — sem ela, o backend SSE não tem consumidor.

**Acceptance Criteria**:

1. WHEN o Provider do Context monta THEN SHALL solicitar um ticket, abrir o `EventSource` e expor `loading=true` até o primeiro snapshot chegar.
2. WHEN um evento de dados chega THEN o Context SHALL atualizar o estado exposto (lista de grupos) para todos os consumidores re-renderizarem.
3. WHEN a conexão cai (evento `onerror` do `EventSource`, incluindo o caso do ticket ter sido consumido) THEN o Context SHALL solicitar um novo ticket e recriar o `EventSource`, com backoff (a definir em Design) para não martelar o backend em caso de indisponibilidade prolongada.
4. WHEN o componente que usa o Context desmonta (não a aba inteira, mas navegação SPA para fora das páginas que usam personas/pesquisa) THEN o comportamento de manter ou fechar a conexão SHALL ser definido em Design (ex.: manter a conexão viva no nível do Provider raiz enquanto a aba estiver aberta, independente de qual rota SPA está ativa, conforme o requisito "não pode fechar enquanto a aira estiver aberta no browser").
5. WHEN a aba é fechada pelo usuário THEN o `EventSource` SHALL ser fechado nativamente pelo browser (sem necessidade de cleanup manual adicional no cliente).

**Independent Test**: Testar o hook/Provider isoladamente (mock de `EventSource`), simulando snapshot inicial, evento de atualização, e uma queda de conexão seguida de reconexão bem-sucedida com novo ticket.

---

### P1: Migração dos consumidores frontend para o Context ⭐ MVP

**User Story**: Como usuário das páginas de personas e pesquisa, quero que `HomePersonasView`, `PersonasStep` e `SyntheticUsersGrid` leiam a lista de grupos do Context (não de fetches próprios), para que a atualização em tempo real seja visível em todas essas telas.

**Why P1**: Sem migrar os consumidores reais, o Context/SSE existe mas não entrega valor percebido pelo usuário.

**Acceptance Criteria**:

1. WHEN `HomePersonasView` monta THEN SHALL ler grupos do Context (não chamar `usePersonaGrupos`/v1 diretamente).
2. WHEN `PersonasStep` (dentro de `QualiResearchView`) monta THEN SHALL ler grupos do mesmo Context (o Provider deve estar disponível em um nível da árvore que cubra ambas as páginas — personas e pesquisa).
3. WHEN `SyntheticUsersGrid` é renderizado dentro de uma árvore com o Provider disponível THEN SHALL consumir a lista do Context, sem fazer fetch próprio (elimina a prop `grupos`/gate `enabled` hoje usados para evitar duplicação, conforme `personas-grupos-fetch-unico`).
4. ~~WHEN `UsersView.tsx` monta THEN SHALL continuar usando `usePersonaGrupos` v1 sem alteração~~ — **revertido pós-entrega**: `UsersView.tsx` agora também consome `usePersonaGruposContext()` (ver Out of Scope).

**Independent Test**: Testes de componente (`HomePersonasView`, `PersonasStep`, `SyntheticUsersGrid`) com o Provider mockado fornecendo uma lista fixa de grupos, verificando que renderizam a partir do Context e não disparam `fetch`/`GET /personas/grupos` próprio.

---

### P2: Gatilho por conclusão de job de orquestração assíncrona

**User Story**: Como usuário aguardando a geração assíncrona de personas (pipeline da spec `personas-orquestracao-assincrona`), quero que a lista de grupos se atualize automaticamente via SSE quando um job de geração concluir, para ver o novo grupo sem recarregar.

**Why P2**: A pipeline de orquestração já está parcialmente implementada (`routes/interno.py::concluir_orquestracao`, ver Referências), mas o disparo do evento de grupo ao concluir um job é um gatilho adicional, não necessário para o MVP desta feature; o mecanismo de propagação (Redis Pub/Sub) já suporta esse gatilho — é só questão de publicar a mensagem no canal do `user_id` a partir do callback de conclusão.

**Acceptance Criteria**:

1. WHEN o callback de conclusão de job (`POST /personas/interno/orquestracao/{job_id}/concluido`, `routes/interno.py::concluir_orquestracao`) processar a persistência final no Postgres com sucesso THEN SHALL também publicar uma mensagem no canal Redis Pub/Sub (`personas_grupos:{user_id}`) usado por esta feature, para o `user_id` da solicitação original.

**Independent Test**: Popular Redis/Postgres mockados simulando um job concluído, disparar o callback, e verificar que uma mensagem é publicada no canal `personas_grupos:{user_id}` esperado.

---

## Edge Cases

- WHEN o ticket expira antes do `EventSource` conseguir usá-lo (ex. latência de rede) THEN o endpoint de stream SHALL responder 401/403 e o Context SHALL solicitar um novo ticket automaticamente (retry único imediato, depois backoff).
- WHEN o usuário não tem nenhum grupo cadastrado THEN o snapshot inicial SHALL ser um array vazio (evento SSE válido, não erro/404).
- WHEN a conexão de rede cai (wifi, VPN) e volta THEN o Context SHALL detectar via `onerror` e reconectar com novo ticket, sem intervenção do usuário.
- WHEN a api-personas é reiniciada/redeployada (nova task ECS sobe, antiga desce) THEN todas as conexões SSE daquela task SHALL cair; os clientes conectados SHALL reconectar automaticamente assim que uma task saudável estiver disponível.
- WHEN o idle timeout do ALB/proxy no caminho é menor que o intervalo de heartbeat configurado THEN a conexão SHALL ser encerrada prematuramente — a cadência de heartbeat definida em Design SHALL considerar o idle timeout real do ALB (verificar valor configurado, ver `.specs/features/../project_alb_direct_path_routing` como referência de topologia).
- WHEN duas abas do mesmo usuário estão abertas e uma mutação de grupo ocorre em uma delas THEN a outra aba SHALL receber o evento de atualização normalmente (mutação não depende de qual aba a originou, só do `user_id`).
- WHEN o ticket é usado por uma requisição com `user_id` diferente do embutido nele (tentativa de reuso/forge) THEN a validação de assinatura SHALL rejeitar (401/403), independente dos headers `x-user-sub` injetados pelo gateway/ALB.
- WHEN a api-personas roda com mais de 1 task ECS simultânea THEN uma mutação processada por qualquer task SHALL propagar via Redis Pub/Sub para as conexões SSE abertas em todas as tasks (não apenas na que processou a mutação).
- WHEN o Redis fica indisponível (subscriber desconecta) enquanto uma conexão SSE segue aberta THEN a conexão SHALL continuar servindo heartbeats normalmente (não cai), mas deixa de receber atualizações em tempo real até o Redis voltar e a assinatura ser restabelecida — o snapshot inicial (via reconexão do `EventSource`) continua funcionando mesmo com Redis fora, pois lê direto do Postgres.

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
|---|---|---|---|
| PGSSE-01 | P1: Emissão de ticket (endpoint autenticado, ticket assinado curto/único uso) | Tasks | Implementing |
| PGSSE-02 | P1: Emissão de ticket rejeita usuário inválido | Tasks | Implementing |
| PGSSE-03 | P1: Endpoint stream valida ticket e abre StreamingResponse com snapshot inicial | Tasks | Implementing |
| PGSSE-04 | P1: Endpoint stream rejeita ticket inválido/expirado/reusado | Tasks | Implementing |
| PGSSE-05 | P1: Heartbeat SSE para evitar idle timeout de proxy/ALB | Tasks | Implementing |
| PGSSE-06 | P1: Backend detecta desconexão do cliente e libera recursos | Tasks | Implementing |
| PGSSE-07 | P1: Mutação de grupo publica evento no canal Redis Pub/Sub do user_id (best-effort, não bloqueia a mutação) | Tasks | Implementing |
| PGSSE-08 | P1: Todas as conexões SSE do user_id (qualquer task ECS, via Redis) recebem snapshot atualizado | Tasks | Implementing |
| PGSSE-09 | P1: Múltiplas abas do mesmo usuário recebem atualização independentemente | Tasks | Implementing |
| PGSSE-10 | P1: Context solicita ticket e abre EventSource no mount, expõe loading | Tasks | Implementing |
| PGSSE-11 | P1: Context atualiza estado ao receber evento de dados | Tasks | Implementing |
| PGSSE-12 | P1: Context reconecta com novo ticket em onerror, com backoff | Tasks | Implementing |
| PGSSE-13 | P1: Definição de nível do Provider (conexão sobrevive a navegação SPA enquanto aba aberta) | Tasks | Implementing — escopo restrito resolvido em design.md; T9 commitada |
| PGSSE-14 | P1: HomePersonasView consome Context (sem fetch próprio) | Tasks | Implementing |
| PGSSE-15 | P1: PersonasStep consome o mesmo Context | Tasks | Implementing |
| PGSSE-16 | P1: SyntheticUsersGrid consome Context (remove prop `grupos`/gate `enabled`) | Tasks | Implementing |
| PGSSE-17 | P1: UsersView.tsx inalterado (v1) — **revertido pós-entrega**, migrada para o Context | Tasks | Implementing |
| PGSSE-18 | P2: Callback de conclusão de job de orquestração publica evento (integração futura) | Design | Deferred (P2, fora do MVP — não coberto em `design.md`, sem task nesta rodada) |
| PGSSE-19 | Edge: ticket usado com user_id divergente é rejeitado (independente de x-user-sub) | Tasks | Implementing |
| PGSSE-20 | Edge: snapshot vazio é evento válido (sem grupos) | Tasks | Implementing |
| PGSSE-21 | Edge: reconexão após queda de rede/redeploy sem intervenção do usuário | Tasks | Implementing |
| PGSSE-22 | Edge: Redis indisponível degrada graciosamente (heartbeat/snapshot inicial seguem funcionando, só a live-update para) | Tasks | Implementing |

**Coverage:** 22 total, 21 mapped to tasks (T1-T13, ver `tasks.md`), 1 deferred (PGSSE-18, P2, sem task nesta rodada). Design e Tasks fechados, sem pendências bloqueantes; cadência de heartbeat (PGSSE-05) fica como pendência operacional não-bloqueante (validar idle timeout real do ALB em produção, ver `design.md`).

**Status values:** Pending → In Design → In Tasks → Implementing → Verified

---

## Success Criteria

- [ ] Abrir `/personas` ou o step de personas em `/quali` mantém uma conexão `EventSource` visível no DevTools (Network → EventStream) que permanece com status "pending"/aberta enquanto a aba estiver aberta.
- [ ] Criar, editar ou excluir um grupo em uma aba reflete a mudança em tempo real (sem reload) em todas as abas abertas do mesmo usuário.
- [ ] Derrubar a conexão (ex. matar a task ECS localmente, ou simular offline/online) resulta em reconexão automática e a lista volta a atualizar, sem ação do usuário.
- [ ] Um ticket capturado (ex. de um log) não pode ser reaproveitado para abrir uma segunda conexão após o primeiro uso, nem após sua expiração.
- [ ] `SyntheticUsersGrid`, `HomePersonasView` e `PersonasStep` não fazem mais nenhuma chamada a `GET /personas/grupos` (v1) — verificável via DevTools Network.
- [x] `UsersView.tsx` migrada para `usePersonaGruposContext()` (revertido pós-entrega — não fica mais em v1).
- [ ] `pnpm typecheck`/lint sem novos erros; testes novos cobrindo emissão/validação de ticket, snapshot inicial, propagação de mutação, e reconexão do Context.

---

## Referências

- `.specs/features/personas-grupos-fetch-unico/spec.md` — fix anterior de fetch duplicado que esta feature substitui pela abordagem de Context compartilhado.
- `.specs/features/personas-orquestracao-assincrona/spec.md` — pipeline assíncrono de geração, **parcialmente implementado** (commits `7c2a7cba` service `request_persona_orchestration`, `ee345d8d` `persona_job_store`, `a940d76c` router `orquestracao`, `c2371b1a` router `interno`/callback). Fonte do client Redis reaproveitado nesta feature (`routes/orquestracao.py::get_redis_client`) e ponto de integração futura (P2, PGSSE-18) para publicar evento de atualização de grupos ao concluir um job via `routes/interno.py::concluir_orquestracao`.
- `apps/api-personas-sinteticas-quali/auth_dependency.py::verify_internal_token` — precedente de autenticação alternativa (header `X-Internal-Token`) para chamadas não-usuário; **não** é o padrão usado pelo ticket desta feature (que é vinculado a `user_id`, não a um segredo estático compartilhado), mas informa a convenção de onde declarar segredos análogos em `config.py` (`INTERNAL_ORCHESTRATION_TOKEN`).
- `.specs/features/entrevista-v2-stream-resultado-final/spec.md`, `.specs/features/interview-responses-v2-flow/spec.md`, `.specs/features/iniciar-pesquisa-frontend-v2/spec.md` — precedentes de "SSE" no projeto, todos via `fetch`+`ReadableStream` (não `EventSource` nativo); esta feature é a primeira a usar `EventSource` real, exigindo o mecanismo de ticket por não haver suporte a headers customizados.
- `apps/api-personas-sinteticas-quali/routes/personas.py:51-53` — endpoint v1 `GET /personas/grupos` (mantido, inalterado).
- `apps/api-personas-sinteticas-quali/services/persona.py:59-60,396+` — padrão SSE existente (`_sse()`, `StreamingResponse`), referência de formatação de evento (sem heartbeat, sem long-lived — esta feature estende o padrão).
- `apps/api-personas-sinteticas-quali/db.py:402-435` — `listar_grupos(user_id)`, fonte de dados do snapshot.
- `apps/web/src/features/synthetic-users/hooks/use-personas.ts` — `usePersonaGrupos` v1 **removido pós-entrega** (commit `99f76ccf`): ficou sem consumidores após `UsersView` migrar para o Context.
- `apps/web/src/providers/ReviewContext.tsx`, `TenantProvider.tsx` — convenção de Context a seguir (createContext + Provider + hook que lança erro fora do Provider).
- Memória do projeto `project_alb_direct_path_routing.md` — ALB roteia `/personas/*` direto ao serviço, contornando o gateway; motivador da validação independente do ticket (não confiar só em `x-user-sub`).
