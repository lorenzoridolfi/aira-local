# Pesquisa quali: a persona e a síntese sabem do que é a pesquisa

> **App:** `apps/api-personas-sinteticas-quali` (API/ = `src/personas_sinteticas_quali/`), `apps/web`,
> `apps/microservices/layers/aira-persona-domain-layer`.
> **Base:** develop `71bd7af7`. Branch `feat/api-personas-pesquisa-coerencia`.
> **Evidência:** relatório de LLM da pesquisa «Teste 4 bradesco dos velhinhos» (`d60a14c5`, 46
> chamadas) + leitura do código atual, linha a linha (09/11/2026).

## Problema

O usuário define no setup o **objetivo** (por grupo), o **foco** (card do 1º passo) e, nos focos
de validação, recebe do gerador de roteiro uma **introdução** (a marca, conceito ou proposta a
avaliar) e um **guia**. Hoje só o objetivo chega à entrevista; o resto se perde, e a síntese por
bloco e por pergunta não recebe nada disso.

## Estado atual (verificado)

| # | Ponto levantado | Situação no develop 71bd7af7 | Evidência |
|---|---|---|---|
| 1 | Tema da entrevista = perfil do público | **Corrigido na API** (47a869d4 reaplicado no !640): o prompt é remontado sem `tema` a cada entrevista. **Ainda gravado errado pela lambda** (`persona_worker.py:187-188`, `tema=instrucoes`) e presente no prompt salvo de personas antigas que não remontam (`entrevista_service.py:230-232`) | relatório: "pesquisa qualitativa sobre" = 0 |
| 2 | Objetivo fora da entrevista | **Objetivo chega** em `/v2/gerar` ("Esta pesquisa quer entender…", `entrevista_service.py:262-267`). **Foco não chega**: só existe no payload do questionário e é descartado pelo front | relatório: 1 ocorrência por persona |
| 3 | Introdução e guia descartados | **Confirmado** no front (`use-criar-questionario.ts:63-70`) e no backend (`routes/questionarios.py:126` grava só `blocos`). `/v2/gerar` não aceita material. Contexto do produto/resumo do grupo não entram no prompt de simulação | relatório: "introdu" = 0 na entrevista |
| 4 | Regras de realismo fixas com exemplos literais | **Confirmado** (`entrevista_service.py:269-281`: "playlist", "nem sei o nome certo", contradição obrigatória) e **duplicado** em `roteiro.py:174-182` e `:286-290` (goldens `tests/unit/goldens/prompt_*.txt`). Na geração, "fila do banco / pão amanhecido" (`camada_psicografica.py:2228`) | relatório: "playlist" no prompt das 3 personas |
| 5 | Síntese sem contexto | **Confirmado**: prompts de bloco (`sintese_service.py:88-118`) e pergunta (`:157-165`) sem objetivo/foco; a geral só tem objetivo. `/entrevistas/{id}/sintetizar` não faz a geral. `respostas_por_bloco` (`repositories.py:950-976`): `limit=200` **sem ORDER BY** — o excedente some em ordem indefinida, inclusive perguntas inteiras sem síntese | relatório: 0 menções nos 39 prompts de síntese |
| 6 | Entrevista numa chamada (`max_tokens=8000`) | **Confirmado** (`entrevista_service.py:353-358`); sem checagem de `finish_reason`. Truncada **sem** `]` → o texto cru vira resposta de todas as perguntas e a persona fica `concluido` (lixo silencioso); **com** `]` → persona `erro`. A entrevista termina `concluido` nos dois casos | relatório: ~4,9 mil tokens de saída por persona para 30 perguntas |
| 7 | Roteiro sem foco ignora o grupo | **Confirmado**: sem foco usa só objetivo, nome do grupo e nomes de arquivos (`questionario_service.py:53-77`); com foco usa resumo, atributos, contexto e tipo (`grupo_service.py:32-51`) | — |
| 8 | Layer com cópia divergente da camada | **Confirmado** (~3 mil linhas de diff; síncrona, monolítica). Usada só na geração de personas pelas lambdas (`VITE_PERSONAS_ASYNC=1`); na entrevista a API remonta o prompt, então o divergente **é gravado mas não chega ao modelo** — exceto em personas sem as 3 chaves | — |
| 9 | Reaplicar 65a17d42e e aa2df6dd9 | **Aplicam limpo** sobre o develop (teste em worktree temporário). 65a17d42e: episódio/timeline/arco/slang/ignorância v3 no prompt + `test_prompt_simulacao_v3.py`; aa2df6dd9: tira os exemplos literais da entrevista e da camada. Os 2 asserts removidos em `5c36bf87` voltam e passam | 100 testes verdes no worktree |

## Requisitos

### P1 — a persona sabe do que é a pesquisa

- **PC-01** Reaplicar `65a17d42e` e `aa2df6dd9` (cherry-pick, ordem cronológica) e reverter
  `5c36bf87` (os 2 asserts do episódio voltam). Não reaplicar os outros 5 commits revertidos.
- **PC-02** Regras de realismo **sem exemplos literais e sem obrigatoriedade** em todos os pontos
  (`entrevista_service`, `roteiro._prompt_calibrado`, fallback `roteiro.py:286-290`): orientação
  ("pode", "quando fizer sentido para esta persona"), nunca "em pelo menos uma resposta". Goldens
  atualizados com o diff justificado.
