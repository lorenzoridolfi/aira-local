# Métodos e dossiês no motor de orquestração

> Verificado contra o código em 21/10/2026 (motor `graph`, padrão em `RUN_ENGINE_DEFAULT`).

## A pergunta

O motor da api-ai-squad organiza o trabalho em **fases**. Em cada fase, um grupo de **especialistas** contribui. Para trabalhar bem, cada especialista pode usar dois tipos de recurso:

- **Métodos** dizem *como* trabalhar. São fichas de técnica, como um framework de análise ou um roteiro de avaliação.
- **Dossiês** dizem *o que* consultar. São documentos do domínio divididos em fatias, cada fatia um arquivo.

A dúvida é: **quem decide qual método e qual dossiê entra em cada trabalho, e em que momento isso acontece?** O orquestrador escolhe? O próprio especialista escolhe?

A resposta é que a decisão é **compartilhada em três camadas**, e cada camada só escolhe dentro do que a anterior permitiu. Uma consultoria ajuda a visualizar:

- O **admin** monta a biblioteca, diz o que cada consultor pode usar e, etapa por etapa, quantas técnicas cabem na mesa.
- O **orquestrador** é o gerente do projeto: escolhe quem entra em cada etapa. Ele conhece a especialidade de cada um, mas não diz a ninguém qual técnica aplicar.
- O **especialista** é o consultor: decide quais técnicas e quais documentos da biblioteca abrir para fazer o trabalho.

Por trás de tudo, o código confere cada escolha. O princípio do motor é *"a LLM decide, o código controla"*.

---

## 1. Antes da sessão: o admin define o que existe

Tudo começa no cadastro do Studio, antes de qualquer sessão. Para cada especialista, o admin define:

- **se ele usa métodos** e **se ele usa dossiês** (`uses_methods` / `uses_dossiers`). Se uma das opções estiver desligada, aquele tipo de material simplesmente não existe para ele;
- **quais métodos** fazem parte do repertório dele (`expert_method`);
- **quais dossiês** ele pode ler. O admin pode liberar um dossiê inteiro (`expert_dossier`) ou só algumas fatias (`expert_dossier_slice`), cada uma com um "para quê". Se declarou fatias, só elas entram. Se vinculou o dossiê inteiro, entram todas as fatias publicadas;
- opcionalmente, **um dossiê da cadeira** dentro do squad (`squad_expert.dossier_id`). Nesse caso, o especialista fica restrito a esse dossiê.

E, para cada **fase** do squad, o admin decide **quantos métodos** do repertório chegam aos especialistas daquela fase. É o campo `inject_methods`, a `leitura.metodos` do vault, gravado pelo admin (`/api/v1/admin/squads`) ou pelo painel do Estúdio. Ele tem três valores:

- **vazio (`null`)**: o repertório inteiro. É o padrão, e vale também para a fase que nunca teve o campo gravado;
- **`0`**: nenhum método. Serve para fases cuja tarefa não pede técnica, como um refinamento;
- **um número N**: até N métodos (a seção 3 explica o que "até N" quer dizer em cada modo).

O corte é só de **quantidade**. A fase não escolhe *quais* métodos entram, porque, no vault, a fase não declara o método.

O resultado é um **catálogo fechado**. Nem o orquestrador nem o especialista conseguem usar algo que o admin não liberou.

## 2. No início de cada fase: o orquestrador convoca

Quando uma fase com especialistas começa, o orquestrador faz a **convocação**. Ele lê o desafio, o que as fases anteriores produziram e a lista de candidatos da fase, com a descrição de cada um e de cada método do repertório. Com isso, decide uma coisa só: **quem trabalha** nesta fase. Os demais ficam de fora e nem chegam a ser executados.

O repertório aparece para o orquestrador como **perfil**: mostra o que cada candidato sabe fazer e ajuda a decidir quem convocar. Mas a escolha do método não é dele. O próprio prompt da convocação diz que *"quem escolhe o método é o especialista"*, e a resposta que o código aceita só tem assentos, dispensados e uma justificativa. Se o modelo ainda mandar métodos, o código os ignora.

O código valida a escolha: só aceita candidatos daquela fase, e pelo menos um. Se a resposta vier inválida, o orquestrador tem até três tentativas. Se ainda falhar, entra o plano B: **todos os candidatos trabalham**.

Há três regras que convém conhecer:

- **O orquestrador não escolhe dossiês nem métodos.** A convocação trata só de pessoas.
- **O plano B não muda o material.** Convocado pelo orquestrador ou pelo plano B, cada especialista recebe exatamente o mesmo cardápio. A falha da convocação só afeta quem trabalha.
- **Fase com um só especialista:** ele é convocado automaticamente.

A justificativa que o orquestrador escreve fica registrada, mas **não chega ao especialista** nem ao front. Da convocação, o especialista não recebe nada: só fica sabendo que vai trabalhar.

## 3. Durante o trabalho: o especialista decide o que abrir

O especialista não recebe o material pronto. Recebe um **cardápio** com duas ferramentas: `abrir_dossie` e `abrir_metodo`.

- No **cardápio de dossiês** estão todas as fatias que o admin liberou para ele.
- No **cardápio de métodos** está o repertório inteiro dele, cortado só pelo `inject_methods` da fase. Com `0`, a ferramenta `abrir_metodo` nem aparece. Com N, o cardápio continua mostrando o repertório inteiro, mas ele só pode **abrir N métodos**: a abertura seguinte é recusada com o aviso de limite (`method_limit_reached`). Assim, mesmo sob corte, é o especialista quem escolhe quais N abrir.

