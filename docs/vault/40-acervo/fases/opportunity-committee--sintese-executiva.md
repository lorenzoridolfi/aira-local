---
tipo: "fase"
tags: ["acervo/fase", "forma/converge"]
aliases: ["Comitê de Oportunidades · Síntese Executiva"]
squad: "opportunity-committee"
ordinal: 7
primitiva: "synthesis"
forma_de_interacao: "converge"
consolidar: "synthesize"
artefato: "06-sintese"
fonte: "squads/opportunity-committee/fases/sintese-executiva.yaml"
---
# Síntese Executiva

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `squads/opportunity-committee/fases/sintese-executiva.yaml`.
> Não edite esta nota — edite a fonte e regenere.

Fase **7 de 7** do squad [[opportunity-committee|Comitê de Oportunidades]] · [[fase|o que é uma fase]]

← [[opportunity-committee--priorizacao|Priorização]] · (última fase)

## Forma de interação

**Convergir** — família `converge`, slug `synthesis` · [[forma-de-interacao|sobre as formas]]

## Quem participa

Declarado: — (fase do orquestrador)

Pausa: **Auto** — segue para a próxima

## Tarefa

_Sem `tarefa:` da fase — o motor cai no `tarefa_por_especialista` e depois no genérico da forma._

**Por especialista** (nuance; vence quando existe):

- `orchestrator`: A recomendação nomeia o conceito vencedor da matriz e responde explicitamente às premissas críticas e pontos cegos registrados na sessão: nomeie a premissa que mais ameaça a recomendação e como o plano a trata (condição, salvaguarda ou monitoramento) — premissa levantada e não endereçada é defeito de síntese. A PRIMEIRA AÇÃO é UMA só: a ação concreta que destrava o conceito vencedor, com o responsável sugerido (papel ou área, nunca pessoa inventada) e os recursos que a organização JÁ tem. Não o…

## Leitura (o que entra no prompt)

[[04-injecao|A chain de injeção]] explica o tri-estado de cada chave.

| Chave | Valor | Leitura |
|---|---|---|
| `registro` | `true` | ausente/false = só o cabeçalho consolidado · true = cabeçalho + registro na íntegra |

## Contrato (o que fecha a fase)

- Por unidade: `["principal", "racional", "primeira_acao", "criterio_de_sucesso", "recomendados", "descartados", "plano_de_acao"]`

## Saída

- Consolidação: **synthesize** — sintetiza (o orquestrador reescreve num registro novo)
- Artefato (o trilho): `06-sintese`
- Blocos do entregável que esta fase alimenta: `"recomendacao"`
  - `recomendacao` → [[modulo--veredito-do-comite|Veredito do comitê]], [[modulo--ideias-descartadas|Ideias descartadas]], [[modulo--plano-de-acao|Plano de ação]]
- Linhagem: copiada de `opportunity-committee/sintese-executiva@8953e4ac`
