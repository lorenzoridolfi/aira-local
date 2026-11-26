# Plano estratégico de evolução do backend Aira

> **Escopo:** estratégia de modernização do backend de personas sintéticas do Aira (sandbox), endereçando os gaps de qualidade de dados, coerência psicométrica e observabilidade identificados em `engenharia-reversa-backend.md §10`.
>
> **Posição estratégica adotada:** consolidar tudo em `new-ux-ui/backend/` (a refatoração FastAPI moderna, porta 5802), portando o pipeline de 5 camadas que já rodou em `aira-personas-back-main` (legacy, porta 5801) com modernização agressiva de stack. Nem rewrite puro, nem manutenção pura — o sandbox permite escolher o melhor de cada lado.
>
> **Última atualização:** 2026-04-24.
>
> 🔁 **Status da Decisão 3 (sunset do legacy):** ⏳ **pendente** — folder `D:/Git/aira-sandbox/aira-personas-back-main/` ainda está presente em disco. Frontend atual não consome nenhuma rota do legacy; sunset registrado como intenção, a ser executado após piloto do Plano 01+04. Ver §10 (Decisão 3) para detalhes.

---

## 1. Sumário executivo

O Aira tem três famílias de outputs (personas, questionários, sínteses de entrevista) hoje distribuídos entre dois backends Python paralelos com contratos divergentes. O frontend já consome dados mockados ricos — o desafio não é "construir features", é **fechar o ciclo input → output com qualidade comprovável**: personas com OCEAN coerente, anti-valores espelhando valores, timeline referenciando o briefing, sínteses representativas com cobertura ≥80% das respostas individuais.

Sem um eval harness de primeira classe, qualquer ajuste de prompt regride qualidade às escuras. Sem observability versionada por prompt, não há como atribuir um output ruim a uma decisão de engenharia. **Esses dois — eval e observability — são fundações, não polish de fim de roadmap.**

A decisão arquitetural-mãe deste plano é portar o pipeline funcional do legacy para o backend novo numa stack moderna que torne **a qualidade observável e reprodutível desde o dia 1**:

- **Postgres + jsonb** (substitui SQLite legacy) com Alembic.
- **Instructor + BAML** para structured outputs com retry validado.
- **Temporal Python SDK** para jobs duráveis (sobrevive a crash mid-pipeline).
- **LiteLLM** como router task-based (Sonnet 4.6 para narrativa, Haiku 4.5/gpt-4o-mini para tarefas determinísticas).
- **Langfuse** self-hosted para tracing + prompt versioning + A/B + datasets de eval em um único produto.
- **DeepEval + Evidently** + LLM-as-judge calibrado contra **Nemotron-Personas-Brazil** (golden PT-BR alinhado ao IBGE).
- **DSPy + GEPA** (ICLR 2026) para otimização eval-driven dos prompts críticos.

Custo esperado por geração de grupo (10 personas + síntese de entrevista) com routing+cache otimizado: **~US$1/run** vs. ~US$5 sem otimização (ganho ~75%).

---

## 2. Roadmap em fases

### Fase 0 — Fundações (semanas 1-2)
**Critério de saída:** dá para rodar 1 persona end-to-end com trace observável e schema validado.

- Migrar SQLite → Postgres + Alembic.
- Plugar Langfuse (cloud free tier, 1M spans/mês cobre meses) + LiteLLM como gateway único.
- Adotar Instructor para todas as chamadas LLM existentes do `chat_service.py`.
- Reconciliar slugs de template frontend↔backend (P0-02).
- Unificar `persona_id` como string UUID em todos os contratos (P1-07).

### Fase 1 — Vertical slice de geração (semanas 3-5)
**Critério de saída:** dá para gerar 1 grupo de 4 personas via UI, com persistência, validação de schema e trace por persona no Langfuse.

- Pipeline de geração (P0-01) com esqueleto demográfico ABEP pré-sorteado + Verbalized Sampling.
- Jobs assíncronos via Temporal (P1-09 dependência infra) com SSE de progresso para o frontend.
- Persistência das 5 camadas como jsonb.
- Eval mínimo no CI: KS-test demográfico + matriz correlação OCEAN (P1-08 v0).

### Fase 2 — Síntese e questionários (semanas 6-8)
**Critério de saída:** dá para rodar entrevista qualitativa completa com síntese auditável.

