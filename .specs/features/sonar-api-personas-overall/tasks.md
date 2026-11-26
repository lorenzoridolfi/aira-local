# Saneamento do Sonar (overall) — api-personas-sinteticas-quali — Tasks

**Spec**: `.specs/features/sonar-api-personas-overall/spec.md`
**Design**: inline (nenhuma decisão arquitetural nova — as 3 gray areas foram decididas)
**Status**: Done
**Worktree**: `Plataform-sonar-personas-overall` · branch `fix/sonar-api-personas-overall` · base `c8e93150`

## Decisões do usuário (2026-08-04)

- **GA-1 → Opção A**: Postgres descartável no CodeBuild; a suíte completa passa a medir a cobertura
- **GA-2 → Opção A**: `sonar.issue.ignore.multicriteria` para `S2245` em `camada_psicografica.py`
- **GA-3 → ajustar os testes**: o código de produção está certo; as asserções apodreceram

---

## Gate Check Commands

| Gate | Comando | Esperado |
|---|---|---|
| **quick** | `.venv/bin/python -m pytest tests -q -m "not pg"` | `320 passed, 78 deselected` |
| **full** | `PERSONAS_QUALI_TEST_DB=$PROBE DATABASE_URL=$PROBE .venv/bin/python -m pytest tests -q` | `398 passed` (hoje: 396 passed, 2 failed) |
| **cobertura** | `... --cov=src --cov-report=term` | `TOTAL 5218 ... ≥ 80%` |
| **sonar-local** | `pnpm sonar:scan --target=api-personas` (sem gate) | 0 issues `S3776`; hotspots `S2245` ausentes |

`$PROBE = postgresql://aira:<pw>@localhost:5432/personas_quali_probe` (banco descartável no
container `aira-postgres`). Venv: `python 3.13.12` do pyenv — **não** o `python3` do host (3.14.3).

---

## Execution Plan

```
Fase 1 — CI passa a medir o que a suíte produz
  T1 ──→ T2

Fase 2 — suíte completa fica verde   (independente da Fase 1)
  T3 [P]
  T4 [P]

Fase 3 — S3776, uma função por task  (T5 primeiro: é a única no new code)
  T5 ──→ T6 ──→ T7 ──→ T8 ──→ T9

Fase 4 — hotspots
  T10

Fase 5 — verificação de ponta a ponta
  T1,T2,T3,T4,T9,T10 ──→ T11
```

---

## Task Breakdown

### T1: `test-coverage.mjs` roda a suíte completa quando há banco

**What**: Tornar o filtro `-m "not pg"` condicional a `PERSONAS_QUALI_TEST_DB`
**Where**: `apps/api-personas-sinteticas-quali/scripts/test-coverage.mjs`
**Depends on**: None
**Reuses**: a guarda de mtime do `coverage.xml` já existente no arquivo
**Requirement**: SONP-02, SONP-03

**Done when**:

- [ ] Com `PERSONAS_QUALI_TEST_DB` definida, o pytest roda **sem** `-m "not pg"`
- [ ] Sem a variável, o pytest roda **com** `-m "not pg"` (dev local sem banco segue funcionando)
- [ ] O script recusa (exit ≠ 0, sem rodar nada) se a URL contiver `rds.amazonaws.com`
- [ ] O comentário do topo explica por que o filtro deixou de ser incondicional
- [ ] A guarda de mtime do `coverage.xml` permanece intacta
- [ ] Gate **quick** passa: `320 passed, 78 deselected`

**Tests**: none (script de harness; verificado pelos dois modos de execução)
**Gate**: quick
**Commit**: `ci(api-personas): roda a suite pg na cobertura quando ha banco`

---

### T2: Postgres descartável no `pre_build` do CodeBuild

**What**: Subir `postgres:16` no build, esperar aceitar conexão e exportar as duas envs
**Where**: `apps/api-personas-sinteticas-quali/buildspec.yml`
**Depends on**: T1
**Reuses**: o daemon Docker que o build já usa (`docker build`/`docker push` na fase `build`)
**Requirement**: SONP-01, SONP-03

**Done when**:

- [ ] `pre_build` sobe um container Postgres com banco descartável, **antes** do passo de cobertura
- [ ] Há espera ativa até o banco aceitar conexão (retry com timeout), não `sleep` fixo
- [ ] `PERSONAS_QUALI_TEST_DB` e `DATABASE_URL` apontam para esse banco
- [ ] Se o banco não subir, o passo falha **ruidosamente** — não cai em silêncio para `-m "not pg"`
- [ ] `sonar.qualitygate.wait` continua **ausente** (não reintroduzir)
- [ ] O comentário registra o ganho medido: 67,6 % → 85,9 %
- [ ] `node scripts/dev/sonar-buildspec-check.mjs --target=api-personas` não regride

**Tests**: none (config de CI)
**Gate**: none — verificado por leitura + a guarda do buildspec
**Commit**: `ci(api-personas): sobe postgres descartavel para a suite pg medir cobertura`

---

### T3: `_HEAD`/`_PREV_HEAD` deixam de ser literais desatualizados [P]

