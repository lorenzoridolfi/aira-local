# Quality gate do `sonarlab` espelhado no Sonar local — Especificação (breve)

**Feature:** `sonar-local-quality-gate` · **Data:** 2026-07-29
**Tamanho:** Medium — 1 comando novo no script + fiação + docs. Sem `design.md`/`tasks.md`.
**Depende de:** [`sonar-local-docker-compose`](../sonar-local-docker-compose/spec.md) (12/12 ✅)

---

## ⚠️ Isto REVERTE a decisão D1

O [`context.md`](../sonar-local-docker-compose/context.md) da feature anterior colocou o gate
espelhado **explicitamente fora de escopo** (D1), com dois motivos: exigiria provisionar via API de
administração, e criaria um segundo lugar onde a definição do gate vive, **com risco de divergir do
remoto em silêncio**.

O usuário reverteu a decisão. O primeiro motivo caiu na prática — o token de admin local é gerado
automaticamente, então a API de administração está à mão. **O segundo motivo continua válido e vira
requisito:** a definição espelhada precisa ser verificável contra o remoto, não uma cópia que
envelhece sem ninguém notar (ver `SONARGATE-05`).

---

## Problem Statement

O Sonar local mede as métricas certas mas usa o gate default (`Sonar way`, 4 condições sobre New
Code). O gate que **trava o deploy** é o `Sonar way (legacy)` do `sonarlab.mjv.com.br`, com
**16 condições** — as 8 do print sobre *New Code* e as mesmas 8 sobre *Overall Code*. Sem espelhar,
o painel local responde uma pergunta diferente da que o CI faz.

## Goals

- [ ] O projeto local é avaliado pelas **mesmas 16 condições** do remoto
- [ ] A aplicação é **idempotente** e roda sozinha no `pnpm sonar:up`
- [ ] O resultado das 16 aparece de forma legível depois da análise, condição por condição
- [ ] A divergência entre o gate local e o remoto é **detectável por comando**, não por confiança

## Out of Scope

| Item | Razão |
| --- | --- |
| Reintroduzir `sonar.qualitygate.wait` (travar build no gate) | D3 da spec de onda 1 removeu o portão até o fim da onda 2. Reintroduzi-lo por baixo contradiz a decisão. |
| Alterar o gate no `sonarlab` remoto | Exige permissão de administração que não temos; e o remoto é a fonte, não o espelho. |
| Definir *new code period* igual ao remoto | O local não tem histórico de branches nem baseline de release; as condições `new_*` medem sobre o período default. Declarado, não silenciado. |

---

## Fonte das 16 condições — e a limitação declarada

**Medido em `/api/qualitygates/show?name=Sonar way (legacy)` no `sonarlab` em 2026-07-29** e
registrado em [`sonar-quality-gate-conditions/context.md`](../sonar-quality-gate-conditions/context.md).

⚠️ **O que NÃO pude fazer nesta sessão:** reler o gate ao vivo. O `sonarlab` está alcançável
(HTTP 200, `version 26.2.0.119303` — **byte a byte a mesma build da imagem local**), mas
`/api/qualitygates/show` exige autenticação e o token vive em `sonar/auth` no Secrets Manager, cujo
`GetSecretValue` é **negado** ao papel SSO de desenvolvimento (mesmo gap de
[`B-SONAR-01`](../../project/STATE.md)). A lista abaixo é medição do **mesmo dia**, na **mesma
versão** — não é palpite —, mas é cópia. Por isso `SONARGATE-05` existe.

| # | Métrica | `op` | limite | Bloco |
| --- | --- | :-: | ---: | --- |
| 1 | `new_security_hotspots_reviewed` | `LT` | 100 | New Code |
| 2 | `new_coverage` | `LT` | 80 | New Code |
| 3 | `new_duplicated_lines_density` | `GT` | 3 | New Code |
| 4 | `new_maintainability_rating` | `GT` | 1 (A) | New Code |
| 5 | `new_software_quality_high_issues` | `GT` | 0 | New Code |
| 6 | `new_software_quality_medium_issues` | `GT` | 0 | New Code |
| 7 | `new_reliability_rating` | `GT` | 1 (A) | New Code |
| 8 | `new_security_rating` | `GT` | 1 (A) | New Code |
| 9 | `security_hotspots_reviewed` | `LT` | 100 | Overall |
| 10 | `coverage` | `LT` | 80 | Overall |
| 11 | `duplicated_lines_density` | `GT` | 3 | Overall |
| 12 | `software_quality_maintainability_rating` | `GT` | 1 (A) | Overall |
| 13 | `software_quality_high_issues` | `GT` | 0 | Overall |
| 14 | `software_quality_medium_issues` | `GT` | 0 | Overall |
| 15 | `software_quality_reliability_rating` | `GT` | 1 (A) | Overall |
| 16 | `software_quality_security_rating` | `GT` | 1 (A) | Overall |

**Assimetria real, não erro de transcrição:** os *ratings* de New Code usam
`new_maintainability_rating` / `new_reliability_rating` / `new_security_rating`, enquanto os de
Overall usam `software_quality_*_rating`. As 16 chaves foram **verificadas contra
`/api/metrics/search` do servidor local** — todas existem, com os tipos `PERCENT` / `RATING` / `INT`
esperados. A convenção `op`/`error` foi lida do gate built-in local (`new_coverage LT 80`,
`new_duplicated_lines_density GT 3`, `new_security_hotspots_reviewed LT 100`).

---

## Requisitos

