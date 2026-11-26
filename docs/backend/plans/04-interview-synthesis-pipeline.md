# Plano 04 — Pipeline de síntese de entrevista

> **Prioridade:** P0 — entrega o valor de MVP do produto.
> **Esforço estimado:** 2 semanas.
> **Dependências:** Plano 01 (personas reais), Plano 03 (questionário persistido), Plano 09 (observability).

---

## Objetivo

Substituir mocks `src/mocks/entrevista-*-mock-data.ts` por geração real de `EntrevistaResultado` (ver `engenharia-reversa-backend.md §3.5` e schema em `schemas.md §6`), gerando: (a) respostas individuais por persona × pergunta, (b) síntese por pergunta no formato "N de M citam X", (c) blocos analíticos com 2-4 citações representativas e prosa de 100-1000 chars, (d) `sintese_geral` — onepage executivo que responde diretamente ao objetivo da pesquisa.

**Compromisso de qualidade:** ≥80% das respostas individuais devem contribuir para `bloco.texto`; citações devem ser representativas (não outliers); zero alucinação de `persona_id` em citações; `sintese_geral.resposta_objetivo` responde diretamente à pergunta do objetivo, não sumariza a pesquisa.

## Vertical slice mínima

**Cenário:** grupo de 4 personas (Plano 01) com questionário de 2 blocos × 5 perguntas (Plano 03) → backend gera 20 respostas + 10 sínteses por pergunta + 2 blocos de síntese com citações → frontend renderiza em `ResearchView`.

**Critério:** todas invariantes do checklist §8.4 passam.

## Solução

### Pipeline (3 etapas grandes)

```
Step 1 — Gerar respostas individuais (paralelo: persona × pergunta)
  Modelo: Sonnet 4.6 (voz autêntica em PT-BR; precisa coerência com personalidade)
  Input por call: persona completa (cached prefix) + 1 pergunta + bloco contexto
  Cache: persona profile como cached block (~3k tok); muda só a pergunta
  Constraints: 110-500 chars, 1ª pessoa, voz coerente com personalidade.comunicacao+axiomas
  Validação: comprimento + não cita marca de IA + não usa "como modelo de linguagem..."

Step 2 — Agregação por pergunta (paralelo)
  Modelo: gpt-4o-mini (tarefa determinística, barato)
  Input: 4-20 respostas à pergunta q
  Output: sintese_perguntas[q].sintese no formato "N de M citam X; [contexto]"
  Constraints: 80-300 chars, capturar convergência+divergência, não nomear personas
  Aleatorizar ordem das respostas no prompt (anti-bias posicional)

Step 3 — Síntese de bloco (sequencial dentro do bloco, paralelo entre blocos)
  Modelo: Sonnet 4.6 (precisa prosa coerente)
  Sub-step 3a — Selecionar citações (gpt-4o-mini, função simples)
    Input: respostas do bloco
    Output: 2-4 quotes 60-200 chars, de personas distintas, frases completas
    Validação: persona_id ∈ personas[] do grupo (não alucinar)
  Sub-step 3b — Escrever subtitulo frase-tese (Sonnet, 40-150 chars)
  Sub-step 3c — Escrever texto analítico (Sonnet, 100-1000 chars)
    Input: respostas + sintese_perguntas + citações já selecionadas
    Constraint: cobertura ≥80% das respostas (validado em eval)

Step 4 — Síntese geral (1 call por grupo, depois de Step 3 concluir)
  Modelo: Sonnet 4.6 (onepage responde ao objetivo — precisa prosa precisa)
  Input: objetivo (texto) + template + blocos[] (titulo+subtitulo+texto resumido) + amostra de 10 citações
  Tokens estimados: ~2.2k in / ~400 out
  Output: SinteseGeral (ver schemas.md §6)
  Temperature: 0.2, JSON estruturado via Instructor
  Invariantes (validadas após geração):
    1. resposta_objetivo responde DIRETAMENTE à pergunta do objetivo (não sumariza a pesquisa).
       Se objetivo = "mapear comportamento de X", resposta descreve o comportamento encontrado.
    2. highlights extraídos dos subtitulos dos blocos mais relevantes, REESCRITOS para foco no
       objetivo (não repetir literalmente).
    3. divergencias só quando tensão real entre subgrupos (≥2 blocos citam). Se não houver, omitir.
    4. citacao_destaque usa persona_id existente em personas[] — nunca alucinar.
    5. numeros só quando deriváveis de respostas estruturadas ou menções explícitas
       ("3h/dia", "80% mencionaram X"). Nunca inventar.
```

**Nota sobre granularidade:** no MVP, `sintese_geral` é gerado **por grupo** (1 por `group` dentro da pesquisa), coerente com `GroupHeader + SinteseBlocos` na UI. Ver `plano-estrategico-backend.md §10 (Decisão 8)` para o trade-off e proposta.

### Stack

| Componente | Lib |
|---|---|
| LLM client | `anthropic` + `openai` via LiteLLM |
| Structured output | `instructor` para citações (tem persona_id strict) |
| Job orchestration | Temporal — workflow `interview_synthesis_workflow` com fan-out por persona×pergunta |
| Validação `persona_id` | Pydantic validator que checa contra grupo |
| Coverage check | LLM-judge gpt-4.1 que mapeia cada resposta → contribui ou não para `bloco.texto` |

