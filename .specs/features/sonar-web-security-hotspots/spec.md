# Zerar os 19 security hotspots do `apps/web` no SonarQube

**Projeto Sonar:** `Aira-Platform-Dev-Frontend` · `https://sonarlab.mjv.com.br`
**Branch:** `fix/sonar-web-security-hotspots` (worktree `/Users/user/Projetos/Aira/wt-sonar-web-hotspots`, a partir de `origin/develop` = `218daeec`)
**Escopo:** Large · Medido em 2026-08-03 com *User Token* (`squ_`)

---

## 1. Problema

A condição `security_hotspots_reviewed` do quality gate exige **100%** e está em **0,0%**: os
**19 hotspots do projeto estão todos em `TO_REVIEW`**, nenhum classificado.

Retrato do gate medido hoje (`/api/qualitygates/project_status`) — **14 das 16 condições verdes**:

| Condição | Limite | Atual | |
| --- | :-: | ---: | :-: |
| `security_hotspots_reviewed` | ≥ 100% | **0,0%** | ❌ **escopo desta spec** |
| `coverage` | ≥ 80% | **56,0%** | ❌ fora do escopo (D1) |
| as outras 14 | — | — | ✅ |

⚠️ **Zerar os hotspots NÃO deixa o gate verde.** `coverage` continua reprovando. O resultado
verificável desta spec é *uma condição a menos em ERROR*, não *gate OK*. Ver D1 em `context.md`.

### O que fecha esta condição — e o que não fecha

**Medido hoje, com o User Token do usuário:** `GET /api/hotspots/show` devolve
**`canChangeStatus: false`**. Classificar hotspot no painel exige *Administer Security Hotspots*,
permissão que a conta não tem. **O caminho do painel está fechado** — e é o caminho que a intuição
sugere primeiro.

Restam dois caminhos, e **os dois são commit neste repositório**:

1. **Corrigir o código** — o hotspot deixa de existir.
2. **Suprimir por `sonar.issue.ignore.multicriteria`** — já medido que a propriedade **alcança
   hotspot**, não só issue (A/B em projeto virgem, `ncloc` idêntico entre braços).

E o corolário que define o critério de aceite: **com zero hotspots a métrica
`security_hotspots_reviewed` fica AUSENTE** — não vira `100`, não vira `0`. Métrica ausente ⇒ a
condição **nem aparece** em `project_status` e o gate deixa de reprovar por ela.

---

## 2. Consequência: a entrega é TUDO OU NADA

Este é o ponto mais importante da spec, e o mais fácil de errar.

A métrica só desaparece com **zero** hotspots. **Se sobrar 1**, a métrica volta a existir, vale
`0.0%` (o hotspot restante segue `TO_REVIEW`, e classificar é o caminho fechado) e a condição
**volta a ERROR exatamente como hoje**.

⇒ Corrigir 18 dos 19 tem **o mesmo efeito no gate que corrigir zero**. Não existe entrega parcial
que melhore a condição. Nenhum hotspot pode ficar "em aberto para depois".

---

## 3. Inventário — os 19, com veredito

Levantado por `GET /api/hotspots/search?projectKey=Aira-Platform-Dev-Frontend` (19/19, todos
`TO_REVIEW`) e julgado lendo cada trecho no código da worktree.

Composição: `typescript:S5852` ×8 (ReDoS) · `S2245` ×7 (PRNG) · `S2068` ×3 · `S1523` ×1.
Probabilidade atribuída pelo Sonar: 16 MEDIUM, 3 HIGH.

### 3.1 SUPRIMIR — 4 achados em que o Sonar leu o código ao contrário (R4)

Os 3 de probabilidade **HIGH** do projeto estão todos aqui. Severidade alta não sobreviveu à
leitura do código — não classificar hotspot por severidade sem abrir o arquivo.

| # | Regra | Local | O que o Sonar viu | O que o código faz |
| :-: | --- | --- | --- | --- |
| 1 | `S2068` | `src/lib/password-strength.ts:30` | "senha hard-coded" | `let strength: PasswordStrength = "weak"` — é o **rótulo de força**, valor de enum |
| 2 | `S2068` | `src/lib/ui/copy.ts:55` | "senha hard-coded" | `passwordReset: "Pedido recebido"` — **copy PT-BR de UI** |
| 3 | `S2068` | `src/lib/ui/copy.ts:56` | "senha hard-coded" | `passwordChanged: "Senha redefinida"` — **copy PT-BR de UI** |
| 4 | `S1523` | `src/components/ui/minimal-tiptap/utils.ts:78` | "`javascript:` é forma de eval" | a string está **dentro de `blockedProtocols`** (l. 77-84), testada em `blockedProtocols.includes(url.protocol) → return false`. É a **guarda**, é o inverso do risco |

