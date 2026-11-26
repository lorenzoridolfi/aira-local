---
tipo: "fase"
tags: ["acervo/fase", "forma/fanout"]
aliases: ["Comitê de Oportunidades · Setup & Enquadramento"]
squad: "opportunity-committee"
ordinal: 1
primitiva: "frame-challenge"
forma_de_interacao: "fanout"
participacao: "gate"
consolidar: "synthesize"
artefato: "00-briefing"
fonte: "squads/opportunity-committee/fases/setup-e-enquadramento.yaml"
---
# Setup & Enquadramento

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `squads/opportunity-committee/fases/setup-e-enquadramento.yaml`.
> Não edite esta nota — edite a fonte e regenere.

Fase **1 de 7** do squad [[opportunity-committee|Comitê de Oportunidades]] · [[fase|o que é uma fase]]

(primeira fase) · [[opportunity-committee--leitura-setorial-e-voz-do-cliente|Leitura Setorial e Voz do Cliente]] →

## Forma de interação

**Em paralelo, sem se ver** — família `fanout`, slug `frame-challenge` · [[forma-de-interacao|sobre as formas]]

## Quem participa

Declarado: — (fase do orquestrador)

Pausa: **Manual** — a sessão para depois desta fase e espera você · checkpoint `framing`

## Tarefa

_Sem `tarefa:` da fase — o motor cai no `tarefa_por_especialista` e depois no genérico da forma._

## Leitura (o que entra no prompt)

[[04-injecao|A chain de injeção]] explica o tri-estado de cada chave.

_Bloco `leitura:` ausente — tudo o que o card do agente declara entra._

## Contrato (o que fecha a fase)

- Por unidade: `["desafio_qualificado"]`

## Saída

- Consolidação: **synthesize** — sintetiza (o orquestrador reescreve num registro novo)
- Artefato (o trilho): `00-briefing`
- Blocos do entregável que esta fase alimenta: `"brief.desafio_qualificado"`
  - `brief.desafio_qualificado` → [[modulo--enquadramento|Reenquadramento do desafio]]
- Linhagem: copiada de `opportunity-committee/setup-e-enquadramento@8953e4ac`
