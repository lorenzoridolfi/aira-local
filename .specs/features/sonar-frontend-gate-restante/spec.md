# As 5 condições que ainda travam o gate do FRONTEND — Especificação

**Feature:** `sonar-frontend-gate-restante` · **Data:** 2026-08-03
**Tamanho:** Large — 1 achado de código + 19 hotspots + campanha de cobertura de 5.475 unidades.
`design.md` dispensado (não há decisão de arquitetura); `tasks.md` a criar **após aprovação desta**.
**Fonte dos números:** `sonarlab.mjv.com.br` (remoto, 26.2), projeto `Aira-Platform-Dev-Frontend`,
branch `main`, **análise de 2026-08-03 17:14 UTC** — lida via `/api/qualitygates/project_status`,
`/api/issues/search`, `/api/hotspots/search` e `/api/measures/component_tree` com *User Token*.

**Antecessoras:** [`sonar-frontend-mechanical-fixes`](../sonar-frontend-mechanical-fixes/spec.md)
(✅ executada — os 27 achados fecharam) · [`sonar-overall-conditions`](../sonar-overall-conditions/spec.md)
(medida no Sonar **local**) · [`sonar-quality-gate-conditions`](../sonar-quality-gate-conditions/spec.md) (onda 1).

---

## Problem Statement

O gate `Sonar way (legacy)` (16 condições: 8 sobre *New Code*, 8 sobre *Overall*) está em **ERROR**.
**5 condições reprovam** — eram 6 em 30/07. Todas as reprovações são de **Overall Code**, exceto uma
(`new_software_quality_medium_issues`), e essa é o **mesmo item** de uma das de Overall.

| # | Condição | Limite | Atual | Fecha só com código? |
| --- | --- | :-: | ---: | :-: |
| C1 | `new_software_quality_medium_issues` | 0 | **1** | ✅ sim — 1 linha |
| C2 | `software_quality_medium_issues` | 0 | **4** | ⚠️ 1 de 4 |
| C3 | `software_quality_reliability_rating` | A (1) | **C (3)** | ❌ não |
| C4 | `security_hotspots_reviewed` | 100% | **0,0%** | ❌ não |
| C5 | `coverage` | ≥ 80% | **56,0%** | ✅ sim — campanha de testes |

As 11 condições verdes, para não regredirem por descuido: `software_quality_high_issues` **0**,
`new_software_quality_high_issues` 0, `duplicated_lines_density` **1,1%** (teto 3), `new_coverage`
**84,6%**, `new_duplicated_lines_density` 0,58%, e os 4 ratings de *new code* + `security_rating` e
`maintainability_rating` de Overall, todos **A**.

### O que mudou desde o último retrato registrado (30/07)

| Métrica | 30/07 | **03/08** | |
| --- | ---: | ---: | --- |
| `software_quality_high_issues` | 1 | **0** | ✅ `S4123` fechada (`f60d4436`) |
| `software_quality_medium_issues` | 29 | **4** | ✅ 16 `S6479` (`9ab463bc`) + 10 `S6819` (`0ec42e24`) |
| `coverage` | 55,6% | 56,0% | ↗ marginal |
| `security_hotspots` | 20 | **19** | ↘ 1 |
| `ncloc` | — | 67.657 | |

Os 3 commits estão em `develop` **e em `homolog`**, e `apps/web` é **idêntico** entre as duas
(`git diff origin/homolog origin/develop -- apps/web` vazio) — então o painel já descreve o código
que você tem em mãos. Não há defasagem a descontar.

### ⭐ O gate NÃO bloqueia mais o deploy — isto define a urgência desta spec

Medido hoje (`codepipeline get-pipeline-state`, `codebuild batch-get-builds`):

| Estágio do pipeline `FRONTEND` | Status | Transição |
| --- | --- | --- |
| Source | Succeeded (14:09 BRT) | habilitada |
| Build | Succeeded (14:16 BRT) | habilitada |
| **deploy** | **Succeeded (14:20 BRT)** | **habilitada** |

