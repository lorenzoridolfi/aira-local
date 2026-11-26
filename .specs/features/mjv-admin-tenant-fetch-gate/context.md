# mjv-admin-tenant-fetch-gate — Decisões de contexto

Áreas cinzentas levantadas na revisão de 03/09/2026 e decididas pelo autor da
feature. Cada uma muda o conjunto de requisitos; ficam aqui para que a spec não
precise reabri-las.

## D1 — O gate vale só para `mjv-admin`

**Decisão**: apenas `app_role === 'mjv-admin'`. O `mjv-member` mantém o
comportamento atual.

**Por quê**: é o papel do enunciado. O `mjv-member` também tem fallback de
customer no backend (`customer_default_mjv`), então ele continua vendo dados de
um cliente que não escolheu — dívida conhecida, não desta feature.

**Consequência a vigiar**: `useCanUseFeature` já nega a chave `workspaces` para
`startsWith('mjv-')` sem cliente (`apps/web/src/providers/AuthProvider.tsx:445`).
A feature passa a ter DUAS regras de escopo diferente no mesmo produto. Quem
mexer no gate depois precisa saber que a divergência é deliberada, não descuido.

## D2 — A resolução de customer no `api-app` entra no escopo

**Decisão**: o `api-app` passa a resolver o cliente selecionado. Sem isso a
metade "buscar os dados do cliente selecionado" não existe para Espaços.

**Por quê**: hoje o `WorkspacesController` lê só `@Headers('x-tenant-id')`
(`apps/api-app/src/presentation/workspaces/workspaces.controller.ts:62`), que o
gateway injeta do claim `tenant_id`
(`apps/api-gateway/src/plugins/auth.helpers.ts:163`). `x-customer-id` não é lido
por serviço NestJS nenhum. Mandar o header do front sem essa mudança produz um
header inerte: a tela recarrega e devolve os mesmos espaços de antes.

**Referência de desenho**: a assimetria documentada e testada em
`apps/api-personas-sinteticas-quali/src/personas_sinteticas_quali/adapters/http/auth.py:78-135`.
O `api-app` a replica **só no degrau do `mjv-admin`** — o `mjv-member` fica
fail-closed no próprio tenant, por coerência com D1 e pelo motivo técnico em
`design.md` TD-2.

## D3 — O corpus global do AI squad não é gateado

**Decisão**: o gate do AI squad cobre só o que é escopado por tenant — as
sessões. Catálogo, perfis e squads da biblioteca continuam carregando sem
cliente selecionado.

**Por quê**: são corpus global (`crew_*`), iguais para todos os clientes.
Bloqueá-los deixaria Canvas, Triagem e Biblioteca vazios para o `mjv-admin` sem
nenhum ganho de isolamento — custo de UI sem contrapartida de privacidade.
