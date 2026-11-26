---
tipo: "fase"
tags: ["acervo/fase", "forma/fanout"]
aliases: ["Comitê de Crise: Visão Estratégica · Deliberação do comitê"]
squad: "comite-de-crise-pensadores"
ordinal: 2
primitiva: "parallel-inquiry"
forma_de_interacao: "fanout"
consolidar: "synthesize"
artefato: "01-deliberacao"
fonte: "squads/comite-de-crise-pensadores/fases/deliberacao-do-comite.yaml"
---
# Deliberação do comitê

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `squads/comite-de-crise-pensadores/fases/deliberacao-do-comite.yaml`.
> Não edite esta nota — edite a fonte e regenere.

Fase **2 de 3** do squad [[comite-de-crise-pensadores|Comitê de Crise: Visão Estratégica]] · [[fase|o que é uma fase]]

← [[comite-de-crise-pensadores--enquadramento-do-cenario|Enquadramento do cenário]] · [[comite-de-crise-pensadores--sintese-manchete-matriz-de-impacto|Síntese: manchete + matriz de impacto + recomendação estratégica]] →

## Forma de interação

**Em paralelo, sem se ver** — família `fanout`, slug `parallel-inquiry` · [[forma-de-interacao|sobre as formas]]

Variante da fase: `nominal`

## Quem participa

Declarado: `cientista-de-sistemas-complexos`, `ficcionista-especulativo`, `historiador-de-longa-duracao`, `antropologo-especulativo`

Resolvido para o elenco de hoje:

- [[cientista-de-sistemas-complexos|Cientista de Sistemas Complexos]]
- [[ficcionista-especulativo|Ficcionista Especulativo]]
- [[historiador-de-longa-duracao|Historiador de Longa Duração]]
- [[antropologo-especulativo|Antropólogo Especulativo]]

Pausa: **Auto** — segue para a próxima

## Tarefa

_Sem `tarefa:` da fase — o motor cai no `tarefa_por_especialista` e depois no genérico da forma._

**Por especialista** (nuance; vence quando existe):

- [[cientista-de-sistemas-complexos|Cientista de Sistemas Complexos]]: Avalie o cenário reenquadrado 100% pela sua lente: o que ele provoca na sua área, o desdobramento, e o que fazer diante disso.
- [[ficcionista-especulativo|Ficcionista Especulativo]]: Avalie o cenário reenquadrado 100% pela sua lente: o que ele provoca na sua área, o desdobramento, e o que fazer diante disso.
- [[historiador-de-longa-duracao|Historiador de Longa Duração]]: Avalie o cenário reenquadrado 100% pela sua lente: o que ele provoca na sua área, o desdobramento, e o que fazer diante disso.
- [[antropologo-especulativo|Antropólogo Especulativo]]: Avalie o cenário reenquadrado 100% pela sua lente: o que ele provoca na sua área, o desdobramento, e o que fazer diante disso.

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
