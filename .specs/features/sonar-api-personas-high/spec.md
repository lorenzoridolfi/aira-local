# Sonar — issues HIGH do api-personas-sinteticas-quali

## Problem Statement

O projeto `Aira-Plataform-Dev-Api-Personas-Sinteticas-Quali` no sonarlab acusa **39 issues de
severidade HIGH**, todas `CODE_SMELL` / `MAINTAINABILITY`, e a condição
`software_quality_high_issues > 0` do quality gate está em **ERROR** por causa delas. Não há
nenhum BUG nem VULNERABILITY: o problema é manutenibilidade, concentrada em funções que
cresceram sem freio (uma delas com complexidade cognitiva **279**, contra o limite de 15) —
justamente nos arquivos com a **pior cobertura de testes** do serviço.

Essa correlação é o cerne do problema: as funções que mais precisam ser quebradas são as que
menos têm rede de segurança. Refatorar `camada_psicografica.py` (21,7% de cobertura) ou
`entrevista_service.py` (10,6%) sem preparação é reescrever lógica de negócio às cegas, num
domínio cuja saída — texto gerado por LLM — não denuncia regressão: ela sai *diferente*, não
sai *quebrada*.

## Goals

- [ ] `software_quality_high_issues` = **0** na próxima análise do sonarlab (hoje: 39)
- [ ] Suíte de testes verde antes e depois de cada onda, sem redução de cobertura
- [ ] Zero issues novas introduzidas (`new_software_quality_*` não pode piorar)
- [ ] Comportamento observável preservado — provado por teste, não por leitura

## Escopo aprovado (2026-08-03)

| Bloco | Issues | Decisão |
|---|---:|---|
| **P1** — mecânicas + `S3776` com cobertura pronta | 24 HIGH | ✅ executar |
| **P2** — `S3776` de funções puras, sob teste de caracterização | 10 HIGH | ✅ executar |
| **P4** — o `S3516` BLOCKER | 1 | ✅ executar |
| **P5** — as 22 MEDIUM | 22 | ✅ executar |
| **P3** — `S3776` async/streaming/LLM | 5 HIGH | ⏸️ **adiado** |

**Total: 57 issues das 69 abertas.**

> ⚠️ Com P3 adiado, `software_quality_high_issues` cai de 39 para **5** — ainda `> 0`, então
> **essa condição do gate permanece em ERROR**. Em compensação, `software_quality_medium_issues`
> vai a 0 e **fecha** a condição correspondente. O saldo é: 5 condições em ERROR → 4.
> Zerar a condição de HIGH exige uma onda P3 posterior.

## Out of Scope

| Item | Motivo |
|---|---|
| **P3** — 5 `S3776` em async/SSE/LLM | Adiado por decisão: maior risco (falha intermitente que escapa de teste unitário) pelo menor ganho |
| 7 issues **LOW** | Não afetam o gate |
| 7 **security hotspots** (`S2245`, `random` em `camada_psicografica.py`) | Exigem revisão manual na UI do Sonar (permissão de usuário), não commit |
| Cobertura 56,4% → 80% (`coverage`) | Condição de gate separada, esforço de ordem de grandeza maior |
| Renomear a chave do projeto (`Aira-Plataform-` sem o "t") | Criaria projeto novo no Sonar e descartaria histórico |

---

## Contexto do gate (medido em 2026-08-03 via API)

O gate está em **ERROR** com **5 de 14 condições** falhando. Corrigir as 39 HIGH fecha **uma**:

| Condição | Limite | Atual | Status | Nesta spec? |
|---|---|---|---|---|
| `software_quality_high_issues` | > 0 | **39** | 🔴 | ✅ **sim** |
| `software_quality_medium_issues` | > 0 | 22 | 🔴 | ❌ fora de escopo |
| `new_software_quality_medium_issues` | > 0 | 2 | 🔴 | ❌ fora de escopo |
| `security_hotspots_reviewed` | < 100 | 0,0 | 🔴 | ❌ fora de escopo |
| `coverage` | < 80 | 56,4 | 🔴 | ❌ fora de escopo |
| demais 9 condições | — | — | 🟢 | preservar |