**What**: Derivar o head do Alembic do próprio diretório de versões (ou atualizar os literais)
**Where**: `apps/api-personas-sinteticas-quali/tests/integration/test_migrations.py`
**Depends on**: None
**Reuses**: o `ScriptDirectory` do Alembic que o teste já importa
**Requirement**: SONP-04

**Done when**:

- [ ] `test_upgrade_head_and_schema_matches_metadata` passa (head real: `m3f4a5b6c7d8`)
- [ ] O teste de downgrade continua exercitando a revisão imediatamente anterior
- [ ] Uma migration nova **não** volta a quebrar o teste em silêncio
- [ ] Gate **full** deixa de listar `test_migrations` entre as falhas

**Tests**: integration
**Gate**: full
**Commit**: `test(api-personas): deriva o head do alembic em vez de fixar a revisao`

---

### T4: Shape de `resultados` inclui os atributos custom [P]

**What**: Atualizar a asserção de chaves da persona no resultado da entrevista
**Where**: `apps/api-personas-sinteticas-quali/tests/integration/test_entrevista_service.py`
**Depends on**: None
**Reuses**: o próprio corpo do teste (`test_resultados_entrevista_shape_e_amostra`)
**Requirement**: SONP-05

**Done when**:

- [ ] A asserção inclui `atributos_demograficos`, `atributos_comportamentais`, `atributos_firmograficos`
- [ ] Confirmado por leitura do código de produção que as 3 chaves são intencionais
- [ ] Gate **full** deixa de listar `test_entrevista_service` entre as falhas

**Tests**: integration
**Gate**: full
**Commit**: `test(api-personas): shape de resultados inclui os atributos custom`

---

### T5: `openai_client.structured` — CC 34 → < 15 ⭐ primeiro da fase

**What**: Decompor `structured` em unidades nomeadas
**Where**: `src/personas_sinteticas_quali/adapters/llm/openai_client.py:152-233`
**Depends on**: None
**Reuses**: `tests/unit/test_llm_client.py`
**Requirement**: SONP-06

**Por que primeiro**: é a **única** issue dentro do *new code period* — fecha
`new_software_quality_high_issues` sozinha.

**Done when**:

- [ ] Nenhuma função do arquivo excede CC 15
- [ ] O contrato de retry/erro é idêntico (nenhuma exceção passa a vazar ou a ser engolida)
- [ ] ⚠️ Nada na resposta nem no erro revela provider, modelo ou endpoint
- [ ] Cobertura do arquivo não cai (hoje 76 %)
- [ ] Gate **quick** passa: `320 passed`

**Tests**: unit
**Gate**: quick
**Commit**: `refactor(api-personas): decompoe structured do cliente LLM (S3776)`

---

### T6: `entrevista_service._processar_uma_persona` — CC 36 → < 15

**What**: Decompor a função de 106 linhas
**Where**: `src/personas_sinteticas_quali/application/entrevista_service.py:94-199`
**Depends on**: T5
**Reuses**: `tests/integration/test_entrevista_service.py`
**Requirement**: SONP-07

**Done when**:

- [ ] Nenhuma função do arquivo excede CC 15
- [ ] Contagem de tentativas de retry preservada
- [ ] Ordem e formato dos eventos de progresso preservados
- [ ] Gate **full** passa: `398 passed`

**Tests**: integration
**Gate**: full
**Commit**: `refactor(api-personas): decompoe o processamento de persona (S3776)`

---

### T7: `sintese_service._sintetizar_events` — CC 28 → < 15

**What**: Decompor a função de 116 linhas
**Where**: `src/personas_sinteticas_quali/application/sintese_service.py:28-143`
**Depends on**: T6
**Reuses**: `tests/integration/test_sintese_service.py`
**Requirement**: SONP-08

**Done when**:

- [ ] A função fica abaixo de CC 15
- [ ] A **ordem** dos eventos SSE emitidos é idêntica
- [ ] ⚠️ `tipo=concluido` continua sendo emitido no fim (fim de stream ≠ sucesso)
- [ ] Gate **full** passa: `398 passed`

**Tests**: integration
**Gate**: full
**Commit**: `refactor(api-personas): decompoe o stream de sintese (S3776)`

---

### T8: `sintese_service.gerar_entrevista_stream` — CC 16 → < 15

**What**: Decompor a função de 75 linhas
**Where**: `src/personas_sinteticas_quali/application/sintese_service.py:230-304`
**Depends on**: T7
**Reuses**: as unidades extraídas em T7, se houver sobreposição
**Requirement**: SONP-09

**Done when**:

- [ ] Nenhuma função do arquivo excede CC 15
- [ ] Ordem dos eventos preservada
- [ ] Gate **full** passa: `398 passed`

**Tests**: integration
**Gate**: full
**Commit**: `refactor(api-personas): decompoe gerar_entrevista_stream (S3776)`

---

### T9: `sse._wrap` — CC 21 → < 15

