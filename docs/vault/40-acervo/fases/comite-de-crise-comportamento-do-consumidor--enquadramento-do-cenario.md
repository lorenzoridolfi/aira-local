---
tipo: "fase"
tags: ["acervo/fase", "forma/fanout"]
aliases: ["Comitê de Crise: Sentimento do Consumidor · Enquadramento do cenário"]
squad: "comite-de-crise-comportamento-do-consumidor"
ordinal: 1
primitiva: "frame-challenge"
forma_de_interacao: "fanout"
participacao: "gate"
consolidar: "synthesize"
artefato: "00-briefing"
fonte: "squads/comite-de-crise-comportamento-do-consumidor/fases/enquadramento-do-cenario.yaml"
---
# Enquadramento do cenário

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `squads/comite-de-crise-comportamento-do-consumidor/fases/enquadramento-do-cenario.yaml`.
> Não edite esta nota — edite a fonte e regenere.

Fase **1 de 3** do squad [[comite-de-crise-comportamento-do-consumidor|Comitê de Crise: Sentimento do Consumidor]] · [[fase|o que é uma fase]]

(primeira fase) · [[comite-de-crise-comportamento-do-consumidor--deliberacao-do-comite|Deliberação do comitê]] →

## Forma de interação

**Em paralelo, sem se ver** — família `fanout`, slug `frame-challenge` · [[forma-de-interacao|sobre as formas]]

## Quem participa

Declarado: — (fase do orquestrador)

Pausa: **Manual** — a sessão para depois desta fase e espera você · checkpoint `framing`

## Tarefa

_Sem `tarefa:` da fase — o motor cai no `tarefa_por_especialista` e depois no genérico da forma._

**Por especialista** (nuance; vence quando existe):

- `orchestrator`: Roteiro de DOIS turnos com o usuário (não é ideação; é enquadramento). Turno 1: capture o cenário fictício de futuro que o usuário traz (não um problema atual) e registre-o. Turno 2: pergunte exatamente 'O que mais te preocupa neste cenário?' e registre a resposta. Depois, escreva o reenquadramento — um recorte mais específico do cenário que incorpora a preocupação declarada — em UM parágrafo de no máximo 100 palavras. Apresente o reenquadramento ao usuário e confirme antes de avançar.
- `orchestrator_auto`: Sessão autônoma, sem usuário presente: não faça perguntas nem proponha turnos de conversa. A partir do desafio enviado, derive em uma única passada: (1) o cenário fictício de futuro que ele descreve; (2) a preocupação central mais crítica implícita — assuma a leitura mais plausível, declare-a como premissa e rotule a seção literalmente 'Preocupação central:' (nunca 'Premissa central' — é este rótulo que o entregável estrutura); (3) o reenquadramento em UM parágrafo de no máximo 100 palavras.

## Leitura (o que entra no prompt)

[[04-injecao|A chain de injeção]] explica o tri-estado de cada chave.

_Bloco `leitura:` ausente — tudo o que o card do agente declara entra._

## Contrato (o que fecha a fase)

- Por unidade: `["cenario_original", "preocupacao_central", "reenquadramento"]`

## Saída

- Consolidação: **synthesize** — sintetiza (o orquestrador reescreve num registro novo)
- Artefato (o trilho): `00-briefing`
- Blocos do entregável que esta fase alimenta: `"cenario"`
  - `cenario` → [[modulo--enquadramento-da-crise|Enquadramento do cenário]]
- Linhagem: copiada de `crisis-committee/enquadramento-do-cenario@8953e4ac`
