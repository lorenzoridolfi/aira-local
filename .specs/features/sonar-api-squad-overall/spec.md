# Gate do `api-ai-squad` no sonarlab — Especificação

**Feature:** `sonar-api-squad-overall`
**Projeto Sonar:** `Aira-Platform-Dev-API-Squad` (remoto, `sonarlab.mjv.com.br`) = `apps/api-ai-squad`
**Worktree:** `.claude/worktrees/sonar-api-squad`, branch `docs/sonar-api-squad-overall`, saída de `origin/develop` (`39b80a85`)
**Retrato:** análise **2026-08-03T16:32 UTC** (a última; a anterior é de 31/07 23:42)
**Tamanho:** Large — 5 condições, 4 fases, 67 achados em 12 arquivos, com decisões abertas
**Decisões abertas:** D1–D4 na seção *Decisões pendentes* — a spec **não** é executável antes delas

---

## Problem Statement

O quality gate do `Aira-Platform-Dev-API-Squad` está em **ERROR** com **5 das 16 condições**
reprovadas. O gate deste serviço tem exatamente a mesma forma do gate do front — `Sonar way
(legacy)`: 8 condições sobre *New Code* e as mesmas 8 sobre *Overall Code*.

O que **mudou** desde a última spec deste serviço (`sonar-local-api-ai-squad`, 30/07): a cobertura
parou de ser um falso negativo. O buildspec passou a rodar `test-coverage.mjs` antes do scanner, e
o painel remoto hoje publica **86,2%** — a condição `coverage ≥ 80` está **verde**, assim como
duplicação (0,0%) e os três ratings de *New Code*. O que sobra é dívida acumulada de manutenção.

**Isto não trava deploy.** O `sonar.qualitygate.wait` foi removido do buildspec em 31/07 (o
`buildspec.yml:135` traz um `⛔ NÃO ACRESCENTE` explícito), e o `sonar-project.properties` não o
reintroduz. O gate vermelho aqui é **dívida medida, não bloqueio** — o que muda a natureza do
trabalho: não há pressa, há margem para fazer certo.

---

## Retrato medido (não estimado)

```
alert_status                             ERROR
ncloc                                    10.030      duplicated_lines_density   0,0%
coverage / line_coverage                 86,2%       lines_to_cover             3.846
uncovered_lines                          529         sqale_index                980 min
cognitive_complexity                     1.091       code_smells                90
bugs 0 · vulnerabilities 0 · security_hotspots 1 · blocker 0 · high 63 · medium 11 · low 16
```

### As 5 condições em ERROR

| # | Condição | Limite | Atual | Sustentada por |
| :-: | --- | :-: | ---: | --- |
| C1 | `software_quality_reliability_rating` | A (1) | **B (2)** | **1 achado** — `python:S7503` em `src/store.py:61` |
| C2 | `software_quality_medium_issues` | 0 | **11** | 7 `S6796` + `S1172` + `S3358` + `S7632` + `S7503` |
| C3 | `new_software_quality_medium_issues` | 0 | **7** | os 7 `S6796` — **subconjunto de C2** |
| C4 | `security_hotspots_reviewed` | 100% | **0,0%** | **1 hotspot** — `python:S5247` em `src/engine/deliverable.py:52` |
| C5 | `software_quality_high_issues` | 0 | **63** | 46 `S1192` + 12 `S3776` + 5 `S1186` |

As 11 verdes, que **não podem regredir**: `coverage` 86,2% · `new_coverage` 100% · duplicação
0,0% (teto 3) · `new_duplicated_lines_density` 0,0% · `new_software_quality_high_issues` 0 ·
`software_quality_maintainability_rating` A · `software_quality_security_rating` A ·
`new_reliability_rating` / `new_security_rating` / `new_maintainability_rating` A.

### Inventário completo dos 67 achados (`resolved=false`)

**HIGH — 63, todos de MAINTAINABILITY** (zero impacto em reliability ou security):

| Regra | n | Onde |
| --- | :-: | --- |
| `python:S1192` (literal duplicado) | 46 | `catalog_seed.py` **38** · `corpus/graph.py` 3 · `models.py` 3 · `corpus/parser.py` 1 · `routes/sessions.py` 1 |
| `python:S3776` (complexidade cognitiva) | 12 | `engine/runner.py` 3 · `engine/deliverable.py` 2 · `config.py` · `corpus/graph.py` · `corpus_files.py` · `engine/loader.py` · `llm/provider.py` · `routes/sessions.py` · `store.py` |
| `python:S1186` (método vazio) | 5 | `run_trace.py` (todos em `NullTrace` / `_NullCall`) |

