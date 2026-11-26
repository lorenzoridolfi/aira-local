# Fechar as 4 condições Overall — Tasks

**Spec:** [`spec.md`](spec.md) · **Decisões:** [`context.md`](context.md)
**Status:** In Progress — **T1.1 ✅ · lote T1.2–T1.8 ✅ · T1.9 ✅** (2026-07-30)

| Tarefa | Status | Resultado medido |
| --- | --- | --- |
| T1.1 `S7727` | ✅ `d177af49` | **`reliability_rating` D → C** · high 88 → 87 |
| T1.2–T1.8 `[P]` | ✅ 7 commits (`54338f8d`…`6ba07052`) | 16 issues em 7 arquivos |
| T1.9 medição | ✅ | **`high_issues` = 71**, exatamente o previsto (88−1−16) |
| T0.1 hotspots | ✅ | **`security_hotspots_reviewed` 0,0% → 100,0%** — 16 `SAFE` + 4 `ACKNOWLEDGED` |
| T0.2 inventário | ✅ [`hotspots-inventario.md`](hotspots-inventario.md) | aplicável no remoto por quem tiver permissão |
| **T1.10–T1.18 (fase 1c)** | ✅ 9 commits (`9a9f8057`…`3041fc89`) | **`high_issues` 71 → 52**, exatamente o previsto |
| **Fase 1d, 1ª onda** (7 × `S3776`) + T1.47 + T1.48 | ✅ 9 commits (`9c2356bc`…`b608093a`) | **`high_issues` 52 → 39** · cobertura de linha **41,0% → 46,7%** |
| **Fase 1d, 2ª onda** — T1.21 `readout-markdown` (6), T1.24 `SettingsView`, T1.25 `artifact-service`, `export-persona` | ✅ 4 commits (`1c5a98ce`…`c4b64440`) | **`high_issues` 39 → 28** · `medium_issues` 292 → **271** · cobertura **46,7% → 48,6%** |

| **Fase 1d, 3ª onda** — `CanvasView` (8), `avatar`, `api`, `SquadFilesView`, `triage-agent`, `AppSidebarMVP` | ✅ 3 commits (`2159cb28`…`4bf664f0`) | **`high_issues` 28 → 15** · `medium_issues` 271 → **252** · cobertura **48,6% → 49,3%** |

**3ª onda: zero HIGH nova em código novo** (`new_software_quality_high_issues` = 0,
`new_reliability_rating` = A) — a lição da 2ª onda pegou. Complexidades: 28→11, 24→4, 31→4, 29→1,
26→1, 23→6, 16→6. 53 testes acrescentados.

**A medição evitou uma issue nova ANTES de ela existir:** no `CanvasView`, o arrow inline de
`onRemoveAttachment` passaria a 5 níveis dentro do `renderCanvas` extraído e criaria um `S2004`
novo. Virou `useCallback` antes de fechar — ao contrário do `CreateTenantModal`, onde só o gate
denunciou.

⚠️ **Segundo caso de cobertura que esconde ramo morto:** no `AppSidebarMVP` (55,7%) os mocks eram
**fixos** (`state:'expanded'`, `pathname:'/'`, `workspaces:[]`), então nenhum ramo
colapsado/mobile/espaço-selecionado era exercitado. No `api.ts` (70,6%) o ramo `USE_MOCKS` era
**100% morto sob teste** (`env.ts` exige `MODE !== 'test'`) e valia ~12 dos 24 pontos de
complexidade. **Cobertura alta não significa que o ramo que você vai refatorar tem rede** — o
primeiro caso foi o stub `() => null` do `MembersList`.

| **Fase 1d, 4ª onda** — `LibraryView` (4), explorers (2), 3 serviços SSE (4), workspaces + storage (5) | ✅ 4 commits (`dc0efab1`…`4c751514`) | **`high_issues` 15 → 0** 🎉 · `medium_issues` 252 → **231** · cobertura **49,3% → 56,0%** |

## ✅ AS 4 CONDIÇÕES FECHADAS — 15 das 16 do gate estão verdes

| Condição | Início | Final |
| --- | ---: | ---: |
| `security_hotspots_reviewed` | 0,0% | **100,0% ✅** |
| `software_quality_high_issues` | 88 | **0 ✅** |
| `software_quality_medium_issues` | 297 | **0 ✅** |
| `software_quality_reliability_rating` | D | **A ✅** |

A única condição vermelha do gate inteiro é `coverage` (55,6% contra ≥ 80%) — **fora do escopo
desta spec desde o início** (é a onda 2 de cobertura). Cobertura de linha subiu 41,0% → **58,3%**
como efeito colateral dos testes escritos aqui, e o bloco **New Code está 100% verde**.

### Como as últimas 31 foram fechadas

| Grupo | Qtd | Resolução |
| ---: | --- | --- |
| 3 | `S6845` | **código no design system**: variant `aria-disabled:` no `Button` do `aira-ui` (`e87cf97d`) — fechou também o `reliability_rating` em **A** |
| 1 | `S6564` | **código**: alias `= string` removido, documentação migrada para o campo |
| 2 | `S6479` (`three.tsx`) | **código**: estavam classificadas como recusa **sem terem sido analisadas** — só haviam ficado bloqueadas por colisão entre agentes. Ao olhar, os 21 `cssVar` são todos distintos e as paletas têm `label` |
| 26 | `S6819` + `S6479` | **aceitas no Sonar** (`accept`), cada uma com a justificativa gravada |

