# Onda 3 — `api-ai-squad` no sonarlab — Decisões de contexto

**Feature:** `sonar-api-squad-onda-3`
**Data:** 2026-08-15 · **Retrato base:** análise `14cc41e7` de **2026-08-14T17:40:52 UTC**
**Projeto Sonar:** `Aira-Platform-Dev-API-Squad` (remoto, `sonarlab.mjv.com.br`) = `apps/api-ai-squad`
**Ondas anteriores:** [`sonar-api-squad-overall`](../sonar-api-squad-overall/spec.md) (onda 1) e
[`sonar-api-squad-onda-2`](../sonar-api-squad-onda-2/spec.md) (onda 2) — **as duas fecharam**: a
análise de 2026-08-04T01:47 UTC traz o evento `Passed`. O gate deste serviço **já esteve verde**.

---

## O que mudou entre 04/08 (verde) e 14/08 (10 condições em ERROR)

| Métrica | 04/08 ✅ | **14/08 ❌** | Δ |
| --- | ---: | ---: | --- |
| `ncloc` | 6.143 | **12.729** | +6.586 |
| `coverage` / `line_coverage` | 86,2% | **57,2%** | −29,0 pts |
| `new_coverage` | 94,6% | **35,0%** | −59,6 pts |
| `software_quality_high_issues` | 0 | **35** | +35 |
| `software_quality_medium_issues` | 0 | **11** | +11 |
| `bugs` / `reliability_rating` | 0 / **A** | **1 / D** | regressão |
| `security_hotspots` | 1 | **22** | +21 |
| `cognitive_complexity` | 1.090 | **3.247** | ×3 |
| `duplicated_lines_density` | 0,0% | 2,4% | ainda **verde** (<3) |

**Causa única e medida:** o **motor v2** (`src/v2/**`, ~6.000 ncloc, MR !334 — ver
[[project_squad_endpoints_v2_motor_do_demo]]) entrou entre 08/08 e 14/08 praticamente **sem
suíte**. Não é degradação difusa: 33 dos 35 HIGH, 8 dos 11 MEDIUM, 19 dos 22 hotspots e 2.882 das
3.388 linhas descobertas estão dentro de `src/v2/`.

**Isto não é regressão das ondas 1 e 2.** O trabalho delas continua no lugar: `src/engine/` está
entre 90,4% e 91,2% de cobertura e não tem `S3776` nenhum. O que aconteceu foi que uma **cópia**
da v1 entrou ao lado dela, cresceu e não foi medida — e a média global caiu junto.

---

## D1 — Escopo: as 10 condições, cobertura incluída ✅ decidido pelo usuário

**Alternativas oferecidas:** (a) tudo; (b) issues sem cobertura; (c) cobertura primeiro; (d) só
defeitos reais.

**Escolha: (a) tudo — as 10 condições em ERROR, incluindo `coverage` 57,2% → ≥80% e
`new_coverage` 35,0% → ≥80%.**

**Consequência aceita:** esta é a maior onda de qualidade já especificada para este serviço. O
`sqale_index` do Sonar sozinho soma **1.149 minutos (≈19 h)** só de issues, e a cobertura exige
cobrir **~2.100 linhas** hoje descobertas — trabalho que o `effort` do Sonar **não conta**.
A spec divide isso em 5 fases justamente porque o valor chega por partes: cada fase fecha
condições sozinha e pode virar MR própria.

---

## D2 — v1 e v2 coexistem por tempo indefinido ✅ decidido pelo usuário

**Alternativas oferecidas:** v2 substitui a v1 em breve; as duas coexistem; ainda não decidido.

**Escolha: as duas coexistem.** `src/engine/` + `src/routes/sessions.py` (v1) e `src/v2/**` (v2)
são ambos código vivo e ambos entram no escopo desta onda.

**Consequências:**

1. **Duplicação não é dívida a pagar nesta onda.** Ela está **verde** (2,4% contra limite 3%) e os
   24 blocos são, em boa parte, o par v1/v2 do mesmo arquivo: `engine/deliverable.py` e
   `v2/engine/deliverable.py` trazem **109 linhas duplicadas cada um** — é o mesmo bloco contado
   dos dois lados. Unificar isso é refactor de arquitetura entre dois motores em produção,
   incompatível com uma onda de qualidade. Fica **fora de escopo**, registrado como ideia diferida.
2. ⚠️ **Alerta de aritmética para quem decidir aposentar a v1 depois:** apagar `src/engine/` **derruba**
   a cobertura global, porque a v1 é justamente a parte bem coberta (90%+). Quem fizer isso precisa
   ter a v2 já em ≥80% antes, ou o gate volta ao vermelho no mesmo dia. Está dito aqui para não ser
   redescoberto na marra.
3. Correção que valha para os dois lados (ex.: a mesma regex `S5852` em `engine/deliverable.py:78`
   e `v2/engine/deliverable.py:65`) é aplicada **nos dois arquivos, no mesmo commit** — não se
   conserta um lado só.

---

## D3 — Os 22 hotspots: corrigir as regex ✅ decidido pelo usuário

**Alternativas oferecidas:** corrigir as regex; excluir via `ignore.multicriteria`; pedir permissão
de *Administer Security Hotspots*.

**Escolha: corrigir as regex.**

**Por que as outras duas foram recusadas — e o que já está medido sobre elas:**

