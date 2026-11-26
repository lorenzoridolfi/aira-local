# Spec — Estilização do entregável no canvas (readout nativo)

**Feature:** `entregavel-estilizacao-readout`
**Data:** 2026-07-27
**Serviços:** `apps/web` (frontend) — `apps/api-ai-squad` só no plano B
**Origem:** bug report — "quando o sistema carrega o resultado do entregável, as informações e o layout vêm de uma requisição […] o layout busca-se do banco de dados […] está ocorrendo diversos problemas de estilização".

---

## Achado que muda o enunciado

O relato parte de uma premissa que o código **não confirma**: no caminho que o usuário está vendo, **o layout NÃO vem do banco de dados**.

`SquadSessionCanvas.tsx:74-117` tem três caminhos, nesta ordem de prioridade:

| # | Condição | O que renderiza | Origem do layout |
|---|---|---|---|
| 1 | `deliverable.data` existe **e** `deliverableKind(data) !== "unknown"` | `DeliverableReadout` — **componentes React nativos** | `apps/web` (TSX + Tailwind + tokens CSS) |
| 2 | senão, `deliverable.html` existe | `<iframe sandbox="" srcDoc={html}>` (linha 109) | **banco** (`crew_visual_artifacts`, Jinja) |
| 3 | senão | markdown da fase `synthesis` | — |

O usuário confirmou (triagem de 2026-07-27) que vê **"layout do app, com gráficos"** — ou seja, o **caminho 1**. O HTML montado a partir do corpus no banco (caminho 2) **nem chega a ser renderizado** nessas sessões.

**Consequência direta:** o plano B do enunciado — "buscar SOMENTE O LAYOUT da pasta `visual-artifacts`" — **não corrigiria nenhum dos sintomas relatados**, porque trocaria a origem de um HTML que não está em uso. O plano B fica registrado abaixo (§ Plano B), condicionado a um gatilho objetivo, mas **não é o caminho da correção**.

Validei também que o pipeline do caminho 2 está íntegro: renderizei `readout-ideation-workshop.html` com o `DictLoader` + `.context.json` e o Jinja resolve macros e inlina o `_readout-base.css` sem erro.

---

## Causas-raiz confirmadas

### RC-1 — O bloco CSS do entregável nunca foi portado para `apps/web` (explica "parece sem CSS / cores erradas")

Os componentes do readout **referenciam** um escopo de CSS e um conjunto de tokens que **não existem em nenhum arquivo CSS de `apps/web`**:

| Referência no código | Onde | Definido em `apps/web`? |
|---|---|---|
| `.deliverable-readout` (escopo de paleta) | `readout-blocks.tsx:32,38` | **não** |
| `--cat-1` … `--cat-8` (paleta categórica dos gráficos) | `readout-viz.tsx:50` | **não** |
| `--q-apostas`, `--q-prioritarias`, `--q-ganhos`, `--q-reavaliar` (quadrantes impacto×viabilidade) | `readout-viz.tsx:320-323` | **não** |
| `.readout-print-host` (host fora da tela) | `readout-print.tsx:87` | **não** |
| `body.readout-printing` (esconder o app no print) | `readout-print.tsx:90,99,118` | **não** |
| `.readout-print`, `.readout-chapter` (capítulos A4) | `readout-blocks.tsx:425`, `readout-print.tsx:32` | **não** |

Prova: `apps/web/src/index.css` tem **34 linhas** e só importa o preset + um `@layer base` de `border-color`. `grep` por `deliverable-readout|--cat-|q-apostas|readout-chapter` em `apps/web/src`, `apps/web/packages/aira-design-tokens/css/*.css` e `tailwind-preset.css` retorna **zero definições** — só usos.