⚠️ **"Bloqueado por colisão" ≠ "analisado e recusado".** Duas issues foram classificadas como
recusa por herança da contagem, e eram corrigíveis. A distinção precisa existir na planilha.

⚠️ **As 26 aceitas valem só no LOCAL.** No `sonarlab` a mesma marcação dá **403** — as
justificativas estão no Sonar local e neste arquivo, prontas para quem tiver permissão.

### Uma armadilha nova de paralelismo, paga aqui

`git add apps/web/src` rodado **enquanto um agente trabalhava** varreu os arquivos dele para dentro
do commit errado — e como o `button.tsx` vive em `packages/`, ficou de fora. O `HEAD` teve, por
alguns minutos, call sites com `aria-disabled` **sem o guard nem os estilos**: botão "inativo"
clicável. O agente detectou e avisou.
**A lição de [[feedback_parallel_agents_git_stash]] é mais ampla do que estava escrito: não é só
`git stash` que atropela agente — `git add <caminho amplo>` também.**

### ⚠️ UAT visual pendente (única verificação que nenhum teste cobre)

O `aria-disabled:` **não** espelha `pointer-events-none` — de propósito, é ele que mantém o botão
hoverável para o tooltip. Consequência: o `hover:` do estado normal e o `aria-disabled:bg-muted`
disputam. A ordem de variants do Tailwind deve dar a vitória ao `aria-disabled`, mas **isso é CSS
real** e o vitest roda com `css: false`.

## FASE 2 — `medium_issues` 297 → **32** (depois fechado a 0, ver acima)

Três grupos, rodados em **sequência** (13 dos 91 arquivos tinham issues de mais de um grupo):
mecânico 213→151 (`5ee1160a`), React 151→92 (`b76b6e61`), JSX 92→32 (`9b350c35` + `cbbc3dda`).

**O `medium_issues` NÃO pode chegar a 0** com as decisões tomadas. Das 32 restantes, **31 são
recusas documentadas**:

| Qtd | Regra | Por que não foi corrigida |
| ---: | --- | --- |
| 18 | `S6479` | não existe identificador estável no item. `` `${item}-${i}` `` é o índice disfarçado; `randomUUID` remonta tudo a cada render. 7 são skeletons estáticos, 5 são `string[]` onde duplicata é plausível, 2 são células de tabela onde o índice **é** o identificador de domínio da coluna |
| 10 | `S6819` | reprovaram no protocolo de 3 testes: contêm controle interativo (`<button>` não aceita), ou a tag semântica não aceita o conteúdo, ou o `role` já é o padrão WAI correto (`role="img"` em gráfico DOM, combobox do `SlashMenu`) |
| 3 | `S6845` | dependem da variant `aria-disabled:` no `Button` do design system |
| 1 | `S6564` | bloqueada por posse de arquivo entre agentes |

Fechar a condição exige decisão do usuário: marcar como *Won't fix* no Sonar (possível no local,
**403 no remoto**) ou fazer a mudança no design system — que também leva o `reliability_rating` a A.

### ⚠️ A fase 2 REABRIU uma condição fechada, e o gate pegou

As extrações `renderX()` que resolvem `S3358` acrescentam **um nível de aninhamento**: 5 callbacks
que estavam no limite passaram a 5 níveis e acenderam **`S2004`** — regra HIGH. O `high_issues`,
zerado na fase 1, voltou a **5**. Corrigido em `cbbc3dda`.

**Lição:** dividir por REGRA tem limite, porque as regras **interagem** — `S3358` e `S2004` se
empurram. O relato de cada agente estava correto dentro do próprio escopo; o efeito colateral só
aparece na medição global depois do lote. **Medir por lote não é burocracia — é o que fecha a conta.**

### Quatro recusas que evitaram estrago

| Recusa | O que aconteceria |
| --- | --- |
| `SquadSessionsActivity:188` — não tirar o `role="presentation"` | acenderia `S6847`, hoje com **zero** issues: troca de dívida, não progresso |
| 4 × `S6819` em elementos com controle interativo dentro | `<button>` não aceita conteúdo interativo → **HTML inválido** |
| mapa de lookup nos ternários | `Record<string,T>` indexado por valor da API expõe `Object.prototype` — `code === "toString"` devolveria **função** |
| `CreateNewCard`: remover o `onKeyDown` ao virar `<button>` | mantê-lo com o `onClick` nativo dispararia `onOpen` **duas vezes** no Enter |

### A verificação mais forte da spec

No `S3358`, o agente provou equivalência em vez de afirmá-la: **auditoria mecânica do diff**
(multiset de linhas removidas × adicionadas — pegou um `</div>` comido por off-by-one) e **prova
exaustiva de seleção de ramo** rodando a expressão original contra a nova sobre todo o domínio:
**34 expressões · 341 combinações · 0 divergências**.

## ⚠️ FASE 3 — reliability 64 → 3 issues, mas o rating **NÃO** chegou a A

`b096a35c`. As 64 issues de reliability viraram **3**, todas `S6845` MEDIUM — e é isso que segura o
rating em **C** (a grade MQR: C = ao menos uma MEDIUM). Chegar a A exigiria zerar as 3.

