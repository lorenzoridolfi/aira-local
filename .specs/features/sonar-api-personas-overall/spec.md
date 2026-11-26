# Saneamento do Sonar — api-personas-sinteticas-quali (escopo *overall*)

> Base: `origin/develop` = `c8e93150`. Worktree: `Plataform-sonar-personas-overall`,
> branch `fix/sonar-api-personas-overall`.
> Toda a evidência abaixo foi **medida** (API do Sonar + suíte local), não estimada.

## Problem Statement

O quality gate do projeto `Aira-Plataform-Dev-Api-Personas-Sinteticas-Quali` está em
**ERROR** com 4 condições reprovadas. A análise que produziu esse veredito é de
**2026-08-04T16:49Z**, cinco minutos depois do merge de `fix/sonar-api-personas-high` em
develop (`c8e93150`, 16:44Z) — ou seja, o painel já reflete o estado atual do develop e o
que sobrou é o que aquela onda não cobriu.

A causa dominante não é falta de teste: é que **o CI não roda os testes que existem**. O
`buildspec.yml` mede cobertura com `-m "not pg"`, e os 16 arquivos de
`tests/integration/` são, sem exceção, `pytestmark = pytest.mark.pg`. Resultado: 78 dos
398 testes são descartados justamente no passo que alimenta o Sonar.

## Estado medido

### Condições do gate (`api/qualitygates/project_status`, 2026-08-04)

| Condição | Atual | Limite | Status |
|---|---|---|---|
| `coverage` | 67,6 | ≥ 80 | ❌ ERROR |
| `software_quality_high_issues` | 5 | 0 | ❌ ERROR |
| `new_software_quality_high_issues` | 1 | 0 | ❌ ERROR |
| `security_hotspots_reviewed` | 0,0 | 100 | ❌ ERROR |
| outras 11 condições | — | — | ✅ OK |

`new_code` = `PREVIOUS_VERSION`, data-base 2026-07-30T04:05Z.

### As 5 issues HIGH — todas `python:S3776` (complexidade cognitiva)

| Arquivo:linha | Função | Linhas | CC atual → limite | Novo? |
|---|---|---|---|---|
| `application/entrevista_service.py:94` | `_processar_uma_persona` | 106 | 36 → 15 | não |
| `application/sintese_service.py:28` | `_sintetizar_events` | 116 | 28 → 15 | não |
| `adapters/llm/openai_client.py:152` | `structured` | 82 | 34 → 15 | **sim** |
| `application/sintese_service.py:230` | `gerar_entrevista_stream` | 75 | 16 → 15 | não |
| `adapters/http/sse.py:26` | `_wrap` | 45 | 21 → 15 | não |

`openai_client.py:152` é a única no *new code period* — é ela, sozinha, que reprova
`new_software_quality_high_issues`.

### Os 7 security hotspots — todos `python:S2245` (PRNG)

Todos em `application/geracao/camada_psicografica.py`, linhas 126, 138, 139, 140
(`RandomizationUtil`) e 148, 149, 150 (`generate_psychological_profile`). Uso: sorteio de
traços Big Five e de itens de lista para personas sintéticas — **não há uso
criptográfico**. Vulnerabilidade real: nenhuma. O problema é o gate, não o código.

⚠️ **Medido**: `api/hotspots/show` devolve `canChangeStatus: false` para o token do
usuário (permissões globais `provisioning`, `scan`). **Marcar como SAFE pelo painel/API
não é uma opção disponível** — a condição precisa ser fechada por código ou configuração.

### Cobertura — três medições

Todas com `python 3.13.12` (venv criada explicitamente com o pyenv 3.13.12; o `python3`
do host é 3.14.3 e o `venv-utils.mjs` deste serviço **não tem guarda de versão**).

| Cenário | Uncovered / 5218 | Cobertura |
|---|---|---|
| **Como o CI roda hoje** (`-m "not pg"`) | 1690 | **67,6 %** ← bate com o painel |
| Suíte completa, sem `DATABASE_URL` | 907 | 82,6 % |
| **Suíte completa, com `DATABASE_URL`** | 736 | **85,9 %** |

O baseline local **reproduz o painel exatamente** (1690/5218 = 67,6 %) — a medição local
serve como previsão confiável do gate.

Faltam 647 statements para 80 %. Habilitar os testes `pg` no CI entrega **954** — o gate
fecha com ~6 pp de folga, sem escrever um único teste novo.

### Apodrecimento revelado pela medição

Rodando a suíte completa, **2 testes de integração falham** — e falham porque as
asserções ficaram para trás, não porque o código está errado. Eles nunca rodaram no CI,
então apodreceram em silêncio:

1. `test_migrations.py::test_upgrade_head_and_schema_matches_metadata` — `_HEAD` está
   fixado em `l2f3a4b5c6d7`, mas o head real é `m3f4a5b6c7d8`
   (`add_objetivo_to_entrevistas`). `_PREV_HEAD` também está uma revisão atrás.
2. `test_entrevista_service.py::test_resultados_entrevista_shape_e_amostra` — espera as
   chaves `{persona_id, nome, info, respostas}`; a resposta hoje traz também
   `atributos_demograficos`, `atributos_comportamentais` e `atributos_firmograficos`.

Outros 2 testes (`test_routes.py::test_listar_401_sem_auth`,
`test_gerar_direto_sse_persiste`) falham **só** quando `DATABASE_URL` não está no
ambiente — o `Settings` do pydantic reprova na validação. É lacuna de harness, não de
código: definindo `DATABASE_URL` os dois passam.

## Goals

- [ ] `alert_status` do projeto sai de `ERROR` para `OK` na primeira análise após o merge
- [ ] `coverage` ≥ 80 % medido pelo Sonar (previsão local: ~86 %)
- [ ] `software_quality_high_issues` = 0 e `new_software_quality_high_issues` = 0
- [ ] `security_hotspots_reviewed` deixa de reprovar
- [ ] A suíte completa (incluindo `pg`) fica **verde**, e passa a rodar no CI — o
      apodrecimento silencioso não pode voltar

## Out of Scope

| Item | Motivo |
|---|---|
| Renomear a chave do projeto (`Aira-Plataform-` sem o "t") | Criaria projeto novo no Sonar e descartaria o histórico |
| `sonar.qualitygate.wait` no buildspec | Foi a causa registrada da falha do build `e31291ce`; o gate não deve derrubar deploy |
| Cobrir `schemas_v3.py`, `models.py`, `entities.py` etc. | Já estão em 100 % |
| Refatorar `camada_psicografica.py` além do necessário para os hotspots | Arquivo de 786 statements; refactor amplo é onda própria |
| Os 5 code smells de severidade MEDIUM/LOW | O gate não os reprova (`software_quality_medium_issues` = 0 ✅) |
| Corrigir o gate dos outros 5 projetos CodeBuild | Escopo deste serviço apenas |

---

## User Stories

### P1: CI mede a cobertura que a suíte realmente produz ⭐ MVP

**User Story**: Como time de qualidade, quero que o CodeBuild rode a suíte completa
contra um Postgres descartável, para que a cobertura publicada no Sonar reflita os testes
que já escrevemos.

**Why P1**: Sozinha, fecha a condição `coverage` (67,6 → ~86 %) — a maior das 4 falhas —
e elimina a classe inteira de apodrecimento silencioso. Nenhuma outra história tem esse
retorno.

**Acceptance Criteria**:

1. WHEN o `pre_build` do buildspec executa THEN o CI SHALL subir um container Postgres
   descartável e exportar `PERSONAS_QUALI_TEST_DB` apontando para ele
2. WHEN `scripts/test-coverage.mjs` executa no CI THEN ele SHALL rodar a suíte **sem**
   `-m "not pg"` quando `PERSONAS_QUALI_TEST_DB` estiver definida, e **com** o filtro
   quando não estiver (o desenvolvedor sem banco continua conseguindo rodar)
3. WHEN `PERSONAS_QUALI_TEST_DB` contiver `rds.amazonaws.com` THEN a suíte SHALL falhar
   ruidosamente sem executar nada (guarda de `tests/integration/conftest.py` preservada —
   o fixture `prepared_db` faz `DROP SCHEMA personas CASCADE`)
4. WHEN a suíte roda no CI THEN `DATABASE_URL` SHALL estar definida apontando para o
   mesmo banco descartável
5. WHEN a análise do Sonar publica THEN `coverage` SHALL ser ≥ 80 %

**Independent Test**: rodar localmente
`PERSONAS_QUALI_TEST_DB=... DATABASE_URL=... node scripts/test-coverage.mjs` e conferir
`TOTAL ... 86%` no relatório; conferir que sem as variáveis o script continua rodando
`-m "not pg"` e sai verde.

---

### P2: A suíte `pg` volta a ficar verde

**User Story**: Como desenvolvedor, quero as asserções desatualizadas corrigidas, para
que a suíte completa passe e o CI possa confiar nela.