O build `FRONTEND:3f4af4d3` fechou **todas as 11 fases em SUCCEEDED** com o gate em **ERROR**.
Duas coisas se resolveram e devem ser registradas como fato, não como suposição:

1. O estágio `deploy`, desabilitado em 30/07 ("resolução de problema do sonar"), **foi reabilitado
   e rodou com sucesso**.
2. O gate reprovado **não derruba o build**, porque `sonar.qualitygate.wait` está deliberadamente
   ausente do `apps/web/buildspec.yml` (o arquivo tem um `⛔ NÃO ACRESCENTE` explícito na linha 149).

**Consequência:** esta spec é **dívida de qualidade em cadência normal**, não incidente de deploy.
O único jeito de o gate voltar a travar o front é a decisão **D4** — e é por isso que ela é a
última tarefa, nunca a primeira.

### As duas descobertas que reordenam o trabalho

1. **`software_quality_reliability_rating` = C é sustentado por EXATAMENTE 3 issues, e são as
   mesmas 3 que travam C2.** `/api/issues/search?impactSoftwareQualities=RELIABILITY&resolved=false`
   devolve **total: 3** — todas `css:S4662`. Não há mais nada de reliability no projeto. Fechar
   esses 3 leva `medium_issues` 4→1 **e** o rating C→A de uma vez: **duas condições, um movimento**.

2. **O caminho por commit para os falsos positivos EXISTE e foi verificado no servidor.**
   `sonar.issue.ignore.multicriteria` está presente em `/api/settings/list_definitions` da 26.2
   (categoria `exclusions`). Como `apps/web/sonar-project.properties` é **versionado** desde 29/07,
   suprimir regra em arquivo específico virou **commit** — não depende mais de *Administer Issues*,
   que segue negado (medido hoje: as `css:S4662` só oferecem `set_tags`, `comment`, `assign`; e
   `/api/hotspots/show` traz `canChangeStatus: false`). **As specs anteriores davam C3 e C4 como
   fora de alcance — não estão mais.**

⚠️ Isso é uma **mudança de tática, não de mérito**: suprimir hotspot de segurança sem ler o código
é o mesmo erro que marcar tudo como *Safe*. A spec exige veredito por item **antes** de qualquer
supressão (ver `SONARGT-04`).

---

## Goals

- [ ] C1 `new_software_quality_medium_issues`: 1 → **0**
- [ ] C2 `software_quality_medium_issues`: 4 → **0**
- [ ] C3 `software_quality_reliability_rating`: C → **A**
- [ ] C4 `security_hotspots_reviewed`: 0% → **100%**
- [ ] C5 `coverage`: 56,0% → **≥ 80%**
- [ ] Gate `Sonar way (legacy)` em **OK**, medido no `sonarlab` (não no local)
- [ ] Zero regressão funcional e **zero regressão nas 11 condições verdes** — em especial
      `duplicated_lines_density` (1,1% de 3%) e `new_*`, que testes novos podem sujar

## Out of Scope

| Item | Razão |
| --- | --- |
| As **599** issues LOW | O gate não tem condição sobre LOW. `S6759` (338) é `readonly` em prop de React — churn enorme, ganho zero no gate. |
| As **629** code smells / `sqale_index` 2.769 | Idem — nenhuma condição do gate incide. |
| Reintroduzir `sonar.qualitygate.wait` no buildspec | Decisão D3 da onda 1: só depois do gate verde. É o **último** passo, não deste escopo. |
| Alterar o quality profile ou desativar regra no servidor | Exige permissão negada; e divergiria do local. |
| Os outros 5 projetos CodeBuild travados pelo gate | Escopo próprio ([`project_codebuild_qualitygate_trava_6_projetos`]). |
| `api-ai-squad` (63 HIGH) | Projeto Sonar diferente, spec própria. |

---

## Inventário — item a item

### C1 + parte de C2 — 1 achado corrigível em código

| Regra | Arquivo:linha | Mensagem |
| --- | --- | --- |
| `typescript:S3358` | `src/features/aira-squad/LibraryView.tsx:411` | Extract this nested ternary operation into an independent statement |