**Por que as 3 não foram corrigidas — e não devem ser no call site.** São
`<span tabIndex={0}>` envolvendo `<Button disabled>` dentro de `TooltipTrigger asChild`
(`MembersList.tsx:690`, `HomePersonasView.tsx:141`, `HomeQualiView.tsx:201`). Remover o `tabIndex`
**é regressão de acessibilidade real**: `<button disabled>` nativo não recebe foco nem
pointer-events, então esse span é a **única** via pela qual quem navega por teclado alcança o motivo
("Personas está desativada para este cliente") — e o Radix põe `aria-describedby` no foco, ou seja,
o leitor de tela hoje **anuncia** esse motivo. Dar `role="button"` ao wrapper anunciaria dois botões.

**Onde a correção pertence:** `packages/aira-ui/src/components/button.tsx` codifica o estado inativo
em ~10 regras `disabled:` espalhadas pelas 8 variants. O padrão certo é espelhá-las com
`aria-disabled:` (suportado nativamente pelo Tailwind v4, já em uso no projeto) + um guard de
`onClick` no componente. Feito isso, os 3 sítios colapsam para
`<TooltipTrigger asChild><Button aria-disabled>…</Button></TooltipTrigger>` e o wrapper some.
Replicar as ~10 regras inline em 3 chamadas duplicaria tokens do design system sem teste visual.

### ⚠️ Erro de contrato meu, corrigido depois de medir

Instruí os agentes a resolver `S7781` trocando **só o nome do método** e mantendo o regex
("sempre seguro"). Era seguro, mas **não resolvia**: a regra quer a forma com **string** quando o
padrão é literal — é ela que dispensa escapar metacaractere (o exemplo da própria regra:
`replace(/./g,'')` apaga tudo; `replaceAll('.','')` faz o esperado). Depois do scan, 19 continuavam
abertas. Convertidas à mão (padrões `- | ** & < > \n " ― _`), mantendo regex só onde há semântica
real (classes, quantificadores, escapes unicode).

### Análise de equivalência com prova executada, não com raciocínio

| Caso | Verificação |
| --- | --- |
| 4 × `isNaN` → `Number.isNaN` | eram todos `isNaN(d.getTime())` com `d: Date`; `getTime()` devolve **sempre** `number`, sem coerção. Provado sobre 6 entradas |
| `charCodeAt` sobre `atob()` | string binária: unidades em 0..255, **nunca** há par substituto. Verificado nos 256 bytes |
| `persona-card-helpers` | `Array.from` **já** quebra por ponto de código, então o `charCodeAt(0)` lia só a metade alta — a troca **corrige** incoerência real |
| hash de `LibraryView` | bit a bit **idêntico** em todo o BMP; difere só fora dele. Catálogo é GET read-only e `sexo`/`tone` nunca são recomputados → nenhum expert existente troca de cor |

## ✅ FASE 1 FECHADA — `software_quality_high_issues` = 0

**88 → 0**, com `new_software_quality_high_issues` = 0 e `new_reliability_rating` = A. Segunda das
quatro condições do bloco Overall fechada (a primeira foi `security_hotspots_reviewed`).
Cobertura de linha do projeto: **41,0% → 56,0%** ao longo da fase.

### Duas técnicas que os agentes inventaram sozinhos e devem virar padrão

**Teste de mutação para provar que a rede não é vácua.** Dois agentes, independentemente, mutaram
um ramo do código e verificaram que os testes morriam — depois reverteram. No `ExpertsExplorer`,
`switch (selection.kind)` → `switch ("MUTANT")` matou **13 dos 35** testes. É a resposta direta ao
modo de falha que apareceu 3× nesta spec (cobertura alta com o ramo alvo sem rede).

**Medir a complexidade por bisect.** No `SettingsView`, trocar o JSX por `return null` isolou o
custo: corpo 10, `actions` 18, `leading` 10, despacho 11. Sem isso, a refatoração seria por palpite.

### O modo de falha mais recorrente da fase: cobertura ≠ rede

| Arquivo | Cobertura | O que estava sem teste |
| --- | ---: | --- |
| `MembersList` | 47,7% | stub `() => null` — o callback alvo **nunca** era invocado |
| `AppSidebarMVP` | 55,7% | mocks **fixos** — ramos colapsado/mobile/selecionado nunca exercitados |
| `api.ts` | 70,6% | ramo `USE_MOCKS` **morto sob teste** (`env.ts` exige `MODE !== 'test'`) — valia ~12 dos 24 pontos |

Em todos, só se descobriu **construindo a rede antes de mexer**. A ordem inversa teria produzido
testes escritos contra o código já refatorado, que passam sem provar nada.

### Armadilhas de harness pagas nesta fase (custo já quitado)

- `fireEvent.click` **não** dispara `onValueChange` no Radix Tabs (seleciona no `mousedown`)
- Radix **duplica** o texto do tooltip → `findAllByText`, não `findByText`
- `AnimatePresence` mantém o nó no DOM durante o exit → assertar estado síncrono, não ausência
- **No jsdom, `DOMException` NÃO é `instanceof Error`** — um sentinela baseado nisso fazia 2 testes
  de queda de stream passarem **sem nunca ter lançado**
- `DataTransfer` não é construível no jsdom → duplo com `setData`/`getData`
- `@types/node` fora do tsconfig do `apps/web` → `process` em teste dá `TS2580`
- O diretório padrão de relatório de cobertura **colide entre agentes paralelos**
- `esbuild` sobre arquivo em `/tmp` resolve outro tsconfig → diff de transpilação **falso**

### A 2ª onda da 1d: o padrão que se repetiu em 3 dos 4 arquivos