Origem: a feature foi portada de `apps/web-demo` (commit `30742cd9`, "porta a feature Aira Squad (mock) para o web") levando o TSX **sem** o bloco de CSS. `apps/web-demo/src/index.css` tem **182 linhas** e contém o bloco completo: tokens claros (linhas 40-66), `@media print` A4 (79-124) e a variante `.dark .deliverable-readout` (131-142). Os comentários do código em `apps/web` ainda descrevem esse CSS como se existisse (`readout-print.tsx:10-12` cita "o bloco `@media print` do `index.css`"; `readout-viz.tsx:45` cita "Tokens `--cat-N` do escopo `.deliverable-readout`").

Efeito visível:
- `fill="var(--cat-3)"` num `<svg>` do recharts com variável indefinida → a declaração é inválida e o mark cai no `fill` default do SVG (preto) ou some. Scatter, ranking, treemap e quadrantes perdem a cor — **cor é informação** nesses gráficos, então a leitura quebra, não só a estética.
- O host de impressão não é deslocado para fora da tela (`position: fixed; left: -200vw`) e o `#root` não é escondido no print → o "Baixar PDF" sai com o app inteiro, sem paginação A4 e sem preservação de cor.

### RC-2 — Só a `Prose` renderiza markdown; os demais campos imprimem a marcação crua (explica "marcação crua no texto")

`readout-blocks.tsx:328-331` — `Prose` passa por `ChatMarkdown`. O próprio comentário assume que **os campos do LLM trazem negrito e listas**. Mas os outros blocos interpolam a string direto no JSX:

| Bloco | Campos que saem crus | Linha |
|---|---|---|
| `RecommendationCard` | `title`, `description`, `rationale`, `firstAction` | 216-232 |
| `BulletList` | cada `item` | 341 |
| `ReadoutHeader` | `title`, `lead`, `leadNote` | 82-105 |
| `Field` | `children` (quando o chamador passa string) | 321 |