> ⚠️ **O gate continuará em ERROR ao fim desta spec.** Isso é esperado e está declarado aqui
> para que ninguém confunda "39 → 0 HIGH" com "gate verde". O ganho concreto é fechar uma
> condição e derrubar 1.093 min de dívida técnica declarada (`sqale_index`).

**Risco de piora:** o *new code period* é `PREVIOUS_VERSION` (marco: 2026-07-30). Toda linha
tocada por esta refatoração entra em "código novo". Como `new_software_quality_medium_issues`
já está em ERROR e `new_maintainability_rating` está **verde por pouco** (1, limite > 1),
qualquer smell MEDIUM introduzido piora o gate em vez de melhorá-lo. Isso torna a verificação
pós-onda obrigatória, não opcional.

---

## Inventário das 39 issues

| Regra | Qtd | O que é | Risco de correção |
|---|---|---|---|
| `python:S3776` | 19 | Complexidade cognitiva acima de 15 | **alto** — muda estrutura de código |
| `python:S1192` | 18 | Literal de string duplicado ≥3× | **nulo** — extração de constante |
| `python:S5754` | 2 | `except:` sem classe de exceção | **baixo** — semântica estreita de propósito |

### Por arquivo, cruzado com cobertura

| Arquivo | ncloc | cov | cogn total | HIGH |
|---|---:|---:|---:|---:|
| `application/geracao/camada_psicografica.py` | 1810 | **21,7%** | 420 | 18 |
| `application/geracao/gerador_personas.py` | 662 | **43,8%** | 300 | 5 |
| `application/entrevista_service.py` | 683 | **10,6%** | 172 | 4 |
| `application/sintese_service.py` | 260 | **8,9%** | 54 | 2 |
| `application/roteiro.py` | 163 | 91,0% | 36 | 3 |
| `domain/persona_dados.py` | 341 | 94,3% | 133 | 1 |
| `adapters/pdf/pdf_export.py` | 151 | 93,5% | 48 | 1 |
| `adapters/llm/openai_client.py` | 217 | 76,5% | 83 | 1 |
| `adapters/http/routes/personas.py` | 252 | 48,7% | 13 | 1 |
| `adapters/http/auth.py` | 108 | 97,7% | 23 | 1 |
| `adapters/http/sse.py` | — | — | — | 1 |
| `main.py` | — | — | — | 1 |

### As 19 funções do `S3776`, por natureza

O que decide o risco não é o número da complexidade — é **se a função é determinística**. Uma
função pura de 484 linhas pode ser congelada por um teste de caracterização antes de qualquer
edição; um `AsyncGenerator` que fala com LLM e emite SSE, não.

**Puras / determinísticas** (entrada → saída, sem I/O nem rede):

| Função | Arquivo:linha | Linhas | Cogn |
|---|---|---:|---:|
| `gerar_prompt_simulacao` | `camada_psicografica.py:470` | 484 | **279** |
| `perfil_detalhe` | `persona_dados.py:252` | 217 | 83 |
| `_validar_e_corrigir_perfis` | `gerador_personas.py:489` | 163 | **118** |
| `_gerar_perfis_basicos` | `gerador_personas.py:656` | 139 | 31 |
| `montar_prompt_persona` | `roteiro.py:54` | 139 | 17 |
| `gerar_pdf_entrevista` | `pdf_export.py:29` | 129 | 45 |
| `_agregar_resultados_v2` | `entrevista_service.py:655` | 98 | 18 |
| `_agregar_amostra` | `entrevista_service.py:221` | 94 | 36 |
| `enriquecer_persona` | `camada_psicografica.py:281` | 188 | 33 |
| `_filtrar_por_categoria` | `camada_psicografica.py:2111` | 66 | 29 |
| `_normalizar_demograficos` | `gerador_personas.py:154` | 33 | 33 |
| `parse_roteiro` | `roteiro.py:5` | 30 | 18 |
| `_extrair_atributos_customizados` | `gerador_personas.py:437` | 28 | 20 |
| `_indexar_atributos` | `gerador_personas.py:391` | 22 | 18 |

