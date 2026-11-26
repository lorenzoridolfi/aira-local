---
tipo: "fase"
tags: ["acervo/fase", "forma/fanout"]
aliases: ["Comitê de Oportunidades · Geração de Ideias"]
squad: "opportunity-committee"
ordinal: 3
primitiva: "parallel-diverge"
forma_de_interacao: "fanout"
consolidar: "record"
artefato: "02-ideias"
fonte: "squads/opportunity-committee/fases/geracao-de-ideias.yaml"
---
# Geração de Ideias

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `squads/opportunity-committee/fases/geracao-de-ideias.yaml`.
> Não edite esta nota — edite a fonte e regenere.

Fase **3 de 7** do squad [[opportunity-committee|Comitê de Oportunidades]] · [[fase|o que é uma fase]]

← [[opportunity-committee--leitura-setorial-e-voz-do-cliente|Leitura Setorial e Voz do Cliente]] · [[opportunity-committee--clustering-de-ideias|Clustering de Ideias]] →

## Forma de interação

**Em paralelo, sem se ver** — família `fanout`, slug `parallel-diverge` · [[forma-de-interacao|sobre as formas]]

## Quem participa

Declarado: `especialista-de-setor-financeiro`, `pesquisador-de-design`, `analista-de-mercado`, `especialista-em-parcerias-e-ecossistema`

Resolvido para o elenco de hoje:

- [[especialista-de-setor-financeiro|Especialista de Setor Financeiro]]
- [[pesquisador-de-design|Pesquisador de Design]]
- [[analista-de-mercado|Analista de Mercado]]
- [[especialista-em-parcerias-e-ecossistema|Especialista em Parcerias & Ecossistema]]

Pausa: **Auto** — segue para a próxima

## Tarefa

_Sem `tarefa:` da fase — o motor cai no `tarefa_por_especialista` e depois no genérico da forma._

**Por especialista** (nuance; vence quando existe):

- [[especialista-de-setor-financeiro|Especialista de Setor Financeiro]]: Gere ideias a partir de assimetrias do setor e habilitadores regulatórios subutilizados.
- [[pesquisador-de-design|Pesquisador de Design]]: Gere ideias a partir de dores não atendidas da jornada do usuário.
- [[analista-de-mercado|Analista de Mercado]]: Gere ideias como variações de modelo de negócio e monetização.
- [[especialista-em-parcerias-e-ecossistema|Especialista em Parcerias & Ecossistema]]: Gere ideias a partir de modelos de parceria e ecossistema.

## Leitura (o que entra no prompt)

[[04-injecao|A chain de injeção]] explica o tri-estado de cada chave.

| Chave | Valor | Leitura |
|---|---|---|
| `dossie` | `2` | ausente = todo o dossiê do card · false = nada · N = os N primeiros arquivos |

## Contrato (o que fecha a fase)

- Unidades: `5` · a fase cria as suas
- Orçamento: 400 palavras (sobrepõe o da forma)
- Por unidade: `["titulo", "descricao", "problema", "embasamento"]`
- Notas por campo:
  - `titulo`: nome curto e concreto da ideia
  - `descricao`: o mecanismo: o que exatamente se constrói e como funciona, em 1-2 frases que se entendem sem ter lido as fases anteriores
  - `problema`: o problema que esta ideia soluciona: a dor ou JTBD específico que ela ataca, em 1 frase, nunca o mecanismo (isso já está na descrição)
  - `embasamento`: o dado ou a intuição de onde a ideia nasceu, com [fonte: arquivo] quando vem do dossiê ou [premissa: base] quando é aposta sua, ou 'aposta livre'

## Saída

- Consolidação: **record** — registra (cabeçalho curto + contribuições na íntegra)
- Artefato (o trilho): `02-ideias`
- Blocos do entregável que esta fase alimenta: `"bastidores.inventario_conceitos"`
  - `bastidores.inventario_conceitos` → [[modulo--percurso-do-comite|Percurso do comitê]]
- Linhagem: copiada de `opportunity-committee/geracao-de-ideias@8953e4ac`
