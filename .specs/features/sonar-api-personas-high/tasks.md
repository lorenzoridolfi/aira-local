# Sonar api-personas — Tasks

**Spec**: `.specs/features/sonar-api-personas-high/spec.md`
**Status**: Draft
**Worktree**: `/Users/user/Projetos/Aira/Plataform-sonar-personas` · branch `fix/sonar-api-personas-high`

> **Design**: não há `design.md`. Não há decisão arquitetural — a arquitetura hexagonal do
> serviço é preservada integralmente; toda mudança é interna a funções existentes. A decisão
> de método (teste de caracterização antes de refatorar função pura) está na spec, em P2.

---

## Comandos de gate

Derivados de `apps/api-personas-sinteticas-quali/package.json` e `pyproject.toml` — não de
documentação, que pode estar defasada.

| Gate | Comando | Duração |
|---|---|---|
| **quick** | `./.venv/bin/python -m pytest -q -m "not pg"` | ~11 s |
| **full** | `pnpm --filter api-personas-sinteticas-quali test` | ~15 s |
| **coverage** | `pnpm --filter api-personas-sinteticas-quali test:coverage` | ~30 s |
| **sonar** | `pnpm sonar:scan --target=api-personas` (depois de T3) | ~2 min |

Todos rodam de `apps/api-personas-sinteticas-quali`. **Baseline: 202 passando** após T2
(hoje: 200 passando + 2 falhando). Nenhuma task pode reduzir esse número.

**Tipos de teste** (do que existe em `tests/`): `unit` (`tests/unit/`, sem I/O),
`integration` (`tests/integration/`, exige Postgres — marcador `pg`, **deselecionado** no
gate quick), `e2e` (`tests/e2e/`, TestClient FastAPI).

⚠️ Nenhuma task desta lista roda `-m pg`: exigem Postgres real e **duas execuções `-m pg` em
paralelo corrompem o estado uma da outra**. Tasks `[P]` usam apenas o gate quick.

---

## Execution Plan

### Fase 0 — Fundação (sequencial)

```
T1 → T2 → T3
```

### Fase 1 — S1192 e S5754 (paralelo por arquivo)

```
        ┌→ T4  auth.py            ─┐
        ├→ T5  routes/personas.py ─┤
T3 ─────┼→ T6  main.py            ─┼──→ Fase 2
        ├→ T7  entrevista_service ─┤
        ├→ T8  roteiro.py         ─┤
        └→ T9 → T10 → T11  camada_psicografica.py (mesmo arquivo: sequencial)
```

### Fase 2 — S3776 com cobertura pronta (paralelo)

```
T8  ──→ T13  roteiro.py
        ┌→ T12  persona_dados.py
Fase 1 ─┤
        └→ T14  pdf_export.py
```

### Fase 3 — S3776 de funções puras: caracterizar → refatorar

Pipeline por arquivo. Dentro de cada arquivo é sequencial (mesmo arquivo); entre arquivos, paralelo.

```
gerador_personas.py:      T15 → T16 → T17 → T18
camada_psicografica.py:   T11 → T19 → T20 → T21 → T22
entrevista_service.py:    T7  → T23 → T24
```

### Fase 4 — BLOCKER

```
T25  grupos_stream_service.py   (independente — nenhum arquivo em comum)
```

### Fase 5 — MEDIUM

```
Fase 3 ──┬→ T26  S1172   (toca camada_psicografica + gerador_personas + repositories + persona_dados)
         ├→ T27  S3358   (camada_psicografica)   ──→ sequencial com T26
         ├→ T28  S3457   (camada_psicografica + gerador_personas)
         ├→ T29  S6796   (openai_client + ports/llm)  [P]
         └→ T30  S125 + S108 (persona_generation + sintese_service)  [P]
```

### Fase 6 — Verificação

```
Tudo ──→ T31
```

---

## Task Breakdown

### T1: Preparar venv 3.13.12 e registrar baseline ✅ CONCLUÍDA

**What**: venv da worktree no interpretador correto + baseline da suíte medido
**Where**: `apps/api-personas-sinteticas-quali/.venv`
**Depends on**: None
**Requirement**: SPH-01

**Done when**:
- [x] `.venv/bin/python --version` reporta **3.13.12** (versão reportada, não existência do binário)
- [x] `pip install -e ".[dev]"` conclui sem erro
- [x] Baseline registrado: `2 failed, 202 passed, 78 deselected`
- [x] As 2 falhas confirmadas como pré-existentes (reproduzem na worktree principal)

**Tests**: none · **Gate**: quick
**Commit**: nenhum (`.venv` é ignorado pelo git)

---

### T2: Alinhar os 2 asserts desatualizados de `test_config.py`

**What**: atualizar os asserts para os defaults vigentes do código, tornando a suíte verde
**Where**: `tests/unit/test_config.py` (linhas 41 e 162)
**Depends on**: T1
**Reuses**: nada
**Requirement**: SPH-01

