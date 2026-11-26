---
tipo: "fase"
tags: ["acervo/fase", "forma/fanout"]
aliases: ["Comitê de Oportunidades · Leitura Setorial e Voz do Cliente"]
squad: "opportunity-committee"
ordinal: 2
primitiva: "parallel-inquiry"
forma_de_interacao: "fanout"
consolidar: "record"
artefato: "01-setor-usuario"
fonte: "squads/opportunity-committee/fases/leitura-setorial-e-voz-do-cliente.yaml"
---
# Leitura Setorial e Voz do Cliente

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `squads/opportunity-committee/fases/leitura-setorial-e-voz-do-cliente.yaml`.
> Não edite esta nota — edite a fonte e regenere.

Fase **2 de 7** do squad [[opportunity-committee|Comitê de Oportunidades]] · [[fase|o que é uma fase]]

← [[opportunity-committee--setup-e-enquadramento|Setup & Enquadramento]] · [[opportunity-committee--geracao-de-ideias|Geração de Ideias]] →

## Forma de interação

**Em paralelo, sem se ver** — família `fanout`, slug `parallel-inquiry` · [[forma-de-interacao|sobre as formas]]

## Quem participa

Declarado: `especialista-de-setor-financeiro`, `pesquisador-de-design`

Resolvido para o elenco de hoje:

- [[especialista-de-setor-financeiro|Especialista de Setor Financeiro]]
- [[pesquisador-de-design|Pesquisador de Design]]

Pausa: **Auto** — segue para a próxima

## Tarefa

_Sem `tarefa:` da fase — o motor cai no `tarefa_por_especialista` e depois no genérico da forma._

**Por especialista** (nuance; vence quando existe):

- [[especialista-de-setor-financeiro|Especialista de Setor Financeiro]]: Leia o desafio pela lente setorial: o que o mercado permite, quem já se move, o que a regulação abre e fecha.
- [[pesquisador-de-design|Pesquisador de Design]]: Leia o desafio pela lente do cliente: quem sente a dor, o quão forte, e o que é hipótese vs. evidência. Entregue de 1 a 3 grupos-alvo, os que o material sustenta, e para CADA um, dentro do bloco dele, as necessidades, as dores e as hipóteses daquele grupo — nunca as três listas soltas cobrindo todos os grupos ao mesmo tempo.
- `orchestrator`: Consolidar a leitura setorial e a voz do cliente como contexto de base para as fases seguintes. Ao final, articule uma frase 'Como podemos…' que reenquadre o desafio inicial de acordo com o que as lentes revelaram — curta e objetiva, fechada o suficiente para ser acionável e aberta o suficiente para permitir ideação. Registre-a numa seção própria '## Como podemos', em uma linha, para a fase de geração de ideias partir dela.

## Leitura (o que entra no prompt)

[[04-injecao|A chain de injeção]] explica o tri-estado de cada chave.

| Chave | Valor | Leitura |
|---|---|---|
| `dossie` | `2` | ausente = todo o dossiê do card · false = nada · N = os N primeiros arquivos |

## Contrato (o que fecha a fase)

- Unidades: `{"pesquisador-de-design": 3}` · a fase cria as suas
- Rótulo da unidade: `{"pesquisador-de-design": "grupo-alvo"}`
- Orçamento: 600 palavras (sobrepõe o da forma)
- Por unidade: `{"especialista-de-setor-financeiro": ["players_e_movimentos", "ambiente_regulatorio", "white_spaces", "premissas"], "pesquisador-de-design": ["grupo_alvo", "necessidades", "dores", "hipoteses"]}`
- Nível da fase (só o orquestrador escreve): `["como_podemos"]`
- Notas por campo:
  - `como_podemos`: uma frase 'Como podemos…' que reenquadra o desafio à luz do que as lentes revelaram, fechada o suficiente para ser acionável e aberta o suficiente para permitir ideação
  - `grupo_alvo`: quem é este público, nomeado e delimitado: quem é, o que faz, por que este recorte e não outro
  - `necessidades`: o que ESTE grupo precisa resolver, na linguagem dele, nunca a necessidade genérica de todos
  - `dores`: onde dói hoje para ESTE grupo, específico e observável
  - `hipoteses`: o que ainda é aposta sobre ESTE grupo, sem evidência no dossiê, declarada como hipótese
- Exemplo colado no contrato:

  **pesquisador-de-design**

  ```
  ### Transportadora regional que reentrega o mesmo pacote três vezes
  **necessidades:** fechar a rota do dia sabendo quais endereços vão falhar, antes de o veículo sair da base.
  **dores:** descobre o endereço errado no portão do cliente, com o motorista parado e a janela de entrega perdida.
  **hipoteses:** se a falha de endereço aparecer na conferência da carga, o despacho corrige sem depender do motorista [premissa: sem evidência no dossiê].
  ```


## Saída

- Consolidação: **record** — registra (cabeçalho curto + contribuições na íntegra)
- Artefato (o trilho): `01-setor-usuario`
- Blocos do entregável que esta fase alimenta: `{"especialista-de-setor-financeiro": "bastidores.leitura_setorial", "pesquisador-de-design": "bastidores.voz_cliente", "orchestrator": "brief.como_podemos"}`
  - `bastidores.leitura_setorial` → [[modulo--percurso-do-comite|Percurso do comitê]]
  - `bastidores.voz_cliente` → [[modulo--percurso-do-comite|Percurso do comitê]]
  - `brief.como_podemos` → [[modulo--enquadramento|Reenquadramento do desafio]]
- Linhagem: copiada de `opportunity-committee/leitura-setorial-e-voz-do-cliente@8953e4ac`