**Com efeito colateral** (async, rede, streaming):

| Função | Arquivo:linha | Linhas | Cogn |
|---|---|---:|---:|
| `_sintetizar_events` | `sintese_service.py:28` | 116 | 28 |
| `_processar_uma_persona` | `entrevista_service.py:87` | 106 | 36 |
| `structured` | `openai_client.py:153` | 82 | 34 |
| `gerar_entrevista_stream` | `sintese_service.py:230` | 70 | 16 |
| `_wrap` | `sse.py:26` | 45 | 21 |

---

## User Stories

### P1: Correções mecânicas e refatoração com rede pronta ⭐ MVP

**User Story**: Como mantenedor do api-personas, quero eliminar as issues HIGH que não exigem
mudança de comportamento, para reduzir 24 das 39 issues sem assumir risco de regressão.

**Why P1**: São 62% do total com risco próximo de zero. `S1192` e `S5754` não alteram fluxo;
os quatro `S3776` deste grupo vivem em arquivos com **≥91% de cobertura** — a rede de segurança
já existe, e um `git revert` é sempre possível porque cada onda é um commit atômico.

**Acceptance Criteria**:

1. WHEN os 18 literais duplicados forem extraídos para constantes de módulo THEN o sistema
   SHALL produzir exatamente os mesmos valores em runtime, e a suíte SHALL permanecer verde
2. WHEN um literal for extraído THEN a constante SHALL ser nomeada pelo significado e não pelo
   conteúdo (`MSG_ENTREVISTA_NAO_ENCONTRADA`, não `TEXTO_1`)
3. WHEN os marcadores de fala de `camada_psicografica.py` (`"sei lá"`, `"pois é"`, …, 10
   literais) forem extraídos THEN eles SHALL virar constantes nomeadas reutilizadas nas
   listas de vícios de linguagem, preservando a ordem e a multiplicidade atuais de cada lista
4. WHEN os dois `except:` nus (`camada_psicografica.py:2138` e `:2278`) forem corrigidos THEN
   eles SHALL passar a capturar a classe concreta esperada (`OSError`/`json.JSONDecodeError`
   para leitura de JSON), e SHALL deixar de engolir `KeyboardInterrupt`/`SystemExit`
5. WHEN um `except:` for estreitado THEN o caminho de falha SHALL ter um teste que prove que o
   fallback ainda ocorre (arquivo ausente e arquivo com JSON inválido)
6. WHEN as 4 funções `S3776` de arquivos ≥91% cobertos forem refatoradas THEN a cobertura
   desses arquivos SHALL ser ≥ à atual e a complexidade cognitiva de cada função SHALL ser ≤15
7. WHEN qualquer alteração desta onda quebrar um teste existente THEN a alteração SHALL ser
   revertida, não o teste ajustado

**Independent Test**: `pnpm --filter api-personas-sinteticas-quali test` verde + varredura
local confirmando 0 ocorrências de `S1192`/`S5754` e complexidade ≤15 nas 4 funções alvo.

---

### P2: Refatorar funções puras sob teste de caracterização

**User Story**: Como mantenedor, quero quebrar as 10 funções puras de alta complexidade que
vivem em arquivos mal cobertos, tendo antes congelado o comportamento delas em testes, para
que a refatoração seja verificável em vez de confiável.

**Why P2**: É onde estão os piores números (279, 118, 36, 33) e o pior risco. Não é MVP porque
depende de escrever a rede de teste primeiro — mas é o grosso do ganho de manutenibilidade.

**Acceptance Criteria**:

1. WHEN uma função pura for selecionada para refatoração THEN um **teste de caracterização**
   SHALL ser escrito e aprovado **antes** de qualquer edição na função
2. WHEN o teste de caracterização for escrito THEN ele SHALL exercitar no mínimo: entrada
   completa (todos os campos preenchidos), entrada mínima (só obrigatórios), campos `None`,
   listas vazias, e — onde o código ramifica por tipo de persona — B2C **e** B2B
3. WHEN o teste de caracterização de `gerar_prompt_simulacao` for escrito THEN ele SHALL
   comparar a **string de saída completa**, não um subconjunto de trechos