**A complexidade era duplicação disfarçada.** Não se resolveu fatiando até o número passar — por
isso caiu para **0**, e não para 14:

| Arquivo | Antes → Depois | O que estava duplicado |
| --- | --- | --- |
| `readout-markdown.ts` (6 funções) | 109→0 · 80→0 · 58→1 · 55→0 · 30→1 · 24→0 | a matriz de decisão em 2 funções eram blocos **idênticos** diferindo em 2 strings (~12 pontos cada) |
| `export-persona.ts` | 26→0 · 25→2 | as 2 funções montavam os **mesmos** blocos linha a linha |
| `artifact-service.ts` | 39→0 · 19→0 | 11 `if (x?.length) lines.push(...)` idênticos |
| `SettingsView.tsx` | 53→**11** | (não era duplicação: `actions` 18 + `leading` 10 + despacho 11) |

**O custo é ANINHAMENTO, não quantidade de `if`.** Trocar `if(cond){push();if(x){for()}}` por
`groupSection(cond, titulo, bloco())` zera o nível de tudo que estava dentro. Foi isso que derrubou
os 109 — não a extração em si.

**Quarta regra da métrica, medida nesta onda:** sequência `||`/`&&` só custa em **condição de
controle**. `const x = a || b || c` = 0; `if (a||b||c)` = 1. Extrair condição para `const` sai de
graça. E em componente React, guarda `&&` dentro de JSX custa **0** (confirmado por bisect no
`SettingsView`: corpo sozinho 10, os outros 43 estavam no JSX).

### ⚠️ A 2ª onda REINTRODUZIU a issue que abriu esta spec — e o gate pegou

O refactor do `readout-markdown` gerou `.flatMap(turnLines)`, ou seja **`typescript:S7727`** — a
mesma regra da T1.1, e a única HIGH de reliability do projeto. O `reliability_rating` voltou de
**C para D**, e a contagem veio 29 em vez de 28. Corrigido com callback explícito (o `turnLines`
usa o índice de propósito). **Lição: medir por contagem total não basta — foi o `new_*` do gate que
denunciou.**

⚠️ **Pendência criada por esta onda:** `new_software_quality_medium_issues` = **8**. As refatorações
introduziram 8 MEDIUM em código novo. O total caiu (292 → 271), mas essas 8 são dívida nova e
entram na fase 2.

**Na 1ª onda da 1d o gate pegou um conserto que não pegou** — a medição valeu por si: o resultado
veio **40** em vez de 39. Não era issue nova: o `CreateTenantModal` continuava em 16 porque a
extração tinha saído de dentro de um `useEffect`, que a métrica conta **separado** do componente.
Corrigido içando as validações de campo para o escopo do módulo (16 → **14**, medido). Ver o bloco
"COMO MEDIR `S3776`" acima.

**T1.47 (vendorizado):** decisão do usuário foi **corrigir no código**, não excluir da análise —
excluir esconderia também 15 MEDIUM do mesmo diretório. O `.catch` roteia para `onActionError`, o
canal que o próprio arquivo já usa.
**T1.48 (`test/setup.ts`):** comentário no corpo **não** resolve `S1186` — a regra traz
`function emptyOnPurpose() { /* … */ }` como exemplo **não-conforme**. A exceção que serve é
*arrow function*, já que os nomes são fixados pela API do `ResizeObserver`.

**Fase 1c fechada.** 19 issues em 9 arquivos, todos com cobertura < 50% — cada um recebeu teste
**antes** da refatoração, conforme `SONARQ-05`. 6 arquivos de teste **novos** + 2 estendidos.
Cobertura do projeto **37,4% → 39,5%**; `new_coverage` = 74,7%. `tsc --noEmit` limpo, suíte verde.

### O que a ordem "teste antes" produziu — e não teria aparecido de outro jeito

| Achado | Onde |
| --- | --- |
| **Bug de produção** `I-WEB-01` (upload conclui e nada acontece) | 4 testes "corretos" falharam contra o código original; investigar em vez de ajustar o teste revelou a causa |
| **`void` que não era promessa** — props não consumidas marcadas para calar unused-var | `ExpertsExplorerPanel`; `.catch`/`await` teriam sido a correção **errada** |
| **`void` escondendo rejeição real** | `use-workspace`: teste falha contra o original com `Unhandled Rejection` de verdade |
| **Teste que nunca exercitava o alvo** | `MembersList`: o stub de `FeatureToggleMatrix` era `() => null`, então o callback jamais era invocado — apesar dos 47,7% |
| **O vitest desta config NÃO falha em unhandled rejection** | `TenantToolsPanel`: com `mockRejectedValue` puro a suíte passava verde apesar do bug. Exigiu sonda *thenable* |
| **`@types/node` fora do tsconfig do `apps/web`** | usar `process` em teste dá `TS2580` |
| **`esbuild` sobre arquivo em `/tmp` resolve outro tsconfig** | diff de transpilação sai enorme e **falso** sem `--jsx=automatic --target=es2020` nos dois lados |

**1 das 4 condições fechada.** A métrica de hotspot atualizou **na hora**, sem nova análise —
classificação não passa pelo scanner.

Os 4 `ACKNOWLEDGED` são os `S5852` que combinam regex ambíguo **e** entrada ilimitada
(texto colado, base64, ZIP enviado). Não foram carimbados de `SAFE` porque o risco existe — só que
o pior caso trava a aba de **quem forneceu a entrada**, sem impacto em terceiros nem em servidor.
Nenhum dos 8 tem backtracking exponencial; no pior caso são O(n²).