**MEDIUM — 11, todos de MAINTAINABILITY:**

| Regra | n | Onde | O que pede |
| --- | :-: | --- | --- |
| `python:S6796` | 7 | `db.py` 97, 100, 107, 110, 139, 189 · `routes/_guard.py` 19 | trocar `TypeVar` por parâmetro genérico (PEP 695) |
| `python:S1172` | 1 | `llm/provider.py:270` | parâmetro `retries` não usado |
| `python:S3358` | 1 | `engine/runner.py:387` | ternário aninhado |
| `python:S7632` | 1 | `llm/provider.py:445` | sintaxe do comentário de supressão (`# noqa: BLE001 — …`) |
| `python:S7503` | 1 | `store.py:61` | `async def` sem `await` ← **é também o único achado de RELIABILITY** |

**LOW — 16:** 14 `S7498` · 1 `S1481` · 1 `S7503` (o mesmo de cima, contado pelo impacto LOW de
reliability). Nenhuma condição do gate incide sobre LOW — ficam fora de escopo.

### Os 12 `S3776`, com a complexidade real

| Arquivo:linha | De | Para | Cobertura do arquivo |
| --- | ---: | :-: | ---: |
| `routes/sessions.py:451` | **44** | 15 | **58,8%** ⚠ |
| `llm/provider.py:391` | **30** | 15 | 81,8% |
| `engine/runner.py:243` | **28** | 15 | 90,8% |
| `engine/loader.py:100` | 27 | 15 | — |
| `corpus/graph.py:91` | 27 | 15 | — |
| `engine/deliverable.py:165` | 21 | 15 | — |
| `config.py:402` · `engine/runner.py:468` | 19 | 15 | — |
| `corpus_files.py:417` · `engine/deliverable.py:495` · `engine/runner.py:600` · `store.py:285` | 16 | 15 | — |

Complexidade cognitiva por arquivo: `llm/provider.py` **172** · `engine/runner.py` **120** ·
`routes/sessions.py` **82**.

---

## Goals

- [ ] Gate de **5 condições em ERROR → 0**, sem regressão nas 11 verdes
- [ ] `coverage` **não cair abaixo de 80%** em nenhum commit da onda (margem atual: 6,2 pontos)
- [ ] Suíte no gate default (`pnpm --filter api-ai-squad test`, sem `-m pg`) com **zero falhas**
      ao fim de cada tarefa — a mesma linha de 31/07
- [ ] Cada supressão ou exclusão que entrar ser **decisão registrada com prova**, não conveniência

---

## Out of Scope

| Item | Razão |
| --- | --- |
| Os **16 achados LOW** (`S7498` ×14, `S1481`) | Nenhuma condição do gate incide sobre LOW. Entrariam como ruído num diff que precisa ser auditável. |
| Reintroduzir `sonar.qualitygate.wait` | O buildspec traz `⛔ NÃO ACRESCENTE` e a remoção foi o que destravou este pipeline em 31/07. Fechar o gate **não** é motivo para rearmar a mina. |
| As outras 5 APIs do `sonarlab` | `Api-App` (11.631 ncloc), `Api-Auth`, `Api-Gateway`, `Api-Personas-*` têm o mesmo problema de hotspot 0% — retrato novo sem dono. |
| Cobertura acima de 86,2% | A condição está **verde**. Subir cobertura é outra onda, com outro critério. |
| Reduzir `cognitive_complexity` total (1.091) como métrica | Não há condição de gate sobre ela. O alvo é o achado `S3776`, não o número agregado. |
| `alembic/`, `scripts/`, `crew_data/` em `sonar.sources` | Ideia diferida desde a spec de 30/07; ampliar o escopo da análise no meio de uma onda de correção mistura duas medições. |

---

## User Stories

### P1-A: As três condições que 11 achados fecham ⭐ MVP

**User Story:** Como responsável pela qualidade do Crew Engine, quero fechar C1, C2 e C3 corrigindo
os 11 achados MEDIUM, para que 3 das 5 condições saiam do vermelho com risco praticamente nulo.