4. WHEN a função tiver dependência de aleatoriedade (`random` em `camada_psicografica.py`)
   THEN a semente SHALL ser fixada no teste para tornar a saída determinística
5. WHEN a refatoração for aplicada THEN o teste de caracterização SHALL passar **sem
   alteração** — mudar o teste para acomodar a saída nova invalida a prova
6. WHEN a refatoração terminar THEN cada função alvo SHALL ter complexidade cognitiva ≤15 e as
   funções extraídas SHALL ter nome que descreva a **decisão de negócio**, não a mecânica
   (`_montar_bloco_axiomas`, não `_parte_3`)
7. WHEN uma função for quebrada em auxiliares THEN as auxiliares SHALL ser privadas ao módulo,
   sem ampliar a superfície pública
8. WHEN a extração revelar código morto ou ramo inalcançável THEN ele SHALL ser removido e o
   fato registrado no commit — não silenciosamente mantido

**Independent Test**: para cada função, o par (commit do teste de caracterização, commit da
refatoração) — reverter só o segundo mantém a suíte verde; reverter nenhum, também.

---

### P4: Eliminar o BLOCKER `S3516`

**User Story**: Como mantenedor, quero corrigir a única issue BLOCKER do projeto, para que ela
deixe de passar despercebida — nenhuma condição do quality gate cobre severidade BLOCKER hoje.

**Why P4**: É a issue de maior severidade do serviço e está invisível para o gate. Fica depois
de P1/P2 porque toca `SSETicketService.validar` — caminho de **segurança** (uso único de
ticket SSE), com fail-open deliberado em falha de Redis.

**Acceptance Criteria**:

1. WHEN `validar` (`grupos_stream_service.py:63`) for reestruturado THEN os três caminhos
   SHALL preservar a semântica atual: ticket inválido → `TicketInvalido`; Redis fora do ar →
   **fail-open** com `logger.warning`; `jti` já usado → `TicketInvalido`
2. WHEN a estrutura for alterada THEN os 4 testes existentes de `test_grupos_stream.py`
   SHALL passar sem modificação
3. WHEN a correção for aplicada THEN a chave `sse_ticket_used:{jti}` e o TTL (`_ttl + 5`)
   SHALL permanecer idênticos — mudar qualquer um invalida tickets em voo no deploy

**Independent Test**: `pytest tests/unit/test_grupos_stream.py` verde, sem edição nos testes.

---

### P5: Zerar as 22 issues MEDIUM

**User Story**: Como mantenedor, quero eliminar as 22 issues MEDIUM, para fechar a condição
`software_quality_medium_issues` do gate.

**Why P5**: Fecha uma condição inteira do gate com trabalho majoritariamente mecânico. Vem
depois de P2 porque **8 das 22 caem dentro de funções que P2 vai reescrever** — corrigir antes
seria trabalho jogado fora.

Composição: 9× `S1172` (parâmetro não usado), 6× `S3358` (condicional ternário aninhado),
3× `S3457` (f-string sem campo de substituição), 2× `S6796` (`TypeVar` → parâmetro genérico
PEP 695), 1× `S125` (código comentado), 1× `S108` (bloco vazio).

**Acceptance Criteria**:

1. WHEN um parâmetro não usado for removido (`S1172`) THEN **todos** os chamadores SHALL ser
   atualizados no mesmo commit, incluindo testes
2. WHEN o parâmetro fizer parte de uma assinatura que espelha um `Protocol` de `ports/` THEN
   ele SHALL ser prefixado com `_` em vez de removido — preservando o contrato da porta
3. WHEN `get_sintese_geral` perder o `user_id` THEN a docstring de `resultado_agregado` que
   declara "a AUTORIZAÇÃO é responsabilidade do chamador" SHALL permanecer verdadeira, e a
   remoção SHALL ser acompanhada de verificação de que a rota correspondente autoriza
4. WHEN os `S3358` de `camada_psicografica.py` (l. 615–670, 1390) forem corrigidos THEN a
   extração SHALL preservar a ordem de avaliação e o curto-circuito das condições
