# Emular EKS localmente (kind)

> Escopo: **Large** · Fidelidade: **funcional** · Decidido com o usuário em 2026-05-31.

## Spec (WHAT)

**Objetivo:** dar certeza de que o ambiente local emula o uso do EKS — rodar os
serviços da plataforma num Kubernetes real local, com a mesma topologia do cluster
EKS `aira-staging`, para validar correções de codificação antes do deploy.

**Requisitos:**
- **EML-01** — Um cluster Kubernetes local (`kind`) chamado `aira-local`.
- **EML-02** — Os 4 serviços de backend rodando como Deployments/Services no namespace
  `aira`, a partir dos manifestos de `infra/k8s/` (api-gateway, api-app, api-auth, api-personas).
- **EML-03** — Imagens construídas localmente pelos Dockerfiles existentes e servidas
  por um registry local que **emula o ECR** (build → push → pull real).
- **EML-04** — Pods alcançam as dependências do docker-compose (Postgres, Keycloak,
  Redis, Mailhog, ministack) via `host.docker.internal`.
- **EML-05** — Job de migration (`prisma migrate deploy`) executado no cluster.
- **EML-06** — api-gateway acessível do host (`http://localhost:8088`).
- **EML-07** — Manifestos de staging (`infra/k8s/*.yaml`) permanecem intactos; o local
  vive num overlay Kustomize (`infra/k8s/local/`).

**Fora de escopo (decisão "funcional"):** Ingress/ALB, IRSA real, réplicas, SPOT nodes,
Keycloak como pod (fica no compose).

## Design (HOW)

| Componente | Decisão |
|---|---|
| Distro k8s local | `kind` (Kubernetes-in-Docker) — padrão, leve, Docker-based |
| Rede pods→host | `host.docker.internal` (Docker Desktop/Mac) |
| Imagens / ECR | Registry local `registry:2` (`kind-registry:5000`) emula o ECR. Build → `docker push localhost:5000/aira/*:latest`. O containerd do kind espelha o hostname do ECR (`465004565677.dkr.ecr…`) p/ esse registry via `hosts.toml` (`config_path`), então os manifestos referenciam o ECR sem alteração |
| Config | Overlay Kustomize reusa base de staging + patches (imagens, env, NodePort) |
| Exposição gateway | NodePort 30080 + `extraPortMappings` do kind → `localhost:8088` |
| Keycloak/Postgres/Redis/ministack | Permanecem no docker-compose |
| Orquestração | `scripts/dev/eks-local.mjs` + scripts `eks:local:*` no package.json |

**JWT:** o api-gateway valida via `get-jwks` buscando JWKS de `KEYCLOAK_BASE_URL`;
`@fastify/jwt` não força `iss` (sem `allowedIss`), então `host.docker.internal:8080`
(mesmo Keycloak do compose) valida o token sem mismatch de issuer.

## Tasks

- [x] **T1** — Artefatos do overlay (`infra/k8s/local/`): kind-cluster, kustomization,
  local-config, patches.
- [x] **T2** — Orquestrador `scripts/dev/eks-local.mjs` + scripts npm.
- [x] **T3** — Instalar `kind` v0.31.0 (binário direto — brew quebrado na máquina).
- [x] **T4** — Render com `kubectl kustomize --load-restrictor LoadRestrictionsNone` ok.
- [x] **T5** — `pnpm eks:local:up`: cluster criado, 4 imagens buildadas/carregadas, overlay aplicado, migration `Complete`.
- [x] **T6** — Verificado: 4 pods `Running 1/1`, `aira-migrate Complete`, `GET localhost:8088/health` → 200, rota protegida → 401.
- [x] **T7** — Documentado em docs/local-dev.md (overlay tem comentários auto-explicativos).

## Caveats conhecidos
- RAM Docker ~8GB é o teto (4 pods Node + kind ≈ 2–3GB sobre o compose).
- Build inicial das 4 imagens leva alguns minutos.
- Migration usa `pnpm dlx prisma` → requer egress ao registry npm.
- E-mail aponta para o Mailhog local; AWS via ministack (creds `test/test`).
