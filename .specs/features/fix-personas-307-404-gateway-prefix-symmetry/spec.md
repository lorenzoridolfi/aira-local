# Fix: 307/404 em /api/personas/* na AWS (simetria de prefixo gateway↔backend)

## Contexto

Na conta AIRA-DEV (ECS `Aira-Cluster`, ALB público `loadBalancer01`), ao carregar
`https://aira-plataform.mjvmobile.com.br/quali` o front chama:

- `GET /api/personas/grupos`
- `GET /api/personas`
- `GET /api/personas/entrevistas`

Todas falham em produção (307 ou 404). **Local funciona**.

## Diagnóstico (provado empiricamente — probes no ALB real + leitura do secret)

Secret `dev/aira/app`: `API_PERSONAS_URL=https://aira-plataform-gateway.mjvmobile.com.br/personas`
(aponta para o **próprio ALB público** = hairpin), `GATEWAY_BASE_PATH=/api`.

Cadeia do erro (usuário autenticado):

1. **`/api/personas/grupos` e `/api/personas/entrevistas` → 404.**
   Gateway (`apps/api-gateway/src/app.ts:174-183`) usa `prefix:'/personas'` + **`rewritePrefix:''`**,
   removendo o `/personas`. O upstream é o ALB público (hairpin), então o gateway reenvia
   `/grupos` / `/entrevistas` ao ALB. O ALB **só tem regra para `/personas/*`** — não há regra
   para `/grupos` → 404. Probe direto: `GET /grupos` no ALB → **404**.

2. **`/api/personas` (bare) → 307 para `http://...`.**
   `uvicorn` no `entrypoint.sh` roda **sem `--proxy-headers`** → redirects geram `Location`
   absoluto com esquema `http://` (mixed-content, bloqueado/loop no browser). Probe direto:
   `GET /personas` → **307 → http://.../personas**. Agravado pela rota de listagem estar em
   `@router.get("/")` (trailing-slash → redirect).

3. **Backend monta os routers de negócio na RAIZ** (`main.py:49-54`, routers sem `prefix=`):
   serve `GET /grupos`, `GET /` (lista), `GET /entrevistas`, etc. — não `/personas/...`.
   Probe direto: `GET /personas/grupos` no ALB → **404** (backend não tem essa rota).

**Por que local funciona:** local `API_PERSONAS_URL=http://localhost:8000` (sem ALB/hairpin).
O gateway tira `/personas` → reenvia `/grupos` direto ao backend-raiz → casa. O segundo hop pelo
ALB (que só roteia `/personas/*`) só existe em produção.

**Assimetria-chave:** o proxy de `auth` funciona porque usa `rewritePrefix:'/auth'` (mantém o
prefixo) e o api-auth serve sob `/auth`. A composição do `@fastify/http-proxy` resolve o path
reescrito como absoluto (descarta o path do `upstream`), então manter o prefixo entrega
`https://host/personas/...` ao ALB → regra `/personas/*` → backend. Personas precisa do mesmo padrão.

Refs de memória: [[project_personas_307_hairpin]], [[project_alb_direct_path_routing]],
[[project_gateway_base_path_api]], [[project_personas_real_source_dir]].

## Decisão (aprovada pelo usuário)

**Fix simétrico no código** (igual ao auth). Sem mexer no secret nem no ALB. Faz local e prod
ficarem idênticos: ambos entregam `/personas/*` ao backend.

## Requisitos

- **R1** — O api-gateway DEVE manter o prefixo `/personas` ao proxiar para o api-personas
  (`rewritePrefix:'/personas'`), simétrico ao proxy de `/auth`.
- **R2** — O backend api-personas DEVE servir os routers de negócio sob o prefixo `/personas`
  (`/personas/grupos`, `/personas/entrevistas`, `/personas/settings`, `/personas/{persona_id}`, …),
  mantendo a ordem de registro (curinga `/{persona_id}` por último).
- **R3** — A listagem de personas DEVE responder em `GET /personas` **sem** redirect 307
  (rota `@router.get("")` / `@router.post("")` em vez de `"/"`).
- **R4** — O `health.router` DEVE continuar exposto na raiz (`/health`) para o health-check do
  target group do ALB, **e** sob `/personas/health` para o readiness agregado do gateway (aditivo).
- **R5** — O `uvicorn` DEVE rodar com `--proxy-headers --forwarded-allow-ips='*'` para não fazer
  downgrade de esquema (https→http) em redirects.
- **R6** — Os testes (pytest do backend; specs do gateway) DEVEM ser realinhados aos novos paths
  e passar.
- **R7 (deploy)** — Gateway e personas DEVEM ser deployados juntos (mesmo MR, monorepo). Entre os
  dois deploys, o estado é transitoriamente quebrado (mas prod já está quebrado hoje — sem regressão).

## Fora de escopo

- Remover o hairpin via Service Connect/Cloud Map ou strip no ALB (opção de infra, não escolhida).
- Adicionar CORSMiddleware no backend (todo tráfego real passa pelo gateway, que injeta CORS).
- Pinar `starlette` no requirements (build não-reprodutível — anotar como dívida, não bloqueia).

## Critério de aceite

Em produção, autenticado: `GET /api/personas` → 200 (sem 307), `GET /api/personas/grupos` → 200,
`GET /api/personas/entrevistas` → 200. Local continua 200 nos mesmos endpoints. Health-check do
target group (`GET /health`) e readiness do gateway (`/personas/health/ready`) seguem 200.