**Done when**:
- [ ] `test_env_branch_resolves_and_defaults` espera `llm_model == "gpt-5.4"` (default de `config.py:150`, fixado por `f04c24f9`)
- [ ] `test_personas_concurrency_sanitization[None-3]` vira `[None-5]`, casando com `personas_concurrency: int = 5` (`config.py:139`)
- [ ] Nenhum arquivo de `src/` alterado nesta task
- [ ] Gate quick passa: **204 passando, 0 falhando**

**Verify**: `./.venv/bin/python -m pytest -q -m "not pg"` → `204 passed`

**Tests**: unit · **Gate**: quick
**Commit**: `test(api-personas): alinha asserts de config aos defaults vigentes`

---

### T3: Adicionar o alvo `api-personas` ao Sonar local

**What**: serviço de scanner no compose + entrada em `TARGETS`, permitindo verificar as issues
localmente com o mesmo motor do remoto
**Where**: `docker-compose.yml`, `scripts/dev/sonar-local.mjs`
**Depends on**: T2
**Reuses**: serviço `sonar-scanner-squad` (compose) e a entrada `'api-ai-squad'` de `TARGETS` — mesmo padrão, mesma justificativa de serviço explícito em vez de mount parametrizado
**Requirement**: SPH-32

**Done when**:
- [ ] Serviço `sonar-scanner-personas` no compose, `profiles: [sonar-scan]`, montando `apps/api-personas-sinteticas-quali` em `/usr/src`
- [ ] Entrada `'api-personas'` em `TARGETS` com `projectKey`, `coverageFile: apps/api-personas-sinteticas-quali/coverage.xml`, `coverageCmd` do `test:coverage`, `gate: null`
- [ ] `knownFailures` da entrada reflete o baseline **pós-T2** (zero falhas)
- [ ] `pnpm sonar:scan --target=api-personas` conclui e publica no Sonar local
- [ ] **Calibração**: o scan local reproduz as contagens do remoto — **39 HIGH, 22 MEDIUM, 1 BLOCKER**

**Verify**:
```
pnpm sonar:up && pnpm sonar:scan --target=api-personas
```
Comparar as contagens com o remoto:
```
curl -s -u "$(cat .sonar-local/remote-token):" \
  "https://sonarlab.mjv.com.br/api/issues/search?components=Aira-Plataform-Dev-Api-Personas-Sinteticas-Quali&issueStatuses=OPEN,CONFIRMED&ps=1&facets=impactSeverities"
```

> ⚠️ **Esta task é o instrumento de medição de todas as outras.** Se as contagens locais
> **não** baterem com o remoto, o instrumento está descalibrado e não serve de prova: nesse
> caso, registrar a divergência, parar, e reportar — não seguir com verificação por leitura de
> código. Verificação local não calibrada já produziu inventário falso neste monorepo.

**Tests**: none · **Gate**: sonar
**Commit**: `chore(sonar): adiciona alvo api-personas ao scan local`

---

### T4: `S1192` em `auth.py` [P]

**What**: extrair o literal `"Serviço temporariamente indisponível"` (3×) para constante
**Where**: `src/personas_sinteticas_quali/adapters/http/auth.py:99`
**Depends on**: T3 · **Requirement**: SPH-02

**Done when**:
- [ ] Constante de módulo nomeada pelo significado, não pelo conteúdo
- [ ] Valor da string byte-a-byte idêntico (acentuação inclusa)
- [ ] A mensagem **não** revela provider, modelo ou endpoint de LLM
- [ ] Gate quick: 204 passando

**Tests**: unit (arquivo tem 97,7% de cobertura) · **Gate**: quick
**Commit**: `refactor(api-personas): extrai constante de mensagem em auth (S1192)`

---

### T5: `S1192` em `routes/personas.py` [P]

**What**: extrair o literal `"Nenhum ID informado"` (3×) para constante
**Where**: `src/personas_sinteticas_quali/adapters/http/routes/personas.py:238`
**Depends on**: T3 · **Requirement**: SPH-03

**Done when**:
- [ ] Constante de módulo; valor idêntico
- [ ] Gate quick: 204 passando

**Tests**: unit · **Gate**: quick
**Commit**: `refactor(api-personas): extrai constante de mensagem em rotas de personas (S1192)`

---

### T6: `S1192` do prefixo `"/personas"` em `main.py` [P]

**What**: extrair o prefixo de rota `"/personas"` (8×) para constante
**Where**: `src/personas_sinteticas_quali/main.py:81`
**Depends on**: T3 · **Requirement**: SPH-04

**Done when**:
- [ ] Constante `PREFIXO_PERSONAS = "/personas"` no módulo
- [ ] **Nenhuma rota muda de caminho** — nem barra a mais, nem a menos. O gateway faz
      `rewritePrefix: '/personas'`; qualquer divergência produz 404 ou 307 em hairpin
