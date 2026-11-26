# Corpus do setor financeiro (briefing Febraban 2026) — Specification

**Escopo:** Medium — **só dados**, zero código
**App:** `apps/api-ai-squad`
**Branch:** `feat/squad-corpus-financeiro` (worktree `Plataform-squad-corpus-financeiro`, base `origin/develop` @ `c8e93150`)
**Decisões do usuário:** `context.md` (**D-4** define a fronteira; D-1 superada) · **Medições:** `baseline.txt`
**Depende de:** `crew-data-corpus-entidades` e `crew-corpus-fonte-configuravel`. Ambas mergeadas.

**Design:** dispensado. Não há componente, padrão ou decisão arquitetural — nenhum
arquivo de código é tocado.

---

## A fronteira, antes de tudo

Esta entrega altera **exclusivamente** arquivos sob:

```
apps/api-ai-squad/crew_data/
apps/api-ai-squad/crew_data-legacy/
```

Nenhum arquivo de código. Nenhum arquivo de teste. Nenhum script. A verificação de que
essa fronteira foi respeitada é um critério de aceite de primeira classe (CORPFIN-05),
não uma boa intenção.

Consequência assumida: **o gate default do serviço fica vermelho** ao fim da entrega.
As falhas estão medidas, contadas e listadas — ver "Dívida que esta entrega deixa".

---

## Problem Statement

O corpus do motor virou de **telecom para setor financeiro**, para atender o briefing
Febraban 2026. A virada chegou como cópia de arquivos na working tree: 51 arquivos
versionados alterados, 20 novos, 4 manifestos de squad removidos, um agente trocado.

Duas coisas precisam acontecer para isso virar um branch entregável. Primeiro, sair da
working tree principal — que está no branch de cobertura do web, onde essas 72 entradas
correm risco de entrar no commit errado. Segundo, carregar: **o corpus como veio não
parseia**, morre no parser em uma tabela markdown com duas linhas coladas.

Esta spec faz as duas, sem tocar em uma linha de código.

---

## Mapa da situação atual

### Procedência — de onde cada pedaço veio

O corpus não foi escrito neste repositório. É extração de dois lugares do projeto
`aira-demo-febraban`, e a conferência byte a byte fecha:

| Destino em `crew_data/` | Origem | Divergência |
|---|---|---|
| `library/agents/*.md` | `…/frontend/docs/_Testes_V1.8_Times_Agentes_Claude_Code/library/agents/` | só `INDEX.md` (edição manual no repo) |
| `library/knowledge/dossiers/` | idem `/library/knowledge/dossiers/` | **falta `bnpl-pix-parcelado.md`** |
| `library/knowledge/methods/` | idem | idêntico |
| `library/visual-artifacts/` | idem | idêntico |
| `engine/session-recipes/*.md` | idem `/engine/session-recipes/` | só `INDEX.md` (edição manual no repo) |
| `squads/*.yaml` | `…/backend/crew_data/squads/` | idêntico (2 manifestos) |

**As duas divergências de `INDEX.md` são a causa de metade dos defeitos.** Alguém removeu
à mão a linha do `especialista-de-setor-telecom` do índice de agentes e as duas receitas
descontinuadas do índice de receitas — mas **não** atualizou os corpos que apontavam para
elas. Índice limpo, conteúdo sujo: olhar só o `INDEX.md` faz o corpus parecer coerente.

### Forma do corpus: antes × depois

| | `origin/develop` | agora |
|---|---|---|
| Manifestos de squad | 6 | **2** (`opportunity-committee`, `simulacao-de-impactos`) |
| Agentes | 22 | 22 (`−especialista-de-setor-telecom`, `+especialista-em-parcerias-e-ecossistema`) |
| Receitas de sessão | 9 | **7** (`−concept-ideation-sprint`, `−ideation-workshop-v3`) |
| Dossiês `setor-financeiro` | 7 | **23** |
| Artefatos visuais | 40 | 39 (`−readout-concept-ideation-sprint`) |
| Novos arquivos de conhecimento | — | `SKILLS-MAP.md`, `methods/readout-crisis.md` |

O corte de 6 para 2 squads é intencional (decisão D-2) e espelha exatamente o
`aira-demo-febraban/backend/crew_data/squads/`.

