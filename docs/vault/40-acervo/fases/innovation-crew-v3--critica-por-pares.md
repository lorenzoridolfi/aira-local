---
tipo: "fase"
tags: ["acervo/fase", "forma/fanout"]
aliases: ["Sprint de conceito · Crítica por Pares"]
squad: "innovation-crew-v3"
ordinal: 5
primitiva: "anonymous-peer-review"
forma_de_interacao: "fanout"
consolidar: "synthesize"
artefato: "04-peer-review"
fonte: "squads/innovation-crew-v3/fases/critica-por-pares.yaml"
---
# Crítica por Pares

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `squads/innovation-crew-v3/fases/critica-por-pares.yaml`.
> Não edite esta nota — edite a fonte e regenere.

Fase **5 de 8** do squad [[innovation-crew-v3|Sprint de conceito]] · [[fase|o que é uma fase]]

← [[innovation-crew-v3--clusterizar|Clusterizar]] · [[innovation-crew-v3--decidir|Decidir]] →

## Forma de interação

**Em paralelo, sem se ver** — família `fanout`, slug `anonymous-peer-review` · [[forma-de-interacao|sobre as formas]]

## Quem participa

Declarado: `todos`

Resolvido para o elenco de hoje:

- [[pesquisador-de-design|Pesquisador de Design]]
- [[estrategista-de-negocio|Estrategista de Negócio]]
- [[catalisador-criativo|Catalisador Criativo]]
- [[especialista-de-viabilidade|Especialista de Viabilidade]]
- [[avaliador-critico|Avaliador Crítico]]

Pausa: **Auto** — segue para a próxima

## Tarefa

_Sem `tarefa:` da fase — o motor cai no `tarefa_por_especialista` e depois no genérico da forma._

**Por especialista** (nuance; vence quando existe):

- [[avaliador-critico|Avaliador Crítico]]: Para cada conceito finalista: explicite as 2-3 suposições críticas, aponte a mais frágil e descreva o modo de falha concreto, com uma mitigação possível. Termine com a frase de UMA linha que resume seu ponto mais forte.

## Leitura (o que entra no prompt)

[[04-injecao|A chain de injeção]] explica o tri-estado de cada chave.

_Bloco `leitura:` ausente — tudo o que o card do agente declara entra._

## Contrato (o que fecha a fase)

- Por unidade: `["ponto_cego", "o_que_todos_perderam", "forca_relativa"]`

## Saída

- Consolidação: **synthesize** — sintetiza (o orquestrador reescreve num registro novo)
- Artefato (o trilho): `04-peer-review`
- Blocos do entregável que esta fase alimenta: `"bastidores.critica_por_participante"`
  - `bastidores.critica_por_participante` → [[modulo--critica-por-pares|Crítica por pares]]
- Linhagem: copiada de `ideation-workshop-v3/critica-por-pares@8953e4ac`
