---
tipo: "fase"
tags: ["acervo/fase", "forma/converge"]
aliases: ["Comitê de Oportunidades · Clustering de Ideias"]
squad: "opportunity-committee"
ordinal: 4
primitiva: "converge-cluster"
forma_de_interacao: "converge"
consolidar: "none"
artefato: "03-conceitos-clusterizados"
fonte: "squads/opportunity-committee/fases/clustering-de-ideias.yaml"
---
# Clustering de Ideias

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `squads/opportunity-committee/fases/clustering-de-ideias.yaml`.
> Não edite esta nota — edite a fonte e regenere.

Fase **4 de 7** do squad [[opportunity-committee|Comitê de Oportunidades]] · [[fase|o que é uma fase]]

← [[opportunity-committee--geracao-de-ideias|Geração de Ideias]] · [[opportunity-committee--refinamento-e-viabilidade|Refinamento e Viabilidade]] →

## Forma de interação

**Convergir** — família `converge`, slug `converge-cluster` · [[forma-de-interacao|sobre as formas]]

## Quem participa

Declarado: `sintetizador`

Resolvido para o elenco de hoje:

- [[analisador-de-padroes|Analisador de Padrões]]

Pausa: **Auto** — segue para a próxima

## Tarefa

_Sem `tarefa:` da fase — o motor cai no `tarefa_por_especialista` e depois no genérico da forma._

**Por especialista** (nuance; vence quando existe):

- `sintetizador`: Agrupe as ideias por tema, usando o que está em jogo (do briefing) como bússola leve para nomear — sem filtrar nem descartar. Clustering organiza, não julga: não ranqueie, não descarte e não indique qual grupo é mais promissor. Depois de agrupar, formule por grupo o conceito: um parágrafo que evolui o agrupamento numa proposta de oportunidade coerente — o que a organização efetivamente construiria, tratando os mecanismos do cluster como componentes de uma única iniciativa. Se a melhor síntese d…

## Leitura (o que entra no prompt)

[[04-injecao|A chain de injeção]] explica o tri-estado de cada chave.

| Chave | Valor | Leitura |
|---|---|---|
| `registro` | `true` | ausente/false = só o cabeçalho consolidado · true = cabeçalho + registro na íntegra |
| `anterior` | `["setup-e-enquadramento", "geracao-de-ideias"]` | só estas fases compõem o insumo (ausente = todas) |

## Contrato (o que fecha a fase)

- Unidades: `5` · a fase cria as suas
- Por unidade: `["nome", "conceito", "ideias", "id"]`
- Nível da fase (só o orquestrador escreve): `["criterio_de_agrupamento"]`
- Notas por campo:
  - `criterio_de_agrupamento`: por qual eixo você separou os grupos, em 1-2 frases, lendo-o dos próprios conceitos
  - `nome`: o nome do grupo, curto e concreto
  - `conceito`: um parágrafo: a proposta de oportunidade em que este grupo converge, o que a organização efetivamente construiria
  - `ideias`: as ideias que entraram neste grupo, UMA POR LINHA numa lista com hífen, começando na linha de baixo, cada linha com a lente, o título da ideia e o que ela acrescenta ao grupo. A lente é o NOME de que…
  - `id`: o identificador curto do grupo, G1, G2, G3…
- Exemplo colado no contrato:

  ```
  ### <o nome do conceito, sem prefixo de cluster>
  **conceito:** <um parágrafo: a decisão única que une o grupo, e o efeito dela na organização>
  **ideias:**
  - <Lente, Título da ideia: o que ela acrescenta ao grupo>
  - <uma linha por ideia do grupo, no mesmo formato, sempre em lista com hífen>
  **id:** G1
  ```


## Saída

- Consolidação: **none** — nenhuma (o artefato é a contribuição do agente, como escrita)
- Artefato (o trilho): `03-conceitos-clusterizados`
- Blocos do entregável que esta fase alimenta: `"conceitos"`
  - `conceitos` → [[modulo--cartoes-de-oportunidade|Cards de oportunidade]]
- Linhagem: copiada de `opportunity-committee/clustering-de-ideias@8953e4ac`