### Os 4 defeitos, medidos por varredura

Varredura programática sobre `crew_data/` em 2026-08-04 — todos **dentro** das pastas
permitidas, todos reparáveis sem tocar em código:

| # | Defeito | Ocorrências | Efeito |
|---|---|---|---|
| **D1** | Linha de tabela colada (`\|\|`) em `especialista-em-parcerias-e-ecossistema.md:62` | 1 | **Bloqueia o parser.** Corpus não carrega. |
| **D2** | Dossiê referenciado que não existe: `bnpl-pix-parcelado.md` | 1 | Referência morta em `## Seus dossiês` |
| **D3** | `tensions:` para agente inexistente (`especialista-de-setor-telecom`) | 2 (`arquiteto-de-dados-ia.md:9`, `design-thinker.md:9`) | Aresta órfã no grafo; FK real na ingestão |
| **D4** | Texto residual citando telecom / `_devs_revisions/` (pasta ausente neste repo) | 7 em `SKILLS-MAP.md` + 4 em `knowledge/INDEX.md:72`, `estrategista-de-negocio.md:63`, `arquiteto-de-dados-ia.md:60`, `design-thinker.md:60` | Conteúdo enganoso servido ao LLM |

Manifestos de squad apontando para agente inexistente: **0**. Esse eixo já está limpo.

---

## Goals

- [x] As duas pastas entram no branch, fora da working tree principal
- [x] O corpus **carrega**: `load_corpus()` completa sem `CorpusError`
- [x] Zero referências órfãs dentro do corpus (`tensions`, dossiês, membros de squad)
- [x] Zero vestígio de telecom e de `_devs_revisions/` no texto servido ao LLM
- [x] **Zero arquivos alterados fora de `crew_data/` e `crew_data-legacy/`**

## Out of Scope

Tudo abaixo sai por força da decisão D-4 — é código, e este branch não toca em código.

| Item | Razão |
|---|---|
| Realinhar os 17 arquivos de teste (65 falhas) | São arquivos de código. Vira spec seguinte. |
| Criar `tests/test_corpus_integridade.py` | Idem. A varredura roda como script descartável aqui; o teste permanente fica para a próxima entrega. |
| Ingestão no RDS dev / paridade `files` × `db` | Exige rodar scripts e verificar o banco — fora da entrega de dados. |
| UAT da vitrine (abas Squads e Perfis) | Depende da ingestão. |
| `alembic/catalog_seed.py` e o catálogo legado (48 experts) | Superfície separada, comprovadamente não afetada — `test_catalog_squads.py` e `test_store_catalog.py` não aparecem no resíduo medido. |
| Tornar o parser tolerante a tabela malformada | D1 é defeito de conteúdo. Um parser que engole `\|\|` deixaria de pegar o próximo. O fail-loud é a feature. |
| Alterar código de `apps/web` | A vitrine lê do backend; os mocks do front são fixtures dele. |
| Restaurar os 4 squads removidos | Decisão D-2: o corte é intencional. |
| Revisão editorial dos 16 dossiês novos | Byte-idênticos à fonte aprovada. |

---

## User Stories

### P1: As duas pastas entram no branch ⭐ MVP

**User Story:** Como responsável pelo serviço, quero o corpus commitado num branch
próprio, para que ele saia da working tree do branch de cobertura do web.

**Why P1:** enquanto as 72 entradas estiverem soltas na árvore principal, qualquer
`git add -A` as leva para o branch errado. O risco não é teórico — uma sessão
concorrente commitou nessa árvore (`1239dfdb`) durante o levantamento desta spec.

**Acceptance Criteria:**

1. WHEN o branch é comparado com `origin/develop` THEN o diff SHALL conter apenas
   arquivos sob `apps/api-ai-squad/crew_data/` e `apps/api-ai-squad/crew_data-legacy/`
   (mais `.specs/`, que é a documentação desta entrega)
2. WHEN o conteúdo commitado é comparado com a working tree de origem THEN os arquivos
   SHALL ser idênticos byte a byte, exceto pelos reparos D1–D4 desta spec
3. WHEN `crew_data-legacy/` é commitada THEN ela SHALL entrar como referência histórica,
   sem ser lida pelo motor