- [ ] Gate full passa, incluindo os testes e2e que batem nas rotas

**Verify**: comparar `[r.path for r in app.routes]` antes e depois — listas idênticas

**Tests**: e2e · **Gate**: full
**Commit**: `refactor(api-personas): extrai constante do prefixo de rota (S1192)`

---

### T7: `S1192` em `entrevista_service.py` [P]

**What**: extrair `"Entrevista não encontrada"` (9×) para constante
**Where**: `src/personas_sinteticas_quali/application/entrevista_service.py:523`
**Depends on**: T3 · **Requirement**: SPH-05

**Done when**:
- [ ] Constante de módulo; usada nas 9 ocorrências
- [ ] As 9 são todas argumento de `EntrevistaNaoEncontrada` — se alguma tiver outro uso, ela
      **não** é agrupada (mensagens iguais por coincidência não são a mesma mensagem)
- [ ] Gate quick: 204 passando

**Tests**: unit · **Gate**: quick
**Commit**: `refactor(api-personas): extrai constante de erro de entrevista (S1192)`

---

### T8: `S1192` em `roteiro.py` [P]

**What**: extrair `"Não informado"` (4×) para constante
**Where**: `src/personas_sinteticas_quali/application/roteiro.py:95`
**Depends on**: T3 · **Requirement**: SPH-06

**Done when**:
- [ ] Constante de módulo; valor idêntico, **incluindo a caixa** (`"Não informado"` com N
      maiúsculo é distinto de `"não informado"` de `camada_psicografica.py` — não unificar)
- [ ] Gate quick: 204 passando

**Tests**: unit (arquivo tem 91,0%) · **Gate**: quick
**Commit**: `refactor(api-personas): extrai constante de placeholder em roteiro (S1192)`

---

### T9: `S1192` — 10 marcadores de fala em `camada_psicografica.py`

**What**: extrair os 10 literais de vício de linguagem para constantes nomeadas
**Where**: `src/personas_sinteticas_quali/application/geracao/camada_psicografica.py:38–59`
**Depends on**: T3 · **Requirement**: SPH-07

Literais: `"de certa forma"` (8×), `"sei lá"` (7×), `"tipo assim"` (4×), `"meio que"` (3×),
`"na verdade"` (3×), `"então"` (6×), `"sabe?"` (8×), `"então assim"` (3×), `"pois é"` (9×),
`"acho que"` (7×).

**Done when**:
- [ ] 10 constantes de módulo, nomeadas por significado (`MARCADOR_HESITACAO`, …)
- [ ] **Ordem e multiplicidade de cada lista preservadas** — as listas são amostradas por
      `random.choice`; repetição é peso, não engano. Um literal que aparece 3× numa lista
      precisa continuar aparecendo 3×
- [ ] Nenhum literal é unificado com outro de grafia diferente
- [ ] Gate quick: 204 passando

**Verify**: comparar as listas de marcadores antes/depois por igualdade de valor
(`assert listas_antes == listas_depois`), não por inspeção visual

**Tests**: unit · **Gate**: quick
**Commit**: `refactor(api-personas): extrai constantes de marcadores de fala (S1192)`

---

### T10: `S1192` — placeholders restantes em `camada_psicografica.py`

**What**: extrair `"médio"` (3×), `"não informado"` (8×), `"Média"` (6×)
**Where**: `camada_psicografica.py:171`, `:335`, `:1454`
**Depends on**: T9 (mesmo arquivo) · **Requirement**: SPH-08

**Done when**:
- [ ] 3 constantes; caixa preservada (`"médio"` ≠ `"Média"` ≠ `"Não informado"` do `roteiro.py`)
- [ ] Onde o literal for comparado (`== "médio"`) e onde for atribuído, a **mesma** constante é usada
- [ ] Gate quick: 204 passando

**Tests**: unit · **Gate**: quick
**Commit**: `refactor(api-personas): extrai constantes de placeholder psicográfico (S1192)`

---

### T11: `S5754` — dois `except:` nus

**What**: estreitar os dois `except:` sem classe para as exceções concretas esperadas
**Where**: `camada_psicografica.py:2138` e `:2278`
**Depends on**: T10 (mesmo arquivo) · **Requirement**: SPH-09, SPH-10

O de `:2138` envolve `open()` + `json.load()` do arquivo de perguntas, com `pass` no fallback.

**Done when**:
- [ ] Cada `except:` passa a nomear a classe concreta — para leitura de JSON,
      `(OSError, json.JSONDecodeError)`
- [ ] `KeyboardInterrupt` e `SystemExit` deixam de ser engolidos
- [ ] **Teste novo** cobrindo os dois caminhos de falha: arquivo ausente e arquivo com JSON
      inválido — provando que o fallback ainda ocorre