- **PC-03** `/entrevistas/v2/gerar` SHALL aceitar `foco` (rótulo do `FOCOS`), `introducao` e `guia`
  opcionais; o backend grava os três na entrevista (colunas novas, migration) e a mensagem da
  entrevista ganha, só quando há valor: o foco legível, e um bloco **"MATERIAL APRESENTADO"** com
  a introdução **antes das perguntas** (o guia orienta a condução — entra como contexto, não como
  texto mostrado à persona).
- **PC-04** O front SHALL guardar `foco`, `introducao` e `guia` da resposta do gerador de roteiro
  (por grupo) e enviá-los em `/v2/gerar`. `_gravar_no_rascunho` grava também introdução/guia/foco.
- **PC-05** O prompt da entrevista SHALL incluir o contexto do produto e o resumo do grupo
  (de `dados_completos`/grupo) como fundo, sem pedir que a persona os cite.
- **PC-06** O fallback sem prompt calibrado (`roteiro.montar_prompt_persona`) e a v1
  `/entrevistas/iniciar` SHALL receber o objetivo quando houver (paridade do contexto).

### P1 — a síntese sabe do que é a pesquisa

- **PC-07** Prompts de síntese por bloco e por pergunta SHALL receber objetivo, foco e (validação)
  a introdução, em bloco "CONTEXTO DA PESQUISA"; a síntese geral ganha o foco.
- **PC-08** `respostas_por_bloco` SHALL ser paginada e ordenada
  (`ORDER BY bloco_ordem, pergunta_ordem, persona, criado_em`), sem teto silencioso; nenhuma
  resposta fica fora da síntese.

### P1 — entrevista não perde persona por truncamento

- **PC-09** A entrevista de cada persona SHALL ser feita **por bloco** (uma chamada por bloco, com
  as respostas anteriores como contexto), em vez de uma chamada só.
- **PC-10** Resposta truncada (`finish_reason=length`) ou JSON inválido SHALL ser detectada:
  retry do bloco; persistindo, as perguntas daquele bloco ficam como erro explícito — **nunca** o
  texto cru gravado como resposta. O status da entrevista reflete personas/blocos com erro.

### P2

- **PC-11** Roteiro **sem foco** SHALL usar os mesmos dados do grupo do caminho com foco (resumo,
  atributos, contexto do produto, tipo).
- **PC-12** Personas antigas sem as 3 chaves (prompt salvo) SHALL ter a frase "pesquisa
  qualitativa sobre <briefing>" neutralizada na entrevista.
- **PC-13** Lambda: `persona_worker.py` deixa de passar `tema`; o prompt gravado pela lambda passa a
  ser o da API (reuso) **ou** ganha teste de paridade com a remontagem. Decisão no design.

### P3

- **PC-14** Unificar `camada_psicografica.py` da layer com a da API (fonte única empacotada na
  layer), eliminando a cópia — entrega própria.

## Fora do escopo
- Os 5 outros commits revertidos em `b4309038c`.
- Lambdas `apps/microservices/interview/*` (stubs sem LLM).

## Critério de sucesso
- Nova pesquisa de validação: no relatório de LLM, o prompt de cada entrevista traz objetivo, foco,
  "MATERIAL APRESENTADO" e o contexto do grupo; nenhum exemplo literal ("playlist"); os prompts
  de bloco e pergunta trazem "CONTEXTO DA PESQUISA"; uma chamada por bloco por persona.
- Teste: bloco com 250 respostas sintetiza todas; resposta truncada vira erro explícito.

## Decisões do usuário (09/11)
1. PC-09: entrevista **uma chamada por bloco**, com as respostas anteriores como contexto.
2. PC-13: a lambda **só deixa de passar `tema`**; o prompt correto vem da remontagem da API.
3. PC-14: unificar a camada fica para **entrega própria** (fora desta).

## Rastreabilidade
| ID | Prioridade | Status |
|---|---|---|
| PC-01..06 | P1 | Done (sem commit) |
| PC-07..08 | P1 | Done (sem commit) |
| PC-09..10 | P1 | Done (sem commit) |
| PC-11..13 | P2 | Done (sem commit) |
| PC-14 | P3 | Fora desta entrega (decisão 09/11) |

## Desvios da implementação (09/11)

- PC-08: sem colunas de ordem de bloco/pergunta; SQL ordena por `persona_id, criado_em, id` e a síntese reordena pelo roteiro. `inserir_respostas` dá `criado_em` crescente.
- PC-10: persona com bloco sem resposta fica `erro` com mensagem dos blocos; entrevista termina `concluido_com_erros` (status novo; front não compara valores). SSE `progress` ganha `blocos_com_erro`; `done` ganha `com_erro`.
- O detalhe da chamada no relatório de LLM passou a ser "bloco i/n · <bloco>" (persona sai do `persona_id`).
- Fundo da entrevista: só `contexto_produto_servico` e `resumo_grupo` (o `perfil_grupo` é o briefing que vazava como tema).
- Guia de validação não vira orientação (repete blocos e introdução); só o exploratório.
- `max_tokens` por bloco: 4000; até 3 tentativas para truncado/JSON inválido.
- Front: foco de reserva vem do card do setup quando o roteiro não trouxe; introdução não é exibida na tela.
- Migration nova `a7t8u9v0w1x2` (foco/introducao/guia em entrevistas), aplicada só no banco local.
