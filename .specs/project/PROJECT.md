# Aira Platform

**Visão:** SaaS que gera **personas sintéticas** e conduz **pesquisas qualitativas** assistidas por IA, ancoradas no conhecimento (documentos) de cada cliente via RAG. A plataforma cobre desde o briefing e a geração das personas até entrevistas, análise e exportação de relatórios.
**Para:** times de pesquisa, produto e marketing (clientes) operados e administrados pela MJV.
**Resolve:** substitui/acelera pesquisa qualitativa tradicional — cria públicos sintéticos representativos e extrai insights em horas, não semanas.

> _Atualizado 2026-07-10. Este documento descreve a plataforma como um todo; o módulo Admin (foco original deste arquivo) é hoje **um** dos módulos._

## Módulos

| Módulo | Responsabilidade | App(s) principal(is) | Maturidade |
|---|---|---|---|
| **Personas Sintéticas (Quali)** | Briefing → geração v3 de personas (demográfico/firmográfico/comportamental), ficha, grupos, PDF | `api-personas-sinteticas-quali` (FastAPI), `apps/web` | Em produção / evolução ativa |
| **Pesquisa Qualitativa (Research)** | Questionários por IA, entrevistas com as personas, análise, resultados e PDF por bloco | `api-personas-sinteticas-quali`, `apps/web` | Em produção / evolução ativa |
| **Conhecimento (RAG)** | Upload de documentos → extração → chunking → embeddings (Bedrock Titan v2) → pgvector com RLS | `api-app`, `rag-pipeline-aws` (Lambdas/Step Functions) | Funcional |
| **Admin** | Ciclo de vida de clientes, membros, planos, feature flags, consumo e auditoria | `api-app` (NestJS) | MVP (ondas 1–2 done; 3–5 spec) |
| **Auth** | Login local + Google SSO, JWT RS256 próprio, refresh rotativo, gateway trust | `api-auth` (NestJS), `api-gateway` | Em produção |

## Objetivos

- Gerar personas sintéticas **fiéis ao briefing** (atributos demográficos, firmográficos e comportamentais, inclusive **atributos custom** ponta-a-ponta) e reproduzíveis por grupo.
- Conduzir pesquisas qualitativas end-to-end: questionário por IA → entrevista → análise → relatório exportável.
- Ancorar geração e respostas no **conhecimento do cliente** via RAG com isolamento multi-tenant.
- Operar como SaaS multi-cliente: Admin MJV gerencia contas/planos/flags; Admin Cliente gerencia seus membros.
- Manter controle de acesso granular via **feature flags** (plano/cliente/grupo/membro).

## Perfis

| Perfil técnico | Nome no produto | Escopo |
|---|---|---|
| `mjv-admin` | Admin MJV | Gestão completa: clientes, membros, planos, feature flags, consumo, auditoria, migração |
| `customer-admin` | Admin Cliente | Gestão dos próprios membros, feature flags dos membros, status da conta, auditoria |
| `mjv-member` | Membro MJV | Visualização de clientes associados, membros e auditoria |
| `customer-member` | Membro do Cliente | Uso do produto (personas/research); sem permissão administrativa |

## Stack Técnica

**Monorepo:** Turborepo + pnpm 9 · Node 24 · TypeScript 5.9 (strict) · Python 3.11+

- **Frontend:** React 19 + Vite 6 + Tailwind CSS v4 + Radix/`@aira/ui` (`apps/web`)
- **API Gateway:** Fastify 5 — validação JWT (JWKS), rate-limit, CORS, proxy, bloqueio de rotas internas
- **api-app:** NestJS 10 + Clean Architecture/DDD + Prisma 7 — documentos, workspaces, uploads, indexação, admin
- **api-auth:** NestJS 10 — auth JWT RS256 própria + Google SSO + refresh rotativo (Redis)
- **api-personas-sinteticas-quali:** FastAPI (async) — geração de personas v3, entrevistas, questionários, análise
- **rag-pipeline-aws:** Lambdas Python + Step Functions — extração → chunking → embeddings → pgvector
- **Dados:** PostgreSQL 14+ (schema `personas` + core) · pgvector (RAG, RLS por `tenant_id`) · Redis 7 (cache/token) · S3 (documentos)
- **IA:** AWS Bedrock (Titan v2 embeddings; Nova/Claude LLM) · Anthropic e OpenAI/Azure (geração de personas, provider/modelo governados pelo Secret Manager)
- **Infra:** AWS ECS Fargate (runtime real de prod) · Secrets Manager · SES · CloudFront · CDK 2 (IaC) · LocalStack/kind (emulação local)
- **Testes:** Vitest (unit/e2e TS) · pytest (Python) · SuperTest (integração api-app) · @testing-library/react

## Escopo

**Em produção / evolução ativa:**
- Geração de personas sintéticas (briefing → ficha → grupos → PDF), incl. atributos custom
- Pesquisa qualitativa (questionário IA, entrevistas, análise, resultados, PDF)
- RAG de documentos do cliente (upload → embeddings → busca com RLS)
- Auth própria (login local + Google SSO) e gateway multi-tenant
- Admin ondas 1–2: gestão de conta do cliente e de membros (cliente + MJV)

**Planejado / spec escrita:**
- Admin ondas 3–5: feature flags, visualizações do membro MJV, consumo/auditoria funcional
- Cobrança e migração de personas/espaços entre clientes (condicionadas a **pós 01/06/2026**)

**Fora de escopo (v1):**
- Cobrança automatizada e faturamento completo (pós 01/06/2026)
- Autenticação própria no `api-personas` (hoje confia no gateway para validar JWT)

## Restrições e Contexto

- **Runtime real de prod é ECS Fargate**; configuração vem do secret `dev/aira/app` (não dos manifestos k8s/CDK do repo). O papel SSO grava no Secrets Manager mas é read-only para o ECS (redeploy via CLI indisponível).
- Isolamento multi-tenant depende de **RLS + `app.current_tenant_id`**; bypass do middleware expõe dados cross-tenant (risco alto monitorado).
- Feature flags são a principal ferramenta de controle de acesso granular; remoção de membros é sempre **soft delete**; trial é um plano com limite de dias.
- Campos mínimos para conta de cliente: `name`; para convite de membro: nome e e-mail.
- Admin Cliente só atribui `mjv-member`; Admin MJV atribui todas as roles.