- [ ] Se o `except` estreitado deixar escapar algo que antes era engolido, o comportamento é
      aceito **apenas** com teste do caminho feliz provando que não ocorre em operação normal
- [ ] Gate quick: 204 + os novos testes

**Tests**: unit · **Gate**: quick
**Commit**: `fix(api-personas): estreita except nu na leitura de perguntas (S5754)`

---

### T12: `S3776` — `perfil_detalhe` [P]

**What**: reduzir a complexidade cognitiva de 83 para ≤15
**Where**: `src/personas_sinteticas_quali/domain/persona_dados.py:252` (217 linhas)
**Depends on**: T3 · **Requirement**: SPH-11
**Reuses**: `resumo_fields` do mesmo módulo; chamada por `domain/entities.py:49`

Arquivo com **94,3% de cobertura** — a rede já existe, não precisa de caracterização prévia.

**Done when**:
- [ ] Complexidade da função ≤15, medida pelo scan de T3
- [ ] Auxiliares privadas ao módulo (prefixo `_`), sem ampliar `domain/__init__.py`
- [ ] Nomes descrevem a decisão de negócio, não a mecânica
- [ ] Cobertura de `persona_dados.py` ≥ 94,3%
- [ ] Gate quick: 204 passando, **sem editar nenhum teste**

**Tests**: unit · **Gate**: quick
**Commit**: `refactor(api-personas): reduz complexidade de perfil_detalhe (S3776)`

---

### T13: `S3776` — `parse_roteiro` e `montar_prompt_persona`

**What**: reduzir 18→≤15 e 17→≤15
**Where**: `src/personas_sinteticas_quali/application/roteiro.py:5` e `:54`
**Depends on**: T8 (mesmo arquivo) · **Requirement**: SPH-12, SPH-13

Arquivo com **91,0% de cobertura**. `montar_prompt_persona` devolve `str` — se a cobertura
existente não exercitar todos os ramos, adicionar caracterização antes.

**Done when**:
- [ ] Ambas ≤15
- [ ] Saída de `montar_prompt_persona` idêntica para as mesmas entradas — comparação de string completa
- [ ] Cobertura de `roteiro.py` ≥ 91,0%
- [ ] Gate quick: 204 passando, sem editar testes existentes

**Tests**: unit · **Gate**: quick
**Commit**: `refactor(api-personas): reduz complexidade de roteiro (S3776)`

---

### T14: `S3776` — `gerar_pdf_entrevista` [P]

**What**: reduzir 45 → ≤15
**Where**: `src/personas_sinteticas_quali/adapters/pdf/pdf_export.py:29` (129 linhas)
**Depends on**: T3 · **Requirement**: SPH-14

Arquivo com **93,5% de cobertura**. Devolve `bytes` — PDF não é byte-determinístico
(carrega timestamp), então a comparação é do **conteúdo textual extraído**, não do binário.

**Done when**:
- [ ] Função ≤15
- [ ] Teste compara o texto extraído do PDF antes/depois, não os bytes
- [ ] O gate case-sensitive de campos firmográficos B2B continua funcionando — este arquivo já
      teve regressão nesse ponto; incluir caso B2B no teste
- [ ] Cobertura ≥ 93,5%
- [ ] Gate quick: 204 passando

**Tests**: unit · **Gate**: quick
**Commit**: `refactor(api-personas): reduz complexidade da exportação de PDF (S3776)`

---

### T15: Testes de caracterização de `gerador_personas.py`

**What**: congelar a saída das 5 funções puras alvo **antes** de qualquer edição
**Where**: `tests/unit/test_gerador_personas_caracterizacao.py` (novo)
**Depends on**: T3 · **Requirement**: SPH-15…19

Alvos: `_normalizar_demograficos`, `_indexar_atributos`, `_extrair_atributos_customizados`,
`_validar_e_corrigir_perfis`, `_gerar_perfis_basicos`.

**Done when**:
- [ ] Cada função tem casos: entrada completa, entrada mínima, campos `None`, listas vazias, **B2C e B2B**
- [ ] Aleatoriedade com semente fixa
- [ ] Todos os testes **passam contra o código atual, sem alteração nenhuma em `src/`**
- [ ] Cobertura de `gerador_personas.py` sobe de 43,8% (registrar o valor atingido)
- [ ] Gate quick verde

> Um teste de caracterização que não passa contra o código atual está descrevendo o
> comportamento errado. Ele documenta o que **é**, não o que deveria ser.

**Tests**: unit · **Gate**: quick
**Commit**: `test(api-personas): caracteriza gerador_personas antes da refatoração`

---

### T16: `S3776` — as 3 funções pequenas de `gerador_personas.py`

**What**: reduzir `_normalizar_demograficos` (33), `_indexar_atributos` (18),
`_extrair_atributos_customizados` (20) para ≤15
**Where**: `gerador_personas.py:154`, `:391`, `:437`
**Depends on**: T15 · **Requirement**: SPH-15, SPH-16, SPH-17

