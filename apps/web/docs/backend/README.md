# Backend — handoff docs

Documentação de backend do Aira sandbox. Organizada para dois públicos: (a) devs implementando features do MVP e (b) PM/arquitetos tomando decisões de escopo/stack.

---

## Estado atual (2026-04-24)

- **Backend canônico:** `new-ux-ui/backend/` (FastAPI, porta 5802). Já implementa: chat contextual SSE, RAG (canais A/B), templates markdown, metadados shallow de qualis, workspaces (CRUD), sources (CRUD), focus, creations, insights, jobs, health. Consumido pelo frontend via `src/features/workspaces/services/chat-service.ts`.
- **Backend legacy:** `aira-personas-back-main/` (porta 5801). Ainda presente em disco mas **não consumido pelo frontend**. Sunset registrado como intenção (ver `plano-estrategico-backend.md §Decisão 3`), proposto 30 dias após piloto do Plano 01+04.
- **Cobertura real:** ~15% do MVP (chat+RAG). Os outros 85% (geração de personas, pesquisa quali, síntese, library, members/slots) operam em mocks no frontend e precisam ser implementados conforme `plans/01-10`.
- **Stack-alvo:** Postgres + jsonb (Alembic), Instructor + BAML para structured outputs, Temporal para jobs duráveis, LiteLLM como router LLM, Langfuse para observability, DeepEval/Evidently + golden Nemotron para eval, DSPy/GEPA para otimização de prompts. Detalhes em `plano-estrategico-backend.md`.

---

## Como ler

### Trilha 1 — "Novo no projeto, quero entender o panorama"

1. Este `README` (5 min).
2. [`../review/Aira_2.0_MVP_reviewed.md`](../review/Aira_2.0_MVP_reviewed.md) — RNs, user stories, matriz de permissões (15 min).
3. [`plano-estrategico-backend.md`](plano-estrategico-backend.md) — stack, fases, decisões (15 min).
4. [`engenharia-reversa-backend.md §1-§2`](engenharia-reversa-backend.md) — arquitetura atual vs alvo (10 min).

### Trilha 2 — "Vou implementar geração de personas"

1. [`plans/01-persona-generation-pipeline.md`](plans/01-persona-generation-pipeline.md) — plano detalhado.
2. [`engenharia-reversa-backend.md §3-§4`](engenharia-reversa-backend.md) — shapes, ranges, vocabulários controlados, regras R1-R10.
3. [`prompts.md`](prompts.md) — prompts do pipeline legacy 5 camadas (referência a portar).
4. [`schemas.md §4-§5`](schemas.md) — contrato `PersonaGroup` / `PersonaProfile`.
5. [`routes-map.md §5`](routes-map.md) — rotas de `/persona-groups` e `/personas`.

### Trilha 3 — "Vou implementar pesquisa quali"

1. [`plans/04-interview-synthesis-pipeline.md`](plans/04-interview-synthesis-pipeline.md) — pipeline de síntese.
2. [`plans/03-questionnaire-persistence.md`](plans/03-questionnaire-persistence.md) — persistência de questionários.
3. [`schemas.md §6-§7`](schemas.md) — `EntrevistaResultado` (com `SinteseGeral`), `QuestionnaireBlock`, `Template`.
4. [`flows.md §4`](flows.md) — fluxo ponta-a-ponta (templates prontos e "Outros").
5. [`routes-map.md §6`](routes-map.md) — rotas de `/quali-research` e `/quali/templates`.

### Trilha 4 — "Vou implementar chat global + citações clicáveis + multi-tenant"

1. [`integracao-backend-mvp-criticos.md`](integracao-backend-mvp-criticos.md) — plano das 4 RNs críticas (RN-C01/02, RN-E06, RN-A01, RN-A04). Inclui ordem por dependência: multi-tenant primeiro.
2. [`flows.md §2`](flows.md) — contrato SSE do chat contextual (único caminho HTTP vivo hoje).
3. [`routes-map.md §3-§4`](routes-map.md) — chat contextual e global.

### Trilha 5 — "Preciso do contrato HTTP rápido"

- [`routes-map.md`](routes-map.md) — 60+ rotas por feature com status ✅/🟨/🆕.
- [`schemas.md`](schemas.md) — entidades canônicas com exemplos JSON.

---

## Arquivos

| Arquivo | O que é | Tamanho |
|---|---|---|
| [`plano-estrategico-backend.md`](plano-estrategico-backend.md) | Roadmap + stack + 15 decisões pendentes (§10) + índice dos planos | ~380 linhas |
| [`engenharia-reversa-backend.md`](engenharia-reversa-backend.md) | Mapa semântico profundo a partir dos mocks (shapes, ranges observáveis, frameworks acadêmicos, regras R1-R10) | ~875 linhas |
| [`integracao-backend-mvp-criticos.md`](integracao-backend-mvp-criticos.md) | Plano das 4 RNs críticas (chat global, citações, SSO, multi-tenant) | ~375 linhas |
| [`routes-map.md`](routes-map.md) | API-spec enxuta por feature (método, path, body, response, status) | ~270 linhas |
| [`schemas.md`](schemas.md) | Entidades canônicas (incluindo `SinteseGeral`) com exemplo JSON e divergências vs legado | ~655 linhas |
| [`flows.md`](flows.md) | Cinco fluxos ponta-a-ponta (FE → HTTP → backend → resposta) | ~215 linhas |
| [`prompts.md`](prompts.md) | Prompts das 5 camadas de geração de personas (pipeline legado) | ~345 linhas |
| [`plans/`](plans/) | 10 planos de implementação P0/P1/P2 — ver [`plans/README.md`](plans/README.md) | 10 arquivos |
| [`archive/backend-review.md`](archive/backend-review.md) | Referência histórica do backend legado (rotas, schemas, gap de "Objetivo") | ~220 linhas |

---

## Legenda de status (padrão em todos os docs)

| Símbolo | Significado |
|---|---|
| ✅ | Pronto/implementado e consumível |
| 🟨 | Parcial — existe mas precisa de ajuste (escopo, payload, multi-tenant) |
| 🆕 | A criar — não existe no backend atual |
| ❌ | Divergente/faltando (usado em auditorias) |
| ⚠️ | Não-verificável ou decisão pendente |
| 🔁 | Trecho revisto/corrigido em 2026-04-24 |
| ⏳ | Pendente (decisão ou execução) |

Prioridade de planos: **P0** (bloqueia MVP) · **P1** (alto impacto) · **P2** (polish).

---

## Decisões abertas que bloqueiam execução

Resumo das 3 decisões críticas (lista completa de 15 itens em [`plano-estrategico-backend.md §10`](plano-estrategico-backend.md)):

1. **Provedor LLM + orçamento mensal** — bloqueia Planos 01, 04 e 10. Sugestão: Anthropic primário (Sonnet 4.6 + Haiku 4.5), OpenAI fallback. Teto US$300 sandbox / US$1.500 piloto.
2. **Dono do eval + golden humano** — bloqueia Plano 08. Sugestão: 30 personas curadas no primeiro sprint.
3. **Sunset do legacy `aira-personas-back-main`** — não bloqueia execução (frontend não consome), mas precisa data. Sugestão: 30 dias após piloto do Plano 01+04.
