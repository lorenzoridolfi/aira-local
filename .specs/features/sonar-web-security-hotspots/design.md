# Design

Três frentes independentes entre si, mais uma de verificação que depende das três.
A regra do "tudo ou nada" (spec §2) faz da **verificação** a parte crítica: é ela que distingue
"os 19 sumiram" de "18 sumiram e a condição segue idêntica".

```
F1 · PRNG      7 hotspots  →  novo src/lib/random.ts  →  7 call sites
F2 · ReDoS     5 hotspots  →  regex linear + teste de guarda de tempo
F3 · Invertidos 4 hotspots →  sonar-project.properties (e2, e3, e4)
F4 · Os 3 não refutados    →  análise → corrigir (F2) ou suprimir (F3)
                                    ↓
V  · A/B em projeto virgem no Sonar local  →  0 hotspots com ncloc estável
                                    ↓
              merge → pipeline → medição no sonarlab (A1–A3)
```

---

## F1 — Aleatoriedade: um utilitário, sete call sites

### Onde

**Novo `src/lib/random.ts`.** Não estender `src/lib/id.ts`: aquele módulo é sobre *identificadores*
e três dos sete usos (cor da paleta, jitter, taxa de erro do mock) **não são identificadores** —
precisam de um float, e enfiá-los num módulo chamado `id` convidaria alguém a "simplificar" usando
`generateId()`, o que mudaria o comportamento.

`src/lib/id.ts` fica **intacto**. `generateId()` continua sendo a porta de entrada para id.

```ts
/** Float uniforme em [0, 1) a partir do CSPRNG. Substituto direto de Math.random(). */
export function randomUnitFloat(): number {
  const buf = new Uint32Array(1)
  crypto.getRandomValues(buf)
  return buf[0] / 2 ** 32          // 2**32 (não 2**32 - 1): garante < 1
}

/** Sufixo opaco de `length` caracteres hex. Para compor id legível, não para segredo. */
export function randomToken(length = 8): string { … }
```

⚠️ O divisor é `2 ** 32`, não `2 ** 32 - 1`. Com o segundo, o sorteio de `0xFFFFFFFF` devolveria
exatamente `1.0` e `arr[Math.floor(f * arr.length)]` estouraria o índice — um bug raro, difícil de
reproduzir e que só aparece em produção.

### Os sete call sites

| # | Local | Troca |
| :-: | --- | --- |
| 5 | `minimal-tiptap/utils.ts:137` | `randomId()` passa a delegar a `randomToken(9)` — **manter o nome exportado**, é API interna do editor |
| 6 | `SquadCreationChat.tsx:97` | sufixo → `randomToken(4)` |
| 7 | `CreateWorkspaceModal.tsx:300` | sufixo → `randomToken(7)` |
| 8 | `use-knowledge-uploads.ts:172` | sufixo → `randomToken(5)` |
| 9 | `CreateWorkspaceModal.tsx:51` | `randomFrom` → `randomUnitFloat()` |
| 10 | `PersonaGruposProvider.tsx:83` | jitter → `randomUnitFloat()` |
| 11 | `lib/api.ts:93` | `randomUnitFloat() < mockErrorRate()` |

**Preservar os comprimentos** (4, 5, 7, 9): ids aparecem em chave de React e em log. Mudar o
tamanho não quebra nada, mas polui diff e revisão sem ganho.

### Risco a verificar cedo

`crypto.getRandomValues` **em jsdom, sob vitest**. `crypto.randomUUID()` já é usado em código
coberto por teste neste app, o que é forte indício de que o `crypto` global está disponível — mas
`randomUUID` e `getRandomValues` são entradas distintas da mesma API. **Verificar na primeira
tarefa de F1**, não ao final: se faltar, o conserto é um `setup` de teste, e descobrir isso depois
de sete call sites trocados transforma um ajuste em arqueologia.

---

## F2 — ReDoS: matar a ambiguidade, não maquiar o sintoma