**Nenhuma issue nova nasceu** das refatorações — o risco declarado ("o total pode subir") não se
materializou neste lote. Suíte **788/788 verde** sem concorrência · `line_coverage` 40,6% → **41,04%**
· `pnpm --filter web build` verde · `pnpm sonar:gate --check` verde antes da medição.

Estado do bloco Overall: `high_issues` **71** · `medium_issues` 297 · `reliability` **C** ·
`hotspots_reviewed` 0,0%.

Próximo: **T0.1/T0.2 (hotspots)** — fecha uma condição inteira sem tocar em produção e é o maior
ganho por esforço que resta.

---

## A divisão é POR ARQUIVO, não por issue

As 88 HIGH são **6 regras em 45 arquivos**, e os 10 piores arquivos concentram 46 delas
(`CanvasView.tsx` 8, `SquadSessionsActivity.tsx` 7, `readout-markdown.ts` 6…).

**Um sub-agente por issue seria errado:** 8 agentes editariam `CanvasView.tsx` ao mesmo tempo. É
exatamente o cenário da lição [[feedback_parallel_agents_git_stash]] — agentes paralelos no mesmo
arquivo se sobrescrevem e o estrago só aparece no `git diff` depois. Pior no `S3776`, onde a
correção é **extrair função**: duas extrações concorrentes colidem em quase todas as linhas.

**Um sub-agente por arquivo** dá até 45 unidades sem duas escritas no mesmo lugar. Dentro do
arquivo, as 6 regras são independentes entre si.

### O que pode ser `[P]` — e o corte é medido, não opinião

| Critério | Vale `[P]`? | Por quê |
| --- | :-: | --- |
| Arquivo com **só** regras mecânicas (`S3735`, `S1186`, `S4123`, `S2004`) **e** cobertura ≥ 50% | **Sim** | mudança local, com rede de teste |
| Arquivo mecânico com cobertura < 50% | **Não** | `SONARQ-05` exige teste antes, e escrever teste pede julgamento — não é fan-out cego |
| Arquivo com `S3776` (complexidade) | **Não** | a correção é extrair função: reescrita estrutural |
| Arquivo vendorizado (`components/ui/**`) | **Não** | decisão de escopo antes de código (a atualização do shadcn apaga) |

Medido: **18 dos 45** arquivos têm só regras mecânicas, mas só **7** deles têm cobertura ≥ 50%.
O lote `[P]` real é de 7 arquivos / 16 issues — não de 45.

---

## Gates desta feature

| Gate | Comando | Quando |
| --- | --- | --- |
| `quick` | `pnpm --filter web test` | toda tarefa que toca `apps/web/src` |
| `build` | `pnpm --filter web build` | fim de cada fase |
| `sonar` | `pnpm sonar:scan --coverage && pnpm sonar:status` | fim de cada **lote**, nunca por tarefa |
| `gate-def` | `pnpm sonar:gate --check` | antes de cada medição de fase (a cópia pode envelhecer) |

⚠️ **O gate de teste é "mesmo conjunto de falhas", não "zero falhas".** A suíte do `apps/web` é
intermitente: uma execução deu **4 falhas / 784 passando**, a seguinte **0**. Um agente que veja
vermelho pode concluir que quebrou algo sem ter quebrado. Procedimento obrigatório:

```bash
pnpm --filter web test 2>&1 | grep -E '^\s*(FAIL|✗|×)' | sort > /tmp/agora.txt
diff /tmp/baseline-web.txt /tmp/agora.txt    # tem de sair vazio (ou só REMOVER linhas)
```

⚠️ **Sub-agente paralelo NÃO roda a suíte inteira.** Medido no lote T1.2–T1.8: com 7 agentes,
chegou-se a **37 processos vitest simultâneos**, e a suíte passou a acusar dezenas de
`Test timed out in 5000ms` em arquivos sem relação com a mudança — 92 falhas numa execução e 2 na
seguinte, com o **mesmo** código. Vermelho fantasma por contenção de CPU, não regressão.

Protocolo corrigido para todo lote `[P]`:

| Quem | Roda o quê |
| --- | --- |
| Sub-agente | **apenas** os arquivos de teste que exercitam o arquivo dele (`pnpm vitest run <padrão>`) |
| Orquestrador | a suíte **completa**, uma única vez, depois que todos os agentes terminaram |

Um agente que veja falha em massa por timeout deve **confirmar em isolamento** (rodar sozinho o
arquivo de teste que falhou) antes de concluir que quebrou algo — foi o que os 7 fizeram, e por
isso o lote é confiável mesmo com a suíte vermelha durante a execução.

⚠️ **O total de issues pode SUBIR.** Refatoração que extrai função cria função nova, e função nova
pode nascer com issue própria. Por isso o gate `sonar` mede
`software_quality_high_issues` na API **depois de cada lote** — a conta nunca vem da soma dos
relatos dos sub-agentes.

---

## Execution Plan

