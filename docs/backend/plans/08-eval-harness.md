# Plano 08 — Eval harness first-class

> **Prioridade:** P1 — sem isso, qualidade é opaca e regride silenciosamente.
> **Esforço estimado:** 2 semanas.
> **Dependências:** Plano 01 (precisamos ter outputs para avaliar), Plano 09 (Langfuse para guardar scores).

---

## Objetivo

Construir eval harness que roda em **CI** a cada PR e em **regime contínuo** em produção, com 4 camadas: schema validation, distribuição estatística, LLM-as-judge calibrado, e métricas de pipeline (latência, custo). Sem isso, qualquer ajuste de prompt regride sem alarme.

## Vertical slice mínima

**Cenário:** PR muda prompt de geração de persona → CI roda 30 amostras estratificadas → DeepEval reporta scores → Evidently checa drift de distribuição → Langfuse compara baseline → PR falha se score cai >5%.

**Critério:** PR de teste com prompt deliberadamente ruim deve **falhar o CI**.

## Solução

### Stack

| Camada | Lib | Função |
|---|---|---|
| Test runner | pytest + DeepEval | Execução em CI, integração GitHub Actions |
| Custom rubrics | DeepEval `GEval` | Rubricas em PT-BR para coerência psicométrica, fidelidade ao briefing |
| Statistical drift | Evidently 0.7.11 | KS-test idade/classe vs IBGE; correlações OCEAN vs WVS-Brasil |
| LLM judge | Sonnet 4.6 (default) + gpt-4.1 (rotação anti-bias) | Calibrado contra golden humano de 50-100 |
| Distance metrics | scipy (Wasserstein, KS), sklearn (cosine) | Mode collapse, fidelidade |
| Golden dataset | **Nemotron-Personas-Brazil** (HuggingFace) + golden interno | Anchor demográfico + qualidade de conteúdo |
| Tracking | Langfuse `score()` + datasets + experiments | Histórico, dashboards |

### Métricas (4 categorias)

```
A. Schema & invariantes (determinístico, barato)
   - Pydantic validation rate
   - Todas 11 invariantes §8.4 passam
   - Vocab controlado respeitado

B. Distribuição estatística (Evidently)
   - KS-test idade vs ABEP-pop-target
   - Wasserstein distance correlações OCEAN vs WVS-Brasil
   - Entropia normalizada de profissão/classe/cidade

C. Coerência LLM-as-judge (calibrado)
   - R5/R6: anti-valores espelham valores (Sonnet rubric)
   - R4: timeline.Current referencia briefing (gpt-4.1 rubric)
   - Cobertura ≥80% respostas → bloco.texto (Sonnet)
   - Citações representativas (multi-judge ensemble)

D. Pipeline ops (telemetria)
   - Custo/run; latência p95; cache hit rate
   - Retry rate por provider
```

### CI pattern (sampling estratificado)

```yaml
# .github/workflows/eval.yml
name: eval-regression
on: [pull_request]
jobs:
  eval:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: pip install -r backend/requirements.txt deepeval evidently
      - name: Run eval (sampled)
        env:
          ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
          LANGFUSE_HOST: ${{ secrets.LANGFUSE_HOST }}
        run: pytest backend/tests/eval/ -m "ci_sample" --tb=short
      - name: Compare baseline
        run: python scripts/eval_compare_baseline.py --threshold 0.05
```

- `ci_sample`: 30 personas estratificadas (10 por cluster mock).
- `weekly`: 200 personas, full distribution check.

### Calibração do juiz (mandatório antes de virar gate)

1. Curador humano avalia 50-100 personas em rubrica de 5 critérios (1-5 likert).
2. Rodar Sonnet juiz nas mesmas 50.
3. Computar Pearson humano↔Sonnet por critério.
4. Aceitar critério se Pearson ≥0.65; calibrar prompt do juiz se <0.65.
5. Documentar baseline em `eval/calibration/sonnet_v1.json`.

## Arquivos a criar/modificar