Código atual (linhas 409-412):

```ts
const dialogNoun =
  (editingExpert ? editingExpert.kind : createKind) === "stakeholder"
    ? "stakeholder"
    : "expert";
```

**É o único item que conta nas DUAS condições** (Overall e New Code) — fechá-lo derruba C1 inteira
e leva C2 de 4 para 3. É a correção de menor custo e maior efeito por linha de todo o lote.

### C2 + C3 — os 3 `css:S4662` (falsos positivos do Tailwind v4)

| # | Arquivo:linha | At-rule |
| --- | --- | --- |
| 1 | `src/index.css:32` | `@source` |
| 2 | `src/index.css:33` | `@source` |
| 3 | `src/components/ui/minimal-tiptap/styles/index.css:7` | `@reference` |

`@source` e `@reference` são at-rules **legítimas do Tailwind v4**; o parser CSS do Sonar não as
conhece. São também os **3 `bugs`** do projeto e a **única** fonte do reliability C.
Não se corrigem em CSS — corrigir seria quebrar o Tailwind.

### C4 — os 19 hotspots (`security_hotspots_reviewed` = 0,0%)

| Regra | Qtd | O que é |
| --- | :-: | --- |
| `typescript:S5852` | 8 | ReDoS — backtracking super-linear |
| `typescript:S2245` | 7 | `Math.random()` em contexto possivelmente sensível |
| `typescript:S2068` | 3 | Credencial hardcoded (probabilidade HIGH) |
| `typescript:S1523` | 1 | Execução dinâmica de código |

**Os 4 já verificados linha a linha nesta análise — todos falso positivo:**

| Regra | Arquivo:linha | Conteúdo real | Veredito |
| --- | --- | --- | --- |
| `S2068` | `src/lib/password-strength.ts:30` | `let strength: PasswordStrength = "weak"` — rótulo de força | **FP** |
| `S2068` | `src/lib/ui/copy.ts:55` | `passwordReset: "Pedido recebido"` — copy PT-BR | **FP** |
| `S2068` | `src/lib/ui/copy.ts:56` | `passwordChanged: "Senha redefinida"` — copy PT-BR | **FP** |
| `S1523` | `src/components/ui/minimal-tiptap/utils.ts:78` | `"javascript:"` dentro de `blockedProtocols` | **FP — é a guarda** |

**Os 7 `S2245` (`Math.random`) — 3 inspecionados, 4 pendentes:**

| Arquivo:linha | Uso | Veredito |
| --- | --- | --- |
| `src/lib/api.ts:93` | `Math.random() < mockErrorRate()` — simulação de erro em mock | Safe (ramo morto sob teste) |
| `src/features/workspaces/components/CreateWorkspaceModal.tsx:51` | escolha aleatória em `arr[…]` | a verificar — se gera **id**, trocar por `crypto.randomUUID()` |
| `src/providers/PersonaGruposProvider.tsx:83` | jitter de backoff | Safe |
| `src/components/ui/minimal-tiptap/utils.ts:137` · `CreateWorkspaceModal.tsx:300` · `use-knowledge-uploads.ts:172` · `SquadCreationChat.tsx:97` | — | **a inspecionar** |

**Os 8 `S5852` (ReDoS) — nenhum verificado nesta análise:**

`minimal-tiptap/extensions/markdown-paste/markdown-paste.ts:13` · `minimal-tiptap/utils.ts:190` ·
`features/admin/hooks/use-tenant-overview.ts:45` · `features/aira-squad/lib/squad-zip-parser.ts:59` ·
`squad-zip-parser.ts:70` · `features/research/lib/chip-parsers.ts:75` (×2) ·
`features/settings/hooks/use-settings-navigation.ts:194`

⚠️ **ReDoS não se classifica por leitura** — exige medir o backtracking. E a armadilha já registrada:
o payload de ataque **não começa** com o caractere repetido (usar `X`+`---`+`X`, não `----X`), senão
o regex sai no offset 0 e o caso parece linear. Ver [`hotspots-inventario.md`](../sonar-overall-conditions/hotspots-inventario.md)
— cobre os 40 hotspots antigos e **precisa ser reconciliado** com estes 19 (a numeração mudou).