**Why P2**: Bloqueia o valor de P1 na prática. Não é P1 porque o
`test-coverage.mjs` publica cobertura mesmo com teste vermelho — o gate fecharia de
qualquer forma —, mas entregar CI vermelho é entregar dívida.

**Acceptance Criteria**:

1. WHEN `test_upgrade_head_and_schema_matches_metadata` roda THEN `_HEAD` SHALL ser
   derivado do diretório `alembic/versions/` (ou, no mínimo, atualizado para
   `m3f4a5b6c7d8` com `_PREV_HEAD` = `l2f3a4b5c6d7`)
2. WHEN `test_resultados_entrevista_shape_e_amostra` roda THEN a asserção de shape SHALL
   incluir `atributos_demograficos`, `atributos_comportamentais` e
   `atributos_firmograficos`
3. WHEN a suíte completa roda com `DATABASE_URL` definida THEN SHALL sair **0 failed**

**Independent Test**: `pytest tests -q` com as duas variáveis definidas → `398 passed`.

---

### P3: As 5 funções `S3776` caem abaixo de CC 15

**User Story**: Como mantenedor, quero as 5 funções decompostas em unidades nomeadas,
para que `software_quality_high_issues` zere sem suprimir nada.

**Why P3 (mas obrigatória)**: São 2 das 4 condições reprovadas. A prioridade é menor que
P1/P2 apenas na ordem de execução — `openai_client.py:152` deve vir **primeiro** entre
elas, porque é a única no *new code period* e fecha uma condição inteira sozinha.

**Acceptance Criteria**:

1. WHEN o Sonar reanalisa THEN `software_quality_high_issues` SHALL ser 0
2. WHEN o Sonar reanalisa THEN `new_software_quality_high_issues` SHALL ser 0
3. WHEN cada função é decomposta THEN o comportamento observável SHALL permanecer
   idêntico — nenhuma decomposição pode alterar a ordem de eventos SSE, o tratamento de
   retry, nem o formato de payload
4. WHEN a decomposição termina THEN a cobertura do arquivo SHALL não cair
5. WHEN a decomposição de `sse.py::_wrap` termina THEN o heartbeat e a detecção de
   desconexão do cliente SHALL continuar funcionando (há teste em
   `tests/unit/test_sse_wrap.py`)

**Independent Test**: análise no SonarQube **local** (`aira-sonarqube` em :9000, sem
gate) antes de abrir a MR — confirma CC < 15 sem depender do CI.

---

### P3b: Os 7 hotspots `S2245` deixam de reprovar o gate

**User Story**: Como mantenedor, quero a condição `security_hotspots_reviewed` fechada,
sem fingir que o sorteio de traços de persona é criptográfico.

**Why P3b**: É a 4ª condição. Fica por último porque depende de uma decisão do usuário
(ver Gray Areas) e porque tem um acoplamento medido com um teste golden.

**Acceptance Criteria**:

1. WHEN o Sonar reanalisa THEN a condição `security_hotspots_reviewed` SHALL deixar de
   estar em ERROR
2. WHEN a solução escolhida for código THEN `tests/unit/test_prompt_simulacao_caracterizacao.py`
   SHALL continuar produzindo o mesmo golden — ele faz `random.seed(20260804)` na linha
   207 justamente para congelar a saída de `enriquecer_persona`
3. WHEN a solução escolhida for supressão THEN a justificativa SHALL ficar registrada em
   comentário no `sonar-project.properties`, nomeando o que foi suprimido e por quê

**Independent Test**: A/B no SonarQube local — analisar antes e depois da mudança e
comparar a lista de hotspots e a lista de condições do gate.

---

## Edge Cases

- WHEN o container Postgres do CI não sobe a tempo THEN o `pre_build` SHALL esperar o
  banco aceitar conexão (retry com timeout), não seguir e produzir 78 erros de coleta
- WHEN `PERSONAS_QUALI_TEST_DB` está definida mas o banco está inacessível THEN a suíte
  SHALL falhar ruidosamente — cair de volta para `-m "not pg"` em silêncio republicaria
  67,6 % com o relatório presente
- WHEN um `.env` existir no checkout THEN ele NÃO SHALL sobrescrever
  `PERSONAS_QUALI_TEST_DB`/`DATABASE_URL` do CI (o `load_dotenv` por `__file__` fura
  `env=`/`cwd=` de subprocess)
- WHEN a decomposição de `_processar_uma_persona` extrair funções THEN o retry de LLM
  SHALL continuar contando tentativas do mesmo jeito
- WHEN o `coverage.xml` não for regenerado THEN o passo SHALL abortar em vez de analisar
  com relatório velho (guarda de mtime já existente em `test-coverage.mjs`)

