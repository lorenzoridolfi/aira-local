# Desenvolvimento local

> **Setup completo (passo a passo) está no [README.md](../README.md#setup-do-ambiente-local)** —
> este documento foca em detalhes que não cabem no README.

## Modelo geral

- **Infra local** (Postgres, Keycloak, **ministack**, Redis, Mailhog) sobe via
  `docker-compose`.
- **Recursos AWS em dev** são emulados pela [ministack](https://github.com/ministackorg/ministack)
  (porta 4566, drop-in compatível com a AWS) e provisionados via AWS SDK por
  [`scripts/dev/provision-aws.mjs`](../scripts/dev/provision-aws.mjs).
- **Recursos AWS em staging / prod** vêm do [CDK ministack](../infra/cdk)
  deployado em uma conta AWS real. Apps usam `AWS_ENDPOINT_URL` vazio nesses
  ambientes para falar com a AWS direta.
- **Apps** (`api-gateway`, `api-app`, `api-auth`, `api-personas-sinteticas-quali-legacy`, `web`)
  rodam diretamente no host em modo dev (sem container) — Dockerfiles de dev com
  hot-reload entrarão conforme demanda.

## ministack (AWS local)

A ministack é um emulador AWS leve (~270 MB, ~21 MB RAM em idle) que substitui
a LocalStack. Sobe pelo `docker-compose.yml` no serviço `ministack`.

**Cobertura atual em dev** (provisionada por
[`scripts/dev/provision-aws.mjs`](../scripts/dev/provision-aws.mjs)):

| Recurso | Detalhes |
|---|---|
| Buckets S3 | `aira-documents-local` (versioning + lifecycle abort-incomplete-mpu), `aira-assets-local`, `aira-exports-local` |
| Filas SQS | `sqs-events-local`, `sqs-ai-local`, `sqs-websocket-dispatch-local` (cada uma com DLQ + redrive `maxReceiveCount=3`) |
| Tabela DynamoDB | `websocket_connections` (HASH `connection_id`) |

**Pendentes** (cada US adiciona conforme demanda — alinhado com o backlog histórico):
- Lambdas: `ai-document`, `websocket-authorizer`, `websocket-dispatcher`
- Step Functions: arquivos em [`infra/stepfunctions/*.asl.json`](../infra/stepfunctions)

### Orquestração assíncrona de personas (SQS + 3 Lambdas)

Provisionada à parte, por
[`scripts/dev/provision-orchestration-local.mjs`](../scripts/dev/provision-orchestration-local.mjs):
fila `aira-orchestration-local` + DLQ, layers `aira-deps-local` e `aira-persona-domain-local`, as
funções `aira-orchestration-local`, `aira-persona-orchestration-local` e
`aira-persona-generate-local`, e o event source mapping da fila para a primeira.

```bash
docker compose up -d ministack redis
node scripts/dev/provision-orchestration-local.mjs           # 1ª vez (baixa as wheels)
node scripts/dev/provision-orchestration-local.mjs --skip-deps   # depois
```

Sem chave de LLM, suba o mock offline e reprovisione apontando para ele:

```bash
python3 scripts/dev/mock-llm-server.py --port 8099 &
OPENAI_BASE_URL=http://host.docker.internal:8099/v1 OPENAI_API_KEY=sk-mock \
  node scripts/dev/provision-orchestration-local.mjs --skip-deps
```

Depois disso, `POST /personas/orquestracao` na api-personas publica na fila de verdade e o job
completa (medido: 5 personas em ~2 s, com o fan-out concorrente). Com a api-personas de pé na
porta 8000, o callback de conclusão também roda e as personas caem no Postgres — medido em 27/08,
relatório em `.specs/features/personas-orquestracao-ministack/tasks.md` (T6).

O mock sabe sabotar a LLM, para exercitar o caminho de falha do fan-out:

```bash
python3 scripts/dev/mock-llm-server.py --port 8099 --falhar-a-cada 3       # falha TRANSITÓRIA
python3 scripts/dev/mock-llm-server.py --port 8099 --falhar-a-partir-de 8  # falha PERSISTENTE
```

A chamada de LOTE nunca é sacrificada (sem ela não nasce persona nenhuma, que é outro cenário).
⚠️ Medido: **nenhuma das duas derruba uma persona**. A transitória é absorvida pelo retry; a
persistente faz o `except` de `camada_psicografica.py` devolver blocos vazios, e a persona é
persistida **degradada** (8,4 KB contra 11,9 KB) enquanto o SSE reporta `falhas: 0`.

**Três armadilhas medidas nesta ministack** (3.0.0.dev), que explicam o formato do script:

| O que se espera | O que realmente acontece |
|---|---|
| Runtime `python3.13` | roda **Python 3.12.13** |
| Amazon Linux (glibc), como na AWS | **Alpine Linux 3.23 (musl)** — wheel `manylinux` não carrega; use `musllinux` |
| `boto3` já vem no runtime | **não vem** — precisa ir no layer, senão `No module named 'boto3'` |

O erro que a wheel errada produz é `ModuleNotFoundError: No module named
'pydantic_core._pydantic_core'`, que não menciona libc nenhuma e manda procurar no lugar errado.

Alternativa sem Docker: [`scripts/dev/test-persona-orchestration-e2e.py`](../scripts/dev/test-persona-orchestration-e2e.py)
encadeia as 3 lambdas num processo só (bom para debug; não mostra paralelismo).

**Comandos úteis** (precisam do `--endpoint-url`):

```bash
aws --endpoint-url=http://localhost:4566 s3 ls
aws --endpoint-url=http://localhost:4566 sqs list-queues
aws --endpoint-url=http://localhost:4566 dynamodb list-tables
curl http://localhost:4566/_ministack/health
```

## Keycloak — realm `aira`

O realm é importado automaticamente pelo container via `start-dev --import-realm`
a partir de [docker/keycloak/realm-aira.json](../docker/keycloak/realm-aira.json).
Nenhum passo manual na Admin UI é necessário.

**Clients provisionados:**

| Client           | Tipo         | Flow                       | Uso                                                                                  |
| ---------------- | ------------ | -------------------------- | ------------------------------------------------------------------------------------ |
| `aira-web`       | public       | Standard + PKCE S256       | SPA (`apps/web`), redirect `http://localhost:5173/*`                                 |
| `aira-auth`      | confidential | Direct Grants + Standard   | Backend `apps/api-auth` emite tokens (ROPC e Authorization Code Flow para SSO)       |
| `aira-gateway`   | confidential | Direct Grants + SAcc       | Backend `apps/api-gateway` valida JWT emitido por este client                        |
| `aira-admin-cli` | confidential | Service account            | Backend `apps/api-app` cria usuários e atualiza atributos via Admin REST             |

**Atributos customizados no token:** `tenant_id` e `app_role` são injetados no
access token de `aira-web` e `aira-gateway` via protocol mappers; o User Profile
declarativo aceita esses atributos (permissão de edit: `admin`).

**Token lifespan (realm + client `aira-web`):** access token 7 dias, refresh 30 dias.

**Secrets dos clients confidenciais** vêm das variáveis
`KEYCLOAK_CLIENT_SECRET`, `KEYCLOAK_GATEWAY_CLIENT_SECRET` e
`KEYCLOAK_ADMIN_CLIENT_SECRET` do `.env`. Em dev caem para `change-me-in-dev`
se não definidas.

**Pós-import:** `pnpm infra:bootstrap` roda
[`scripts/dev/configure-keycloak.mjs`](../scripts/dev/configure-keycloak.mjs),
que atribui a role composta `realm-admin` ao service account de
`aira-admin-cli` (passo que o `realm-aira.json` não cobre sozinho).

## Emular o EKS localmente (kind)

Para validar correções rodando os serviços como no EKS de staging (pods, services,
namespace `aira`, Job de migration), há um cluster [kind](https://kind.sigs.k8s.io)
local orquestrado por [`scripts/dev/eks-local.mjs`](../scripts/dev/eks-local.mjs) e o
overlay Kustomize em [`infra/k8s/local/`](../infra/k8s/local) (reusa os manifestos de
staging sem alterá-los).

| Comando | O que faz |
|---|---|
| `pnpm eks:local:up` | sobe o registry local, cria o cluster `aira-local`, builda as 4 imagens, faz push pro registry, aplica o overlay e roda a migration |
| `pnpm eks:local:images [svc...]` | rebuilda+empurra imagens pro registry (ex.: `pnpm eks:local:images api-app`) |
| `pnpm eks:local:apply` | re-aplica o overlay sem rebuildar |
| `pnpm eks:local:status` | pods/services/jobs do namespace `aira` |
| `pnpm eks:local:down` | remove o cluster (deps do compose permanecem) |

- **Pré-requisito:** `kind` no PATH. Nesta máquina o Homebrew está quebrado (macOS 26.5
  não suportado); instale o binário direto: `curl -fsSL -o /usr/local/bin/kind
  https://github.com/kubernetes-sigs/kind/releases/download/v0.31.0/kind-darwin-amd64
  && chmod +x /usr/local/bin/kind`.
- **Dependências** (Postgres/Keycloak/Redis/Mailhog/ministack) continuam no
  docker-compose; os pods as acessam via `host.docker.internal`.
- **ECR emulado:** um registry local (`registry:2` em `kind-registry:5000`) substitui o
  ECR — a ministack só emula o control-plane do ECR, não o data-plane do Docker Registry.
  O containerd do kind espelha o hostname do ECR para esse registry (`config_path` +
  `hosts.toml`), então os manifestos seguem apontando para o ECR sem alteração.
- **Acesso:** o api-gateway é exposto via NodePort 30080 → `http://localhost:8088`.
- **Fidelidade funcional:** sem Ingress/ALB, sem IRSA real (creds AWS via env `test/test`
  apontando para a ministack), Keycloak fora do cluster. Ver
  [`.specs/features/emular-eks-local/design.md`](../.specs/features/emular-eks-local/design.md).

## Próximos passos da stack local

Quando houver demanda (tracked no [plano de execução](./backlog_fase1_mvp_aira.md)):

1. `Dockerfile.dev` por app com hot-reload + containers no compose.
2. Provisionamento de Lambdas e Step Functions na ministack via SDK
   (`scripts/dev/provision-aws.mjs`).
3. Smoke E2E em `e2e/local.spec.ts`.