### C5 — cobertura: 56,0% → 80%

Aritmética do denominador do Sonar (`coverage` = `(linhas + condições cobertas) / (a cobrir)`,
**não** é cobertura de linha):

| | valor |
| --- | ---: |
| `lines_to_cover` | 13.083 (descobertas: 5.404) |
| `conditions_to_cover` | 9.698 (descobertas: 4.627) |
| denominador total | **22.781** |
| cobertas hoje | 12.750 → **56,0%** |
| necessárias p/ 80% | 18.225 |
| **gap** | **5.475 unidades** |

Onde está o gap (leitura de `component_tree`; os diretórios são aninhados — os valores abaixo são
por **feature**, sem dupla contagem):

| Feature | descobertas (linhas + condições) | cobertura | ncloc |
| --- | ---: | ---: | ---: |
| `features/settings` | **1.991** | 34,9% | 7.898 |
| `features/workspaces` | **1.768** | 47,2% | 7.553 |
| `features/aira-squad` | **1.342** | 78,3% | 14.019 |
| `features/tenants` | **963** | 34,3% | 2.749 |
| `features/knowledge` | 529 | 19,2% | 1.558 |
| `components` (fora de features) | 508 | 50,1% | 6.771 |
| `features/review` | 463 | 42,0% | 1.591 |
| `features/synthetic-users` | 436 | 47,0% | 1.933 |
| `features/research` | 434 | 67,9% | 3.102 |
| `features/admin` | 342 | 28,0% | 1.068 |
| `lib` | 276 | 68,6% | 1.487 |
| `providers` | 242 | 68,2% | 1.314 |

**As 4 primeiras somam 6.064 unidades — mais que o gap inteiro de 5.475.** Dois bolsões a **0,0%** e
**7,8%** dentro de `settings` (`components/uso-global`, 330 un.; `components/email-sends`, 285 un.)
são o custo/benefício mais alto do lote.

⚠️ **Cobertura alta não é rede de segurança** — já mordeu duas vezes neste projeto (`AppSidebarMVP`
a 55,7% com mocks fixos que não exercitavam nenhum ramo; `api.ts` a 70,6% com o ramo `USE_MOCKS`
100% morto sob teste). Testes que só sobem o número sem exercitar ramo não servem a esta spec.

---

## Requisitos

| ID | Requisito | Critério de aceite |
| --- | --- | --- |
| SONARGT-01 | `S3358` do `LibraryView.tsx:411` corrigida | `issues/search?resolved=false&rules=typescript:S3358` = 0 no `sonarlab` após novo scan; `new_software_quality_medium_issues` = 0 |
| SONARGT-02 | Os 3 `css:S4662` deixam de contar | `software_quality_medium_issues` = 0 **e** `software_quality_reliability_rating` = A (1), medidos no `sonarlab` |
| SONARGT-03 | A supressão de SONARGT-02 é por **commit**, não por painel | A regra some do relatório com o `sonar-project.properties` versionado como única mudança de configuração — reprodutível por quem clonar o repo |
| SONARGT-04 | Cada um dos 19 hotspots tem **veredito escrito antes** de qualquer supressão | Tabela regra/arquivo/linha/veredito/justificativa, com os 8 `S5852` **medidos** (tempo de execução com payload adversário), não inferidos por leitura |
| SONARGT-05 | `security_hotspots_reviewed` = 100% | Medido no `sonarlab`. Hotspot com veredito *risco real* SHALL ser corrigido em código — nunca suprimido |
| SONARGT-06 | `coverage` ≥ 80% no Overall | `/api/measures/component` do `sonarlab`; equivale a +5.475 unidades sobre o retrato de 03/08 |
| SONARGT-07 | Sem regressão de teste | `pnpm --filter web test` — mesmo conjunto de passes ou mais, zero falhas novas. Ler por **diff de IDs**, nunca por contagem (a suíte é intermitente) |
| SONARGT-08 | Sem regressão de build | `pnpm --filter web build` verde |
| SONARGT-09 | As 11 condições verdes continuam verdes | `qualitygates/project_status` — nenhuma sai de OK; atenção a `duplicated_lines_density` (1,1/3,0) e aos 6 `new_*` |
| SONARGT-10 | Gate final em **OK** no `sonarlab` | `projectStatus.status == "OK"` na análise seguinte ao último commit |

