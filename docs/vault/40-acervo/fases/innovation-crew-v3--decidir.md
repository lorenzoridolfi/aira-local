---
tipo: "fase"
tags: ["acervo/fase", "forma/converge"]
aliases: ["Sprint de conceito · Decidir"]
squad: "innovation-crew-v3"
ordinal: 6
primitiva: "converge-decision-matrix"
forma_de_interacao: "converge"
participacao: "gate"
consolidar: "synthesize"
artefato: "05-decision-matrix"
fonte: "squads/innovation-crew-v3/fases/decidir.yaml"
---
# Decidir

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `squads/innovation-crew-v3/fases/decidir.yaml`.
> Não edite esta nota — edite a fonte e regenere.

Fase **6 de 8** do squad [[innovation-crew-v3|Sprint de conceito]] · [[fase|o que é uma fase]]

← [[innovation-crew-v3--critica-por-pares|Crítica por Pares]] · [[innovation-crew-v3--planejar-o-teste|Planejar o Teste]] →

## Forma de interação

**Convergir** — família `converge`, slug `converge-decision-matrix` · [[forma-de-interacao|sobre as formas]]

## Quem participa

Declarado: `estrategista-de-negocio`

Resolvido para o elenco de hoje:

- [[estrategista-de-negocio|Estrategista de Negócio]]

Pausa: **Manual** — a sessão para depois desta fase e espera você · checkpoint `winner`

## Tarefa

_Sem `tarefa:` da fase — o motor cai no `tarefa_por_especialista` e depois no genérico da forma._

**Por especialista** (nuance; vence quando existe):

- [[estrategista-de-negocio|Estrategista de Negócio]]: Monte a matriz GRADE-COMPLETA: TODAS as ideias finalistas (>=3 quando existirem opções distintas reais) x TODOS os critérios-guia da fase 1 (mesmos eixos). Pontue cada célula (1-5) com justificativa de 1 linha. Registre também impacto e viabilidade (0-100, eixos do scatter). Se só existe UM conceito real, NÃO encene comparação: reporte 'sem disputa real' como achado.
- `orchestrator`: Apresentar o ranking ao usuário antes de commitar o vencedor. Registrar qualquer divergência entre score e julgamento, e qualquer critério que tenha mudado em relação à fase 1 (rastreabilidade).

## Leitura (o que entra no prompt)

[[04-injecao|A chain de injeção]] explica o tri-estado de cada chave.

_Bloco `leitura:` ausente — tudo o que o card do agente declara entra._

## Contrato (o que fecha a fase)

- Por unidade: `["celulas", "score", "impacto", "viabilidade"]`

## Saída

- Consolidação: **synthesize** — sintetiza (o orquestrador reescreve num registro novo)
- Artefato (o trilho): `05-decision-matrix`
- Blocos do entregável que esta fase alimenta: `["decisao", "bastidores.resumo_decisao"]`
  - `decisao` → [[modulo--criterios-de-avaliacao|Critérios de avaliação]], [[modulo--ranking-de-ideias|Ranking das ideias]], [[modulo--matriz-de-decisao|Matriz de decisão]]
  - `bastidores.resumo_decisao` → [[modulo--decisao-da-ideacao|Como o time decidiu]]
- Linhagem: copiada de `ideation-workshop-v3/decidir@8953e4ac`