- Persistência de questionários por grupo (P0-03).
- Pipeline de síntese de entrevista (P0-04) com cobertura ≥80% e citações dedup por persona.
- Atributos AI-generated com vocabulário controlado (P1-06).
- Hidratação do `ReviewContext` via backend (P1-05) — F5-resilient.

### Fase 3 — Qualidade observável (semanas 9-11)
**Critério de saída:** PR muda prompt → CI roda eval → falha se score cai >5% vs baseline.

- Eval harness completo (P1-08): DeepEval + Evidently + golden Nemotron + LLM-as-judge multi-modelo calibrado.
- Prompt versioning (P-NEW-09): Langfuse prompts + DSPy/GEPA optimizer para os 3 prompts críticos (persona narrative, block synthesis, attribute suggestion).
- Custo+quality dashboards no Langfuse com alertas.

### Fase 4 — Otimização (semanas 12+)
- Prompt caching estruturado (P-NEW-10): hit rate >90% no system+schema+guide.
- Export server-side (P2).
- Insight extraction ampliado para entrevistas.

---

## 3. Índice de planos detalhados

### P0 — Críticos (sem isso, produto não existe)

| # | Plano | Foco |
|---|---|---|
| 01 | [Pipeline de geração de personas](plans/01-persona-generation-pipeline.md) | Pipeline LLM 5-camadas com structured outputs + anti-mode-collapse + validação psicométrica |
| 02 | [Reconciliação de templates de pesquisa](plans/02-template-reconciliation.md) | Slugs canônicos FE↔BE + servidor de templates como fonte única |
| 03 | [Persistência de questionários por grupo](plans/03-questionnaire-persistence.md) | Modelo Postgres + endpoints CRUD + sincronização com `ReviewContext` |
| 04 | [Pipeline de síntese de entrevista](plans/04-interview-synthesis-pipeline.md) | Agregação por pergunta + síntese de blocos + seleção de citações representativas |

### P1 — Altos (UX/qualidade degradada sem)

| # | Plano | Foco |
|---|---|---|
| 05 | [Hidratação do ReviewContext via backend](plans/05-state-hydration-from-backend.md) | F5-resilient state + guard routes + sync bidirecional |
| 06 | [Sugestão de atributos AI](plans/06-ai-attribute-suggestions.md) | Atributos AI-generated com vocabulário controlado e validação |
| 07 | [Unificação de tipos persona_id](plans/07-persona-id-unification.md) | UUID string em toda API + migração faseada do contrato |
| 08 | [Eval harness first-class](plans/08-eval-harness.md) | DeepEval + Evidently + Nemotron-Brasil + LLM-as-judge multi-modelo + CI gates |

### Novos gaps identificados na pesquisa (não estavam na §10)

| # | Plano | Foco |
|---|---|---|
| 09 | [Observability + prompt versioning](plans/09-observability-prompt-versioning.md) | Langfuse self-hosted + DSPy/GEPA + prompt registry versionado em git |
| 10 | [LLM routing + cache estruturado](plans/10-llm-routing-and-caching.md) | LiteLLM task-based + cache layout 3-camadas + retry/rate-limit + custo monitorado |

---

## 4. Matriz custo × valor

| Plano | Esforço (sem-dev) | Valor | Risco se adiar | ROI |
|---|---|---|---|---|
| 01 Persona generation | 3 sem | P0 — produto não existe sem | Bloqueia tudo | ⭐⭐⭐⭐⭐ |
| 02 Template reconciliation | 0.5 sem | P0 — onboard quebrado | Erro silencioso ao gerar | ⭐⭐⭐⭐ |
| 03 Questionnaire persistence | 1 sem | P0 — síntese depende | Bloqueia P0-04 | ⭐⭐⭐⭐ |
| 04 Interview synthesis | 2 sem | P0 — entrega valor MVP | Sem síntese, sem produto | ⭐⭐⭐⭐⭐ |
| 05 State hydration | 1 sem | P1 — F5 derruba estudo | Frustra primeiros usuários | ⭐⭐⭐ |
| 06 AI attributes | 1.5 sem | P1 — diferencial vs custom | Briefings genéricos | ⭐⭐⭐ |
| 07 persona_id unification | 0.5 sem | P1 — débito técnico | Bug latente | ⭐⭐⭐⭐ |
| 08 Eval harness | 2 sem | P1 — qualidade opaca | Regressão silenciosa em prod | ⭐⭐⭐⭐⭐ |
| 09 Observability + prompts | 1 sem | NOVO — sem isso, eval é cego | Não dá para investigar regressão | ⭐⭐⭐⭐⭐ |
| 10 Routing + cache | 1 sem | NOVO — corta custo 75% | Operação cara desde V1 | ⭐⭐⭐⭐ |