O prompt de síntese (`engine/deliverable.py:240-247`, `_SYNTH_SYSTEM`) proíbe travessão, mas **não** proíbe markdown. Então `**negrito**`, `- item`, `##` e `` ` `` chegam literais nesses slots.

Nota de implementação: `ChatMarkdown` é um renderer **de bloco** — envolve tudo num `<div>` e emite `<p className="text-sm …">`. Usá-lo dentro de `<h3>`, `<li>` ou de um parágrafo já estilizado produziria `<p>` aninhado em `<li>` e sobrescreveria a tipografia do slot. A correção precisa de um renderer **inline** (parágrafo único, sem wrapper de bloco, herdando a tipografia do pai), não do `ChatMarkdown` atual.

### RC-3 — Dark mode do readout depende de RC-1

`apps/web-demo/src/index.css:131-142` define `.dark .deliverable-readout` com steps **próprios** para a banda escura (não é flip automático). Sem RC-1, não existe nem a variante clara nem a escura.

---

## Decisão de abordagem

**Corrigir em `apps/web`** (portar o CSS perdido + tratar markdown nos slots de texto). O plano B do enunciado fica arquivado atrás de um gatilho objetivo, por não atacar nenhuma das causas-raiz confirmadas.

## Escopo

1. Portar o bloco de CSS do entregável de `apps/web-demo/src/index.css` para `apps/web/src/index.css` (tokens claros + `.dark` + print A4), **sem** trazer o hardening de totem/kiosk (linhas 145-182 do web-demo), que é de outro contexto.
2. Renderizar markdown **inline** nos slots de texto do readout que hoje imprimem a marcação crua.
3. Validar a paleta portada nas duas superfícies do `apps/web` (clara e escura) antes de aceitar os valores.

## Fora de escopo

- Reescrever o layout/hierarquia visual dos sete readouts.
- Mudar a ordem de prioridade dos três caminhos de render.
- O caminho 2 (iframe/HTML do banco) — salvo o gatilho do plano B.
- Proibir markdown no prompt de síntese do backend (alternativa rejeitada: a saída do LLM não é contrato confiável; o front tem de ser robusto a ela de qualquer forma).
- Reingestão do corpus / `scripts/ingest_crew_data.py`.

---

## Requisitos

| ID | Requisito | Verificação |
|----|-----------|-------------|
| **FR-1** | `apps/web/src/index.css` define o escopo `.deliverable-readout` com `--cat-1`…`--cat-8` e `--q-prioritarias`/`--q-apostas`/`--q-ganhos`/`--q-reavaliar`. | Teste: montar um readout e assertar que `getComputedStyle(el).getPropertyValue("--cat-1")` é não-vazio. Grep: nenhum `var(--cat-N)`/`var(--q-*)` sem definição correspondente. |
| **FR-2** | O escopo tem variante `.dark .deliverable-readout` com steps próprios da banda escura. | Teste: com `.dark` no root, `--cat-3` difere do valor claro. Visual: gráficos legíveis no tema escuro. |
| **FR-3** | O CSS de impressão existe: `.readout-print-host` fora da tela, `body.readout-printing #root` escondido no print, `@page` A4 12mm, `print-color-adjust: exact`, `.readout-chapter` com `break-before: page`. | Manual/UAT: "Baixar PDF" gera A4 multipágina, colorido, só com o entregável — o app não aparece. Grep: todas as classes emitidas por `readout-print.tsx` têm regra. |
| **FR-4** | Nenhum slot de texto do readout exibe marcação markdown crua: `RecommendationCard` (`title`, `description`, `rationale`, `firstAction`), `BulletList` (itens), `ReadoutHeader` (`title`, `lead`, `leadNote`) e `Field` (children string) renderizam `**negrito**`, `*itálico*`, `` `código` `` e links como formatação. | RTL: renderizar cada bloco com `"Reduzir **em 30%** o churn"` → existe um `<strong>` e o texto não contém `**`. |
| **FR-5** | O render inline não quebra a semântica nem a tipografia do slot: sem `<p>`/`<div>` de bloco dentro de `<h3>`, `<li>` ou de parágrafo já estilizado; o texto herda tamanho/cor do pai. | RTL: `container.querySelector("h3 p")` é `null`; snapshot de classes do slot inalterado. |
| **FR-6** | Marcador de lista no início de um item (`- `, `* `, `1. `) não vira lista aninhada dentro do `BulletList` — o item continua uma linha só. | RTL: item `"- Contratar time"` → um único `<li>`, sem `<ul>` interno. |
| **FR-7** | A paleta categórica portada é revalidada nas superfícies reais do `apps/web` (claro e escuro): banda de luminosidade, piso de croma, separação sob protanopia/deutanopia entre vizinhos e contraste ≥3:1. | Rodar o validador da skill `dataviz` (`scripts/validate_palette.js`) contra as superfícies do `apps/web`; registrar o resultado. Reprovou → ajustar os steps antes de fechar. **Resultado: ver § Validação da paleta (FR-7).** |

## Validação da paleta (FR-7) — resultado

O `scripts/validate_palette.js` da skill `dataviz` **não está instalado nesta máquina**. As checagens que o FR-7 nomeia foram implementadas e rodadas diretamente (OKLab para L/C, CIEDE2000 para ΔE, Viénot 1999 para dicromacia, WCAG para contraste).

Superfícies conferidas: as do `apps/web` são as mesmas do `web-demo` — `--background` claro `oklch(98.5% 0.006 264.5)` e escuro `oklch(13.0% 0.010 264.4)` são **idênticos** nos dois presets (a única diferença entre eles é `--border` no claro). A superfície escura converte para `#06070b`, exatamente o valor que o comentário do `web-demo` cita.

| Checagem | Claro | Escuro |
|---|---|---|
| Piso de croma (OKLab C ≥ 0,05) | passa (0,104-0,219) | passa (0,104-0,219) |
| Contraste WCAG ≥ 3:1 | passa (3,05-7,56) | passa (4,51-6,32) |
| Separação CVD entre vizinhos | **1 par abaixo do piso** | passa (14,0-68,7) |