## Edge Cases

- WHEN a supressão de `css:S4662` for aplicada THEN ela SHALL mirar **a regra em arquivo `.css`**,
  nunca a regra inteira nem o arquivo inteiro — suprimir `src/index.css` apagaria qualquer achado
  futuro naquele arquivo
- WHEN um hotspot `S5852` medir backtracking super-linear THEN ele SHALL ser **corrigido no regex**
  (como os 2 quadráticos da onda anterior: e-mail 14,9 s → 1,4 ms; slug 55 s → O(n)), e SHALL NOT
  ser suprimido
- WHEN um `S2245` estiver gerando identificador (e não jitter/mock) THEN a correção SHALL ser
  `crypto.randomUUID()`/`crypto.getRandomValues`, não supressão
- WHEN um teste novo for escrito só para subir cobertura THEN ele SHALL exercitar ramo real —
  mock fixo que percorre um caminho único não conta para SONARGT-06 mesmo que o número suba
- WHEN o `component_tree` mostrar diretório com cobertura alta e ramo morto sob teste THEN o ramo
  morto SHALL ser removido ou coberto de verdade, não contornado
- WHEN a análise seguinte no `sonarlab` divergir do previsto THEN SHALL investigar antes de declarar
  concluído — "melhorou" não é o critério, o gate em OK é
- WHEN `sonar.qualitygate.wait` for reintroduzido THEN SHALL ser o **último** commit, e só com o
  gate já OK — do contrário derruba a fase BUILD e com ela o deploy do front

## Success Criteria

- [ ] SONARGT-01 a 10 verdes, todos medidos no **`sonarlab`** (o local não decide o gate)
- [ ] Inventário de hotspots com veredito por item, reconciliado com o de `sonar-overall-conditions`
- [ ] Relatório final dizendo, por condição, o que fechou por código e o que fechou por supressão —
      com a justificativa de cada supressão auditável em commit

---

## Decisões pendentes (bloqueiam o `tasks.md`)

| # | Questão | Opções |
| --- | --- | --- |
| **D1** | Suprimir os 3 `css:S4662` via `sonar.issue.ignore.multicriteria`? | (a) sim — fecha C2 e C3 por commit, sem permissão · (b) não — insistir em *Administer Issues* com a infra e esperar · (c) atualizar o analisador de CSS, se houver versão que conheça Tailwind v4 |
| **D2** | Cobertura 80% entra nesta spec ou vira campanha própria? | O gap é **5.475 unidades** — sozinho, é maior que todo o resto somado. Separar deixa esta spec fechável em dias; juntar mantém uma spec só até o gate ficar OK |
| **D3** | Os hotspots de `src/components/ui/**` (vendorizado shadcn/tiptap: `minimal-tiptap` tem 3 dos 19) | (a) corrigir mesmo assim · (b) suprimir por caminho, assumindo que é código de terceiro · (c) `sonar.exclusions` do diretório — mas contraria `SONARQ-11` |
| **D4** | `sonar.qualitygate.wait` volta ao buildspec ao fim? | Reativa o portão que derruba o deploy quando o gate reprova. É o objetivo da onda 1 (D3), mas confirma o risco |

---

## Fontes

Todos os números desta spec vêm da análise `2026-08-03T17:14:18+0000` do
`Aira-Platform-Dev-Frontend` no `sonarlab.mjv.com.br`, lida com *User Token* (`squ_`) via
`curl -u "$TOKEN:"`. Tokens de análise (`sqp_`/`sqa_`) **não** leem `/api/hotspots/search` (403) —
armadilha registrada em [`project_sonar_web_hotspots_bugs`].