Corrigir qualquer um dos 4 significaria distorcer código correto para escapar do detector.

### 3.2 CORRIGIR — 7 PRNG (`S2245`)

**Nenhum é criptográfico** — nenhum protege sessão, token, senha ou segredo.

Mas o argumento para corrigir não é o hotspot: **`crypto.randomUUID()` já é a convenção deste
projeto.** Existe `src/lib/id.ts` (`generateId()`), importado por 6 arquivos, mais 7 chamadas
diretas a `crypto.randomUUID()` no `src`. Os 7 `Math.random()` abaixo são os **retardatários da
migração**, não o padrão vigente. Um deles (`PersonaGruposProvider`) usa `crypto.randomUUID()` na
linha 49 e `Math.random()` na 83 — o mesmo arquivo, os dois estilos.

| # | Local | Uso | Substituto |
| :-: | --- | --- | --- |
| 5 | `minimal-tiptap/utils.ts:137` | `randomId()` — sufixo base36 | token via CSPRNG |
| 6 | `aira-squad/creation/SquadCreationChat.tsx:97` | sufixo do id do squad | token via CSPRNG |
| 7 | `workspaces/components/CreateWorkspaceModal.tsx:300` | id de upload | token via CSPRNG |
| 8 | `workspaces/hooks/use-knowledge-uploads.ts:172` | id de upload | token via CSPRNG |
| 9 | `workspaces/components/CreateWorkspaceModal.tsx:51` | `randomFrom` — escolhe cor da paleta | float via CSPRNG |
| 10 | `providers/PersonaGruposProvider.tsx:83` | **jitter** do backoff de reconexão | float via CSPRNG |
| 11 | `lib/api.ts:93` | taxa de erro simulada da **camada de mock** (QA) | float via CSPRNG |

⚠️ 9, 10 e 11 **não são identificadores** — trocar por `randomUUID()` mudaria o comportamento.
Precisam de um float em `[0,1)`. Ver `design.md`.

⚠️ 10 é jitter de backoff: `Math.random()` é tecnicamente adequado ali. A troca é por
**uniformidade e para zerar a condição**, não por correção de falha — e é neutra em comportamento.

### 3.3 CORRIGIR — 5 ReDoS com super-linearidade MEDIDA (`S5852`)

Medido com Node 24.15, input de ataque construído para **não** casar (a armadilha: se o input
começa pelo caractere repetido o motor casa no offset 0 e sai de imediato, e o regex *parece*
linear). Dobrar `n` **quadruplica** o tempo nos 5 — assinatura de custo quadrático:

| # | Local | Regex | n=1000 | n=2000 | n=4000 | n=8000 |
| :-: | --- | --- | ---: | ---: | ---: | ---: |
| 12 | `minimal-tiptap/extensions/markdown-paste/markdown-paste.ts:13` | `/\[.+\]\(.+\)/` | 2,7ms | 10,0ms | 40,5ms | **155,5ms** |
| 13 | `admin/hooks/use-tenant-overview.ts:45` | `/\s+at\s+[^\n]+/g` | 2,0ms | 5,1ms | 19,6ms | **89,1ms** |
| 14 | `aira-squad/lib/squad-zip-parser.ts:59` | `/\norchestrator:\s*\n\s+title:…/` | 1,3ms | 4,7ms | 16,7ms | **78,8ms** |
| 15 | `minimal-tiptap/utils.ts:190` | `/data:([a-zA-Z0-9]+\/[a-zA-Z0-9-.+]+).*,.*/` | 1,4ms | 6,1ms | 17,5ms | **74,1ms** |
| 16 | `settings/hooks/use-settings-navigation.ts:194` | `/\/+$/` | 1,2ms | 3,3ms | 13,9ms | **52,8ms** |

**A super-linearidade é real; o impacto é baixo.** Os 5 rodam **no navegador do próprio usuário**,
sobre conteúdo que ele mesmo colou (12, 15), enviou (14), ou sobre a URL da própria aba (16). Não há
serviço a derrubar — o pior caso é travar a aba de quem forneceu a entrada. O único com origem
semi-externa é **13**, que sanitiza mensagem de erro **vinda do backend**.

Isso rebaixa a urgência, **não** o veredito: são correções baratas, e a regra do "tudo ou nada"
(§2) obriga a tratar todos de qualquer forma.

### 3.4 INVESTIGAR — 3 ReDoS não refutados (`S5852`)