## Arquivos a criar/modificar

### Backend
- `backend/services/interview_synthesis/__init__.py`
- `backend/services/interview_synthesis/response_generator.py` — Step 1
- `backend/services/interview_synthesis/aggregator.py` — Step 2
- `backend/services/interview_synthesis/block_synthesizer.py` — Step 3
- `backend/services/interview_synthesis/general_synthesizer.py` — Step 4 (sintese_geral)
- `backend/services/interview_synthesis/citation_validator.py` — persona_id check + dedup
- `backend/prompts/response_v1.md`, `aggregation_v1.md`, `block_synthesis_v1.md`, `general_synthesis_v1.md`
- `backend/workflows/interview_workflow.py` — Temporal workflow
- `backend/routes/interviews.py` — `POST /groups/:id/interviews`, `GET /interviews/:id`
- `backend/schemas/interview.py` — Pydantic models do shape §3.5 incluindo `SinteseGeral`
- `backend/db/migrations/0003_interviews.py` — `interviews`, `responses`, `synthesis_blocks`, `synthesis_citations`, `synthesis_per_question`, `synthesis_general`
- `backend/tests/interview_synthesis/test_invariants.py` — todas as 11 invariantes do §8.4 + invariantes de `sintese_geral` como testes

### Frontend
- `src/features/research/services/interview-service.ts` — fetch
- `src/features/research/hooks/use-interview.ts`
- Modificar: `src/features/research/ResearchView.tsx` — consumir backend
- Remover: `src/mocks/entrevista-*-mock-data.ts` (após confirmar funcionalidade)

## Ordem de execução

1. Migrations + Pydantic schemas (incluindo `SinteseGeral`) + Step 1 (response generator) (3d).
2. Tests de invariantes (todas 11 do §8.4 + invariantes da `sintese_geral`) primeiro (TDD) (1d).
3. Step 2 (aggregator) com aleatorização de ordem (1d).
4. Step 3a (citation selector) com validador persona_id (2d).
5. Step 3b/3c (subtitulo + texto analítico) (2d).
6. Step 4 (general synthesizer) — depende de Step 3 completo; prompt recebe blocos + amostra de citações (1–2d).
7. Coverage check via LLM-judge (1d).
8. Temporal workflow integrando tudo + retry granular (2d).
9. Endpoints + integração frontend (2d).
10. Trace fields no Langfuse + custom score (cobertura, citações válidas, `resposta_objetivo` on-target) (1d).

## Critérios de aceite

- [ ] Todas 11 invariantes §8.4 passam em 50 runs consecutivos.
- [ ] Cobertura ≥80% das respostas em `bloco.texto` (medido via LLM-judge).
- [ ] Zero `persona_id` alucinado em citações ou em `sintese_geral.citacao_destaque`.
- [ ] Citações 60-200 chars, frases completas (validador regex+length).
- [ ] `bloco.texto` ∈ [100, 1200] chars com warning fora do range.
- [ ] `sintese_perguntas[i].sintese` no formato "N de M citam X" em ≥95% dos casos.
- [ ] `sintese_geral.resposta_objetivo` ≤280 chars e responde diretamente ao objetivo (validado via LLM-judge).
- [ ] `sintese_geral.highlights` tem 3–5 itens, cada um 60–90 chars, com `bloco_origem` ∈ `blocos[].titulo` quando presente.
- [ ] `sintese_geral.numeros` só presentes quando deriváveis de respostas estruturadas — zero invenção.
- [ ] Latência p95 entrevista 10p × 30q ≤ 300s (com paralelismo).
- [ ] Custo por entrevista ≤US$0.80 com cache (persona profile cached entre perguntas).

## Métricas

| Métrica | Threshold V1 | V2 |
|---|---|---|
| Cobertura respostas → blocos | ≥80% | ≥85% |
| Formato "N de M citam X" | ≥95% | 100% |
| persona_id alucinado | 0 | 0 |
| Citações representativas (LLM-judge) | ≥80% | ≥90% |
| Custo/entrevista (10p × 30q) | ≤US$0.80 | ≤US$0.50 |
| Cache hit rate (persona prefix) | ≥80% | ≥90% |

## Riscos

| Risco | Mitigação |
|---|---|
| Sonnet "vaza" caráter de IA nas respostas individuais | Constraint explícita no prompt + validador regex (denylist: "modelo de linguagem", "como IA", "Como Claude") |
| Aggregator inflar/baixar contagem ("N") | Adicionar contador determinístico no Python para corrigir N pós-LLM se necessário |
| Citações vêm sempre das mesmas 2 personas (bias de seleção) | Constraint "de personas distintas"; balance check no validador |
| Cache invalida ao mudar prompt versão | Aceitar — Langfuse rastreia versão; mudanças de prompt são raras |
| LLM-judge para cobertura é caro | Sample 30% das respostas/PR no CI; full apenas weekly |

## Skills

- `superpowers:test-driven-development` (testes de invariantes ANTES dos generators)
- `superpowers:dispatching-parallel-agents` para Steps 1+2 (independentes)
- `aira-ux-writing` para messages de erro do endpoint