**Why P1:** é o mesmo desenho da Fase A do front: **os achados não são independentes**. Os 7
`S6796` são *todo* o New Code (C3); os 11 MEDIUM são C2; e o `S7503` de `store.py:61` sozinho
sustenta o rating B (C1). Onze correções, cinco arquivos, três condições.

**Acceptance Criteria:**

1. WHEN a análise seguinte rodar no `sonarlab` THEN `software_quality_medium_issues` SHALL ser **0**
2. WHEN a análise seguinte rodar THEN `new_software_quality_medium_issues` SHALL ser **0**
3. WHEN a análise seguinte rodar THEN `software_quality_reliability_rating` SHALL ser **A (1)**
4. WHEN o `db.py` e o `routes/_guard.py` trocarem `TypeVar` por sintaxe PEP 695 THEN o serviço
   SHALL continuar subindo no runtime real — `python:3.13-alpine` (Dockerfile:1), que suporta
   `def f[T](...)`; a prova é o boot, não o `sonar.python.version`
5. WHEN o `retries` de `llm/provider.py:270` for removido da assinatura THEN nenhum chamador
   SHALL passar o argumento por nome (verificar antes de remover — pode ser API pública do módulo)
6. WHEN a suíte default rodar ao fim da fase THEN SHALL haver **zero falhas**

**⚠ Duas armadilhas medidas nesta fase:**

- **`store.py:61` não se corrige removendo o `async`.** O `async def _op(s)` é passado a
  `db.write(...)`, cuja assinatura é `Callable[[AsyncSession], Awaitable[T]]` — o `async` é o
  **contrato**, mesmo com o corpo sem `await` (o `s.add(...)` é síncrono). "Remover o `async`",
  que é o que a mensagem do Sonar sugere, quebra o call site. O conserto é outro (D3).
- **`provider.py:445` prova que supressão malformada já existe neste código.** O achado `S7632` é
  o `# noqa: BLE001 — retry e, no fim, fallback JSON manual`: o texto livre depois do código
  invalida a sintaxe. Antes de usar `# NOSONAR` em qualquer lugar desta onda, conferir a forma —
  supressão que não suprime é pior que nenhuma.

**Independent Test:** `pnpm --filter api-ai-squad test` verde + análise no `sonarlab` mostrando
`medium_issues=0`, `new_medium=0`, `reliability_rating=1`.

---

### P1-B: O hotspot que ninguém pode classificar

**User Story:** Como responsável pelo gate, quero fechar `security_hotspots_reviewed` sem depender
de permissão que a conta não tem, para que C4 pare de ser uma condição estruturalmente impossível.

**Why P1:** é **1 hotspot**, e a parede é de permissão, não de trabalho. Medido com o *User Token*
nesta sessão: `/api/hotspots/show` devolve **`canChangeStatus: false`** — classificar no painel
exige *Administer Security Hotspots*, que a conta não tem. E não é particularidade deste projeto:
**os 14 projetos do `sonarlab` têm `security_hotspots_reviewed = 0,0%`**, inclusive os 7 de teste
(`Teste-*`, `teste-esteira-*`). Ninguém, em nenhum projeto da instância, jamais revisou um hotspot.

**O achado, lido no código** — `src/engine/deliverable.py:52`, `python:S5247`
("Make sure disabling auto-escaping feature is safe here"):

```python
def _jinja_env(bundle) -> Environment:
    return Environment(
        loader=DictLoader(bundle.templates),
        undefined=ChainableUndefined,
        autoescape=False,          # ← o achado
    )
```

Não é falso positivo trivial: é o Jinja que renderiza **todo entregável**, com conteúdo vindo do
LLM. `autoescape=False` é deliberado (os templates injetam HTML montado), e ligar o autoescape sem
marcar os pontos legítimos com `|safe` quebraria a renderização **em silêncio** — que é exatamente
como o `_readout-base.css` não ingerido quebrou todo entregável uma vez.

**Acceptance Criteria:**

1. WHEN a análise seguinte rodar THEN `security_hotspots_reviewed` SHALL ser **100%**
2. WHEN o caminho escolhido alterar `_jinja_env` THEN um entregável real SHALL ser renderizado e
   comparado ao atual — a prova é o HTML gerado, não a suíte passar