| ID | Requisito | Critério de aceite |
| --- | --- | --- |
| SONARGATE-01 | Gate `Sonar way (legacy)` existe no local com as 16 condições | `/api/qualitygates/show` devolve **16** condições com `metric`/`op`/`error` idênticos à tabela |
| SONARGATE-02 | O gate está atribuído ao projeto | `/api/qualitygates/get_by_project` devolve o gate espelhado |
| SONARGATE-03 | Aplicação idempotente | rodar 2× não cria condição duplicada nem gate duplicado; a 2ª execução relata "sem mudanças" |
| SONARGATE-04 | Resultado legível pós-análise | depois do `scan`, as 16 condições saem com valor real e ✅/❌ por linha, e o veredito global |
| SONARGATE-05 | Divergência detectável | `pnpm sonar:gate --check` compara o gate local com a tabela e **falha** se diverge; com `SONAR_REMOTE_TOKEN` no ambiente, compara contra o `sonarlab` ao vivo |
| SONARGATE-06 | Não trava nada | o gate é placar, não portão: nenhum comando passa a falhar por causa do resultado do gate |

---

## Resultado — as 16 condições avaliadas no local (2026-07-29)

Veredito global local: **ERROR**. `13 de 16` condições avaliadas.

### Bloco Overall — **é o comparável**, e mostra o efeito da onda 1

| Métrica | Limite | Remoto (medido 29/07) | Local (29/07) | Leitura |
| --- | :-: | --- | --- | --- |
| `security_hotspots_reviewed` | ≥ 100% | **0,0%** (28 a revisar) ❌ | **0,0%** (20 a revisar) ❌ | ambos falham. 8 hotspots menos porque os arquivos de teste passaram a contar como teste |
| `coverage` | ≥ 80% | **0,0%** relatado ❌ | **37,3%** ❌ | ainda reprova, mas agora o número é **real** — no CI o `lcov` nunca chega |
| `duplicated_lines_density` | ≤ 3% | **20,0%** ❌ | **1,5%** ✅ | **VIROU** — é o ganho da onda 1 que ninguém conseguia observar |
| `software_quality_maintainability_rating` | A | A ✅ | A ✅ | igual |
| `software_quality_high_issues` | 0 | **90** ❌ | **88** ❌ | praticamente igual — é trabalho de onda 2 |
| `software_quality_medium_issues` | 0 | **368** ❌ | **297** ❌ | 71 menos (remoção dos forks mortos) |
| `software_quality_reliability_rating` | A | **D** ❌ | **D** ❌ | **não mudou** — o `S7767` previsto para levar a C não se refletiu |
| `software_quality_security_rating` | A | A ✅ | A ✅ | igual |

**Placar Overall:** remoto 2 de 8 aprovadas → local **3 de 8**. A única que virou foi a duplicação,
exatamente a que a onda 1 atacou.

### Bloco New Code — **NÃO é comparável**, e isso muda a leitura

| Métrica | Local | Remoto |
| --- | --- | --- |
| `new_security_hotspots_reviewed` | não avaliada | ✅ (sem hotspot novo) |
| `new_coverage` | não avaliada | **0,0%** ❌ |
| `new_duplicated_lines_density` | não avaliada | 1,44% ✅ |
| `new_maintainability_rating` | A ✅ | **B** ❌ |
| `new_software_quality_high_issues` | 0 ✅ | **1** ❌ |
| `new_software_quality_medium_issues` | 0 ✅ | **5** ❌ |
| `new_reliability_rating` | A ✅ | A ✅ |
| `new_security_rating` | A ✅ | A ✅ |

⚠️ **Os 5 ✅ locais de New Code são vazios de significado.** O local não tem baseline de release,
então "código novo" é conjunto vazio: 3 condições ficam sem denominador e as outras 5 passam
trivialmente. O remoto avalia sobre **277 linhas** de código novo e reprova 4. Ler "New Code todo
verde" no local como progresso seria o erro exato que este espelho pode induzir — por isso o
readout marca as 3 como *não avaliada* em vez de omiti-las, e o README diz para comparar só o
Overall.

### O que isto diz sobre o trabalho restante

- **A duplicação está resolvida** (1,5% contra o teto de 3%) — comprovado, não estimado.
- **Cobertura é o item de maior distância:** 37,3% contra ≥ 80%. É a onda 2 inteira.
- **`reliability_rating` continua D.** Vale investigar: a spec da onda 1 previa que corrigir um
  único `typescript:S7767` levaria o rating a C. O local diz que não levou.
- **Hotspots seguem 0% revisados** (20 no local). Revisar exige permissão de administração no
  remoto — que é justamente o que falta (⚠ registrado na spec da onda 1). **No local isso não é
  bloqueio:** o token de admin é nosso, então os 20 podem ser classificados aqui para ensaiar o
  efeito no gate antes de pedir a permissão.

## Edge Cases

- WHEN o gate já existe com condição divergente THEN SHALL **corrigir** (`update_condition`), não duplicar
- WHEN o gate tem condição a mais (não prevista) THEN SHALL removê-la e **dizer qual** — divergência silenciosa é o risco que o D1 apontou
- WHEN o gate built-in `Sonar way` for o alvo THEN SHALL recusar: gate built-in não é editável
- WHEN nenhuma análise existe ainda THEN o readout SHALL dizer "sem análise" em vez de fingir resultado
- WHEN `new_*` não tiver código novo a avaliar THEN a condição vem sem valor — SHALL exibir como "não avaliada", não como aprovada
