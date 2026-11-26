---
tipo: "fase"
tags: ["acervo/fase", "forma/converge"]
aliases: ["Comitê de Crise: Sentimento do Consumidor · Síntese: manchete + matriz de impacto + recomendação estratégica"]
squad: "comite-de-crise-comportamento-do-consumidor"
ordinal: 3
primitiva: "synthesis"
forma_de_interacao: "converge"
consolidar: "synthesize"
artefato: "readout"
fonte: "squads/comite-de-crise-comportamento-do-consumidor/fases/sintese-manchete-matriz-de-impacto.yaml"
---
# Síntese: manchete + matriz de impacto + recomendação estratégica

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `squads/comite-de-crise-comportamento-do-consumidor/fases/sintese-manchete-matriz-de-impacto.yaml`.
> Não edite esta nota — edite a fonte e regenere.

Fase **3 de 3** do squad [[comite-de-crise-comportamento-do-consumidor|Comitê de Crise: Sentimento do Consumidor]] · [[fase|o que é uma fase]]

← [[comite-de-crise-comportamento-do-consumidor--deliberacao-do-comite|Deliberação do comitê]] · (última fase)

## Forma de interação

**Convergir** — família `converge`, slug `synthesis` · [[forma-de-interacao|sobre as formas]]

## Quem participa

Declarado: — (fase do orquestrador)

Pausa: **Auto** — segue para a próxima

## Tarefa

_Sem `tarefa:` da fase — o motor cai no `tarefa_por_especialista` e depois no genérico da forma._

**Por especialista** (nuance; vence quando existe):

- `orchestrator`: Escreva a manchete de impacto (uma frase que resume o cenário e a deliberação do grupo) + uma frase explicativa curta abaixo dela. Monte a matriz de impacto preservando a autoria de cada lente. Depois, priorize: destile da deliberação de 5 a 8 impactos priorizados (mapa de impactos — NUNCA menos de 5: com o painel inteiro deliberando há sempre material para pelo menos 5 impactos distintos), cada um com área/dimensão afetada, descrição de 1-2 frases específica ao cenário (nomeando produto, proce…

## Leitura (o que entra no prompt)

[[04-injecao|A chain de injeção]] explica o tri-estado de cada chave.

_Bloco `leitura:` ausente — tudo o que o card do agente declara entra._

## Contrato (o que fecha a fase)

- Por unidade: `["leitura_transversal", "contexto_uma_linha", "mapa_impactos", "recomendacao_estrategica"]`

## Saída

- Consolidação: **synthesize** — sintetiza (o orquestrador reescreve num registro novo)
- Artefato (o trilho): `readout`
- Blocos do entregável que esta fase alimenta: `"(raiz)"`
  - `(raiz)` → nenhum módulo escolhido possui este caminho
- Linhagem: copiada de `crisis-committee/sintese-manchete-matriz-de-impacto@8953e4ac`