### Backend
- `backend/eval/__init__.py`
- `backend/eval/golden/nemotron_loader.py` — download + cache do dataset PT-BR
- `backend/eval/golden/internal_curated.json` — 50-100 personas curadas humanas
- `backend/eval/rubrics/coherence_axiomas.py` — DeepEval GEval (R5/R6)
- `backend/eval/rubrics/briefing_fidelity.py` — DeepEval GEval (R4)
- `backend/eval/rubrics/synthesis_coverage.py` — DeepEval GEval (cobertura ≥80%)
- `backend/eval/statistical/distribution_check.py` — Evidently report
- `backend/eval/statistical/ocean_correlations.py` — scipy Wasserstein
- `backend/eval/judge/multi_judge.py` — rotação Sonnet ↔ gpt-4.1
- `backend/eval/calibration/calibrate_judge.py` — humano↔LLM Pearson
- `backend/eval/calibration/sonnet_v1.json` — baseline calibrado
- `backend/tests/eval/test_persona_generation_eval.py` — pytest com `@pytest.mark.ci_sample` / `@pytest.mark.weekly`
- `backend/tests/eval/test_synthesis_eval.py`
- `scripts/eval_compare_baseline.py` — compara score atual vs baseline
- `.github/workflows/eval.yml` — CI gate

### Configuração
- `backend/config.py` — adicionar `EVAL_THRESHOLD`, `EVAL_SAMPLE_SIZE`

## Ordem de execução

### Semana 1
1. Setup DeepEval + Evidently + dependências (0.5d)
2. Loader Nemotron-Personas-Brazil + cache (0.5d)
3. Curadoria golden interno: 30 personas (10 por cluster) — humano (1.5d)
4. Rubrica R5/R6 (anti-valores espelham valores) com GEval (1d)
5. Rubrica R4 (timeline.Current ↔ briefing) com GEval (0.5d)
6. Distribution check ABEP via Evidently (1d)

### Semana 2
7. OCEAN correlations Wasserstein (0.5d)
8. Multi-judge ensemble (Sonnet ↔ gpt-4.1) (0.5d)
9. **Calibração do juiz** contra golden humano (1.5d) — *crítico*
10. Synthesis coverage rubric (1d)
11. CI workflow + gate de threshold 5% (1d)
12. Dashboard Langfuse com scores históricos (0.5d)

## Critérios de aceite

- [ ] DeepEval roda 30 personas estratificadas em ≤8min no CI.
- [ ] Pelo menos 1 PR de teste com prompt deliberadamente ruim **falha** o gate.
- [ ] Sonnet juiz tem Pearson ≥0.65 com humano em todas as 5 rubricas.
- [ ] Distribuição idade/classe vs IBGE: KS p-value > 0.05 em ≥80% dos slices.
- [ ] Correlações OCEAN dentro de tolerância vs WVS-Brasil.
- [ ] Scores enviados ao Langfuse com `session_id` correto.
- [ ] Custo de eval/PR ≤US$0.50 (sampling).
- [ ] Documentação: `eval/README.md` com como rodar local.

## Métricas (meta-métricas — sobre o próprio eval)

| Métrica | Threshold |
|---|---|
| Pearson humano↔juiz | ≥0.65 por rubrica |
| Eval CI runtime | ≤8min |
| Custo/PR | ≤US$0.50 |
| False positive rate (gate falha sem regressão real) | ≤5% |
| False negative rate (regressão passa) | ≤10% |

## Riscos

| Risco | Mitigação |
|---|---|
| **Juiz sem calibração** vira métrica teatral (~40% erro correlato com humano) | Calibração obrigatória antes de virar gate; documentada |
| Threshold 5% gera flakiness (PR válido falha) | Sampling estratificado fixo + seed; baseline rolling de 5 runs |
| Curadoria golden de 30 personas é cara em tempo humano | Aceitar 1.5d de investimento; documentar protocolo para crescer no futuro |
| Nemotron-Brasil tem viés do gerador (também é LLM) | Usar como anchor demográfico, não conteúdo |
| ANES≠Brasil, WVS-Brasil é parcial | Documentar limitações; aceitar V1 com proxy razoável |
| LLM-judge custo escala com volume | Sample 30/PR, full 200 weekly via cron |
| Versão do juiz Sonnet muda silenciosamente | Pin versão exata do modelo; alarme se mudar |

## Skills

- `superpowers:test-driven-development` — escrever rubrics + golden ANTES de gerar baseline
- `superpowers:dispatching-parallel-agents` para Steps 4-7 (rubrics independentes)
- `general-purpose` agent com WebFetch para baixar Nemotron e validar protocolo
- `aira-ux-writing` para mensagens de erro do CI (PT-BR sentence case)

## Referências
- DeepPersona (arXiv 2511.07338) — métricas KS/Wasserstein/JS
- LLMs-as-Judges Survey (arXiv 2412.05579)
- LLM-as-Judge bias mitigation (arXiv 2510.12462)
- Evidently 0.7.11 docs — synthetic data validation
- Nemotron-Personas-Brazil — HuggingFace dataset card
- Kinde "CI/CD for Evals" — protocolo CI maduro