```
FASE 0 (sem código)         T0.1 hotspots  ──→  T0.2 inventário p/ remoto
                                    │
FASE 1a (sozinho)           T1.1 S7727 ─── mede: reliability sai de D
                                    │
FASE 1b (paralelo real)     ├── T1.2 [P] SquadSessionsActivity  (7)
                            ├── T1.3 [P] PlansProvider          (4)
                            ├── T1.4 [P] ReviewContext          (1)
                            ├── T1.5 [P] TenantProvider         (1)
                            ├── T1.6 [P] TenantsProvider        (1)
                            ├── T1.7 [P] use-mutation           (1)
                            └── T1.8 [P] QualiCard              (1)
                                    │
                            T1.9 medição do lote (scan + status)
                                    │
FASE 1c (teste primeiro)    T1.10 … T1.20  sequencial, 11 arquivos
FASE 1d (complexidade)      T1.21 … T1.46  um a um, 26 arquivos
FASE 1e (decisões)          T1.47 vendorizado · T1.48 test/setup.ts
                                    │
FASE 2                      as 297 MEDIUM (detalhar ao chegar)
FASE 3                      as 47 LOW de reliability → rating A
```

---

## FASE 0 — Hotspots (fecha 1 das 4 condições, sem tocar em produção)

### T0.1: Classificar os 20 hotspots no Sonar local

**What:** levar `security_hotspots_reviewed` de 0% a 100% classificando cada hotspot com
justificativa que cita o código.
**Where:** nenhum arquivo do repo — API do Sonar local (`/api/hotspots/change_status`)
**Depends on:** None · **Requirement:** SONARQ-01
**Tools:** MCP: NONE · Skill: NONE

| Regra | Qtd | Veredito proposto | Base (a CONFERIR no código antes de aplicar) |
| --- | ---: | --- | --- |
| `typescript:S2245` | 8 | `SAFE` | `Math.random()` para id de UI, nunca para segredo |
| `typescript:S2068` | 3 | `SAFE` | rótulo de força de senha, texto de UI em PT, `password:'x'` de teste |
| `typescript:S1523` | 1 | `SAFE` | a string `javascript:` está em `blockedProtocols` — é a checagem que bloqueia |
| `typescript:S5852` | 8 | **caso a caso** | ler cada regex; se for quadrático de verdade → **corrigir**, não classificar |

**Done when:**
- [ ] Cada um dos 20 teve o **código lido** antes do veredito (a probabilidade HIGH do `S2068`
      aponta 3 não-problemas — não classificar por severidade)
- [ ] Nenhum `TO_REVIEW` em `/api/hotspots/search?project=…`
- [ ] `security_hotspots_reviewed` = **100%** após novo scan
- [ ] Se algum `S5852` for quadrático, ele virou tarefa de correção, não `SAFE`

**Tests:** none (não toca código) · **Gate:** sonar
**Commit:** nenhum arquivo muda — o resultado é registrado em T0.2

---

### T0.2: Inventário de hotspots aplicável no `sonarlab`

**What:** documento com os 20 hotspots (regra, arquivo:linha, veredito, justificativa) que alguém
com permissão aplica no remoto sem reanalisar.
**Where:** `.specs/features/sonar-overall-conditions/hotspots-inventario.md` (novo)
**Depends on:** T0.1 · **Requirement:** SONARQ-02

**Done when:**
- [ ] 20 linhas, cada uma com regra, caminho:linha, veredito e justificativa de uma frase
- [ ] Diz explicitamente que aplicar no remoto exige permissão hoje **negada** (403 medido)
- [ ] Utilizável sem acesso ao Sonar local (self-contained)

**Tests:** none · **Gate:** none
**Commit:** `docs(sonar): inventário dos 20 hotspots com veredito e justificativa`

---

## FASE 1a — A issue que tira o `D` (sozinha, antes de qualquer paralelismo)

### T1.1: `S7727` em `use-filtered-fetch.ts`

**What:** corrigir `Do not pass function directly to '.map(…)'` na linha 107.
**Where:** `apps/web/src/hooks/use-filtered-fetch.ts`
**Depends on:** None · **Requirement:** SONARQ-03
**Cobertura do arquivo:** **93,3%** — a melhor do lote

**Por que sozinha:** é a **única** issue HIGH de reliability, então é ela que muda o rating de
`D` para `C`. Melhor relação ganho/risco de toda a spec. Misturá-la num lote paralelo faria uma
falha alheia atrapalhar a leitura do resultado.

**Done when:**
- [ ] `.map(fn)` → callback explícito (`.map((x) => fn(x))`), preservando comportamento
- [ ] `pnpm --filter web test` — conjunto de falhas idêntico ao baseline
- [ ] Após scan: `software_quality_reliability_rating` **deixa de ser D**
- [ ] `software_quality_high_issues` = 87

**Tests:** unit (o arquivo já tem 93,3%) · **Gate:** quick + sonar
**Commit:** `fix(web): não passa função direta ao .map em use-filtered-fetch`

---

## FASE 1b — Lote paralelo REAL: 7 arquivos, 16 issues

Todos: **só regras mecânicas** e **cobertura ≥ 50%**. Nenhum arquivo compartilhado entre tarefas.
Um sub-agente por tarefa, todos disparados juntos.