Estes **não reagiram** ao meu input de ataque (0,0–0,1ms em todos os `n`). Isso **não prova que são
seguros** — prova que eu não encontrei o input que os explora. A distinção é obrigatória: já houve
neste projeto uma classificação *Safe* emitida com aparência de evidência a partir de uma medição
mal construída.

| # | Local | Regex |
| :-: | --- | --- |
| 17 | `aira-squad/lib/squad-zip-parser.ts:70` | `/- agent:\s*(\S+)\s*\n\s+role:\s*(\S+)/g` |
| 18 | `research/lib/chip-parsers.ts:75` | `/^(.+?)\s*–\s*(.+)$/` |
| 19 | `research/lib/chip-parsers.ts:75` | `/^(\S+)\s*-\s*(\S+.*)$/` |

18 e 19 são **duas regexes na mesma linha 75** — daí dois hotspots apontando para o mesmo `:75`.

Por §2, os 3 têm de terminar resolvidos: ou com super-linearidade demonstrada (→ corrigir) ou com
ambiguidade de quantificador analisada e descartada (→ suprimir com a análise registrada).

---

## 4. Requisitos

### Funcionais

| ID | Requisito |
| --- | --- |
| **R1** | O projeto `Aira-Platform-Dev-Frontend` termina com **0 hotspots** — verificado por `hotspots/search`, não por inspeção visual do painel |
| **R2** | Os 7 `S2245` deixam de usar `Math.random()`, passando por um utilitário central baseado em `crypto.getRandomValues`/`randomUUID` |
| **R3** | Os 5 ReDoS medidos (§3.3) passam a ter custo **linear**, comprovado pela mesma bateria de medição que os condenou |
| **R4** | Os 4 falsos positivos invertidos (§3.1) são suprimidos por `sonar.issue.ignore.multicriteria`, **por regra + `resourceKey` do arquivo específico** — nunca por regra global |
| **R5** | Os 3 de §3.4 terminam com veredito escrito e fundamentado — corrigidos ou suprimidos, nenhum em aberto |
| **R6** | Nenhuma mudança de comportamento observável: ids seguem únicos, o jitter segue em `[0, BACKOFF_JITTER_MS)`, a taxa de erro do mock segue obedecendo `mockErrorRate()`, e os parsers seguem devolvendo os mesmos valores |

### Não-funcionais

| ID | Requisito |
| --- | --- |
| **N1** | A suíte do `apps/web` termina sem falha nova, lida por **diff de IDs de teste** contra o baseline medido na T0 — nunca por contagem (ver §6) |
| **N2** | Toda supressão nova em `sonar-project.properties` carrega comentário com o **porquê** e o trecho de código que a justifica, no estilo do bloco `e1` já existente |
| **N3** | A prova de que a supressão funcionou vem de **A/B em projeto virgem** no Sonar local, com `ncloc` idêntico entre os braços |

### Fora de escopo

- **`coverage` 56% → 80%** (D1). O gate seguirá em ERROR por esta condição.
- Reintroduzir `sonar.qualitygate.wait` no CI — a nota no `sonar-project.properties` prevê o retorno
  para outra onda; reintroduzir agora **derrubaria o deploy do front** enquanto `coverage` reprova.
- Os 599 LOW / 629 code smells — não tocam nenhuma condição do gate.

---

## 5. Critérios de aceite

| ID | Critério | Como verificar |
| --- | --- | --- |
| **A1** | 0 hotspots no projeto remoto | `GET /api/hotspots/search?projectKey=…&ps=1` → `paging.total == 0` |
| **A2** | A condição `security_hotspots_reviewed` **sumiu** da lista | `GET /api/qualitygates/project_status` → nenhuma condição com esse `metricKey` |
| **A3** | O gate não regrediu nas outras 14 | mesma resposta: só `coverage` em ERROR |
| **A4** | `ncloc` estável (±1%) | prova de que os arquivos continuam **analisados** — sem isso, "0 hotspots" é compatível com "o código não foi lido" |
| **A5** | Os 5 ReDoS ficaram lineares | rodar `redos.mjs` na versão corrigida: tempo cresce ~2× ao dobrar `n`, não 4× |
| **A6** | Suíte sem falha nova | diff de IDs contra o baseline da T0 |

⚠️ **A4 é o que dá validade a A1.** Sem `ncloc` estável, zero hotspots pode significar apenas que
uma exclusão larga demais tirou os arquivos da análise.

---

## 5.1 RESULTADO MEDIDO (execução de 2026-08-03)

### A/B em projetos virgens no Sonar local (T8) — N3, A1, A4