**Done when**:
- [ ] As 3 ≤15
- [ ] Testes de T15 passam **sem uma linha alterada**
- [ ] Gate quick verde

**Tests**: unit · **Gate**: quick
**Commit**: `refactor(api-personas): reduz complexidade dos helpers de gerador_personas (S3776)`

---

### T17: `S3776` — `_validar_e_corrigir_perfis` (118)

**What**: reduzir 118 → ≤15
**Where**: `gerador_personas.py:489` (163 linhas)
**Depends on**: T16 (mesmo arquivo) · **Requirement**: SPH-18

**Done when**:
- [ ] ≤15
- [ ] Cada regra de validação/correção vira função nomeada pela **regra de negócio**
- [ ] Testes de T15 passam sem alteração
- [ ] Código morto encontrado durante a extração é removido e **citado na mensagem do commit**
- [ ] `duplicated_lines_density` do projeto continua < 3%
- [ ] Gate quick verde

**Tests**: unit · **Gate**: quick
**Commit**: `refactor(api-personas): decompõe validação de perfis (S3776)`

---

### T18: `S3776` — `_gerar_perfis_basicos` (31)

**What**: reduzir 31 → ≤15
**Where**: `gerador_personas.py:656` (139 linhas)
**Depends on**: T17 (mesmo arquivo) · **Requirement**: SPH-19

**Done when**:
- [ ] ≤15
- [ ] Testes de T15 passam sem alteração
- [ ] Gate quick verde

**Tests**: unit · **Gate**: quick
**Commit**: `refactor(api-personas): decompõe geração de perfis básicos (S3776)`

---

### T19: Teste de caracterização de `gerar_prompt_simulacao`

**What**: congelar a saída da função de complexidade **279** antes de tocá-la
**Where**: `tests/unit/test_prompt_simulacao_caracterizacao.py` (novo)
**Depends on**: T11 (mesmo arquivo) · **Requirement**: SPH-21

484 linhas montando um system prompt. Determinística dado o input — o caso ideal para golden test.

**Done when**:
- [ ] Compara a **string de saída completa**, não trechos — um `assert` por cenário
- [ ] Cenários: persona B2C completa; persona B2B completa (setor, porte, autoridade,
      responsabilidades, processo de decisão, exposição a risco, ambição); perfil mínimo;
      `identidade=None`; `resumo_persona=None`; `tema=None`; listas vazias
- [ ] `random` com semente fixa
- [ ] Golden armazenado em arquivo à parte, não inline no teste
- [ ] Passa contra o código atual **sem alterar `src/`**
- [ ] Cobertura de `camada_psicografica.py` sobe de 21,7% (registrar o valor)

**Tests**: unit · **Gate**: quick
**Commit**: `test(api-personas): caracteriza gerar_prompt_simulacao antes da refatoração`

---

### T20: `S3776` — `gerar_prompt_simulacao` (279)

**What**: reduzir 279 → ≤15
**Where**: `camada_psicografica.py:470`
**Depends on**: T19 · **Requirement**: SPH-21

**Done when**:
- [ ] ≤15 — o alvo mais agressivo da spec; provavelmente exige uma função por bloco do prompt
- [ ] Cada auxiliar monta **um bloco** do prompt e é nomeada por ele
      (`_bloco_axiomas`, `_bloco_hierarquia_midia`), retornando `str`
- [ ] Golden de T19 passa **byte a byte, sem alteração no teste**
- [ ] `duplicated_lines_density` < 3%
- [ ] Gate quick verde

> Se o golden falhar, a refatoração está errada — **não** o golden. Regravar o golden anula
> a única prova que esta task tem.

**Tests**: unit · **Gate**: quick
**Commit**: `refactor(api-personas): decompõe montagem do prompt de simulação (S3776)`

---

### T21: `S3776` — `enriquecer_persona` (33)

**What**: caracterizar e reduzir 33 → ≤15
**Where**: `camada_psicografica.py:281` (188 linhas)
**Depends on**: T20 (mesmo arquivo) · **Requirement**: SPH-20

Devolve dict com `perfil_voz`, `ancoras_contexto`, `mapa_ignorancia`, `hierarquia_midia`,
`cidade_inferida`. Usa `random` — semente fixa obrigatória.

**Done when**:
- [ ] Caracterização escrita e aprovada **antes** da edição, no mesmo commit ou anterior
- [ ] ≤15
- [ ] `cidade_inferida` continua `None` quando já havia cidade ou quando a inferência falha —
      caso explicitamente testado
- [ ] Gate quick verde

**Tests**: unit · **Gate**: quick
**Commit**: `refactor(api-personas): decompõe enriquecimento de persona (S3776)`

---

### T22: `S3776` — `_filtrar_por_categoria` (29)