**Achado — `--cat-3` (indigo `#4338ca`) ~ `--cat-4` (pink `#ec4899`) no tema claro:** ΔE00 **7,7** sob protanopia e **7,0** sob deutanopia, contra um piso de 9,0. Todos os outros 13 pares ficam entre 14 e 71.

**Decisão: manter a paleta como portada.** Razões:
1. É ~17× a separação do par que a validação original reprovou (o comentário do `web-demo` registra "blue↔violet ΔE 0.4 sob deutan" como motivo da troca). ΔE00 ~7 é distinguível, não é colisão.
2. O piso de 9,0 é escolha minha nesta verificação, **não** o limiar do validador da skill — não tenho o número oficial, e reordenar a paleta com base num limiar que inventei invalidaria a ordem inteira (o comentário avisa: "não reordenar sem revalidar").
3. Há encoding secundário confirmado no código: `CatDot` (`readout-viz.tsx:53-75`) imprime `{index + 1}` dentro do marcador — hue nunca é o único canal.

**Pendência:** se o `validate_palette.js` da skill for instalado, rodar contra `apps/web` e reavaliar esse par com o limiar oficial.
| **FR-8** | Texto vazio, `null` ou a string sentinela `"não disponível"` continua tratado como hoje (bloco some ou some o campo) — o render de markdown não introduz bloco vazio nem imprime o sentinela. | RTL: `undefined`/`""`/`"não disponível"` nos campos de FR-4 → nada renderiza. |
| **FR-9** | Nenhuma regressão nos sete readouts nativos: a suíte de `apps/web` do `features/aira-squad` segue verde e `tsc` em 0. | `pnpm test` no escopo + `pnpm exec tsc --noEmit`. |

## Plano B — condicionado (não é o caminho da correção)

Só se torna relevante se, na UAT, aparecer uma sessão que cai no **caminho 2** (iframe com o HTML do banco) **e** esse HTML renderizar diferente do mesmo template lido do disco.

| ID | Requisito | Verificação |
|----|-----------|-------------|
| **FB-1** | *(gatilho)* Comparar, para a mesma receita, o HTML gerado com o bundle do banco vs. o bundle do disco `crew_data/library/visual-artifacts`. | Script de diff dos dois renders. Idênticos → plano B **descartado** e o achado (drift do corpus) registrado como não-existente. |
| **FB-2** | *(só se FB-1 divergir)* `engine/loader.load_visual_bundle` passa a ler os templates `.html`/`.css` do diretório versionado (`FileSystemLoader`), mantendo agentes, dossiês e receitas vindos do banco. | Teste: `build_deliverable` renderiza com o corpus do banco vazio de `crew_visual_artifacts`. |

> Risco a declarar se o plano B for acionado: reintroduz a divergência imagem×banco que a spec `crew-corpus-runtime-do-banco` fechou, e o diretório precisa existir na imagem do Fargate (hoje `main.py:48` documenta que o runtime **não** lê aquela pasta).

## Notas de execução

- `apps/web` **não** tem `strictNullChecks` — o `tsc` não acusa ausência de nulo aqui; tratar `undefined` explicitamente em FR-8 (memória `project_web_sem_strict_null_checks`).
- A suíte de `apps/web` tem falhas pré-existentes conhecidas; o gate é "mesmos IDs de falha", comparado por **diff dos nomes**, não por contagem.
- `pnpm lint` está quebrado no `apps/web` (eslint ausente) — não usar como gate.
- Node 24 via nvm; `node` default v16 quebra o pnpm.
- Fonte a portar: `apps/web-demo/src/index.css` linhas **36-142**. Parar em 142 — de 145 em diante é hardening de totem/kiosk, de outro contexto, e traria `user-select: none` global para o `apps/web`.