**Top-5 por ROI**: 01, 04, 08, 09, 02. Esses cinco entregam o "MVP com qualidade observável".

---

## 5. Stack tecnológica recomendada (justificada)

| Camada | Tecnologia | Por quê (vs. alternativa) |
|---|---|---|
| **API** | FastAPI 0.115+ | Já adotado, ecosystem maduro, async-first, typed via Pydantic v2 |
| **Persistência** | **Postgres 16 + jsonb** + Alembic | jsonb cobre os campos ricos (narrativa, axiomas) sem ORM mapping; SQLite legacy não escala |
| **ORM** | SQLModel (FastAPI-native) | Pydantic v2 nativo, typed, evita mismatch entre schema API e DB |
| **Structured outputs** | **Instructor** (default) + **BAML** (fallback resiliente) | Instructor = 3M dl/mês, retry com feedback. BAML = parser tolerante a CoT/markdown, resolve falhas de payload de 3.5k chars |
| **LLM router** | **LiteLLM** (OSS, self-host) | 100+ providers, OpenAI-compatible, fallback nativo. Portkey é pago; OpenRouter é vendor cloud |
| **Modelos** | Sonnet 4.6 (narrativa+síntese), Haiku 4.5 ou gpt-4o-mini (OCEAN, agregação), rotação Sonnet↔gpt-4.1 (judge) | Routing task-based reduz custo 75% sem perda em qualidade narrativa |
| **Prompt cache** | Anthropic 5min TTL + OpenAI automatic | Layout `[system+schema+guide cached] + [persona variável]` → hit rate >90% |
| **Jobs assíncronos** | **Temporal Python SDK** | Durable execution = sobrevive crash sem desperdiçar tokens já gastos. Fan-out/fan-in idiomático com `asyncio.gather`. ARQ está em maintenance mode |
| **SSE streaming** | FastAPI `EventSourceResponse` + Redis pub/sub keyed por job_id | Padrão mais leve que WebSocket, auto-reconnect built-in. Worker publica progresso, FastAPI reencaminha |
| **Rate limit/retry** | tenacity (`wait_random_exponential`) + aiolimiter (token bucket por provider) | Anthropic 30 RPM = bucket explícito; tenacity cobre 429/timeout |
| **Observability** | **Langfuse self-hosted** (MIT) | Único que combina trace + prompt versioning + A/B + dataset experiments num produto. Free tier cobre meses. OTLP-compatible (lock-in baixo) |
| **Eval harness** | **DeepEval** (CI) + **Evidently** (drift estatístico) + **DSPy/GEPA** (otimização) | DeepEval pytest-native + GEval rubrics PT-BR; Evidently para distribuições demográficas vs IBGE |
| **Golden dataset** | **Nemotron-Personas-Brazil** (HuggingFace, NVIDIA, IBGE-aligned) | Único dataset PT-BR público de personas com alinhamento demográfico. Ancorar eval contra ele |
| **Prompt-as-program** | **DSPy + GEPA optimizer** (ICLR 2026) | Bate MIPROv2 em +10% com 35× menos rollouts; vale para os 3 prompts críticos do pipeline |
| **Embeddings (dedup)** | OpenAI `text-embedding-3-small` ou Cohere multilingual | Dedup semântica de personas dentro de grupo (cosine > 0.85 → descarta) |
| **Tests** | pytest + pytest-asyncio + faker | Padrão Python; faker já tem locale `pt_BR` |

**Justificativas centrais que NÃO seguimos consenso/training default:**

- **Temporal vs Celery/ARQ**: Celery é sync-first, ARQ está congelado, Temporal entrega durable execution que importa quando 1 workflow custa US$1+ em tokens.
- **Langfuse vs LangSmith**: LangSmith é otimizado para LangChain (que não usamos), self-host é só Enterprise. Langfuse é MIT, multi-provider nativo.
- **DSPy/GEPA vs prompts em markdown**: prompts versionados em md são fáceis mas não otimizam contra eval. GEPA economiza rollouts vs MIPROv2 — barato o suficiente para usar.
- **BAML como fallback (não default)**: a DSL do BAML tem curva de adoção; vale apenas onde Instructor falha (payload sujo). Não invertemos a ordem.