- **Marcar como revisado no painel é impossível para esta conta.** Medido na onda 1 e ainda válido:
  `GET /api/hotspots/show` responde `canChangeStatus: false`, e `/api/users/current` mostra
  `permissions.global = ['provisioning','scan']`. Exige *Administer Security Hotspots* — pedido à
  infra, não commit. Ver [[project_sonar_api_squad_gate_remoto]].
- **Excluir via `ignore.multicriteria` funciona e é barato** — métrica ausente faz a condição
  **sumir** do gate ([[project_sonar_hotspot_metrica_ausente_passa_gate]]) — **mas esconde risco
  real.** Os 22 são todos `python:S5852` (categoria `dos`): regex com backtracking potencialmente
  polinomial. Neste serviço a entrada dessas regex é **texto produzido por LLM a partir de prompt
  do usuário** — exatamente a superfície onde uma regex patológica vira travamento de worker.
  Silenciar aqui seria trocar um risco de produção por um número verde.

⚠️ Se em algum momento a exclusão for escolhida, lembrar que **`sonar.issue.ignore.multicriteria`
é UMA chave só**: redeclará-la desativa a anterior em silêncio
([[feedback_sonar_multicriteria_chave_unica]]).

---

## D4 — Teste de caracterização antes de cada refactor ✅ decidido pelo usuário

**Alternativas oferecidas:** caracterização antes; refactor primeiro; só extração mecânica.

**Escolha: cada função grande ganha teste que fixa o comportamento atual ANTES de ser decomposta.**

Isso não é só prudência — é a única ordem que fecha as duas famílias de condição ao mesmo tempo, e
há uma razão **medida** para ela:

⭐ **Com `sonar.scm.disabled=true` (o caso deste buildspec, linha 140) não existe blame.** O recorte
de *new code* vem de casamento de hashes de linha entre análises, e **arquivo reescrito em bloco é
marcado inteiro como novo** — no api-gateway, 44 de 44 linhas saíram `isNew` para um diff real de
16+/12−. Consequência direta: **refatorar arquivo de cobertura baixa é o pior cenário possível para
`new_coverage`** ([[feedback_sonar_previous_version_baseline_anda]]). Decompor
`v2/engine/deliverable.py` (10,5% de cobertura) antes de cobri-lo jogaria centenas de linhas
descobertas para dentro do *new code* e **afundaria** a condição que se quer fechar.

Ordem obrigatória, portanto: **cobrir → refatorar → medir**.

---

## D5 — `sonar.qualitygate.wait` continua fora ⛔ herdado, não reaberto

O buildspec traz `⛔ NÃO ACRESCENTE` e o `sonar-project.properties` repete o aviso. **O gate não
trava deploy hoje** — é dívida medida, não bloqueio. Fechar o gate **não** é motivo para rearmar a
mina. Ver [[project_api_squad_buildspec_versionado_pin_scanner]].

---

## D6 — Nenhuma `sonar.coverage.exclusions` ⛔ decisão de método

`src/v2/engine/audit_render.py` está em **0,0%** e é código de apresentação — o candidato clássico
a exclusão. Fica **dentro** da medição: a decisão do serviço, desde 30/07, é que este projeto
**mede antes de esconder**, e excluir o pior arquivo para levantar a média é o oposto do que a onda
existe para fazer. Se depois da execução sobrar caso legítimo, ele vira spec própria, com o número
antes e depois.

---

## D7 — A análise vem de `homolog`, não de `develop` ⚠️ verificar antes de esperar número novo

Os 6 pipelines do CodeBuild disparam de **`homolog`** ([[project_codebuild_pipelines_disparam_de_homolog]]).
O Sonar chama essa branch de `main` (única branch do projeto, `isMain: true`). Merge em `develop`
**não** gera análise. O ciclo de medição desta onda é: MR para `develop` → merge `develop` →
`homolog` → build do `API-SQUAD` → nova análise.

O `sonar-project.properties` declara a chave do projeto **LOCAL**
(`Aira-Platform-Dev-Api-Ai-Squad`); a chave remota vem do `-Dsonar.projectKey` da linha de comando
do buildspec e **vence** o arquivo. As duas séries são hosts diferentes: nenhum número do Sonar
local vale como veredito aqui ([[project_sonar_local_api_ai_squad]]).

---

## D8 — Alvo é o número *overall*, não o *new code* ⛔ regra de aceite

`new_code_period = PREVIOUS_VERSION` sem versão declarada ⇒ o baseline é a **análise anterior** e
**anda a cada scan**. As 5 condições `new_*` desta onda podem ficar verdes **sozinhas** na próxima
análise, sem uma linha de código mudar, enquanto a dívida continua inteira e reprova a primeira MR
que encostar nela ([[feedback_sonar_previous_version_baseline_anda]]).

**Nenhum critério de aceite desta spec pode ser satisfeito por condição `new_*` verde.** O veredito
é sempre o par: `software_quality_*_issues` **overall** caindo e `coverage` **overall** subindo.

⚠️ E o orçamento de débito em código novo é apertado nesta instância:
`sonar.technicalDebt.developmentCost = 5` (o default do produto é 30) ⇒ **0,25 min de débito por
linha nova** para manter rating A. Planejar "reduzir a poucas issues" em new code não funciona —
o alvo é **zero** ([[feedback_sonar_development_cost_5_new_code]]).