**What**: caracterizar e reduzir 29 → ≤15
**Where**: `camada_psicografica.py:2111` (66 linhas)
**Depends on**: T21 (mesmo arquivo) · **Requirement**: SPH-22

Faz I/O: lê `PERGUNTAS_PATH`, resolvendo caminho relativo contra o diretório do módulo.

**Done when**:
- [ ] ≤15
- [ ] A resolução de caminho (absoluto × relativo ao módulo) é preservada e testada nos dois modos
- [ ] O fallback quando o arquivo não existe continua devolvendo lista, não exceção
- [ ] Aceita `questionario` como `dict` **e** como `list` — os dois testados
- [ ] Gate quick verde

**Tests**: unit · **Gate**: quick
**Commit**: `refactor(api-personas): decompõe filtro por categoria (S3776)`

---

### T23: `S3776` — `_agregar_amostra` (36)

**What**: caracterizar e reduzir 36 → ≤15
**Where**: `entrevista_service.py:221` (94 linhas)
**Depends on**: T7 (mesmo arquivo) · **Requirement**: SPH-23

Arquivo com **10,6% de cobertura** — a pior do serviço. Caracterização é indispensável.

**Done when**:
- [ ] Caracterização escrita e passando contra o código atual antes de qualquer edição
- [ ] ≤15
- [ ] Cobertura de `entrevista_service.py` sobe de 10,6% (registrar)
- [ ] Gate quick verde

**Tests**: unit · **Gate**: quick
**Commit**: `refactor(api-personas): decompõe agregação de amostra (S3776)`

---

### T24: `S3776` — `_agregar_resultados_v2` (18)

**What**: caracterizar e reduzir 18 → ≤15
**Where**: `entrevista_service.py:655` (98 linhas)
**Depends on**: T23 (mesmo arquivo) · **Requirement**: SPH-24

**Done when**:
- [ ] Caracterização antes da edição
- [ ] ≤15
- [ ] Gate quick verde

**Tests**: unit · **Gate**: quick
**Commit**: `refactor(api-personas): decompõe agregação de resultados v2 (S3776)`

---

### T25: `S3516` — o BLOCKER em `validar` [P]

**What**: reestruturar para que os retornos não sejam todos idênticos, preservando a semântica
**Where**: `src/personas_sinteticas_quali/application/grupos_stream_service.py:63`
**Depends on**: T3 · **Requirement**: SPH-25

Caminho de **segurança**: uso único de ticket SSE, com fail-open deliberado quando o Redis cai.

**Done when**:
- [ ] Ticket inválido → `TicketInvalido`; Redis fora do ar → fail-open **com `logger.warning`**;
      `jti` já usado → `TicketInvalido`
- [ ] Chave `sse_ticket_used:{jti}` e TTL `_ttl + 5` **inalterados** — mudá-los invalida
      tickets em voo durante o deploy
- [ ] Os 4 testes de `tests/unit/test_grupos_stream.py` passam **sem modificação**
- [ ] `S3516` não aparece mais no scan de T3

**Tests**: unit · **Gate**: quick
**Commit**: `refactor(api-personas): reestrutura validação de ticket SSE (S3516)`

---

### T26: `S1172` — 9 parâmetros não usados

**What**: remover ou marcar como intencionalmente não usados
**Where**: `camada_psicografica.py:1312, 1405, 1407, 1459, 1517`, `gerador_personas.py:659`,
`repositories.py:1117`, `persona_dados.py:252`
**Depends on**: T24, T18, T22 (as funções alvo já refatoradas) · **Requirement**: SPH-26

| Função | Parâmetro morto |
|---|---|
| `criar_narrativa` | `demografia`, `completar_campos` |
| `extrair_personalidade` | `demografia`, `completar_campos` |
| `extrair_axiomas` | `completar_campos` |
| `extrair_conhecimento` | `completar_campos` |
| `_gerar_perfis_basicos` | `instrucoes` |
| `get_sintese_geral` | `user_id` |
| `perfil_detalhe` | `criado_em` |

**Done when**:
- [ ] Para cada um: **removido** com todos os chamadores atualizados no mesmo commit
      (incluindo testes), **ou** prefixado com `_` quando a assinatura espelhar um `Protocol`
      de `ports/` — nunca deixado como está
- [ ] `get_sintese_geral`: a remoção do `user_id` é acompanhada de verificação de que a rota
      correspondente autoriza. `tests/integration/test_sintese_service.py:95` passa `user_id`
      posicionalmente e **precisa ser atualizado**
- [ ] A docstring de `resultado_agregado` ("a AUTORIZAÇÃO é responsabilidade do chamador")
      continua verdadeira após a mudança
- [ ] Nenhuma chamada por keyword sobreviveu com o nome antigo (`grep` pelo nome do parâmetro)
- [ ] Gate **full** verde (a mudança cruza camadas)

**Tests**: integration · **Gate**: full
**Commit**: `refactor(api-personas): remove parâmetros não utilizados (S1172)`