5. WHEN o `S108` (`sintese_service.py:265`) for corrigido THEN o bloco vazio SHALL receber
   tratamento explícito ou comentário justificando a supressão intencional — nunca `pass` mudo
6. WHEN o `S125` (`persona_generation.py:95`) for removido THEN a linha comentada
   `llm.model = 'gpt-5.4-mini'` SHALL ser apagada, não convertida em constante
7. WHEN os `S6796` forem corrigidos THEN a sintaxe PEP 695 (`def f[T](...)`) SHALL ser usada,
   compatível com o `requires-python = ">=3.13"` do projeto

**Independent Test**: suíte verde + varredura confirmando 0 ocorrências das 6 regras.

---

### P3: Refatorar funções assíncronas e de I/O ⏸️ ADIADO

> **Status: fora do escopo desta execução, por decisão de 2026-08-03.** Mantido aqui como
> registro do que falta para zerar `software_quality_high_issues`.

**User Story**: Como mantenedor, quero reduzir a complexidade das 5 funções async/streaming,
para fechar as issues HIGH restantes sem desestabilizar SSE nem a integração com o LLM.

**Why P3**: Maior risco pelo menor ganho — 5 issues, complexidades moderadas (16 a 36), em
código de streaming onde a falha é intermitente e escapa de teste unitário. `_wrap` (`sse.py`)
e `gerar_entrevista_stream` tocam o caminho de SSE, que já tem histórico de instabilidade em
outro serviço deste monorepo.

**Acceptance Criteria**:

1. WHEN `_wrap` de `sse.py` for refatorado THEN a ordem e o formato dos eventos emitidos
   SHALL ser idênticos, incluindo evento de erro e evento de encerramento
2. WHEN `_processar_uma_persona` ou `structured` forem refatorados THEN o LLM SHALL ser
   substituído por *fake* no teste (o `tests/fakes.py` já existente), sem chamada de rede
3. WHEN o tratamento de erro dessas funções for reorganizado THEN nenhuma mensagem de erro
   exposta ao cliente SHALL revelar provider, modelo ou endpoint do LLM
4. WHEN o comportamento de retry/timeout de `structured` for tocado THEN o número de tentativas
   e os limites SHALL ser preservados exatamente

**Independent Test**: teste de integração do stream (`tests/integration/test_routes.py`)
verde, mais teste novo que prove a sequência de eventos SSE.

---

## Edge Cases

- WHEN o venv da worktree for criado sem `PYENV_VERSION=3.13.12` THEN o `venv-utils.mjs` SHALL
  cair silenciosamente em Python 3.14.3 (o shim `python3.13` sai 127 sob pyenv) e a suíte
  SHALL rodar no interpretador errado ou falhar ao compilar `pydantic-core` — o setup precisa
  fixar a versão explicitamente e a versão **reportada** precisa ser verificada, não a
  existência do binário
- WHEN um literal de `S1192` aparecer também em teste ou docstring THEN a extração SHALL
  cobrir apenas o código de produção (`sonar.sources=src`)
- WHEN a extração de constante for feita em `main.py` para `"/personas"` THEN o valor SHALL
  continuar sendo o prefixo exato de rota — qualquer barra a mais quebra o gateway
  (`rewritePrefix: '/personas'`)
- WHEN a refatoração reduzir a complexidade abaixo de 15 mas criar duplicação THEN a condição
  `duplicated_lines_density > 3` (hoje 0,6%, verde) SHALL ser verificada antes do commit
- WHEN um `except:` estreitado deixar escapar uma exceção que antes era engolida THEN o
  comportamento novo SHALL ser considerado correto **apenas** se houver teste do caminho
  feliz provando que a exceção não ocorre em operação normal
- WHEN a análise do Sonar não rodar após o merge THEN o resultado SHALL ser considerado não
  verificado — o buildspec deste serviço é versionado no repo e a análise ocorre no CI

---

## Requirement Traceability