**Independent Test:** `git diff --name-only origin/develop...HEAD` não lista nenhum
caminho fora das pastas permitidas.

**Status:** ✅ já satisfeita pelos commits `d03da3b0` e `d3ede496`.

---

### P1: O corpus carrega ⭐ MVP

**User Story:** Como motor do AI Squad, preciso carregar o corpus do setor financeiro
sem erro, para que qualquer sessão consiga rodar.

**Why P1:** o corpus atual mata o parser na primeira leitura. Sem isso,
`CREW_CORPUS_SOURCE=files` não sobe e a ingestão para o banco não roda — a entrega
seguinte fica bloqueada antes de começar.

**Acceptance Criteria:**

1. WHEN `load_corpus(SKILL, SQUADS)` roda sobre `crew_data/` THEN o sistema SHALL
   completar sem levantar `CorpusError`
2. WHEN a varredura de integridade roda THEN ela SHALL reportar **0** linhas de tabela
   coladas, **0** `tensions` para agente inexistente e **0** dossiês referenciados ausentes
3. WHEN um arquivo do corpus estiver malformado THEN o sistema SHALL continuar falhando
   alto, nomeando arquivo e linha — comportamento preservado, não afrouxado

**Independent Test:** os 3 testes de **validação** de `tests/test_corpus_load.py` verdes:
`test_corpus_real_valida_limpo`, `test_nenhum_arquivo_do_corpus_e_descartado_em_silencio`
e `test_source_path_e_relativo_e_aponta_para_arquivo_existente`. Rodar teste é
verificação, não alteração — nenhum arquivo de teste é editado.

> **Correção do critério, feita durante a execução.** A versão original dizia
> "`pytest tests/test_corpus_load.py` verde". Está errado sob D-4: 3 testes desse
> arquivo (`test_contagem_das_raizes`, `test_contagem_das_arestas`,
> `test_indice_de_metodos_carregado`) são **contadores**, presos à forma antiga do
> corpus, e consertá-los exigiria editar código — proibido. O critério certo isola os
> testes que provam carga e validação daqueles que afirmam contagem.

---

### P2: O corpus não tem vestígio de telecom

**User Story:** Como leitor do corpus (humano ou LLM), não quero encontrar instruções
sobre um setor que o produto não atende mais.

**Why P2:** não bloqueia o carregamento, mas o texto residual **é servido ao LLM** —
`SKILLS-MAP.md` associa 6 skills a um agente que não existe, e 4 arquivos mandam
consultar `_devs_revisions/`, pasta que existe na fonte e **não** neste repositório.

**Acceptance Criteria:**

1. WHEN `grep -rn "especialista-de-setor-telecom\|setor-telecom" crew_data/` roda THEN
   SHALL retornar **0** ocorrências
2. WHEN `grep -rn "_devs_revisions" crew_data/` roda THEN SHALL retornar **0** ocorrências
3. WHEN o `SKILLS-MAP.md` lista os agentes de uma skill THEN cada slug SHALL existir em
   `library/agents/`

**Independent Test:** os dois greps retornam vazio.