---

### T27: `S3358` — 6 ternários aninhados

**What**: extrair condicionais aninhados para statements independentes
**Where**: `camada_psicografica.py:615, 618, 667, 670 (×2), 1390`
**Depends on**: T26 (mesmo arquivo) · **Requirement**: SPH-27

As linhas 615–670 caem **dentro** de `gerar_prompt_simulacao` — daí a dependência de T20.

**Done when**:
- [ ] 6 ocorrências resolvidas
- [ ] **Ordem de avaliação e curto-circuito preservados** — reordenar condições muda resultado
      quando um dos ramos tem efeito ou pode lançar
- [ ] Golden de T19 continua passando sem alteração
- [ ] Gate quick verde

**Tests**: unit · **Gate**: quick
**Commit**: `refactor(api-personas): extrai condicionais aninhados (S3358)`

---

### T28: `S3457` — 3 f-strings sem campo [P]

**What**: converter f-strings sem substituição em strings normais
**Where**: `camada_psicografica.py:714`, `:818`, `gerador_personas.py:832`
**Depends on**: T27 · **Requirement**: SPH-28

**Done when**:
- [ ] O prefixo `f` é removido — **não** o conteúdo
- [ ] Confirmado que nenhuma delas tinha campo de substituição digitado errado (`{var}` que
      virou literal por engano). Se tiver, é bug: corrigir e **citar no commit**
- [ ] Gate quick verde

**Tests**: unit · **Gate**: quick
**Commit**: `refactor(api-personas): remove prefixo f de strings sem substituição (S3457)`

---

### T29: `S6796` — `TypeVar` → PEP 695 [P]

**What**: migrar 2 funções genéricas para a sintaxe de parâmetro de tipo do PEP 695
**Where**: `adapters/llm/openai_client.py:153`, `ports/llm.py:31`
**Depends on**: T3 · **Requirement**: SPH-29

Compatível com `requires-python = ">=3.13"`.

**Done when**:
- [ ] `def structured[T](...)` em vez de `TypeVar` de módulo
- [ ] A porta (`ports/llm.py`) e o adaptador continuam com assinaturas compatíveis
- [ ] O `TypeVar` órfão é removido se não sobrar uso
- [ ] Nenhuma mensagem de erro do cliente LLM passa a revelar provider, modelo ou endpoint
- [ ] Gate quick verde

**Tests**: unit · **Gate**: quick
**Commit**: `refactor(api-personas): migra genéricos para PEP 695 (S6796)`

---

### T30: `S125` + `S108` — código comentado e bloco vazio [P]

**What**: remover a linha comentada e tratar o bloco vazio
**Where**: `application/persona_generation.py:95`, `application/sintese_service.py:265`
**Depends on**: T3 · **Requirement**: SPH-30, SPH-31

**Done when**:
- [ ] `persona_generation.py:95` — a linha `# llm.model = 'gpt-5.4-mini'` é **apagada**, não
      convertida em constante nem em flag
- [ ] `sintese_service.py:265` — o bloco vazio recebe tratamento explícito **ou** comentário
      justificando a supressão intencional. `pass` mudo não fecha esta task
- [ ] Se o bloco vazio for um `except` engolindo erro de síntese, verificar se o silêncio é
      deliberado antes de mantê-lo
- [ ] Gate quick verde

**Tests**: unit · **Gate**: quick
**Commit**: `chore(api-personas): remove código comentado e trata bloco vazio (S125, S108)`

---

### T31: Verificação final

**What**: provar as contagens pelo scan local calibrado e registrar o que sobrou
**Where**: `.specs/features/sonar-api-personas-high/verificacao.md` (novo)
**Depends on**: todas · **Requirement**: SPH-32

**Done when**:
- [ ] `pnpm sonar:scan --target=api-personas` roda limpo
- [ ] Contagens: **HIGH = 5** (só as de P3), **MEDIUM = 0**, **BLOCKER = 0**
- [ ] `duplicated_lines_density` < 3%
- [ ] `coverage` ≥ 56,4% — registrar o valor final (deve subir: T15, T19, T23 adicionam testes)
- [ ] `reliability_rating` e `security_rating` seguem em 1
- [ ] Gate full verde, ≥204 testes passando
- [ ] `verificacao.md` registra: contagem antes/depois por regra, cobertura antes/depois por
      arquivo, e as 5 HIGH que sobraram com o motivo (P3 adiado)
- [ ] Registrado explicitamente que a condição `software_quality_high_issues` **permanece em
      ERROR** e o que falta para fechá-la

**Verify**: comparar o scan local com o remoto após o merge disparar a análise do CI. Divergência
entre local e remoto invalida o relatório — reportar em vez de reconciliar na mão.

**Tests**: none · **Gate**: sonar + full
**Commit**: `docs(api-personas): registra verificação do saneamento Sonar`

---

## Validação pré-aprovação

