---
tipo: "fase"
tags: ["acervo/fase", "forma/fanout"]
aliases: ["Squad de Inteligência Estratégica Claro · Detalhamento"]
squad: "squad-inteligencia-estrategica-claro"
ordinal: 5
primitiva: "parallel-inquiry"
forma_de_interacao: "fanout"
consolidar: "synthesize"
artefato: "04-concept-cards"
fonte: "squads/squad-inteligencia-estrategica-claro/fases/detalhamento.yaml"
---
# Detalhamento

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `squads/squad-inteligencia-estrategica-claro/fases/detalhamento.yaml`.
> Não edite esta nota — edite a fonte e regenere.

Fase **5 de 7** do squad [[squad-inteligencia-estrategica-claro|Squad de Inteligência Estratégica Claro]] · [[fase|o que é uma fase]]

← [[squad-inteligencia-estrategica-claro--clusterizacao|Clusterização]] · [[squad-inteligencia-estrategica-claro--priorizacao-matriz-360o|Priorização (Matriz 360º)]] →

## Forma de interação

**Em paralelo, sem se ver** — família `fanout`, slug `parallel-inquiry` · [[forma-de-interacao|sobre as formas]]

## Quem participa

Declarado: `design-thinker`

Resolvido para o elenco de hoje:

- [[design-thinker|Design Thinker]]

Pausa: **Auto** — segue para a próxima

## Tarefa

_Sem `tarefa:` da fase — o motor cai no `tarefa_por_especialista` e depois no genérico da forma._

**Por especialista** (nuance; vence quando existe):

- [[design-thinker|Design Thinker]]: Para cada cluster (território), produza um Concept Card. Um card por cluster.
- `orchestrator`: Validar com o usuário se os concept cards capturam bem as intenções dos clusters antes de avançar para priorização.

## Leitura (o que entra no prompt)

[[04-injecao|A chain de injeção]] explica o tri-estado de cada chave.

_Bloco `leitura:` ausente — tudo o que o card do agente declara entra._

## Contrato (o que fecha a fase)

- Por unidade: `["nome", "territorio", "proposta_de_valor", "tecnologia_habilitadora", "logica_financeira", "primeiro_passo"]`

## Saída

- Consolidação: **synthesize** — sintetiza (o orquestrador reescreve num registro novo)
- Artefato (o trilho): `04-concept-cards`
- Blocos do entregável que esta fase alimenta: `"conceitos"`
  - `conceitos` → [[modulo--cartoes-de-conceito|Cards de conceito]]
- Linhagem: copiada de `concept-ideation-sprint/detalhamento@8953e4ac`
