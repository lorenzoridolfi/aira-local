---
tipo: "fase"
tags: ["acervo/fase", "forma/fanout"]
aliases: ["Simulação de Impactos · Deliberação do comitê"]
squad: "simulacao-de-impactos"
ordinal: 2
primitiva: "parallel-inquiry"
forma_de_interacao: "fanout"
consolidar: "synthesize"
artefato: "01-deliberacao"
fonte: "squads/simulacao-de-impactos/fases/deliberacao-do-comite.yaml"
---
# Deliberação do comitê

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `squads/simulacao-de-impactos/fases/deliberacao-do-comite.yaml`.
> Não edite esta nota — edite a fonte e regenere.

Fase **2 de 3** do squad [[simulacao-de-impactos|Simulação de Impactos]] · [[fase|o que é uma fase]]

← [[simulacao-de-impactos--enquadramento-do-cenario|Enquadramento do cenário]] · [[simulacao-de-impactos--sintese-manchete-matriz-de-impacto|Síntese: manchete + matriz de impacto + recomendação estratégica]] →

## Forma de interação

**Em paralelo, sem se ver** — família `fanout`, slug `parallel-inquiry` · [[forma-de-interacao|sobre as formas]]

Variante da fase: `nominal`

## Quem participa

Declarado: `estrategista-de-negocio`, `gestora-de-risco-e-compliance`, `regulador-compliance`, `analista-de-mercado`, `especialista-de-setor-financeiro`, `pesquisador-de-design`

Resolvido para o elenco de hoje:

- [[estrategista-de-negocio|Estrategista de Negócio]]
- [[gestora-de-risco-e-compliance|Gestora de Risco e Compliance]]
- [[regulador-compliance|Regulador / Compliance]]
- [[analista-de-mercado|Analista de Mercado]]
- [[especialista-de-setor-financeiro|Especialista de Setor Financeiro]]
- [[pesquisador-de-design|Pesquisador de Design]]

Pausa: **Auto** — segue para a próxima

## Tarefa

_Sem `tarefa:` da fase — o motor cai no `tarefa_por_especialista` e depois no genérico da forma._

**Por especialista** (nuance; vence quando existe):

- [[estrategista-de-negocio|Estrategista de Negócio]]: Avalie o cenário reenquadrado 100% pela sua lente: o que ele provoca na sua área, o desdobramento, e o que fazer diante disso.
- [[gestora-de-risco-e-compliance|Gestora de Risco e Compliance]]: Avalie o cenário reenquadrado 100% pela sua lente: o que ele provoca na sua área, o desdobramento, e o que fazer diante disso.
- [[regulador-compliance|Regulador / Compliance]]: Avalie o cenário reenquadrado 100% pela sua lente: o que ele provoca na sua área, o desdobramento, e o que fazer diante disso.
- [[analista-de-mercado|Analista de Mercado]]: Avalie o cenário reenquadrado 100% pela sua lente: o que ele provoca na sua área, o desdobramento, e o que fazer diante disso.
- [[especialista-de-setor-financeiro|Especialista de Setor Financeiro]]: Avalie o cenário reenquadrado 100% pela sua lente: o que ele provoca na sua área, o desdobramento, e o que fazer diante disso.
- [[pesquisador-de-design|Pesquisador de Design]]: Avalie o cenário reenquadrado 100% pela sua lente: o que ele provoca na sua área, o desdobramento, e o que fazer diante disso.

## Leitura (o que entra no prompt)

[[04-injecao|A chain de injeção]] explica o tri-estado de cada chave.

_Bloco `leitura:` ausente — tudo o que o card do agente declara entra._

## Contrato (o que fecha a fase)

- Por unidade: `["lente", "impactos", "efeitos", "recomendacoes"]`

## Saída

- Consolidação: **synthesize** — sintetiza (o orquestrador reescreve num registro novo)
- Artefato (o trilho): `01-deliberacao`
- Blocos do entregável que esta fase alimenta: `"matriz_impacto"`
  - `matriz_impacto` → [[modulo--deliberacao-por-especialista|Deliberação por especialista]]
- Linhagem: copiada de `crisis-committee/deliberacao-do-comite@8953e4ac`
