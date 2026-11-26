# Plano 01 — Pipeline de geração de personas

> **Prioridade:** P0 — sem isso, produto não existe.
> **Esforço estimado:** 3 semanas (1 sandbox-dev).
> **Dependências:** Plano 09 (observability) e Plano 10 (routing) devem estar online ao final da Fase 0.

---

## Objetivo

Substituir os mocks `src/mocks/personas-*-mock-data.ts` por geração real de personas via LLM, respeitando os shapes documentados em `engenharia-reversa-backend.md §3.1` (5 camadas: demografia, narrativa, OCEAN, axiomas, conhecimento), as regras R1-R10 (§7.5) e os limites estatísticos da §8. Pipeline deve ser **observável, validado por schema e capaz de retry granular**.

## Vertical slice mínima (validação da arquitetura)

**Cenário:** usuário cria grupo "donos-veiculos-vibra" com 4 participantes via UI → backend gera 4 personas únicas e coerentes em ≤60s → frontend exibe.

**Critério de slice fechada:**
- 4 personas com schema válido (Pydantic 100%).
- Idades dentro do range do AttributeChip "idade" (não falha).
- Zero duplicatas em (nome, profissão, classe).
- Trace por persona no Langfuse com prompt versionado.
- 1 persona pode falhar e ser retried sem refazer as outras 3.

## Solução técnica

### Pipeline (5 etapas)

```
Step 1 — Resolver briefing (zero LLM)
  Input: project + group + attributes + template + context_files
  Output: briefingContext estruturado (~2000 chars cached prefix)

Step 2 — Sortear esqueleto demográfico (zero LLM)
  Estratificação: amostragem proporcional ABEP por classe + idade-bin + profissão
  Output: skeleton[N] com (nome, idade, sexo, classe, cidade, profissão, bairro, renda) pré-fixados
  Garante R1 (variedade) e R3 (class-coerência) por construção, não por LLM

Step 3 — Gerar narrativa+psicometria por persona (1 call paralela = 1 persona)
  Modelo: Sonnet 4.6 (narrativa rica em PT-BR)
  Estratégia anti-mode-collapse: Verbalized Sampling (k=3 candidatos por call, escolha por embedding-dedup contra personas já aceitas)
  Structured output: Instructor com schema Pydantic; fallback BAML se Instructor falhar 2x
  Temperature: 0.7 narrativa, 0.3 OCEAN
  Cache: system+schema+briefingContext (~3k tok) com cache_control 5min TTL

Step 4 — Validar persona individual
  Schema Pydantic (ranges, enums, contagens vetoriais §8.2)
  R4 (timeline.Current referencia briefing — semantic check via cosine ≥0.40)
  R5/R6 (anti-valores espelham valores — LLM judge gpt-4.1)
  Se inválida → regenera só essa persona (max 3 retries)

Step 5 — Validar grupo
  R1: nenhum par (nome, idade, profissão, classe) duplicado
  Distribuição demográfica respeita AttributeChips (KS-test em fase eval)
  Correlações OCEAN (C↔-N, O↔classe alta) dentro de tolerância ±0.15
  Se falhar → identifica personas problemáticas e refaz só elas
```

### Stack específica

| Componente | Lib |
|---|---|
| LLM client | `anthropic` SDK (Sonnet 4.6) via LiteLLM gateway |
| Structured output | `instructor` (default) + `baml-py` (fallback) |
| Schema | `pydantic v2` com validators custom para R5/R6 |
| Anti-collapse | Verbalized Sampling implementation (papers GitHub) + `numpy` random + OpenAI embeddings (`text-embedding-3-small`) para dedup |
| Job runner | Temporal Python SDK (Plano 09) com fan-out via `asyncio.gather` |
| Persistência | Postgres jsonb (Plano 03 fornece migrations base) |

## Arquivos a criar/modificar

### Criar
- `backend/services/persona_generation/__init__.py`
- `backend/services/persona_generation/skeleton_sampler.py` — amostragem ABEP estratificada
- `backend/services/persona_generation/verbalized_sampler.py` — wrapper Verbalized Sampling
- `backend/services/persona_generation/persona_pipeline.py` — orquestrador 5 etapas
- `backend/services/persona_generation/validators.py` — R1-R10 implementadas
- `backend/services/persona_generation/embedding_dedup.py` — cosine + threshold 0.85
- `backend/prompts/persona_generation_v1.md` — prompt versionado
- `backend/workflows/persona_workflow.py` — Temporal workflow definition
- `backend/routes/personas.py` — endpoints `POST /groups/:id/personas/generate`, `GET /personas/:id`
- `backend/schemas/persona.py` — Pydantic models das 5 camadas
- `backend/db/migrations/0001_personas.py` — Alembic migration
- `backend/tests/persona_generation/test_pipeline.py` — testes unitários
- `backend/tests/persona_generation/test_validators.py` — R1-R10 testes
- `backend/tests/persona_generation/fixtures/golden_briefings.json` — 5 briefings de referência