---

## 6. Métricas globais de sucesso

### Qualidade de output

| Métrica | Como medir | Threshold inicial | Meta V2 |
|---|---|---|---|
| **Validação de schema** | % de outputs LLM que passam Pydantic na 1ª tentativa | ≥85% | ≥95% |
| **Diversidade demográfica** | Entropia normalizada de classe/profissão/idade-bin no grupo | ≥0.75 | ≥0.85 |
| **Coerência OCEAN** | Correlações empíricas (C↔-N, O↔classe alta) dentro de tolerância ±0.15 vs WVS-Brasil | ≥80% das correlações no range | ≥90% |
| **Mode collapse** | Cosine médio entre pares de personas do grupo (embedding) | ≤0.65 | ≤0.55 |
| **Fidelidade ao briefing** | Cosine entre embedding(briefing) e embedding(persona.narrativa.statusAtual) | ≥0.40 | ≥0.55 |
| **Cobertura narrativa** | chars/persona ≥3000 (cumulativo das 5 camadas) | 100% | 100% |
| **Síntese — cobertura** | % de respostas individuais que contribuem para `bloco.texto` | ≥80% | ≥85% |
| **Síntese — formato** | % de `sintese_perguntas[]` no formato "N de M citam X" | ≥95% | 100% |

### Operação

| Métrica | Threshold |
|---|---|
| **Custo por run** (10 personas + síntese) | ≤US$1.50 (~75% off vs baseline naive) |
| **Latência p95 geração de grupo** | ≤90s para 10 personas em paralelo |
| **Cache hit rate** (Anthropic) | ≥80% no system+schema |
| **Taxa de retry por rate-limit** | ≤5% das calls |
| **Eval CI runtime por PR** | ≤8min (sampling estratificado 30 exemplos) |

### Processo

| Métrica | Threshold |
|---|---|
| **Prompt versionado em Langfuse** | 100% dos prompts em produção |
| **CI gate de eval ativo** | PR falha se score cai >5% vs baseline |
| **Trace por geração** | 100% das gerações têm trace correlato com `session_id=group_id` |

---

## 7. Riscos e mitigações