**What**: Decompor o wrapper de SSE
**Where**: `src/personas_sinteticas_quali/adapters/http/sse.py:26-70`
**Depends on**: T8
**Reuses**: `tests/unit/test_sse_wrap.py`
**Requirement**: SONP-10

**Done when**:

- [ ] `_wrap` fica abaixo de CC 15
- [ ] Heartbeat continua sendo emitido no intervalo configurado
- [ ] Desconexão do cliente continua encerrando o gerador
- [ ] Gate **quick** passa: `320 passed`

**Tests**: unit
**Gate**: quick
**Commit**: `refactor(api-personas): decompoe o wrapper de SSE (S3776)`

---

### T10: Suprimir `S2245` em `camada_psicografica.py`

**What**: Regra `ignore.multicriteria` com justificativa escrita
**Where**: `apps/api-personas-sinteticas-quali/sonar-project.properties`
**Depends on**: None
**Reuses**: o padrão de comentário justificado que o arquivo já usa
**Requirement**: SONP-11

**Done when**:

- [ ] Regra restrita a `python:S2245` **e** a `camada_psicografica.py` (não global)
- [ ] Comentário nomeia: o que é sorteado, por que não é criptográfico, e que
      `canChangeStatus: false` fecha a via de marcar como SAFE no painel
- [ ] A/B no Sonar **local** prova que os 7 hotspots somem
- [ ] A/B prova que a condição `security_hotspots_reviewed` sai da lista do gate

**Tests**: none (config)
**Gate**: sonar-local
**Commit**: `chore(api-personas): suprime S2245 do sorteio de tracos de persona`

---

### T11: Verificação de ponta a ponta

**What**: Rodar os 3 gates e registrar o resultado medido
**Where**: `.specs/features/sonar-api-personas-overall/verificacao.md`
**Depends on**: T1, T2, T3, T4, T9, T10
**Requirement**: todos
**Requirement**: SONP-01..11

**Done when**:

- [ ] Gate **quick**: `320 passed, 78 deselected`
- [ ] Gate **full**: `398 passed, 0 failed`
- [ ] Cobertura `TOTAL` ≥ 80 % (previsão: ~86 %)
- [ ] Sonar local: 0 `S3776`, 0 hotspots `S2245`
- [ ] Nenhuma das 11 condições hoje verdes regrediu
- [ ] `verificacao.md` registra os números **medidos**, não os esperados

**Tests**: none (verificação)
**Gate**: full + sonar-local
**Commit**: `docs(api-personas): registra a verificacao do saneamento overall`

---

## Task Granularity Check

| Task | Escopo | Status |
|---|---|---|
| T1 | 1 arquivo, 1 condicional | ✅ |
| T2 | 1 arquivo, 1 fase do buildspec | ✅ |
| T3 | 1 teste | ✅ |
| T4 | 1 asserção | ✅ |
| T5–T9 | 1 função cada | ✅ |
| T10 | 1 bloco de config | ✅ |
| T11 | verificação | ✅ |

## Diagram-Definition Cross-Check

| Task | `Depends on` no corpo | Diagrama | Status |
|---|---|---|---|
| T1 | None | raiz da Fase 1 | ✅ |
| T2 | T1 | `T1 → T2` | ✅ |
| T3 | None | `[P]`, sem seta de entrada | ✅ |
| T4 | None | `[P]`, sem seta de entrada | ✅ |
| T5 | None | raiz da Fase 3 | ✅ |
| T6 | T5 | `T5 → T6` | ✅ |
| T7 | T6 | `T6 → T7` | ✅ |
| T8 | T7 | `T7 → T8` | ✅ |
| T9 | T8 | `T8 → T9` | ✅ |
| T10 | None | raiz da Fase 4 | ✅ |
| T11 | T1,T2,T3,T4,T9,T10 | 6 setas de entrada | ✅ |

T7 e T8 tocam o **mesmo arquivo** — por isso são sequenciais, não `[P]`.

## Test Co-location Validation

Não existe `.specs/codebase/TESTING.md` neste repositório. A matriz abaixo foi derivada da
**convenção observada no código**: `application/` e `adapters/persistence/` são cobertos por
`tests/integration/` (marcados `pg`); `adapters/llm`, `adapters/http/sse` e `domain/` por
`tests/unit/`.

| Task | Camada tocada | Convenção exige | Task declara | Status |
|---|---|---|---|---|
| T1 | script de harness | none | none | ✅ |
| T2 | config de CI | none | none | ✅ |
| T3 | tests/integration | integration | integration | ✅ |
| T4 | tests/integration | integration | integration | ✅ |
| T5 | adapters/llm | unit | unit | ✅ |
| T6 | application | integration | integration | ✅ |
| T7 | application | integration | integration | ✅ |
| T8 | application | integration | integration | ✅ |
| T9 | adapters/http | unit | unit | ✅ |
| T10 | config | none | none | ✅ |
| T11 | — | — | none | ✅ |

Nenhuma task produz código sem verificação. Os refactors T5–T9 são de comportamento
preservado — a verificação é a suíte existente continuar verde, mais a queda de CC medida
no Sonar local.