### Modificar
- `backend/main.py` — registrar nova route
- `backend/schemas.py` — adicionar `PersonaProfile` canônico
- `src/features/users/services/persona-service.ts` (criar) — substituir mocks por fetch
- `src/features/review/ReviewAttributesView.tsx` — substituir `startProcessing(3s fake)` por `POST /personas/generate` → polling/SSE do job → `navigate("/personas/selecao")` ao completar

## Ordem de execução

1. Skeleton sampler isolado + testes (1d)
2. Pydantic schemas + validators R1-R10 + testes (2d)
3. Prompt v1 com cache_control e structured output via Instructor (2d)
4. Orchestrator sequencial single-persona end-to-end (2d)
5. Validação individual + retry granular (1d)
6. Verbalized Sampling + embedding dedup (2d)
7. Validação de grupo + retry seletivo (2d)
8. Fan-out via Temporal workflow (2d)
9. Endpoints REST + integração frontend (2d)
10. Trace fields no Langfuse (`session_id=group_id`, custom scores) (1d)
11. Hardening: fallback BAML, error envelopes, testes de carga (3d)

## Critérios de aceite

- [ ] Pydantic schema valida 100% dos outputs LLM ou rejeita com mensagem clara.
- [ ] Geração de grupo de 10 personas < 90s p95 (paralelismo via Temporal).
- [ ] Zero duplicatas em (nome, idade, profissão, classe) em 50 runs consecutivos.
- [ ] R4 (timeline.Current ↔ briefing): cosine semantic ≥0.40 em ≥90% das personas.
- [ ] R5/R6 (anti-valores espelhando valores): LLM-judge multi-modelo aprova ≥85%.
- [ ] Cache hit rate Anthropic ≥80% em runs após o primeiro do dia.
- [ ] Failure de 1 persona em 10 não invalida as outras 9.
- [ ] Trace no Langfuse mostra: prompt version, modelo, tokens (in/out/cached), custo, score do judge.

## Métricas de qualidade (provam que o gap fechou)

| Métrica | Threshold V1 | Como medir |
|---|---|---|
| Schema validation rate | ≥85% 1ª tentativa | Counter no Pydantic validation hook |
| Mode collapse | cosine médio entre pares ≤0.65 | Pós-grupo, embedding pairwise |
| Fidelidade ao briefing | cosine(briefing, persona.statusAtual) ≥0.40 | Pós-persona |
| Coerência psicométrica | R5/R6 LLM-judge ≥85% | Eval harness Plano 08 |
| Cobertura narrativa | ≥3000 chars/persona | Validator simples |
| Custo por persona | ≤US$0.10 com cache | Langfuse cost dashboard |

## Riscos específicos

| Risco | Mitigação |
|---|---|
| Schema $ref aninhado falha em OpenAI structured outputs | Usar Instructor (Anthropic-friendly) + BAML fallback; flatten schema antes de prod |
| Verbalized Sampling consome 2-3× tokens por call | Cache_control no system reduz custo efetivo; aceitar trade-off em fase 1 |
| Sycophancy infla OCEAN | BFI-2 com itens invertidos no eval mensal (Plano 08) |
| Embeddings PT-BR medíocres | Testar `text-embedding-3-small` vs Cohere multilingual em 30 personas; escolher empiricamente |
| Temporal workflow non-determinism error | Treinar 1 dia antes; isolar todas LLM calls em activities (não em workflow code) |

## Skills/agentes que aceleram

- `skill-catalog` → `python-async-patterns`, `pydantic-v2-best-practices`, `fastapi-async`
- `superpowers:test-driven-development` antes de cada validator
- `superpowers:dispatching-parallel-agents` para Steps 1+2 (skeleton+sampler) que são independentes
- Agent `general-purpose` para investigar implementação canônica de Verbalized Sampling no GitHub

## Referências
- DeepPersona (arXiv 2511.07338) — métricas
- Verbalized Sampling (arXiv 2510.01171) — anti-collapse
- Argyle "Out of One, Many" (arXiv 2209.06899) — algorithmic fidelity baseline
- `engenharia-reversa-backend.md §3.1, §6, §7.5, §8, §9.3`