| ID | Arquivo (`apps/web/src/…`) | Issues | Regras | Cob. |
| --- | --- | ---: | --- | ---: |
| T1.2 `[P]` | `features/aira-squad/library/SquadSessionsActivity.tsx` | 7 | `S3735` | 63,0% |
| T1.3 `[P]` | `providers/PlansProvider.tsx` | 4 | `S3735` | 64,8% |
| T1.4 `[P]` | `providers/ReviewContext.tsx` | 1 | `S2004` | 53,0% |
| T1.5 `[P]` | `providers/TenantProvider.tsx` | 1 | `S3735` | 78,0% |
| T1.6 `[P]` | `providers/TenantsProvider.tsx` | 1 | `S3735` | 51,4% |
| T1.7 `[P]` | `hooks/use-mutation.ts` | 1 | `S3735` | 92,7% |
| T1.8 `[P]` | `features/research/components/QualiCard.tsx` | 1 | `S4123` | 64,0% |

**Contrato de cada sub-agente (idêntico para os 7):**

**What:** resolver **todas** as issues HIGH listadas para **este único arquivo**.
**Where:** exatamente **um** arquivo — não editar nenhum outro, nem arquivo de teste de outro
**Depends on:** T1.1
**Requirement:** SONARQ-04

**Done when:**
- [ ] Todas as issues HIGH do arquivo resolvidas
- [ ] `S3735` (`void`): tratar a promessa de forma explícita (`.catch(...)` ou `await`) —
      **não** apenas apagar o `void`, que trocaria "ignorada de propósito" por rejeição não tratada
- [ ] `S2004`: extrair função nomeada no mesmo módulo, sem mudar assinatura pública
- [ ] `S4123`: remover o `await` de valor não-promessa **ou** corrigir o tipo, conforme o código
- [ ] `pnpm --filter web test` — conjunto de falhas **idêntico ao baseline** (não "zero falhas")
- [ ] Nenhum arquivo fora do escopo tocado — o agente relata `git status --porcelain`

**Tests:** unit · **Gate:** quick
**Commit:** um por arquivo — `fix(web): resolve issues HIGH do Sonar em <arquivo>`

---

### T1.9: Medição do lote (não é opcional)

**What:** rodar o scan e ler `software_quality_high_issues` na API.
**Depends on:** T1.2–T1.8 · **Requirement:** SONARQ-04, SONARQ-09, SONARQ-10

**Done when:**
- [ ] `pnpm sonar:gate --check` verde (a definição do gate não envelheceu)
- [ ] `pnpm sonar:scan --coverage && pnpm sonar:status`
- [ ] `software_quality_high_issues` = **71** (88 − 1 − 16). **Se for maior, investigar antes de
      seguir:** extração de função pode ter criado issue nova
- [ ] `line_coverage` ≥ 40,6% (SONARQ-10)
- [ ] `pnpm --filter web build` verde
- [ ] `git diff` de **todos** os arquivos do lote revisado antes do push — lição
      [[feedback_parallel_agents_git_stash]]

**Tests:** none · **Gate:** sonar + build

---

## FASE 1c — Mecânicos SEM cobertura: teste primeiro (sequencial)

`SONARQ-05`: cobertura < 50% → teste **antes** da refatoração. Sequencial porque escrever teste
exige julgamento e não é candidato a fan-out.

| ID | Arquivo | Issues | Regras | Cob. |
| --- | --- | ---: | --- | ---: |
| T1.10 | `features/workspaces/hooks/use-knowledge-uploads.ts` | 5 | `S2004` | 40,9% |
| T1.11 | `features/aira-squad/components/ExpertsExplorerPanel.tsx` | 3 | `S3735` | 3,1% |
| T1.12 | `features/workspaces/hooks/use-chat.ts` | 3 | `S2004` | 0,0% |
| T1.13 | `features/settings/hooks/use-email-scenarios.ts` | 2 | `S3735` | 0,0% |
| T1.14 | `features/settings/components/MembersList.tsx` | 2 | `S2004` | 47,7% |
| T1.15 | `features/chat/ChatView.tsx` | 1 | `S2004` | 0,0% |
| T1.16 | `features/tenants/components/TenantToolsPanel.tsx` | 1 | `S3735` | 0,0% |
| T1.17 | `features/workspaces/hooks/use-workspace.ts` | 1 | `S3735` | 0,0% |
| T1.18 | `features/synthetic-users/components/SyntheticUsersGrid.tsx` | 1 | `S4123` | 36,9% |

**Done when (cada uma):** teste que cobre o comportamento a preservar **acrescentado e verde
antes** da mudança · issues resolvidas · gate `quick` com o mesmo conjunto de falhas ·
`line_coverage` do arquivo **sobe**.

---

## ⚠️ COMO MEDIR `S3776` — descoberto na 1ª onda da fase 1d, vale para os 19 restantes

**Não estime. Meça.** Um agente estimou "seguramente ≤ 15" e o gate pegou: a issue continuou lá.

Sandbox de medição (fora do repo, não polui o `package.json`):

```bash
mkdir -p /tmp/cc && cd /tmp/cc && npm init -y
npm i eslint@9 eslint-plugin-sonarjs typescript-eslint
# eslint.config.mjs com sonarjs/cognitive-complexity: ['error', 0]
cp <arquivo-alvo> ./atual.tsx && npx eslint atual.tsx
```
Com teto 0, cada função sai com o número exato. Bateu com o Sonar nos dois casos em que se
comparou (17 e 16).

**Três regras da métrica que mudam a tática:**

1. **É por FUNÇÃO e NÃO agrega lambdas aninhadas.** Cada `useEffect`/`useMemo`/callback é medido
   separado. Tirar complexidade de dentro de um `useEffect` **não** reduz o número do componente —
   dois agentes caíram nisso (um reverteu sozinho; o outro passou pelo gate e teve de ser
   corrigido depois).
