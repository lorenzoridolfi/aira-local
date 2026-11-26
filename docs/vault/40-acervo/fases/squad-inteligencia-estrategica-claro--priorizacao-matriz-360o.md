---
tipo: "fase"
tags: ["acervo/fase", "forma/converge"]
aliases: ["Squad de Inteligência Estratégica Claro · Priorização (Matriz 360º)"]
squad: "squad-inteligencia-estrategica-claro"
ordinal: 6
primitiva: "converge-decision-matrix"
forma_de_interacao: "converge"
consolidar: "synthesize"
artefato: "05-decision-matrix"
fonte: "squads/squad-inteligencia-estrategica-claro/fases/priorizacao-matriz-360o.yaml"
---
# Priorização (Matriz 360º)

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `squads/squad-inteligencia-estrategica-claro/fases/priorizacao-matriz-360o.yaml`.
> Não edite esta nota — edite a fonte e regenere.

Fase **6 de 7** do squad [[squad-inteligencia-estrategica-claro|Squad de Inteligência Estratégica Claro]] · [[fase|o que é uma fase]]

← [[squad-inteligencia-estrategica-claro--detalhamento|Detalhamento]] · [[squad-inteligencia-estrategica-claro--sintese-e-readout|Síntese & Readout]] →

## Forma de interação

**Convergir** — família `converge`, slug `converge-decision-matrix` · [[forma-de-interacao|sobre as formas]]

## Quem participa

Declarado: `design-thinker`, `especialista-de-setor-telecom`, `arquiteto-de-dados-ia`, `estrategista-de-negocio`

Resolvido para o elenco de hoje:

- [[design-thinker|Design Thinker]]
- [[especialista-de-setor-telecom|Especialista de Setor Telecom]]
- [[arquiteto-de-dados-ia|Arquiteto de Dados e IA]]
- [[estrategista-de-negocio|Estrategista de Negócio]]

Pausa: **Auto** — segue para a próxima

## Tarefa

_Sem `tarefa:` da fase — o motor cai no `tarefa_por_especialista` e depois no genérico da forma._

**Por especialista** (nuance; vence quando existe):

- [[design-thinker|Design Thinker]]: Avalie cada conceito pelo critério Impacto na Experiência do Usuário: o quanto elimina fricção real e habilita novo comportamento.
- [[especialista-de-setor-telecom|Especialista de Setor Telecom]]: Avalie cada conceito pelo critério Prontidão Técnica: o quanto é implementável com a infraestrutura e regulação atuais.
- [[arquiteto-de-dados-ia|Arquiteto de Dados e IA]]: Avalie cada conceito pelo critério Viabilidade de Dados e IA: o quanto os dados necessários já existem e a integração é factível.
- [[estrategista-de-negocio|Estrategista de Negócio]]: Avalie cada conceito pelo critério Potencial de ROI: o quanto reduz OPEX/CAPEX ou abre nova receita com modelo sustentável.
- `orchestrator`: Consolidar as notas em ranking. Apresentar top 3 com pontuação, racional e divergências notáveis entre avaliadores. Validar com o usuário antes de commitar o conceito vencedor para a síntese.

## Leitura (o que entra no prompt)

[[04-injecao|A chain de injeção]] explica o tri-estado de cada chave.

_Bloco `leitura:` ausente — tudo o que o card do agente declara entra._

## Contrato (o que fecha a fase)

- Por unidade: `["celulas", "score", "impacto", "viabilidade"]`

## Saída

- Consolidação: **synthesize** — sintetiza (o orquestrador reescreve num registro novo)
- Artefato (o trilho): `05-decision-matrix`
- Blocos do entregável que esta fase alimenta: `"decisao"`
  - `decisao` → [[modulo--criterios-360|Critérios da avaliação 360º]], [[modulo--ranking-de-conceitos|Ranking dos conceitos]], [[modulo--matriz-360|Matriz de priorização 360º]]
- Linhagem: copiada de `concept-ideation-sprint/priorizacao-matriz-360o@8953e4ac`