> **Correção do critério, feita durante a execução.** A versão original exigia
> `grep -rn "telecom" crew_data/` → 0 ocorrências. Cumpri-lo ao pé da letra **destruiria
> conteúdo legítimo**: a execução encontrou 2 usos da palavra "telecomunicações" que não
> têm relação com o agente removido —
> `methods/regulatory-landscape.md:21` (exemplo de atividade regulada, num método
> genérico) e `dossiers/setor-financeiro/pme-mercado-2026.md:176` ("malha nacional de
> telecomunicação" como premissa de infraestrutura num sizing de PMEs). Os dois são
> byte-idênticos à fonte aprovada. O alvo correto é o **agente** e o **dossiê** removidos,
> não a string.

**Nota de fronteira:** `crew_data-legacy/` é o corpus antigo e **contém** telecom por
definição. Os greps excluem essa pasta — ela é snapshot histórico, não conteúdo vivo.

---

## Edge Cases

- WHEN um agente declara `tensions` com um agente removido THEN o carregamento SHALL
  falhar alto na validação, não descartar a aresta em silêncio
- WHEN `crew_data/` e `crew_data-legacy/` compartilham slugs THEN a varredura da ingestão
  SHALL ler apenas `crew_data/` — a colisão bate em FK, não falha limpo
- WHEN a próxima extração do `aira-demo-febraban` acontecer THEN ela SHALL reintroduzir a
  mesma classe de defeito, porque **não há teste permanente guardando** (fora de escopo
  por D-4) — risco explicitamente aceito, registrado na dívida abaixo

---

## Dívida que esta entrega deixa

Registro honesto do que fica quebrado, com número medido. Nada aqui é surpresa.

### 1. Gate default vermelho

| Estado | passed | falhas |
|---|---|---|
| `develop` limpo | 776 | **0** |
| corpus como veio | 690 | **86** |
| **após esta entrega** (reparo D1+D3 medido em sondagem) | **711** | **65** |

As 65 restantes, em 17 arquivos, são contadores e fixtures presos à forma antiga
(`assert 2 == 6` para squads, `assert 7 == 9` para receitas, `isfile()` de artefato
deletado). Detalhamento arquivo a arquivo em `baseline.txt`.

**Atenção ao rodar o CI:** o gate do Sonar não derruba o build deste serviço, mas a
suíte derruba. Este branch **não passa no CI** como está.

### 2. Banco fora de sincronia com o disco

A ingestão não roda nesta entrega. Enquanto isso, o RDS dev segue com os 4 squads
removidos e o agente de telecom — a vitrine mostra 6 cards para um corpus de 2. É o
estado atual, não uma regressão introduzida aqui, mas a entrega **não o resolve**.

### 3. Sem guarda contra a próxima extração

Os 4 defeitos foram achados por varredura ad-hoc. Sem `tests/test_corpus_integridade.py`
(código, fora de escopo), a próxima cópia do `aira-demo-febraban` pode reintroduzir os
mesmos defeitos sem ninguém ver.

**Sugestão de spec seguinte:** `squad-corpus-financeiro-coerencia` — realinhar a suíte,
criar a varredura permanente, ingerir no RDS dev e fazer o UAT da vitrine.

---

## Requirement Traceability

| ID | História | Task | Status |
|---|---|---|---|
| CORPFIN-01 | P1: corpus carrega — reparar D1 (tabela colada) | T1 | ✅ `1f3558ca` |
| CORPFIN-02 | P1: corpus carrega — resolver D2 (`bnpl-pix-parcelado.md`) | T2 | ✅ `bf147228` |
| CORPFIN-03 | P1: corpus carrega — reparar D3 (tensions órfãs) | T3 | ✅ `d9737917` |
| CORPFIN-04 | P2: sem vestígio — reparar D4 (texto residual) | T4 | ✅ `a4dae3b0` |
| CORPFIN-05 | **Fronteira: zero arquivo fora das 2 pastas** | T6 | ✅ verificado |
| CORPFIN-06 | P1: as duas pastas no branch | — | ✅ `d03da3b0`, `d3ede496` |

**Cobertura:** 6 requisitos, 6 mapeados, **6 verificados**, 0 sem mapeamento.

---

## Success Criteria

- [x] Os 3 testes de validação de `tests/test_corpus_load.py` verdes — o corpus carrega
- [x] Varredura de integridade: **0** nos 5 eixos
- [x] `grep -rn "especialista-de-setor-telecom\|setor-telecom\|_devs_revisions" crew_data/` → vazio
- [x] `git diff --name-only origin/develop...HEAD` → só `crew_data/`, `crew_data-legacy/` e `.specs/`
- [x] `git diff --stat origin/develop...HEAD -- 'apps/api-ai-squad/src' 'apps/api-ai-squad/tests' 'apps/api-ai-squad/alembic' 'apps/api-ai-squad/scripts'` → **vazio**

⚠️ **Três pontos, não dois.** `origin/develop` avançou de `c8e93150` para `2d964823`
(o branch `test/sonar-web-cobertura-85` foi mergeado). Com `..`, os arquivos novos de
develop aparecem como `D` e a verificação de fronteira dá falso positivo. `...` compara
contra a merge-base, que é o que a pergunta "o que este branch mudou?" quer dizer.
- [x] Suíte em **65** falhas — exatamente o número previsto (711 passed / 59 failed / 6 errors)