3. WHEN o caminho escolhido for supressão por arquivo THEN o efeito SHALL ser provado por **A/B em
   projeto virgem** no Sonar local, com `ncloc` idêntico nos dois lados

**⚠ Duas incógnitas que a spec NÃO resolve — são a D1:**

- **`security_hotspots_reviewed` com zero hotspots é 100% ou ausente?** Não deu para verificar por
  observação: **nenhum dos 14 projetos da instância tem 0 hotspots** (o menor tem 1). Se for 100%,
  fazer o achado desaparecer fecha a condição; se a métrica sumir, a condição pode ficar em ERROR
  para sempre. **Tem de ser medido antes de virar plano.**
- **`sonar.issue.ignore.multicriteria` alcança *hotspot*?** A propriedade age sobre *issues*, e
  hotspot é entidade separada no modelo do SonarQube. A prova do front (`css:S4662`, 3→0) foi sobre
  issue — **não transfere**. Medir no local antes de propor.

**Independent Test:** A/B no Sonar local documentado na spec + `security_hotspots_reviewed = 100`
na análise remota seguinte.

---

### P2-A: Os 25 HIGH baratos

**User Story:** Como dev do Crew Engine, quero fechar os `S1186` e os `S1192` de código real, para
que a maior parte do C5 caia sem tocar em lógica.

**Why P2:** são 13 dos 63 HIGH (5 + 8), todos mecânicos e revisáveis a olho. Ficam antes do trabalho
de risco porque encurtam a lista e não competem com ele por atenção.

**Acceptance Criteria:**

1. WHEN os 5 `S1186` de `run_trace.py` receberem comentário **dentro do corpo** explicando o no-op
   THEN a regra SHALL devolver zero — a `NullTrace` é Null Object deliberado (o docstring da classe
   já explica; o Sonar exige o comentário **aninhado**, não o docstring)
2. WHEN os 8 `S1192` fora do `catalog_seed.py` virarem constante THEN a regra SHALL devolver zero
   nesses arquivos:
   - `routes/sessions.py` — `"sessão não encontrada"` **8×**
   - `models.py` — `"crew_agents.slug"` 6× · `"crew_dossiers.slug"` 3× · `"crew_recipes.slug"` 3×
   - `corpus/graph.py` — `"library/agents/"` 6× · `"library/knowledge/dossiers/"` 3× ·
     `"engine/session-recipes/"` 3×
   - `corpus/parser.py` — `"INDEX.md"` 4×
3. WHEN as constantes de `models.py` forem extraídas THEN os alvos de FK SHALL continuar
   idênticos — este é o serviço das **14 tabelas `crew_*` com FK reais**; string de FK trocada é
   erro que só aparece na migration

**Independent Test:** `issues/search?rules=python:S1186,python:S1192` → 38 restantes (só o seed).

---

### P2-B: Os 38 `S1192` do `catalog_seed.py` — decisão, não conserto

**User Story:** Como dono da qualidade, quero uma decisão registrada sobre o `catalog_seed.py`,
para que 38 dos 63 HIGH parem de ser tratados como dívida de código quando são **dado**.

**Why P2:** é o maior bloco isolado do gate e o único cujo conserto "óbvio" seria errado.
Medido nesta sessão:

- `catalog_seed.py` tem **3.896 ncloc — 39% do projeto inteiro** — e apenas **5 `lines_to_cover`**
  (100% cobertas): é um módulo de **dados**, não de lógica. `cognitive_complexity = 0`.
- **Nenhum módulo de produção o importa.** Os únicos consumidores são três testes
  (`test_store_catalog.py`, `test_catalog_squads.py`, `test_catalog_parity.py`); a única menção em
  `src/` é um **comentário** em `catalog_profiles.py:28`, dizendo que o seed está sendo
  descontinuado como fonte.
- Os 38 achados são literais de dado: `"Habilidade.md"` **116×**, `"Estratégia"` 25×,
  `"decision-matrix.md"` 7×, `"risk-matrix.md"` 7×, … Extrair constante aqui **destrói** a
  propriedade que o arquivo declara na primeira linha — ser tradução fiel do mock do front, com
  teste de paridade a proteger.

**Impacto de tirá-lo de `sonar.sources`, calculado com os números reais:**