Scanner invocado direto sobre a worktree (o serviço do compose monta o checkout
**principal**, e mediria a árvore errada):

| Braço | Configuração | hotspots | `ncloc` | `files` |
| --- | --- | ---: | ---: | ---: |
| `AB-Controle-Hotspots` | supressões neutralizadas por `-D` | **6** | 67.693 | 481 |
| `AB-Tratamento-Hotspots` | `sonar-project.properties` do commit | **0** | 67.693 | 481 |

⭐ **O braço de controle é o que prova a correção de código.** Nele as supressões estão
**desligadas**, e ainda assim os 13 hotspots corrigidos não aparecem — eles sumiram porque o código
mudou, não porque foram escondidos. Os 6 que restam no controle são exatamente os previstos:

```
typescript:S2068   src/lib/password-strength.ts:30
typescript:S2068   src/lib/ui/copy.ts:55
typescript:S2068   src/lib/ui/copy.ts:56
typescript:S1523   src/components/ui/minimal-tiptap/utils.ts:79
typescript:S5852   src/features/research/lib/chip-parsers.ts:75   (×2, as duas regexes da linha)
```

⭐ **`ncloc` e `files` idênticos entre os braços** (67.693 / 481) — sem isso, "0 hotspots" seria
igualmente compatível com "os arquivos saíram da análise", e A1 não valeria nada.

### Suíte (T0 → T9) — N1, A6

| | arquivos | testes | falhas |
| --- | ---: | ---: | ---: |
| baseline (T0) | 180 | 1.431 | **0** |
| final (T9) | 182 | 1.484 | **0** |

**Zero IDs do baseline sumiram**; os 53 novos são 13 de `random.test.ts` + 40 de
`redos-guards.test.ts`.

### Reclassificação de #17 — a T6 mudou o veredito

`squad-zip-parser.ts:70` estava em §3.4 como "não refutado" e **passou para corrigido**: com o input
de ataque certo (`- agent:x` + `\n`×n, em vez do que eu havia usado) ele leva **384ms a n=16.000**,
com o dobro de `n` quadruplicando o tempo. Confirma D3 na prática — "não reagiu ao meu input" nunca
foi veredito de seguro.

**#18 e #19 seguem lineares** a n = 64.000 (0,0–0,6ms) e são ancorados em `^`, o que limita o motor a
uma única posição de partida. Suprimidos com essa análise registrada (bloco `e5`).

### Placar final: 13 corrigidos, 6 suprimidos

| Regra | Corrigidos | Suprimidos |
| --- | ---: | ---: |
| `S2245` (PRNG) | 7 | 0 |
| `S5852` (ReDoS) | **6** | 2 |
| `S2068` | 0 | 3 |
| `S1523` | 0 | 1 |
| **total** | **13** | **6** |

Ganhos medidos nos 6 ReDoS corrigidos (entrada de ataque, antes → depois):
880ms → 0,2ms · 384ms → 0,7ms · 327ms → 0,1ms · 155ms → 0,0ms · 89ms → <0,1ms · 79ms → 0,2ms.

---

## 6. Armadilhas conhecidas (custam horas se ignoradas)

1. **`TESTING.md` está desatualizado para o `web`**: diz *136 arquivos / 788 testes*; a suíte real
   cresceu muito desde então. **Medir o baseline na T0**, não confiar no documento.
2. **Gate lido por diff de IDs, nunca por contagem.**
3. **`aira-squad-legacy/LibraryView.test.tsx` é flaky sob carga** e parece regressão: estoura o
   `testTimeout` default de 5s, derrubando testes *diferentes* a cada execução. Antes de acusar
   qualquer mudança desta spec, reexecutar com `--testTimeout=20000`.
4. **`typecheck` e `lint` não servem de prova** neste app — `apps/web` não tem `strictNullChecks`, e
   o `pnpm lint` está quebrado por falta de dependência.
5. **O Sonar local não prova supressão em projeto já escaneado** — achados de ondas anteriores podem
   estar `RESOLVED` lá, e um scan dando 0 não prova nada. Usar **projeto virgem** (N3).
6. **Os caminhos do `sonar-project.properties` são relativos a `apps/web`** — o scanner roda com o
   working directory nessa pasta. `resourceKey` é `src/lib/…`, não `apps/web/src/lib/…`.
7. **A branch que o Sonar chama de `main` é alimentada por `homolog`.** Verificado hoje:
   `git diff origin/homolog origin/develop -- apps/web` é **vazio**, então os achados valem contra
   esta worktree. Reverificar antes do merge.
