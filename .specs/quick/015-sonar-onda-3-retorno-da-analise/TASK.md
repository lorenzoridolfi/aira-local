# O retorno da análise da onda 3 — o que a medição remota desmentiu

**Análise:** `dac3e1b8`, 2026-08-16T02:42 UTC — a primeira depois do merge em `homolog`
**Onda:** [`sonar-api-squad-onda-3`](../../features/sonar-api-squad-onda-3/spec.md)
**Tamanho:** Quick — 3 arquivos, 4 correções nítidas

---

## O que a onda 3 fechou (confirmado no remoto)

| Condição | 14/08 | **16/08** |
| --- | ---: | ---: |
| `coverage` | 57,2% | **86,8%** ✅ |
| `new_coverage` | 35,0% | **87,1%** ✅ |
| `security_hotspots_reviewed` / `new_…` | 0,0% | **condição SUMIU do gate** ✅ |
| `software_quality_high_issues` | 35 | **10** — exatamente os 10 declarados |
| duplicação | 2,4% | 2,3% (verde) |

Os 22 hotspots foram a zero e, com a métrica ausente, as duas condições saíram do gate —
o comportamento documentado em [[project_sonar_hotspot_metrica_ausente_passa_gate]].

---

## O que a onda 3 QUEBROU — e é responsabilidade dela

🔴 **`reliability_rating` caiu de A para C. Eu introduzi 2 bugs.**

`python:S5850` em `v2/engine/runner.py:69` e `:601`, `creationDate` **2026-08-16** — as duas
linhas exatas onde a T2.3 removeu o grupo `(?:…)` de dentro do lookahead.

### A causa: duas regras do Sonar se contradizem na MESMA expressão

| Regra | O que ela pede | Severidade |
| --- | --- | --- |
| `python:S6395` | "Unwrap this **unnecessarily grouped** subpattern" — tire o `(?:…)` | MEDIUM · code smell |
| `python:S5850` | "Alternatives should be **grouped** when used with anchors" — ponha o `(?:…)` | MEDIUM · **BUG** |

A própria descrição do `S5850` traz como solução conforme exatamente a forma que o `S6395`
mandou desmontar:

```
Compliant:  r"(?:^a)|b|(?:c$)"        ← era `(?=(?:^##+\s)|\Z)`
Noncompliant: r"^a|b|c$"              ← virou `(?=^##+\s|\Z)`
```

A regra do `S5850` existe porque **âncora tem precedência maior que `|`**: sem o grupo, um
leitor (ou o próximo refactor) não consegue afirmar onde a âncora se aplica. Não é
preciosismo — é a classe de erro que faz uma regex casar o que não devia.

**E o pior: eu tirei o grupo para tentar apagar o `S6019`, e o `S6019` NÃO apagou.**
O saldo da T2.3 foi: −2 `S6395`, **+2 BUG**, `S6019` intacto, reliability A → C.
É a lição da onda 2 se repetindo — *um refactor que fecha uma condição pode abrir outra* —
e ela estava escrita na própria spec como risco R4.

🔴 **`python:S3358` novo em `v2/engine/audit_render.py:742`**, `creationDate` 2026-08-16.
Introduzido pela T5.2, ao extrair `_cabecalho_do_prompt_do_juiz`: o ternário que decide o
"modo compacto" ficou aninhado dentro do que decide se a linha existe. Fechei um `S3358` no
runner e abri outro aqui.

---

## O que NÃO funcionou como planejado

⚠️ **`python:S1172` ×4 continua aberto.** A T2.1 apostou na exceção **documentada** da regra
— *"won't raise an issue if the parameter is referenced in a docstring or a comment"* — e
citou os quatro nomes na docstring de `complete_tools`. **Não valeu.** A hipótese mais
provável é as crases (`` `tools` ``), mas confirmar isso custa um ciclo inteiro de CI, e
apostar de novo na mesma exceção seria repetir o erro.

**Saída determinística:** referenciar os quatro no CORPO, que é o caminho primário da regra.
E há ganho real nisso — hoje a degradação é **silenciosa**: um provider sem suporte a
ferramenta descarta `tools`/`dispatch` sem uma linha de log.

---

## As correções

| # | Onde | O quê |
| :-: | --- | --- |
| 1 | `v2/engine/runner.py:69,601` | Restaurar o grupo `(?:…)` — **`S5850` (bug) vence `S6395` (code smell)** |
| 2 | `v2/engine/audit_render.py:742` | Desaninhar o ternário do modo compacto |
| 3 | `llm/provider.py` `complete_tools` | Log de degradação que usa os quatro parâmetros |

**Saldo esperado:** `bugs` 2 → 0 · `reliability_rating` **C → A** ·
`software_quality_medium_issues` 9 → **4** (voltam os 2 `S6395`; seguem os 2 `S6019`).

---

## ⚠️ A decisão que sobra para o usuário

Depois destas três correções, `software_quality_medium_issues` fica em **4**, e os quatro
são **as mesmas duas linhas de regex**:

- **2× `S6019`** — falso positivo, medido: as duas regex capturam o que devem
  (`_RESUMO_RE` traz o bloco inteiro; `_DECLARACOES_RE` traz a seção até o próximo `##`);
- **2× `S6395`** — pede para remover o grupo que o `S5850` **exige**.

Não existe forma da expressão que satisfaça os três ao mesmo tempo. Fechar essa condição em
zero exige **suprimir** `S6019` e `S6395` nessas duas linhas — e supressão foi decidida
contra na D3 da onda 3 (para hotspots). Este caso é diferente: não é esconder risco, é
resolver contradição entre regras. **A decisão é do usuário.**
