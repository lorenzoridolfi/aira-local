# Tarefas

## Status (execução de 2026-08-03)

| | Tarefa | Estado |
| :-: | --- | --- |
| T0 | Baseline da suíte | ✅ 180 arq / 1.431 testes, 0 falhas |
| T1 | `src/lib/random.ts` | ✅ 13 testes |
| T2 | 7 call sites de PRNG | ✅ 0 `Math.random()` em produção |
| T3 | ReDoS: sanitizador e barra final | ✅ |
| T4 | ReDoS: minimal-tiptap | ✅ |
| T5 | ReDoS: parser do ZIP | ✅ |
| T6 | Veredito dos 3 não refutados | ✅ **#17 virou correção** (384ms medidos); #18/#19 suprimidos com análise |
| T7 | Supressões `e2`–`e5` | ✅ |
| T8 | A/B em projeto virgem | ✅ 6 → **0** hotspots, `ncloc` 67.693 idêntico |
| T9 | Gate de regressão | ✅ 182 arq / 1.484 testes, 0 falhas, 0 IDs sumidos |
| T9b | Abrir a MR | ✅ **!288 → develop**, aberta |
| T10 | Medir no `sonarlab` | ⏳ **pós-merge** — depende do CodeBuild, que lê `homolog` |

Commits: `21f6f8be` (spec) · `e6463b39` (PRNG) · `f65b131e` (ReDoS) · `22b3ec69` (supressões).
Números medidos em `spec.md §5.1`.

---

Worktree: `/Users/user/Projetos/Aira/wt-sonar-web-hotspots` · branch `fix/sonar-web-security-hotspots`
Um commit atômico por tarefa. `[P]` = paralelizável com as demais `[P]` do mesmo bloco.

⚠️ **Colisão de arquivo a respeitar:** `src/components/ui/minimal-tiptap/utils.ts` hospeda **três**
hotspots de frentes diferentes — #4 (`S1523`, l.78 → suprimir), #5 (`S2245`, l.137 → T2) e #15
(`S5852`, l.190 → T4). T2 e T4 tocam o mesmo arquivo: **não rodar em paralelo**.

⚠️ **Nenhuma tarefa entrega valor isolada.** Pela regra do tudo-ou-nada (spec §2), a condição do
gate só se move quando T0–T10 estiverem todas feitas. Parar no meio ≡ não ter começado.

---

## T0 — Baseline da suíte

- **What:** medir a lista de IDs de teste da suíte do `apps/web` no HEAD da worktree, antes de
  qualquer alteração, e gravar como arquivo de referência.
- **Where:** `apps/web` · saída no scratchpad (não versionar)
- **Depends on:** — (dependências já instaladas: `pnpm install --frozen-lockfile`, exit 0)
- **Reuses:** —
- **Done when:** existe um arquivo com os IDs de teste e o veredito de cada um; qualquer falha
  **pré-existente** está listada nominalmente.
- **Gate:** `pnpm -C apps/web test` — executar com `--testTimeout=20000`.
- **Traces:** N1, A6
- ⚠️ `TESTING.md` diz *136 arquivos / 788 testes* e **está desatualizado**. O baseline é o que esta
  tarefa medir, não o que o documento afirma.
- ⚠️ `aira-squad-legacy/LibraryView.test.tsx` é flaky sob carga e derruba testes *diferentes* a cada
  execução. Se aparecer vermelho, reexecutar **só esse arquivo** com o timeout elevado antes de
  registrá-lo como falha de baseline.

---

## T1 — `src/lib/random.ts`

- **What:** criar o utilitário com `randomUnitFloat()` e `randomToken(length)` sobre
  `crypto.getRandomValues`. **Não** alterar `src/lib/id.ts`.
- **Where:** `apps/web/src/lib/random.ts` (novo) + `random.test.ts` (novo)
- **Depends on:** T0
- **Reuses:** convenção de `src/lib/id.ts` (`generateId()` → `crypto.randomUUID()`)
- **Done when:** `randomUnitFloat()` devolve `[0, 1)` e `randomToken(n)` devolve exatamente `n`
  caracteres hex.
- **Tests:** divisor `2 ** 32` verificado no limite — mockar `getRandomValues` para devolver
  `0xFFFFFFFF` e afirmar que o resultado é **< 1**; `randomToken` com n ímpar e n par; unicidade
  em 1000 sorteios.
- **Gate:** `pnpm -C apps/web test src/lib/random.test.ts`
- **Traces:** R2
- ⚠️ **Primeira coisa a verificar:** `crypto.getRandomValues` existe no ambiente jsdom do vitest.
  `crypto.randomUUID()` já roda sob teste neste app, mas são entradas distintas da mesma API.
  Descobrir aqui custa um `setup`; descobrir na T2 custa arqueologia sobre sete arquivos.