2. **`??`, `||` e `&&` DENTRO de JSX não contam.** O custo está nos `if`, ternários e operadores
   lógicos **do corpo** da função. Refatorar JSX é risco de remontagem sem ganho de métrica.
3. **Ternário aninhado é o item mais caro** (penalidade por nível). Trocar por mapa de lookup ou
   guard clauses costuma render 5–7 pontos de uma vez. `switch` custa +1 fixo, independente do
   número de `case`s — é a troca que a métrica premia contra cadeias `else if`.

## FASE 1d — `S3776` complexidade cognitiva: um a um

26 arquivos, **551 pontos** acima do teto de 15; só **10 das 35** excedem por ≤ 5 pontos.
Nunca `[P]`: a correção é reescrita estrutural.

**Tarefas dedicadas, do mais pesado ao mais leve:**

| ID | Arquivo | Detalhe medido |
| --- | --- | --- |
| T1.21 | `features/aira-squad/lib/readout-markdown.ts` | **4 funções** em 109 / 80 / 58 / 55; cc do arquivo **442**; cobertura 60,3% → **uma subtarefa por função** |
| T1.22 | `features/aira-squad/CanvasView.tsx` | 8 issues (`S3776`+`S2004`+`S3735`); cc 144; 59,8% |
| T1.23 | `features/aira-squad/LibraryView.tsx` | 4 issues; **cobertura 0,0%**; cc 75 → **teste primeiro, sem exceção** |
| T1.24 | `features/settings/SettingsView.tsx` | complexidade 53; cobertura **0,0%** |
| T1.25 | `features/workspaces/services/artifact-service.ts` | complexidade 39; cobertura 1,1% |
| T1.26–T1.46 | os 21 arquivos restantes com `S3776` | 1–2 issues cada; ordenar por cobertura decrescente |

---

## FASE 1e — Duas decisões antes de código

### T1.47: Vendorizado — `minimal-tiptap/extensions/image/image.ts` (3 × `S3735`)

Código **vendorizado** (`src/components/ui/**`, primitivos copiados pelo CLI do shadcn). Corrigir
ali é churn que a próxima atualização apaga. Medido: **3 das 88** HIGH e **15 das 297** MEDIUM
estão em `minimal-tiptap`. Opções a decidir **com o usuário**, não no código: corrigir mesmo
assim · marcar FP · acrescentar `sonar.exclusions` (é commit no
`sonar-project.properties` versionado, então vale no remoto também — mas contraria `SONARQ-11`).

### T1.48: `test/setup.ts` (3 × `S1186` função vazia)

É o harness da própria suíte; função vazia ali é provavelmente **mock deliberado**. Verificar se o
caso certo é corrigir ou marcar FP — não refatorar por reflexo.

---

## FASES 2 e 3 — em bloco

**Fase 2 (297 MEDIUM):** 2.1 marcar os 3 `css:S4662` como FP · 2.2 `S1854`+`S6535` (31,
mecânico) · 2.3 `S6479`+`S6478` (58, React — risco de remontagem) · 2.4 `S3358` (97, JSX — maior
risco visual) · 2.5 `S4624` (26) · 2.6 cauda de 22 regras (~82). Ao fim: `medium_issues` = 0 e
reliability = **B**.

**Fase 3 (47 LOW de reliability):** `S7781`×42 (`replace` global → `replaceAll`, mecânico),
`S7758`×3, `S6772`×2 → reliability **A**, 4ª condição fechada.

Detalhar quando a fase 1 fechar — as quantidades vão mudar, e planejar contra número velho é o
erro que fez a onda 1 apostar na issue errada (`S7767`).

---

## Diagram-Definition Cross-Check

| Tarefa | `Depends on` no corpo | Diagrama | Status |
| --- | --- | --- | --- |
| T0.1 | None | raiz | ✅ |
| T0.2 | T0.1 | T0.1→T0.2 | ✅ |
| T1.1 | None | raiz da fase 1a | ✅ |
| T1.2–T1.8 `[P]` | T1.1 | T1.1→ leque de 7 | ✅ |
| T1.9 | T1.2–T1.8 | leque → T1.9 | ✅ |
| T1.10–T1.20 | T1.9 | T1.9→ sequencial | ✅ |
| T1.21–T1.46 | T1.9 | T1.9→ sequencial | ✅ |

As 7 tarefas `[P]` não dependem entre si e **não compartilham arquivo** — conferido no inventário
por arquivo.

## Test Co-location Validation

| Tarefa | Camada | Matriz (`TESTING.md`) exige | Tarefa diz | Status |
| --- | --- | --- | --- | --- |
| T0.1, T0.2 | nenhuma (API do Sonar / doc) | — | none | ✅ |
| T1.1 | `web hooks/services` | Unit (Vitest) | unit | ✅ |
| T1.2–T1.8 | `web components` / `hooks` | Unit (Vitest) | unit | ✅ |
| T1.10–T1.20 | idem | Unit | unit **acrescentado antes** | ✅ |
| T1.21–T1.46 | idem | Unit | unit | ✅ |
| T1.9 | — (medição) | — | none | ✅ |

`web` é **Parallel-Safe: Sim** na Parallelism Assessment (`jsdom` isolado por arquivo), então o
`[P]` de T1.2–T1.8 é permitido pelo lado dos testes. O que limita o `[P]` aqui é **escrita
concorrente no mesmo arquivo**, não o runner.