---

## Gray Areas — precisam de decisão antes de Design

### GA-1 — Como fechar a cobertura

| Opção | Ganho medido | Custo | Risco |
|---|---|---|---|
| **A. Postgres no CodeBuild** (recomendada) | 67,6 → **85,9 %** | buildspec + `test-coverage.mjs` | CI passa a depender de container; build fica ~40 s mais lento |
| B. Escrever testes unitários novos | precisa de +647 statements | alto — duplica o que a integração já testa | dublês de SQLAlchemy são frágeis |
| C. `sonar.coverage.exclusions` em `repositories.py` etc. | fecha o número | baixo | esconde exatamente o que se queria medir; contraria a nota no `sonar-project.properties` |

### GA-2 — Como fechar os hotspots (marcar como SAFE **não está disponível**)

| Opção | Efeito | Custo |
|---|---|---|
| **A. `sonar.issue.ignore.multicriteria` para `S2245` em `camada_psicografica.py`** | Os 7 hotspots somem; a métrica fica ausente e a condição sai da lista | 6 linhas de config + comentário justificando |
| B. Trocar `random` por `secrets.SystemRandom()` | Zera os hotspots por código | **quebra o golden** — `SystemRandom` ignora `seed()` |
| C. Instância `random.Random()` de módulo | Talvez zere (o `S2245` também alcança `random.Random`) | precisa de A/B no Sonar local para saber se funciona |

### GA-3 — Escopo da correção dos testes apodrecidos

Os 2 testes que falham parecem ser rot de asserção (o código de produção está certo:
a migration `m3f4a5b6c7d8` é legítima, e os `atributos_*` são a feature de atributos
custom). Confirmar que é o **teste** que se ajusta ao código, e não o contrário.

---

## Requirement Traceability

| ID | História | Fecha a condição | Status |
|---|---|---|---|
| SONP-01 | P1: Postgres no CI | `coverage` | Pending |
| SONP-02 | P1: `test-coverage.mjs` condicional | `coverage` | Pending |
| SONP-03 | P1: guarda anti-RDS preservada | — (segurança) | Pending |
| SONP-04 | P2: `_HEAD`/`_PREV_HEAD` de migrations | — (suíte verde) | Pending |
| SONP-05 | P2: shape com `atributos_*` | — (suíte verde) | Pending |
| SONP-06 | P3: `openai_client.structured` CC < 15 | `new_software_quality_high_issues` + `software_quality_high_issues` | Pending |
| SONP-07 | P3: `entrevista_service._processar_uma_persona` CC < 15 | `software_quality_high_issues` | Pending |
| SONP-08 | P3: `sintese_service._sintetizar_events` CC < 15 | `software_quality_high_issues` | Pending |
| SONP-09 | P3: `sintese_service.gerar_entrevista_stream` CC < 15 | `software_quality_high_issues` | Pending |
| SONP-10 | P3: `sse._wrap` CC < 15 | `software_quality_high_issues` | Pending |
| SONP-11 | P3b: 7 hotspots `S2245` | `security_hotspots_reviewed` | Pending |

**Cobertura:** 11 requisitos, 0 mapeados para tasks (Tasks ainda não criada).

---

## Success Criteria

- [ ] `pytest tests -q` com `PERSONAS_QUALI_TEST_DB` + `DATABASE_URL` → **0 failed**
- [ ] `TOTAL` do relatório local ≥ 80 % (previsão: ~86 %)
- [ ] SonarQube **local** confirma 0 issues `S3776` e a condição de hotspot fechada,
      **antes** de abrir a MR
- [ ] Após o merge, `api/qualitygates/project_status` devolve `status: OK`
- [ ] Nenhuma condição hoje verde regride (as 11 restantes seguem OK)

---

## Notas de ambiente (medidas nesta sessão)

- `python3` do host é **3.14.3**; o shim `python3.13` do pyenv sai 127. `venv-utils.mjs`
  deste serviço não tem guarda de versão — a venv foi criada com
  `~/.pyenv/versions/3.13.12/bin/python3.13 -m venv .venv`
- Banco descartável de trabalho: `personas_quali_probe` no container `aira-postgres`
  (criado nesta sessão; **não** é o schema de dev)
- SonarQube local disponível em `:9000` (container `aira-sonarqube`), sem quality gate —
  é o único lugar onde dá para fazer A/B antes da MR
- Token do usuário no Sonar remoto: autentica, permissões globais `provisioning` + `scan`,
  **sem** `Administer Security Hotspots` neste projeto
