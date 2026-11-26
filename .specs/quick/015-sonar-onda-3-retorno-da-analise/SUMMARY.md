# Resultado

**Análise de partida:** `dac3e1b8`, 2026-08-16 — a 1ª depois do merge da onda 3.

## Correções aplicadas

| # | Onde | O quê | MR |
| :-: | --- | --- | --- |
| 1 | `v2/engine/runner.py:69,601` | Grupo `(?:…)` restaurado — `S5850` (bug) vence `S6395` (smell) | !360 / !361 |
| 2 | `v2/engine/audit_render.py:742` | Ternário desaninhado (`S3358` que a T5.2 criou) | !360 / !361 |
| 3 | `llm/provider.py` | Os 4 parâmetros referenciados no CORPO + log de degradação | !360 / !361 |
| 4 | `v2/engine/runner.py` | **Supressão dos 4 achados restantes** | esta |

## A decisão de supressão — e por que NÃO foi `multicriteria`

O usuário decidiu suprimir os 4 achados que sobraram (2× `S6019` + 2× `S6395`), que são
**as mesmas duas linhas de regex**. Havia dois mecanismos:

| Mecanismo | Granularidade | Efeito aqui |
| --- | --- | --- |
| `sonar.issue.ignore.multicriteria` | **arquivo** | silenciaria as duas regras no `runner.py` **inteiro** — 1.500 linhas em que um `S6019` futuro seria real |
| `# NOSONAR(S6019,S6395)` | **linha** | vale só para as duas expressões |

**Escolhido o `# NOSONAR`.** Suprimir por arquivo trocaria quatro achados conhecidos por uma
cegueira permanente num dos dois arquivos mais movimentados do serviço — e o motivo da
supressão (falso positivo medido + contradição entre regras) não se estende a mais nada do
arquivo.

Como efeito colateral bom, a justificativa fica **ao lado do código**, não num `.properties`
que ninguém abre ao ler a regex.

⚠️ **O comentário vai na linha da STRING, não na do `re.compile(`.** O analisador reporta
achado de regex na posição do literal — medido: com a expressão quebrada em duas linhas, o
`S6019` do `_DECLARACOES_RE` saiu em `:601`, a linha do padrão. Errar isso deixaria a
supressão inerte e o gate vermelho sem ninguém entender por quê.

⚠️ **A sintaxe é `# NOSONAR(S6019,S6395)`, sem o prefixo de linguagem.** A regra `S7632`
(que já mordeu duas vezes nesta onda) lista `# NOSONAR(python:S7632)` como **não conforme** —
só caracteres alfanuméricos, e sem vírgula sobrando.

## ⭐ O comentário que documentava a supressão VIROU um achado

A análise `8180c5c2` confirmou que a supressão funcionou — `S6019` e `S6395` sumiram — e
trouxe **um achado novo em troca**: `python:S7632` na linha 88, que era **prosa**.

O comentário explicativo citava o marcador entre crases para explicá-lo. O analisador não
distingue citação de diretiva: **qualquer comentário que contenha o token é lido como uma
supressão**, e a forma com reticências não é lista de regra válida.

**Regra que fica:** o marcador de supressão não pode ser citado como exemplo dentro de um
comentário. Para explicá-lo, escreva "o marcador de supressão" e aponte para a spec.

É a segunda vez que a `S7632` morde nesta onda — a primeira foi um `# noqa: CODE — texto`
com cauda inválida. Corrigido em `MR !364`.

## Estado esperado do gate na próxima análise

| Condição | 16/08 | esperado |
| --- | ---: | ---: |
| `bugs` / `reliability_rating` | 2 / **C** | **0 / A** ✅ |
| `software_quality_medium_issues` / `new_…` | 9 | **0** (medido: 4 → 1 → **0**) ✅ |
| `software_quality_high_issues` / `new_…` | 10 | **10** ⏳ |
| `coverage` / `new_coverage` | 86,8% / 87,1% | mantém ✅ |
| hotspots | 0 | 0 ✅ |

**Restam 2 condições em ERROR**, as duas de `high_issues`, sustentadas pelos 10 `S3776` que a
Fase E da onda 3 não alcançou — `build_deliverable` (297) e mais nove, medidos e tabelados em
[`../../features/sonar-api-squad-onda-3/tasks.md`](../../features/sonar-api-squad-onda-3/tasks.md).

## Verificação

Nenhuma das quatro correções muda comportamento — as três primeiras têm teste, e a supressão
é comentário. Gate: **1.226 passed, 173 skipped**.

⏳ A supressão só se confirma na análise que sair de `homolog`: se o `NOSONAR` estiver na
linha errada, os 4 achados voltam. É o único item deste documento que ainda não foi medido.