A causa dos cinco é sempre a mesma família: **um quantificador cujo alcance se sobrepõe ao do
token seguinte**, o que dá ao motor mais de uma forma de casar o mesmo prefixo. `.+` seguido de um
delimitador que `.` também casa; `\s*\n\s+`, onde `\s` inclui `\n`.

Direção proposta por achado — a forma final sai do teste de equivalência (abaixo):

| # | Hoje | Proposta | Por quê |
| :-: | --- | --- | --- |
| 12 | `/\[.+\]\(.+\)/` | `/\[[^\]\n]+\]\([^)\n]+\)/` | classe negada não se sobrepõe ao delimitador. `\n` explícito **preserva** o comportamento do `.`, que não cruza linha |
| 13 | `/\s+at\s+[^\n]+/g` | `/\sat\s[^\n]+/g` | o `+` nos dois `\s` é redundante para o alvo (`"\n    at foo"`), e é exatamente ele que dá o retrocesso |
| 14 | `/\norchestrator:\s*\n\s+title:…/` | `[ \t]*\n[ \t]+` no lugar de `\s*\n\s+` | tira `\n` de dentro das classes: o `\n` do meio deixa de ter duas origens possíveis |
| 15 | `/data:(…).*,.*/` | `/^data:(…)[^,]*,/` | ancorar + trocar `.*` por classe negada; o `.*` final é descartado (o valor usado é só o grupo 1) |
| 16 | `/\/+$/` | `trimTrailingSlashes()` O(n) em `src/lib/` | mesmo remédio já aplicado a `trimHyphens` em `lib/slugify.ts` numa onda anterior — reusar o padrão do projeto |

### Cada correção nasce com dois testes

1. **Equivalência** — uma tabela de entradas representativas (incluindo os casos de borda: vazio,
   sem delimitador, multi-linha, unicode) produz **saída idêntica** antes e depois. É o que protege
   R6. Escrever a tabela *olhando o regex antigo*, não o novo.
2. **Guarda de tempo** — a entrada de ataque de `n = 8000` roda em **< 100ms**. Sem esse teste a
   correção não tem cadeado: um "simplifica esse regex" futuro reintroduz o quadrático em silêncio.

⚠️ **Agrupar alternância (`S5850`) não conserta ReDoS (`S5852`).** Já foi medido neste projeto:
3462ms antes, 3415ms depois. São dois achados distintos que gostam de aparecer na mesma linha.

---

## F3 — Supressão: por regra **e** por arquivo

O bloco `e1` (`css:S4662`) já existe no `sonar-project.properties` e é o modelo de estilo a seguir —
comentário explicando o porquê, não só o quê.