| ID | Regra | Alvo | Story | Status |
|---|---|---|---|---|
| SPH-01 | ambiente | venv 3.13.12 na worktree + baseline da suíte | P1 | Pending |
| SPH-02 | S1192 | `auth.py:99` | P1 | Pending |
| SPH-03 | S1192 | `routes/personas.py:238` | P1 | Pending |
| SPH-04 | S1192 | `main.py:81` (`"/personas"`) | P1 | Pending |
| SPH-05 | S1192 | `entrevista_service.py:523` | P1 | Pending |
| SPH-06 | S1192 | `roteiro.py:95` | P1 | Pending |
| SPH-07 | S1192 | `camada_psicografica.py` — 10 marcadores de fala (l. 38–59) | P1 | Pending |
| SPH-08 | S1192 | `camada_psicografica.py` — `"médio"`, `"não informado"`, `"Média"` | P1 | Pending |
| SPH-09 | S5754 | `camada_psicografica.py:2138` | P1 | Pending |
| SPH-10 | S5754 | `camada_psicografica.py:2278` | P1 | Pending |
| SPH-11 | S3776 | `persona_dados.py:252` `perfil_detalhe` (cov 94,3%) | P1 | Pending |
| SPH-12 | S3776 | `roteiro.py:5` `parse_roteiro` (cov 91,0%) | P1 | Pending |
| SPH-13 | S3776 | `roteiro.py:54` `montar_prompt_persona` (cov 91,0%) | P1 | Pending |
| SPH-14 | S3776 | `pdf_export.py:29` `gerar_pdf_entrevista` (cov 93,5%) | P1 | Pending |
| SPH-15 | S3776 | `gerador_personas.py:154` `_normalizar_demograficos` | P2 | Pending |
| SPH-16 | S3776 | `gerador_personas.py:391` `_indexar_atributos` | P2 | Pending |
| SPH-17 | S3776 | `gerador_personas.py:437` `_extrair_atributos_customizados` | P2 | Pending |
| SPH-18 | S3776 | `gerador_personas.py:489` `_validar_e_corrigir_perfis` (**118**) | P2 | Pending |
| SPH-19 | S3776 | `gerador_personas.py:656` `_gerar_perfis_basicos` | P2 | Pending |
| SPH-20 | S3776 | `camada_psicografica.py:281` `enriquecer_persona` | P2 | Pending |
| SPH-21 | S3776 | `camada_psicografica.py:470` `gerar_prompt_simulacao` (**279**) | P2 | Pending |
| SPH-22 | S3776 | `camada_psicografica.py:2111` `_filtrar_por_categoria` | P2 | Pending |
| SPH-23 | S3776 | `entrevista_service.py:221` `_agregar_amostra` | P2 | Pending |
| SPH-24 | S3776 | `entrevista_service.py:655` `_agregar_resultados_v2` | P2 | Pending |
| SPH-25 | S3516 | `grupos_stream_service.py:63` `validar` (**BLOCKER**) | P4 | Pending |
| SPH-26 | S1172 | 9 parâmetros não usados (`camada_psicografica` ×5, `gerador_personas`, `repositories`, `persona_dados`) | P5 | Pending |
| SPH-27 | S3358 | 6 ternários aninhados (`camada_psicografica` l. 615–670, 1390) | P5 | Pending |
| SPH-28 | S3457 | 3 f-strings sem campo (`camada_psicografica` ×2, `gerador_personas`) | P5 | Pending |
| SPH-29 | S6796 | 2 `TypeVar` → PEP 695 (`openai_client:153`, `ports/llm.py:31`) | P5 | Pending |
| SPH-30 | S125 | código comentado (`persona_generation.py:95`) | P5 | Pending |
| SPH-31 | S108 | bloco vazio (`sintese_service.py:265`) | P5 | Pending |
| SPH-32 | verificação | Confirmar contagens via API do sonarlab após a análise do CI | P1 | Pending |
| ~~SPH-33~~ | S3776 | `sse.py:26`, `openai_client.py:153`, `entrevista_service.py:87`, `sintese_service.py:28` e `:230` | ~~P3~~ | **Adiado** |

**Cobertura:** 32 requisitos ativos. Issues endereçadas nesta execução: **57 de 69** —
34 HIGH (de 39), 1 BLOCKER (de 1), 22 MEDIUM (de 22). Ficam de fora: 5 HIGH (P3, adiado) e
7 LOW (fora de escopo).

