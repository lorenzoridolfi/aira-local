---
tipo: "fase"
tags: ["acervo/fase", "forma/fanout"]
aliases: ["Sprint de conceito · Gerar Ideias"]
squad: "innovation-crew-v3"
ordinal: 3
primitiva: "parallel-diverge"
forma_de_interacao: "fanout"
consolidar: "synthesize"
artefato: "02-idea-raw"
fonte: "squads/innovation-crew-v3/fases/gerar-ideias.yaml"
---
# Gerar Ideias

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `squads/innovation-crew-v3/fases/gerar-ideias.yaml`.
> Não edite esta nota — edite a fonte e regenere.

Fase **3 de 8** do squad [[innovation-crew-v3|Sprint de conceito]] · [[fase|o que é uma fase]]

← [[innovation-crew-v3--explorar-o-desafio|Explorar o Desafio]] · [[innovation-crew-v3--clusterizar|Clusterizar]] →

## Forma de interação

**Em paralelo, sem se ver** — família `fanout`, slug `parallel-diverge` · [[forma-de-interacao|sobre as formas]]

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

- [[catalisador-criativo|Catalisador Criativo]]: Além do volume, produza ao menos UMA ideia que CONTRADIZ a premissa central do pesquisador-de-design (antítese deliberada): se o caminho óbvio é 'plataforma colaborativa', proponha o oposto estrutural. Marque-a como `antítese:`.
- [[avaliador-critico|Avaliador Crítico]]: Nesta fase a crítica está suspensa, você também gera ideias. Sua lente: ideias que neutralizam riscos ou atacam suposições do problema.

## Leitura (o que entra no prompt)

[[04-injecao|A chain de injeção]] explica o tri-estado de cada chave.

_Bloco `leitura:` ausente — tudo o que o card do agente declara entra._

## Contrato (o que fecha a fase)

- Por unidade: `["titulo", "descricao", "autor"]`

## Saída

- Consolidação: **synthesize** — sintetiza (o orquestrador reescreve num registro novo)
- Artefato (o trilho): `02-idea-raw`
- Blocos do entregável que esta fase alimenta: `"bastidores.ideias_por_participante"`
  - `bastidores.ideias_por_participante` → [[modulo--ideias-por-lente|Ideias por lente]]
- Linhagem: copiada de `ideation-workshop-v3/gerar-ideias@8953e4ac`