---

## T2 — Os 7 call sites de `Math.random()`

- **What:** trocar os 7 usos pelos utilitários da T1, preservando os comprimentos atuais dos
  sufixos (9, 4, 7, 5).
- **Where:** `minimal-tiptap/utils.ts:137` · `SquadCreationChat.tsx:97` ·
  `CreateWorkspaceModal.tsx:51,300` · `use-knowledge-uploads.ts:172` · `lib/api.ts:93` ·
  `PersonaGruposProvider.tsx:83`
- **Depends on:** T1
- **Reuses:** `randomToken`, `randomUnitFloat`
- **Done when:** `grep -rn "Math\.random" apps/web/src` (excluindo `*.test.*`) devolve **0**.
- **Tests:** o jitter de `PersonaGruposProvider` permanece em `[0, BACKOFF_JITTER_MS)`;
  `randomFrom` devolve sempre índice válido — incluir o caso `randomUnitFloat → 0.999…`, que é onde
  um erro de divisor estouraria o array.
- **Gate:** `pnpm -C apps/web test` — diff de IDs contra T0.
- **Traces:** R2, R6
- ⚠️ `randomId` do minimal-tiptap é **API interna do editor**: trocar o corpo, **manter o nome
  exportado**.
- ⚠️ `lib/api.ts:93` é a camada de mock; a semântica é `< mockErrorRate()`. Inverter o operador ou
  a ordem muda a taxa de erro simulada e some no ruído do QA.

---

## T3 — ReDoS `[P]`: sanitizador de erro e barra final

- **What:** corrigir #13 (`use-tenant-overview.ts:45`) e #16 (`use-settings-navigation.ts:194`).
  Para #16, criar `trimTrailingSlashes()` O(n) em `src/lib/`.
- **Where:** `features/admin/hooks/use-tenant-overview.ts` · `features/settings/hooks/use-settings-navigation.ts` · `src/lib/`
- **Depends on:** T0
- **Reuses:** o padrão de `trimHyphens` em `lib/slugify.ts` — mesmo remédio, onda anterior
- **Done when:** ambos lineares na bateria de medição.
- **Tests:** equivalência (tabela de entradas, saída idêntica ao regex antigo) **+** guarda de tempo
  (`n = 8000` em < 100ms).
- **Gate:** `pnpm -C apps/web test` — diff de IDs.
- **Traces:** R3, A5
- ⚠️ Escrever a tabela de equivalência **olhando o regex antigo**. Derivá-la do novo faz o teste
  concordar consigo mesmo.

---

## T4 — ReDoS: minimal-tiptap (markdown-paste e base64MimeType)

- **What:** corrigir #12 (`markdown-paste.ts:13`) e #15 (`minimal-tiptap/utils.ts:190`).
- **Where:** `minimal-tiptap/extensions/markdown-paste/markdown-paste.ts` · `minimal-tiptap/utils.ts`
- **Depends on:** **T2** (mesmo arquivo `utils.ts` — sequencial, não `[P]`)
- **Done when:** ambos lineares na bateria.
- **Tests:** equivalência + guarda de tempo.
- **Gate:** `pnpm -C apps/web test` — diff de IDs.
- **Traces:** R3, A5
- ⚠️ Em #12 o `\n` explícito nas classes negadas **não é decoração**: `.` não cruza linha e
  `[^\]]` cruza. Omiti-lo muda o que `looksLikeMarkdown` considera link em texto multi-linha.

---

## T5 — ReDoS `[P]`: parser do ZIP de squad

- **What:** corrigir #14 (`squad-zip-parser.ts:59`), tirando `\n` de dentro de `\s*…\s+`.
- **Where:** `features/aira-squad/lib/squad-zip-parser.ts`
- **Depends on:** T0
- **Done when:** linear na bateria.
- **Tests:** equivalência sobre manifestos reais (título com aspas simples, duplas e sem aspas) +
  guarda de tempo.
- **Gate:** `pnpm -C apps/web test` — diff de IDs.
- **Traces:** R3, A5
- ⚠️ Único dos cinco cuja entrada é **arquivo enviado pelo usuário** — o de superfície menos
  controlada. Não afrouxar o parsing para simplificar o regex.

---

## T6 — Veredito dos 3 não refutados

- **What:** analisar ambiguidade de quantificador em #17 (`squad-zip-parser.ts:70`), #18 e #19
  (`chip-parsers.ts:75`), decidir corrigir ou suprimir, e **escrever a justificativa**.