---

## Success Criteria

- [ ] `impactSeverities=HIGH&issueStatuses=OPEN,CONFIRMED` retorna `total: 5` (só as de P3) —
      **medido na API**, não presumido do diff local
- [ ] `impactSeverities=MEDIUM` retorna `total: 0` → condição `software_quality_medium_issues`
      passa de ERROR para **OK**
- [ ] `impactSeverities=BLOCKER` retorna `total: 0`
- [ ] `new_software_quality_medium_issues` **não aumenta** acima de 2
- [ ] `duplicated_lines_density` permanece < 3% (hoje 0,6%)
- [ ] `coverage` ≥ 56,4% (não regride; subir é bônus, não meta)
- [ ] `reliability_rating` e `security_rating` permanecem em 1
- [ ] Suíte `-m "not pg"` verde, no interpretador 3.13.12 **verificado pela versão reportada**
- [ ] Cada onda é um commit atômico e revertível de forma independente

---

## Método de verificação

Verificar pelo Sonar remoto exige que a análise do CI rode — o que só acontece após o merge.
Para não trabalhar às cegas até lá, a verificação por onda é **local e dupla**:

1. **Suíte** — `pnpm --filter api-personas-sinteticas-quali test` (marcador `not pg`)
2. **Complexidade** — medida por ferramenta local em cada função alvo, comparada ao número
   que o Sonar reporta hoje. Se a ferramenta local discordar do Sonar no **baseline**, ela não
   serve como prova e o alvo passa a ser verificado por scan Sonar local

> ⚠️ Registro de método: uma varredura local que **não** foi conferida contra o remoto já
> produziu, neste monorepo, um inventário de issues divergente do real. Nenhuma issue é dada
> por fechada com base apenas em leitura de código ou em ferramenta não calibrada.

---

## Baseline medido (2026-08-03, worktree já criada)

O venv foi criado com `~/.pyenv/versions/3.13.12/bin/python` (3.13.12 **confirmado pela versão
reportada**) e a suíte rodou:

```
2 failed, 202 passed, 78 deselected  —  pytest -q -m "not pg"
```

As **duas falhas são pré-existentes em `develop`** e reproduzem de forma idêntica na worktree
principal — não são efeito da worktree nem do ambiente. Ambas são asserts desatualizados em
`tests/unit/test_config.py`, deixados para trás quando os *defaults* mudaram no código:

| Teste | Espera | Código hoje | Origem |
|---|---|---|---|
| `test_env_branch_resolves_and_defaults` | `llm_model == "gpt-4o"` | `"gpt-5.4"` | `f04c24f9` (27/07) — *"fix: set model version"* |
| `test_personas_concurrency_sanitization[None-3]` | `personas_concurrency == 3` | `5` | mesma janela |

**Consequência para esta spec:** "suíte verde" não é alcançável hoje. Sem resolver isso, todo
critério de aceite que depende da suíte fica ambíguo — não dá para distinguir "quebrei algo"
de "já estava quebrado". Por isso `SPH-01` inclui alinhar esses dois asserts ao default vigente
do código, num commit próprio e separado das ondas de refatoração.

⚠️ Isto é a **única** alteração de teste permitida nesta spec, e ela é feita **antes** de
qualquer refatoração — precisamente para que a regra "não ajuste o teste, reverta o código"
(P1 §7, P2 §5) valha sem exceção do ponto de partida em diante.

---

## Ambiente

**Worktree:** `/Users/user/Projetos/Aira/Plataform-sonar-personas`
**Branch:** `fix/sonar-api-personas-high` (a partir de `develop` @ `565e53e8`)
**Serviço:** `apps/api-personas-sinteticas-quali` (~9.457 ncloc analisados)

⚠️ O venv da worktree **não existe ainda** e não pode ser criado por `pnpm setup` sem fixar a
versão: `venv-utils.mjs` tenta `python3.13` → `python3`, e sob pyenv o primeiro sai com código
127, então cai em **3.14.3** silenciosamente. O 3.13.12 está em
`~/.pyenv/versions/3.13.12/bin/python`.
