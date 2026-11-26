# ai-squad-engine-migration — Context (decisões do usuário)

Áreas cinzentas resolvidas na fase de discussão (2026-07-17). Estas decisões são a base
da spec/design/tasks e não devem ser re-litigadas.

## D1 — Persistência: **Conformidade estrutural** (não portar para Postgres)
Manter os adapters de persistência do motor — filesystem para artefatos de fase e SQLite
para checkpoints do LangGraph — como adapters outbound legítimos sob `adapters/persistence/`.
"Manter fielmente a arquitetura do api-ai-squad" refere-se ao **padrão/convenções**
(src-flat, nomes de camadas, ports Protocol, DI/composition root, config, error handling,
testes, packaging), **não** à tecnologia de banco. Forçar Postgres exigiria reescrever o
serde de checkpoint do LangGraph (acoplado ao `SqliteSaver` + allowlist manual de módulos
de estado) — reescrita grande, arriscada, que muda comportamento de runtime. Troca
SQLite→Postgres fica como passo futuro (é só trocar o adapter).

## D2 — Scaffold Squad/Agent atual: **Substituir pelo motor**
O CRUD Squad/Agent existente em `api-ai-squad` era um slice vertical placeholder. O serviço
passa a **ser** o motor de orquestração reestruturado nas convenções do api-ai-squad. Remover:
domain entities/errors Squad/Agent, `application/squad_service.py`, camada SQLAlchemy
(`models/mappers/repositories/unit_of_work/database`), `ports/repositories.py` +
`ports/unit_of_work.py`, `adapters/http/routes/squad.py` (CRUD) + schemas CRUD, e `alembic/`.

## D3 — Superfície inbound: **Só HTTP (SSE)**
Migrar o adapter inbound HTTP (fluxo SSE `analyze → select-squad → plan → resume` +
`deliverable` + `health`). **Descartar a CLI** (typer/rich) — o api-ai-squad só expõe HTTP.
O SSE é inerente ao motor e permanece.

## D4 — Corpus de conteúdo: **Código-apenas**
Migrar só o **código** do motor. O content package (`CREW_CONTENT`: `library/`, teams,
recipes, agents, knowledge) + `config.yaml` (`CREW_CONFIG`) **não estão no repositório** e
ficam **fora deste escopo** (provisionados depois via env). Verificação = import/boot da app
+ testes unit de wiring (o motor sobe e amarra os ports sem tocar em LLM real nem no corpus).
Verificação de sessão real fica para quando o corpus for provisionado.

## D5 — Fonte NÃO é apagada (diretiva explícita do usuário)
`apps/api-personas-sinteticas-quali/src/ai_squad/` **permanece intocada** onde está. A
migração é, na prática, uma **cópia + reestruturação** para `apps/api-ai-squad/`. O source
segue dormante (untracked, sem uso, zero acoplamento com o host).

## Decisões-padrão de estrutura (propostas, vetáveis na aprovação)
- **Roteamento**: rotas do motor (`/sessions/*`, health informativo) montadas sob o prefixo
  **`/squad`**, preservando o proxy do gateway já existente (`/squad`→api-ai-squad) sem
  alterá-lo. `/health` (liveness) e `/health/ready` (readiness) ficam na **raiz** para
  ALB/gateway.
- **Namespace**: strip do prefixo `app.` → src-flat (`from domain…`, `from ports…`,
  `from application…`, `from adapters.…`), casando o layout achatado do api-ai-squad
  (`sources=["src"]`, `pythonpath=["src"]`).
- **Flatten adapters**: `adapters/inbound/http` → `adapters/http`; `adapters/outbound/db`
  → `adapters/persistence`; demais `adapters/outbound/{clients,config,content,runtime,templates,tokenizer}`
  → `adapters/{…}` (sem o nível `outbound`).