```properties
sonar.issue.ignore.multicriteria=e1,e2,e3,e4

# e2 — S2068 em password-strength.ts: o literal é `strength = "weak"`, o RÓTULO
#      de força devolvido por validatePassword. Não há senha neste arquivo.
sonar.issue.ignore.multicriteria.e2.ruleKey=typescript:S2068
sonar.issue.ignore.multicriteria.e2.resourceKey=src/lib/password-strength.ts

# e3 — S2068 em ui/copy.ts: "Pedido recebido" e "Senha redefinida" são COPY PT-BR
#      de toast. O detector casa pela proximidade com "password", não pelo valor.
sonar.issue.ignore.multicriteria.e3.ruleKey=typescript:S2068
sonar.issue.ignore.multicriteria.e3.resourceKey=src/lib/ui/copy.ts

# e4 — S1523 em minimal-tiptap/utils.ts: "javascript:" está DENTRO de
#      blockedProtocols e é testada em `blockedProtocols.includes(url.protocol)
#      → return false`. É a guarda que bloqueia o protocolo — o inverso do risco.
sonar.issue.ignore.multicriteria.e4.ruleKey=typescript:S1523
sonar.issue.ignore.multicriteria.e4.resourceKey=src/components/ui/minimal-tiptap/utils.ts
```

**Três restrições de desenho:**

- **`resourceKey` é relativo a `apps/web`** — o scanner roda com o working directory lá. Escrever
  `apps/web/src/...` faz a supressão não casar nada, e o sintoma é indistinguível de "a sintaxe está
  errada".
- **Nunca regra global.** `ruleKey=typescript:S2068` sem `resourceKey` esconderia uma senha
  hard-coded de verdade em qualquer arquivo futuro. O par regra+arquivo é o mínimo que fecha estes
  quatro sem cegar o resto.
- **`e4` não colide com F1/F2** no mesmo arquivo: `minimal-tiptap/utils.ts` também hospeda o
  hotspot #5 (`S2245`, l. 137) e o #15 (`S5852`, l. 190), que serão **corrigidos**. A supressão
  alcança só `S1523`.

---

## F4 — Os três não refutados

Entra na análise de ambiguidade primeiro, medição depois (D3). Cada um termina em F2 (corrigir) ou
F3 (suprimir com a análise registrada no comentário). Suspeita inicial, a confirmar:

- **#17** `\s*\n\s+` — mesma família de #14; a medição provavelmente falhou porque o input de ataque
  precisa satisfazer `- agent:` antes de divergir.
- **#18/#19** `^(.+?)\s*–\s*(.+)$` e `^(\S+)\s*-\s*(\S+.*)$` — ancorados em `^`, o que **limita a
  uma** posição inicial e derruba um fator de `n`. É a explicação mais provável para o tempo
  constante, e é um argumento legítimo de segurança — mas tem de ser escrito, não presumido.

---

## V — Verificação

### Localmente, antes de abrir a MR

**A/B em dois projetos virgens** no SonarQube local (`pnpm sonar:up` / `sonar:scan`):

| Braço | Configuração | Esperado |
| --- | --- | --- |
| controle | `-Dsonar.issue.ignore.multicriteria.e1.ruleKey=css:S9999` (a linha de comando sobrepõe o arquivo, neutralizando as supressões) | os hotspots que sobraram após F1/F2 |
| tratamento | `sonar-project.properties` como está no commit | **0 hotspots** |
| **ambos** | — | **`ncloc` idêntico** |

⚠️ **Projeto virgem, obrigatoriamente.** Reaproveitar um projeto local já escaneado invalida o
teste: achados de ondas anteriores podem estar `RESOLVED` lá, e um scan devolvendo 0 não distingue
"a supressão funcionou" de "já estava resolvido desde antes".

⚠️ **O `ncloc` idêntico é o que dá validade ao braço de tratamento.** Sem ele, "0 hotspots" é
igualmente compatível com "uma exclusão larga demais tirou os arquivos da análise" — e a conclusão
sai errada com aparência de evidência.

### No remoto — o que só dá para verificar depois do merge

A1, A2 e A3 medem o `sonarlab`, que só é reanalisado quando o **CodeBuild do front roda**, e ele lê
**`homolog`**. Ou seja: **a verificação final é pós-merge**, não pré-merge. A MR entrega o A/B local
como prova antecipada; a medição remota é uma tarefa própria, depois do pipeline.

Comandos (User Token `squ_`, Basic com senha vazia):

```bash
curl -u "$TOKEN:" "$BASE/api/hotspots/search?projectKey=Aira-Platform-Dev-Frontend&ps=1"   # A1
curl -u "$TOKEN:" "$BASE/api/qualitygates/project_status?projectKey=…"                     # A2, A3
curl -u "$TOKEN:" "$BASE/api/measures/component?component=…&metricKeys=ncloc"              # A4
```

⚠️ Token de **análise** (`sqp_`/`sqa_`) autentica e lê issues, mas dá **403 em
`/api/hotspots/search`**. Ler hotspot exige **User Token** (`squ_`) — *My Account → Security → User
Token*. "Gerar um token" não basta; o tipo é o que importa.

### O que NÃO serve de prova aqui

`pnpm typecheck` e `pnpm lint`: `apps/web` não tem `strictNullChecks`, e o `lint` está quebrado por
dependência faltando. O gate real é a suíte, lida por **diff de IDs** contra o baseline da T0.