| | hoje | sem o seed |
| --- | ---: | ---: |
| `ncloc` | 10.030 | **6.134** |
| `lines_to_cover` / `uncovered` | 3.846 / 529 | 3.841 / 529 |
| `coverage` | 86,24% | **86,23%** ← a condição verde **não** corre risco |
| `S1192` | 46 | **8** |
| HIGH | 63 | **25** |

**Acceptance Criteria** (dependem da D2):

1. WHEN a decisão for tomada THEN ela SHALL estar registrada no `context.md` com o número de HIGH
   que fecha e o efeito medido em `coverage` e `ncloc`
2. WHEN o caminho for exclusão/supressão THEN o `sonar-project.properties` SHALL carregar o
   **porquê** no comentário, como já fazem as outras 9 propriedades do arquivo
3. WHEN o caminho mexer no arquivo THEN `pytest tests/test_catalog_parity.py` SHALL passar

**Independent Test:** análise seguinte com `software_quality_high_issues = 25` (ou 63−n conforme a
decisão), `coverage ≥ 86,0%`.

---

### P3: Os 12 `S3776` — o trabalho de verdade

**User Story:** Como dev do Crew Engine, quero reduzir a complexidade cognitiva dos 12 pontos
apontados, para que C5 chegue a zero sem regressão de comportamento no motor.

**Why P3:** é o resto do C5 e o único bloco com **risco real**. Mexe em `engine/runner.py`,
`llm/provider.py`, `routes/sessions.py` e `engine/deliverable.py` — o caminho quente do motor, o
mesmo que já produziu `degraded=true` com painel 16/16 e entregável vazio. Só entra depois que o
resto do gate estiver fechado e verificado.

**Acceptance Criteria:**

1. WHEN cada função for refatorada THEN a suíte default SHALL passar **antes e depois**, comparada
   por **diff de IDs de teste**, nunca por contagem
2. WHEN `routes/sessions.py:451` (complexidade 44) for tocado THEN o refactor SHALL vir
   **acompanhado de teste novo** — o arquivo tem **58,8% de cobertura**, a menor entre os alvos, e
   é onde mora o SSE
3. WHEN um refactor terminar THEN `coverage` do projeto SHALL permanecer **≥ 84%** (margem de 2
   pontos sobre o limite de 80)
4. WHEN um `S3776` não puder ser reduzido sem tornar o código pior THEN o caso SHALL ser registrado
   com o motivo — **12 de 12 não é requisito**; o requisito é a condição fechar ou a exceção estar
   justificada por escrito

**Independent Test:** um commit por função, cada um com a suíte verde e o `S3776` do arquivo
devolvendo menos um.

---

## Edge Cases

- WHEN a análise remota rodar sem `coverage.xml` (suíte falha no CI) THEN a cobertura publicada cai
  para 0,0% e **a condição verde vira ERROR** — o passo de cobertura do buildspec é **não
  bloqueante** por decisão, então uma falha lá degrada o gate **em silêncio**. Conferir
  `coverage` no painel a cada medição, mesmo quando o alvo da fase for outro.
- WHEN `db.py` adotar PEP 695 THEN qualquer ferramenta que leia o arquivo com parser antigo quebra;
  o alvo é 3.13 (Dockerfile + `sonar.python.version`), mas o `python3` do host é **3.14.3** e o
  shim `python3.13` sai 127 quando inativo — validar a versão **reportada**, não a existência.
- WHEN o New Code period se mover (é `PREVIOUS_VERSION` **herdado**, e a versão publicada é sempre
  `0.0.0`) THEN as condições `new_*` podem mudar sem nenhum commit. Mitigação: como os 7 achados de
  New Code são subconjunto dos 11 MEDIUM, fechar C2 fecha C3 **em qualquer recorte de período**.
- WHEN alguém rodar a suíte com `-m pg` no caminho desta onda THEN o fixture faz
  `DROP SCHEMA crew CASCADE` e o Secret Manager vence a `AI_SQUAD_TEST_DB` — **o schema do RDS de
  dev pode ser apagado**. O gate desta spec é o default, sem `-m pg`.
- WHEN dois agentes editarem `src/` em paralelo THEN vale a regra da sessão concorrente: commitar
  cedo e revisar `git diff` de **todos** os arquivos antes de cada commit. Esta worktree existe
  justamente para isolar a sessão que roda em `docs/sonar-fase-a-medida`.

---