O trabalho acontece em rodadas:

1. **Na primeira rodada, ele é obrigado a abrir algo** antes de escrever.
2. Ele tem até **quatro rodadas** para ler, avaliar e, se precisar, abrir mais itens.
3. No fim, faz uma chamada sem ferramentas e escreve a contribuição.

O que ele pode ler tem limite de **tamanho**, não de quantidade de itens:

- **dossiês:** até 100 mil caracteres no total e 45 mil por arquivo;
- **métodos:** até 9 mil caracteres no total e 6,5 mil por arquivo.

Um arquivo maior que o limite por arquivo chega cortado, com a marca `[…]`. Quando o total estoura, ele recebe um aviso em texto ("limite atingido") e segue com o que já tem. O mesmo vale para quem pede algo fora do cardápio ou algo já aberto.

No final, **as citações da contribuição saem só das fatias que ele realmente abriu**.

> Uma configuração (`SESSION_SPAWN_TOOLS`) permite desligar esse modo de escolha. Nesse caso, o material permitido vai direto no prompt e o especialista não escolhe nada. Como não há escolha a dar, o `inject_methods` vira um corte simples: com N, entram **os N primeiros métodos** do repertório, na ordem do cadastro (`ordinal`), ainda sujeitos ao limite de caracteres. Por padrão, a escolha fica ligada.

## 4. Depois do trabalho: o registro dos métodos usados

Cada contribuição grava **os métodos que o especialista de fato abriu** (no modo sem escolha, os que foram injetados). Quando a fase fecha, o artefato da fase junta esses registros em `used_methods`: o nome de cada especialista e a lista dos métodos que ele usou, na ordem do plano. Quem não abriu nenhum método fica de fora da lista. O detalhe da sessão expõe o mesmo campo.

É o "autoria e métodos preservados" do vault: o registro mostra o que aconteceu na fase, não o que alguém mandou fazer.

---

## Resumo: quem decide e quando

| Momento | Quem decide | Métodos | Dossiês |
|---|---|---|---|
| Cadastro, antes da sessão | **Admin** | Monta o repertório de cada especialista e, por fase, decide quantos métodos entram (`inject_methods`: todos, nenhum ou até N) | Libera dossiês ou fatias para cada especialista |
| Início de cada fase | **Orquestrador** | Não participa: vê o repertório só para escolher quem convocar | Não participa |
| Durante o trabalho na fase | **Especialista** | Escolhe quais métodos do seu repertório abrir, dentro do corte da fase | Escolhe quais fatias do seu catálogo abrir |
| Depois da fase | **Código** | Registra os métodos abertos em `used_methods` | Cita só as fatias abertas |
| O tempo todo | **Código** | Recusa o que está fora do repertório ou além do corte | Recusa o que está fora do catálogo ou acima do limite |

**Em uma frase:** o admin define o que existe e quanto dele entra em cada fase, o orquestrador define *quem* trabalha, e o especialista define *como* vai trabalhar e *o que* vai consultar.

---

## Observação: o motor alternativo (`loop`)

Existe um segundo motor, o `loop`. Ele não é o padrão hoje, que é o `graph`. Nele, o orquestrador concentra as duas decisões: a cada tarefa, escolhe o especialista, o método **e** os dossiês. Esses dossiês saem da lista informada ao criar a execução (`POST /runs`). O especialista recebe os dossiês inteiros quando são pequenos (até 30 mil tokens, `DOSSIER_FULL_CONTEXT_MAX_TOKENS`) ou os trechos mais relevantes quando são grandes. Ele pode fazer buscas adicionais (`search_dossier`), mas só dentro dos dossiês que o orquestrador escolheu.

---

## Onde está no código

| Assunto | Arquivo |
|---|---|
| Catálogo da cadeira (métodos e fatias liberadas) e corte da fase | `app/modules/orchestration/infrastructure/persistence/session_catalog.py` · `domain/session_plan.py` (`PhaseSpec.inject_methods`) |
| Corte autorado por fase (coluna, admin, painel) | `migrations/versions/20261021_v4_0009_phase_inject_methods.py` · `app/modules/admin/interfaces/http/schemas.py` (`SquadPhaseIn`) · `admin/interfaces/http/compat/schemas.py` (`PanelPhaseIn`) · `admin/infrastructure/persistence/writer.py` |
| Convocação da fase (só assentos, validação, plano B) | `app/modules/orchestration/domain/convocation.py` · `application/engine/phases/service.py` (`convene`) · `application/engine/prompts/convene/` (v2) |
| Topologia do grafo (convocação → lentes → consolidação) | `app/modules/orchestration/infrastructure/engine/graph/topology.py` |
| Ferramentas `abrir_dossie` / `abrir_metodo` e orçamento | `app/modules/orchestration/application/engine/phases/toolbox.py` · `phases/prompts.py` (`lens_tools`, `preinjected_material` com `methods_limit`) |
| Material da lente e registro dos métodos usados | `app/modules/orchestration/application/engine/phases/service.py` (`run_lens`, `_finish_lens`, `consolidate`, `_used_by_name`) · `domain/phase_artifact.py` (`used_methods`) |
| Rodadas de ferramentas da lente | `app/modules/orchestration/application/engine/phases/service.py` (`_tool_loop`) |
| Limites e flags | `app/bootstrap/settings.py` (`SESSION_*`, `DOSSIER_*`, `METHOD_*`) |
| Motor `loop` | `application/engine/orchestrator_turn.py` · `participant_turn.py` · `dossier_policy.py` · `domain/services/decision_validator.py` |