| Risco | Probabilidade | Impacto | Mitigação |
|---|---|---|---|
| **LLM-as-judge sem calibração** vira métrica teatral (~40% erro correlacionado com humano) | Alta | Alto | Calibrar Sonnet juiz contra golden de 50-100 exemplos humanos antes de treinar threshold |
| **Sycophancy infla OCEAN** (personas concordam com Likert positivo E negativo) | Alta | Médio | Usar BFI-2 com itens invertidos no QA mensal |
| **ANES/GSS ≠ Brasil**, comparação direta gera "fidelidade" enganosa | Alta | Médio | Ancorar em **WVS-Brasil wave 7** ou ESEB; Nemotron-Personas-Brazil já vem alinhado a IBGE |
| **Cache double-counting** no Langfuse com Anthropic (issue #12306) | Média | Médio | Validar `input_tokens` manualmente no primeiro mês; reportar bug |
| **Schema $ref profundo trava OpenAI structured outputs** | Média | Médio | Flatten do schema antes de produção; testar em staging |
| **Temporal exige paradigma deterministic-workflow** (curva 2-4 semanas) | Média | Baixo | Treinamento focado, começar com 1 workflow simples (geração de persona) |
| **GEPA exige eval-set honesto** ou converge para hack de métrica | Média | Alto | Eval-set golden review duplo-cego antes de plugar em GEPA |
| **Helicone foi adquirido** (proxy LLM) — se foi escolhido, migrar | Resolvido | — | Não escolhemos Helicone. LiteLLM como proxy alternativo |
| **Nemotron-Brasil pode ter viés do gerador** (também é LLM-generated) | Baixa | Médio | Usar como anchor de distribuição, não como ground truth de conteúdo |
| **Custo de Sonnet 4.6 acima do estimado** se cache hit-rate ficar baixo | Média | Médio | Alarme no Langfuse > US$5/run; análise semanal de cache miss |

---

## 8. Lacunas no processo interno (sinalizadas)

Estas não viram planos individuais mas precisam ser endereçadas paralelamente:

1. **Não há CI de eval hoje** — `pytest.ini` cobre testes funcionais mas zero de qualidade LLM. Plano P1-08 fecha.
2. **Prompts vivem hard-coded em `chat_service.py`** sem versionamento — Plano NEW-09 fecha.
3. **Sem dashboard de custo LLM** — invisível quanto cada feature consome. Plano NEW-09 fecha.
4. **Tipos duplicados** entre `src/features/users/types.ts`, `src/features/review/types.ts`, `src/features/synthetic-users/types.ts`, `backend/schemas.py` — risco de drift permanente. **Sugestão complementar**: criar pacote `packages/contracts/` com fonte única (TS types + Pydantic gerados via datamodel-codegen).
5. 🔁 **Backend legacy `aira-personas-back-main` continua presente em disco** — folder ainda existe em `D:/Git/aira-sandbox/aira-personas-back-main/`. Frontend não consome suas rotas, então não há "produção sombra" ativa, mas o sunset formal continua pendente (ver §Decisão 3). Sugestão de prazo: 30 dias após piloto do Plano 01+04.
6. **Sem benchmark psicométrico interno** — depende de adotar WVS-Brasil ou construir golden próprio. Plano P1-08 cobre golden inicial.

---

## 9. Skills e agentes do ecossistema que aceleram a execução

| Etapa | Skill / agente | Onde já está |
|---|---|---|
| Brainstorm/spec por gap | `superpowers:brainstorming` → `superpowers:writing-plans` | Já invocados nesta sessão |
| Pesquisa profunda em libs específicas | `general-purpose` agent (com WebFetch/WebSearch) | Usado nesta sessão (5 agents paralelos) |
| TDD durante implementação | `superpowers:test-driven-development` + `superpowers:systematic-debugging` | Para cada plano, invocar antes de codar |
| Execução paralelizada de planos | `superpowers:dispatching-parallel-agents` + `superpowers:subagent-driven-development` | Planos 02, 05, 07, 09 podem rodar em paralelo |
| Verificação pré-merge | `superpowers:verification-before-completion` + `superpowers:requesting-code-review` | Gate obrigatório por plano |
| Migrações Postgres | `skill-catalog` → buscar `postgres-migration` ou `alembic` | Verificar `C:/Users/Pichau/.claude/skill-catalog.txt` |
| Testes FastAPI | `skill-catalog` → buscar `fastapi-testing` ou `pytest-asyncio` | Mesma origem |
| UX writing dos endpoints/erros | `aira-ux-writing` | Já mandatado em memória |

---

## 10. Decisões pendentes

Lista única de decisões de produto/stakeholders que afetam contratos de API. Três delas (§1, §2, §12) **bloqueiam execução** e devem ser tomadas antes da Fase 0. As demais afetam escopo ou refinamento.

### Classificação por impacto

| Bloqueio | Itens | Efeito |
|---|---|---|
| **Bloqueia MVP** | §1, §2, §12 | Sem decisão, execução não começa |
| **Afeta escopo** | §3, §5, §13, §14 | Decidir cedo evita retrabalho |
| **Refinamento** | §4, §6, §7, §8, §9, §10, §11, §15 | Afetam qualidade/polish, não a forma do MVP |

---

### Bloqueadores de MVP

#### §1. Provedor LLM primário + orçamento mensal

- **Decisão:** provedor primário, fallback/juiz, teto mensal.
- **Sugestão:** Anthropic primário (Sonnet 4.6 respostas + Haiku 4.5 ranking/resumos). OpenAI (gpt-4.1) fallback + juiz alternado. Teto **US$300 sandbox / US$1.500 piloto** (~200 runs com routing otimizado no sandbox).
- **Decisão colateral:** prompt caching beta de 1h vs. 5min default. 5min cobre nosso padrão (calls correlatos); 1h só se evidenciarmos runs longos entre calls.
- **Por que bloqueia:** sem confirmação de provider e budget, planos **01 (persona generation)**, **04 (synthesis)** e **10 (routing/cache)** não podem começar.

#### §2. Infraestrutura de RAG (vector store + embeddings)

- **Decisão:** onde armazenar os vetores das fontes.
- **Contexto:** MVP exige RAG local por espaço (RN-E05) e RAG global (US-020); nenhuma decisão materializada em código.
- **Opções:** (A) **Postgres + pgvector** — simples, ~10M vetores/tabela; (B) **Chroma/Qdrant** — melhor em escala, mais superfície operacional; (C) **Managed (Pinecone/Weaviate)** — zero ops, caro, lock-in.
- **Sugestão:** **A (pgvector)** no MVP; revisita pós-MVP 1.0 se cross-tenant pressionar.
- **Por que bloqueia:** define schema de `source_chunks` + latência do chat contextual (<10s SLA).

#### §12. Storage de uploads (RAG + Library)

- **Decisão:** onde o binário das fontes/arquivos fica — container, S3/MinIO, Supabase Storage?
- **Contexto:** `Source.storage_path` e `LibraryFile.storage_path` são string. FE faz upload via multipart (ver [`routes-map.md §2.7`](routes-map.md) e §7.2).
- **Opções:** local (zero setup, sem escala); S3/MinIO (padrão); Supabase (one-click se já tiver projeto).
- **Sugestão:** **MinIO em DEV, S3 em produção**, via biblioteca de abstração (boto3 + env var).

---

### Afetam escopo

#### §3. Sunset do backend legado `aira-personas-back-main` ⏳ PENDENTE

- **Decisão:** quando desligar o legado e o que fazer com cada rota.
- **🔁 Estado real (2026-04-24):** folder `D:/Git/aira-sandbox/aira-personas-back-main/` **ainda está presente**. Frontend não consome nenhuma rota do legado — presença em disco não bloqueia fluxo operativo, mas bloqueia limpeza de decisão.
- **Proposta de prazo:**
  1. Congelar legado ao merge de Plano 01 + Plano 04 em produção.
  2. Desligar 30 dias depois, após portar `camada_psicografica.py` como módulo interno ao novo serviço.
  3. Exportar `personas` e `entrevistas` via script (uma vez), se houver dados com valor — sandbox parte do zero por recomendação.
- **Impacto downstream:** Planos 05 (hidratação) e 07 (persona_id UUID) dependem dessa decisão estar clara.

#### §5. Formato do `persona_id` (number ↔ UUID)

- **Decisão:** `id` como inteiro (como os mocks do FE) ou UUID string (como o legado)?
- **Contexto:** FE usa `number` em `PersonaProfile.id` mas `SinteseCitacao.persona_id` é `string`. Inconsistência interna.
- **Sugestão:** **UUID string em todo o stack**. Ver [`plans/07-persona-id-unification.md`](plans/07-persona-id-unification.md).

#### §13. Admin MJV (cross-tenant) — quando?

- **Decisão:** escopo e prazo para habilitar Admin MJV.
- **Contexto:** MVP §1.3 marca como pós-MVP 1.0, mas `Space MJV` (US-010) depende e é *Must*.
- **Sugestão:** no MVP 1.0, backend **aceita `scope: "space_mjv"` apenas em chamada interna/seed** (token de serviço ou migration); cliente recebe 403. Admin MJV completo no próximo ciclo (S6+).

#### §14. Import de personas via arquivo (CSV/XLSX/JSON)

- **Decisão:** manter rota de import?
- **Contexto:** `ImportPersonasModal` existe no FE; legado tem `POST /api/personas/interpretar-pesquisa`. MVP §5.4 não cita import.
- **Sugestão:** **manter** como nice-to-have. Já marcado em [`routes-map.md §5.8`](routes-map.md) como "estender" do legado.

---

### Refinamento

#### §4. Dono do eval + golden humano

- **Decisão:** quem cura as **50–100 personas golden humanas** exigidas pelo Plano 08. Estimativa: 1.5–2 dias de trabalho de um especialista em pesquisa qualitativa.
- **Sugestão:** golden inicial de 30 personas no primeiro sprint (10 por cluster: ouvintes, donos de veículos, mecânicos), cobertura demográfica ABEP C1/C2/B. Pode crescer para 100 na Fase 3.
- **Por que importa:** sem golden, LLM-as-judge não calibra (requisito Pearson ≥0.65 humano↔juiz); eval vira métrica teatral e gate de CI vira falso-positivo. Quem tipicamente assume: PM/pesquisador com background qualitativo.

#### §6. `mode_preference` default e `event: error` no SSE

- **Decisão:** (a) default de `mode_preference` quando ausente; (b) como sinalizar erro no meio do stream.
- **Contexto:** `chat-service.sendMessage` não envia `mode_preference` hoje. Parser do FE reconhece apenas `meta`, `chunk`, `done`.
- **Sugestão:** default `"auto"`. Acrescentar `event: error data: {detail}` no backend + handler no FE com bolha de erro + retry.

#### §7. `DELETE /workspaces/{id}/messages`

- **Decisão:** criar rota para limpar histórico ou deixar sem?
- **Contexto:** `chat-service.clearHistory()` é no-op com comentário "Could call DELETE endpoint in the future".
- **Sugestão:** criar `DELETE /workspaces/{id}/messages?conversation_id={uuid}` (204) e plugar. Barato e fecha o ciclo.

#### §8. Granularidade da `sintese_geral` — por grupo ou por pesquisa

- **Decisão:** 1 síntese geral por grupo ou 1 por pesquisa inteira.
- **Contexto:** mock aplica por grupo (consistente com `GroupHeader + SinteseBlocos`).
- **Trade-off:** por grupo = N chamadas LLM a mais, facilita comparação; por pesquisa = 1 chamada, perde granularidade com N grupos.
- **Sugestão:** **por grupo** no MVP; revisita se multi-grupo virar norma.

#### §9. Ícones em `SinteseHighlight` / `SinteseNumero`

- **Decisão:** LLM escolhe ícone de enum ou backend deriva por tipo de bloco?
- **Contexto:** `SinteseNumeroIcon` é enum fechada de 6 valores.
- **Sugestão:** **LLM escolhe de enum** via Structured Outputs (OpenAI) ou tool_use (Anthropic). Menos código de mapeamento.

#### §10. `numeros` na `sintese_geral` — obrigatórios ou opcionais?

- **Decisão:** sempre preenchido ou opcional.
- **Sugestão:** **opcional**. Backend inclui apenas quando derivável (regra anti-alucinação). FE já trata ausência.

#### §11. Validação de slots — só no backend ou também via `GET /tenant/slots`?

- **Decisão:** FE pré-valida ou só captura 422?
- **Contexto:** hoje `MembersTab` tem `MAX_ADMIN_SLOTS=3` / `MAX_USER_SLOTS=7` hard-coded.
- **Sugestão:** **ambos**. FE busca `GET /tenant/slots` para contador visual; backend é autoridade (422). Evita falso-positivo em concorrência.

#### §15. Formato de export por persona/grupo

- **Decisão:** exports em só PDF ou também CSV/XLSX/JSON?
- **Contexto:** RN-E04 (MVP) exige PDF; CSV/XLSX/JSON é Nice to Have. Hoje a UI exibe todos os formatos via `jszip` no cliente.
- **Sugestão:** backend entrega **PDF via rota** (`GET /quali-research/{id}/pdf`, `GET /persona-groups/{id}/pdf`); CSV/XLSX/JSON continuam client-side.

---

*Status destas decisões:* 🔁 todas pendentes em 2026-04-24 — aguardando input do owner para destravar Fase 0 (bloqueadores) e planos individuais (restante).

---

## 11. Referências cruzadas

- Doc-base: [`engenharia-reversa-backend.md`](engenharia-reversa-backend.md) — shapes, regras R1-R10, vocabulários
- Integração RNs críticas: [`integracao-backend-mvp-criticos.md`](integracao-backend-mvp-criticos.md) — chat global, citações, SSO, multi-tenant
- API spec enxuta: [`routes-map.md`](routes-map.md) — rotas por feature com body/response
- Schemas: [`schemas.md`](schemas.md) — entidades canônicas com exemplos
- Fluxos ponta-a-ponta: [`flows.md`](flows.md) — FE → HTTP → backend
- Decisões abertas: **§10 deste documento** — 15 itens consolidados
- Auditoria dos docs herdados: [`archive/audit-2026-04-24.md`](archive/audit-2026-04-24.md)

### Fontes externas-chave (curadas pela pesquisa)
- DeepPersona (arXiv 2511.07338) — métricas KS/Wasserstein/JS para personas
- Verbalized Sampling (arXiv 2510.01171) — anti-mode-collapse training-free
- GEPA optimizer (arXiv 2507.19457, ICLR 2026 Oral) — prompt evolution
- Nemotron-Personas-Brazil (NVIDIA HuggingFace) — golden PT-BR
- Argyle et al. "Out of One, Many" (arXiv 2209.06899) — algorithmic fidelity
- Anthropic prompt caching docs — write/read pricing 2026
- Temporal Python SDK + OpenAI Agents integration (Mar 2026) — durable execution

---

*Documento estratégico — entrega do brainstorming feito em 2026-04-20 com pesquisa paralela de 5 frentes (persona generation, eval harness, observability, async jobs, LLM routing). Não substitui specs por gap nem implementação — orienta a sequência e a stack.*