### Check 1 — Granularidade

| Task | Escopo | Status |
|---|---|---|
| T1–T3 | 1 ambiente / 1 arquivo de teste / 1 alvo de scan | ✅ |
| T4–T8 | 1 literal, 1 arquivo cada | ✅ |
| T9, T10 | 10 e 3 literais, 1 arquivo, coesos (mesma categoria) | ✅ |
| T11 | 2 `except:` do mesmo padrão, 1 arquivo | ✅ |
| T12, T14, T17, T18, T20, T21, T22, T23, T24 | 1 função cada | ✅ |
| T13, T16 | 2 e 3 funções pequenas do mesmo arquivo, coesas | ✅ |
| T15, T19 | 1 arquivo de teste cada | ✅ |
| T25 | 1 função | ✅ |
| T26–T30 | 1 regra Sonar cada | ✅ |
| T31 | 1 relatório | ✅ |

### Check 2 — Diagrama × definições

| Task | `Depends on` | Diagrama | Status |
|---|---|---|---|
| T2 | T1 | T1→T2 | ✅ |
| T3 | T2 | T2→T3 | ✅ |
| T4–T8 | T3 | T3→(T4…T8) paralelo | ✅ |
| T9 | T3 | T3→T9 | ✅ |
| T10 | T9 | T9→T10 | ✅ |
| T11 | T10 | T10→T11 | ✅ |
| T12, T14 | T3 | Fase 2 paralela | ✅ |
| T13 | T8 | T8→T13 | ✅ |
| T15 | T3 | início da trilha gerador_personas | ✅ |
| T16 | T15 | T15→T16 | ✅ |
| T17 | T16 | T16→T17 | ✅ |
| T18 | T17 | T17→T18 | ✅ |
| T19 | T11 | T11→T19 | ✅ |
| T20 | T19 | T19→T20 | ✅ |
| T21 | T20 | T20→T21 | ✅ |
| T22 | T21 | T21→T22 | ✅ |
| T23 | T7 | T7→T23 | ✅ |
| T24 | T23 | T23→T24 | ✅ |
| T25 | T3 | Fase 4, sem arquivo em comum | ✅ |
| T26 | T24, T18, T22 | Fase 5 após Fase 3 | ✅ |
| T27 | T26 | T26→T27 | ✅ |
| T28 | T27 | T27→T28 | ✅ |
| T29, T30 | T3 | `[P]`, arquivos disjuntos | ✅ |
| T31 | todas | Fase 6 | ✅ |

Nenhuma task `[P]` depende de outra da mesma fase. T4–T8 tocam arquivos disjuntos; T29 e T30
também. As três trilhas da Fase 3 tocam arquivos disjuntos entre si.

### Check 3 — Co-locação de testes

Não existe matriz de cobertura versionada consultável sob a restrição desta spec (só código).
A matriz abaixo foi derivada do que `tests/` de fato contém:

| Camada | Onde | Tipo exigido | Paralelo? |
|---|---|---|---|
| `domain/` | `tests/unit/` | unit | sim |
| `application/` | `tests/unit/` | unit | sim |
| `adapters/persistence/` | `tests/integration/` | integration (`pg`) | **não** |
| `adapters/http/routes/` | `tests/e2e/` | e2e | sim |
| `main.py` (montagem de rotas) | `tests/e2e/` | e2e | sim |

| Task | Camada tocada | Exigido | Declarado | Status |
|---|---|---|---|---|
| T2 | teste | unit | unit | ✅ |
| T3 | ferramenta | none | none | ✅ |
| T4, T5 | `adapters/http` | unit/e2e | unit | ✅ |
| T6 | `main.py` (rotas) | **e2e** | e2e | ✅ |
| T7, T23, T24 | `application/` | unit | unit | ✅ |
| T8, T13 | `application/` | unit | unit | ✅ |
| T9–T11, T19–T22 | `application/geracao` | unit | unit | ✅ |
| T12 | `domain/` | unit | unit | ✅ |
| T14 | `adapters/pdf` | unit | unit | ✅ |
| T15–T18 | `application/geracao` | unit | unit | ✅ |
| T25 | `application/` | unit | unit | ✅ |
| T26 | `adapters/persistence` + `domain` | **integration** | integration | ✅ |
| T27–T30 | `application/`, `adapters/llm`, `ports/` | unit | unit | ✅ |
| T31 | — | none | none | ✅ |

Nenhuma task declara `Tests: none` numa camada que exige teste. Nenhum teste é adiado para
outra task: T11, T15, T19, T21, T22, T23 escrevem os seus no mesmo commit.

---

## Sequência de commits

31 tasks → **29 commits** (T1 não gera commit; T31 gera o relatório). Cada um é revertível
isoladamente. As duas tasks de caracterização (T15, T19) são commits de teste puro: revertê-las
sozinhas não muda comportamento, apenas remove a prova.
