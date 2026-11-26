---
tipo: "fase"
tags: ["acervo/fase", "forma/fanout"]
aliases: ["Squad de Inteligência Estratégica Claro · Reenquadramento"]
squad: "squad-inteligencia-estrategica-claro"
ordinal: 2
primitiva: "parallel-inquiry"
forma_de_interacao: "fanout"
participacao: "gate"
consolidar: "synthesize"
artefato: "01-reenquadramento"
fonte: "squads/squad-inteligencia-estrategica-claro/fases/reenquadramento.yaml"
---
# Reenquadramento

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `squads/squad-inteligencia-estrategica-claro/fases/reenquadramento.yaml`.
> Não edite esta nota — edite a fonte e regenere.

Fase **2 de 7** do squad [[squad-inteligencia-estrategica-claro|Squad de Inteligência Estratégica Claro]] · [[fase|o que é uma fase]]

← [[squad-inteligencia-estrategica-claro--setup-e-enquadramento|Setup & Enquadramento]] · [[squad-inteligencia-estrategica-claro--ideacao-divergencia|Ideação (Divergência)]] →

## Forma de interação

**Em paralelo, sem se ver** — família `fanout`, slug `parallel-inquiry` · [[forma-de-interacao|sobre as formas]]

## Quem participa

Declarado: `design-thinker`

Resolvido para o elenco de hoje:

- [[design-thinker|Design Thinker]]

Pausa: **Manual** — a sessão para depois desta fase e espera você · checkpoint `framing`

## Tarefa

_Sem `tarefa:` da fase — o motor cai no `tarefa_por_especialista` e depois no genérico da forma._

**Por especialista** (nuance; vence quando existe):

- [[design-thinker|Design Thinker]]: Reenquadre o desafio pela lente humana e entregue uma pergunta de abertura validada que guiará a divergência.
- `orchestrator`: Validar a pergunta de abertura com o usuário antes de avançar.

## Leitura (o que entra no prompt)

[[04-injecao|A chain de injeção]] explica o tri-estado de cada chave.

_Bloco `leitura:` ausente — tudo o que o card do agente declara entra._

## Contrato (o que fecha a fase)

- Por unidade: `["pergunta_de_abertura"]`

## Saída

- Consolidação: **synthesize** — sintetiza (o orquestrador reescreve num registro novo)
- Artefato (o trilho): `01-reenquadramento`
- Blocos do entregável que esta fase alimenta: `["pergunta_de_abertura", "processo.resumo_reenquadramento"]`
  - `pergunta_de_abertura` → [[modulo--cabecalho-do-sprint|Cabeçalho do sprint]]
  - `processo.resumo_reenquadramento` → [[modulo--percurso-do-sprint|Percurso do sprint]]
- Linhagem: copiada de `concept-ideation-sprint/reenquadramento@8953e4ac`