- **Where:** análise → `spec.md §3.4` atualizado; execução em T5 (se corrigir) ou T7 (se suprimir)
- **Depends on:** T0
- **Done when:** os 3 têm veredito escrito; nenhum em aberto.
- **Tests:** se corrigir, os mesmos dois testes das outras tarefas de ReDoS.
- **Gate:** revisão da justificativa — é a única tarefa cujo gate é argumento, não comando.
- **Traces:** R5
- ⚠️ **"Não reagiu ao meu input" não é veredito de seguro** (D3). O veredito sai da análise de
  ambiguidade; a medição confirma. Se as duas discordarem, vale a análise — o que faltou foi o
  input de ataque, não o defeito.
- ⚠️ #18 e #19 são **duas regexes na linha 75** — resolver as duas, não uma.

---

## T7 — Supressão dos falsos positivos invertidos

- **What:** adicionar `e2`, `e3`, `e4` (e o que a T6 determinar) ao `sonar-project.properties`, cada
  um com comentário citando o trecho que o justifica.
- **Where:** `apps/web/sonar-project.properties`
- **Depends on:** T6
- **Reuses:** o bloco `e1` (`css:S4662`) como modelo de estilo
- **Done when:** `sonar.issue.ignore.multicriteria` lista todas as chaves e cada uma tem `ruleKey`
  **e** `resourceKey`.
- **Gate:** validado pela T8 — esta tarefa sozinha não prova nada.
- **Traces:** R4, N2
- ⚠️ `resourceKey` é relativo a **`apps/web`** (`src/lib/...`), não à raiz do monorepo. Errar aqui
  produz uma supressão que não casa nada, com sintoma idêntico ao de erro de sintaxe.
- ⚠️ **Nunca `ruleKey` sem `resourceKey`.** `S2068` global cegaria o projeto para uma senha
  hard-coded real em qualquer arquivo futuro.

---

## T8 — Prova: A/B em projeto virgem no Sonar local

- **What:** subir o Sonar local e escanear a worktree em **dois projetos virgens** — controle (com
  as supressões neutralizadas por `-D` na linha de comando) e tratamento.
- **Where:** `pnpm sonar:up` / `pnpm sonar:scan`
- **Depends on:** T2, T3, T4, T5, T7
- **Done when:** tratamento = **0 hotspots**; controle exibe os que sobraram; **`ncloc` idêntico**
  entre os braços.
- **Gate:** os três números acima, colados no `spec.md`.
- **Traces:** N3, A1, A4
- ⚠️ **Projeto virgem, obrigatoriamente** — reaproveitar projeto local já escaneado não distingue
  "a supressão funcionou" de "já estava resolvido de antes".
- ⚠️ **Sem `ncloc` idêntico o resultado não vale**: "0 hotspots" também é o que se vê quando uma
  exclusão larga demais tira os arquivos da análise.
- ⚠️ `pnpm sonar:down` derruba o projeto inteiro do compose, não só o Sonar.

---

## T9 — Gate de regressão e MR

- **What:** suíte completa, diff de IDs contra T0, e abrir a MR para `develop`.
- **Where:** `apps/web`
- **Depends on:** T8
- **Done when:** zero falha nova; MR aberta citando o A/B da T8 como prova antecipada.
- **Gate:** `pnpm -C apps/web test --testTimeout=20000`
- **Traces:** N1, A6
- ⚠️ Ler por **diff de IDs**, nunca por contagem — o total muda porque esta spec **adiciona**
  testes.

---

## T10 — Medição no `sonarlab` (pós-merge)

- **What:** depois que o CodeBuild do front rodar, medir A1–A4 no remoto.
- **Where:** `https://sonarlab.mjv.com.br`, User Token `squ_`
- **Depends on:** T9 **+ merge + pipeline** (dependência externa, fora do controle da spec)
- **Done when:** `hotspots/search` → `total: 0`; a condição `security_hotspots_reviewed` **sumiu**
  de `project_status`; as outras 14 seguem verdes; `ncloc` estável (±1%).
- **Traces:** A1, A2, A3, A4
- ⚠️ O Sonar analisa a branch que ele chama de `main`, **alimentada por `homolog`** — não por
  `develop`. Merge em `develop` sozinho **não** reanalisa. Reverificar
  `git diff origin/homolog origin/develop -- apps/web` antes de concluir qualquer coisa.
- ⚠️ **O gate seguirá em ERROR** por `coverage` 56% (D1). O sucesso desta spec é *uma condição a
  menos*, não *painel verde*.

---

## Rastreabilidade

| Requisito | Tarefas |
| --- | --- |
| R1 — 0 hotspots | T8, T10 |
| R2 — PRNG via CSPRNG | T1, T2 |
| R3 — ReDoS linear | T3, T4, T5 |
| R4 — supressão estreita | T7 |
| R5 — os 3 com veredito | T6 |
| R6 — sem mudança de comportamento | T2, T3, T4, T5 |
| N1 — sem regressão | T0, T9 |
| N2 — supressão comentada | T7 |
| N3 — A/B com `ncloc` igual | T8 |