## Decisões pendentes (bloqueiam Tasks)

| ID | Pergunta | Por que não decido sozinho |
| --- | --- | --- |
| **D1** | Como fechar C4 (o hotspot)? (a) ligar `autoescape` e marcar `\|safe`; (b) suprimir por propriedade; (c) pedir *Administer Security Hotspots* à infra | As duas premissas técnicas estão **não verificadas** (zero hotspots ⇒ 100%? `ignore.multicriteria` alcança hotspot?) e (a) mexe na renderização de todo entregável |
| **D2** | O que fazer com `catalog_seed.py`? (a) `sonar.exclusions`; (b) mover para `tests/fixtures/`; (c) `ignore.multicriteria` só de `S1192` nele; (d) extrair as constantes | Trade-off entre honestidade da medição e fidelidade ao mock. É 38 dos 63 HIGH — a maior alavanca isolada da onda |
| **D3** | `store.py:61`: `# NOSONAR` com justificativa, ou reescrever `db.write` para aceitar callable síncrono? | O `async` é contrato do `db.write`. Suprimir é honesto e barato; reescrever é mais limpo e mexe no shield de cancelamento de **todo** acesso ao banco |
| **D4** | O P3 (12 `S3776`) entra nesta onda ou vira onda 2? | É o único bloco com risco de regressão no motor. As fases A/B/C fecham 4 das 5 condições sem ele |

---

## Requirement Traceability

| ID | História | Condição do gate | Achados | Status |
| --- | --- | :-: | :-: | --- |
| SQGATE-01 | P1-A | C2 `medium_issues` | 11 | Pending |
| SQGATE-02 | P1-A | C3 `new_medium_issues` | 7 (⊂ 01) | Pending |
| SQGATE-03 | P1-A | C1 `reliability_rating` | 1 (⊂ 01) | Pending |
| SQGATE-04 | P1-B | C4 `hotspots_reviewed` | 1 | Pending — **D1** |
| SQGATE-05 | P2-A | C5 `high_issues` | 5 `S1186` | Pending |
| SQGATE-06 | P2-A | C5 `high_issues` | 8 `S1192` | Pending |
| SQGATE-07 | P2-B | C5 `high_issues` | 38 `S1192` | Pending — **D2** |
| SQGATE-08 | P3 | C5 `high_issues` | 12 `S3776` | Pending — **D4** |
| SQGATE-09 | todas | as 11 verdes | — | Pending (não regressão) |

**Cobertura:** 9 requisitos · 5 condições em ERROR endereçadas · 3 bloqueados por decisão.

---

## Success Criteria

- [ ] `alert_status` do `Aira-Platform-Dev-API-Squad` = **OK** na análise seguinte ao merge
- [ ] `medium_issues` 11→0 · `new_medium` 7→0 · `reliability_rating` B→A · `hotspots_reviewed`
      0%→100% · `high_issues` 63→0 (ou o resíduo justificado por escrito)
- [ ] `coverage` ≥ 84% e duplicação ≤ 3% em **todas** as medições da onda
- [ ] Suíte default com zero falhas em cada commit, comparada por diff de IDs
- [ ] Nenhuma supressão sem comentário explicando o porquê, e nenhuma sem prova A/B quando o efeito
      alegado for "a regra para de reportar"

---

## Como o retrato foi medido (para refazer)

```bash
T=<User Token squ_…>; B=https://sonarlab.mjv.com.br; P=Aira-Platform-Dev-API-Squad
curl -s -u "$T:" "$B/api/qualitygates/project_status?projectKey=$P"
curl -s -u "$T:" "$B/api/measures/component?component=$P&metricKeys=coverage,ncloc,…"
curl -s -u "$T:" "$B/api/issues/search?components=$P&resolved=false&facets=rules&ps=1"
curl -s -u "$T:" "$B/api/hotspots/search?project=$P"
```

⚠ **Tem de ser *User Token* (`squ_`)** — token de análise (`sqa_`/`sqp_`) dá **403** em
`/api/hotspots/*`. O secret `sonar/auth` segue **negado** ao papel SSO (`AccessDeniedException`
medido em 2026-08-03), e o token de `.sonar-local/token` é da instância local.

⚠ **`resolved=false` é obrigatório** em `issues/search` — sem ele a contagem inclui resolvidos e
devolve um retrato antigo com cara de atual.
