# Spec — `SquadCatalogProvider` no formato `useFetch` (fim das requisições duplicadas)

**Escopo:** Medium (1 arquivo de produção + 1 arquivo de teste novo; sem backend, sem migration, sem deploy)
**Status:** Implemented — T1–T4 executadas em 2026-07-26. **Não commitado.** UAT manual pendente (ver "Verificação manual").
**Data:** 2026-07-26
**Branch:** `feat/crew-corpus-runtime-db` (branch atual; a mudança é independente do trabalho de corpus)
**Fonte da verdade:** leitura direta do código (`apps/web/src`). Nenhum documento foi usado como base.

---

## Contexto (fatos do código, não suposições)

`SquadCatalogProvider` (`apps/web/src/features/aira-squad/lib/use-squad-catalog.tsx:74-103`) dispara
as quatro leituras do catálogo num `Promise.all` dentro de um `useEffect` cru:

```tsx
Promise.all([
  listExperts(accessToken),          // GET /squad/catalog/experts
  listSquads("all", accessToken),    // GET /squad/catalog/squads?status=all
  getSuggestion(accessToken),        // GET /squad/catalog/suggestion
  getTriageScript(accessToken),      // GET /squad/catalog/triage-script
])
```

O efeito **não tem guarda de chave**: a única proteção é a flag `alive` no cleanup, que descarta a
*resposta* mas não impede a *requisição*. Como `apps/web` roda sob `React.StrictMode`
(`src/main.tsx:10`), o efeito é invocado duas vezes em desenvolvimento → **8 requisições HTTP para 4
endpoints, 2× cada**. É exatamente o sintoma relatado.

O `useFetch` (`src/hooks/use-fetch.ts`) já resolve isso, e o comentário dele diz o porquê
(linhas 18-23): um `fetchedKeyRef` guarda a chave `url::token::invalidateKey` e a linha 39
(`if (fetchedKeyRef.current === key) return;`) aborta o segundo disparo do StrictMode antes da rede —
o ref sobrevive ao remount simulado. A mesma comparação `=== key` nas callbacks descarta resposta
obsoleta, dispensando a flag `alive`.

`useAdminDashboard` (`src/features/admin/hooks/use-admin-dashboard.ts:69-70`) é o consumidor de
referência desse formato: uma `url` constante, uma `mapperFn` que traduz o payload da API na borda, e
o shape canônico `{ data, loading, error }`.

O provider é montado uma única vez, como *layout route*, em `src/App.tsx:109-115`. Consumidores:
`CanvasView`, `TriageView`, `LibraryView` e `creation/SquadCreationChat`.

### Decisões tomadas com o usuário (2026-07-26)

- **D1 — Só front.** "Formato do `useAdminDashboard`" = usar o `useFetch`, **não** criar um endpoint
  agregador. As 4 chamadas continuam existindo e continuam em paralelo (4 efeitos independentes); o
  que acaba é a *repetição*. Nada muda no `api-ai-squad`.
- **D2 — Sem cache entre montagens.** Navegar `/canvas → /canvas/library` continua sem rede (o
  provider é layout route e não desmonta); sair para `/personas` e voltar continua recarregando —
  mesmo comportamento do `useAdminDashboard`, que também não tem cache module-level. Não se
  introduz um mecanismo de cache novo em `apps/web`.

---

## Requisitos

| ID | Requisito | Como se verifica |
|---|---|---|
| **SQCF-1** | Cada um dos 4 endpoints do catálogo é requisitado **no máximo uma vez** por `(url, accessToken, invalidateKey)`. | Teste: montar o provider sob `<React.StrictMode>` com `apiFetch` espionado; esperar exatamente 4 chamadas, uma por path. Hoje são 8. |
| **SQCF-2** | Cada leitura passa pelo `useFetch` (`@/hooks/use-fetch`), com `mapperFn` na borda — mesmo formato do `useAdminDashboard`. | Revisão: o `useEffect` manual e o `Promise.all` deixam de existir no arquivo; nenhum `useState` de dado remanescente. |
| **SQCF-3** | O contrato público `SquadCatalog` (todos os campos de `use-squad-catalog.tsx:33-58`) permanece **idêntico** em nomes e tipos — inclusive `error: Error \| null`. | `tsc` limpo + os dublês existentes em `CanvasView.test.tsx:90-104` e `TriageView.test.tsx:46-67` continuam válidos **sem edição**. |
| **SQCF-4** | `loading` é `true` enquanto **qualquer** das 4 leituras estiver pendente, e `true` (não `false`) enquanto não há `accessToken`. | Teste: sem token → `loading === true` e zero requisições; com 3 de 4 resolvidas → `loading === true`; com as 4 → `false`. |
| **SQCF-5** | `error` fica preenchido quando **qualquer** das 4 falha, com a primeira falha em ordem fixa (experts → squads → suggestion → triageScript). | Teste: fazer o `GET /squad/catalog/squads?status=all` rejeitar; `catalog.error` é `Error` truthy e o estado de erro do `CanvasView` (`CanvasView.tsx:1019-1030`) renderiza. |
| **SQCF-6** | `refresh()` re-dispara as 4 leituras uma vez cada. | Teste: após carga inicial (4 chamadas), chamar `refresh()` → 8 no total, 2 por path. |
| **SQCF-7** | Sugestão ausente (HTTP 204 → `apiFetch` devolve `undefined`) resolve para `suggestion === null`, sem erro. | Teste: `apiFetch` do path `suggestion` resolve `undefined` → `suggestion === null`, `error === null`, `loading === false`. |
| **SQCF-8** | O objeto de contexto (`value`) **não** muda de identidade a cada render do provider quando os dados não mudaram. | Teste: sonda que conta renders de um consumidor; re-render do provider sem mudança de dado não re-renderiza o consumidor / `useMemo` não recomputa. |

### Fora de escopo (explícito)

- **Backend.** Nenhum endpoint agregador, nenhuma mudança em `apps/api-ai-squad`.
- **Cache entre montagens** (D2).
- **`features/aira-squad-legacy/lib/use-squad-catalog.ts`** — hook homônimo, com o mesmo problema
  (`Promise.all` + `useEffect` cru, `use-squad-catalog.ts:101-141`) e um `Promise.all` em fan-out
  por time. Só é consumido pelo `LibraryView` legado, que **não está roteado** em `App.tsx`. Fica
  registrado como dívida, não se mexe agora.
- **`getSquadEditCapability`** (`squad-catalog.ts:65`) — exportado e testado, mas **sem nenhum
  chamador de produção**. Não entra no provider.
- **Refetch por rotação de token.** Quando o `accessToken` muda (refresh), as 4 leituras refazem —
  antes e depois. O `useFetch` tem o token na chave, então o comportamento é o mesmo.

---

## Design (inline — Medium não gera `design.md`)

Quatro `useFetch`, um por endpoint, com um `nonce` compartilhado como `invalidateKey`:

```tsx
const [nonce, setNonce] = useState(0);
const refresh = useCallback(() => setNonce((n) => n + 1), []);

const expertsRes = useFetch<Expert[], Expert[]>("/squad/catalog/experts", identity, nonce);
const squadsRes  = useFetch<CatalogSquad[], CatalogSquad[]>("/squad/catalog/squads?status=all", identity, nonce);
const suggRes    = useFetch<HubSuggestion | null, HubSuggestion | undefined>("/squad/catalog/suggestion", (r) => r ?? null, nonce);
const scriptRes  = useFetch<TriageScript, TriageScript>("/squad/catalog/triage-script", identity, nonce);
```

Quatro pontos que a implementação **precisa** acertar — cada um deles é uma forma silenciosa de
trocar um bug por outro:

1. **Identidade estável das listas vazias.** `useFetch` devolve `data: T | null`. Escrever
   `expertsRes.data ?? []` cria um array novo a cada render, o `useMemo` das linhas 105-131 recomputa
   sempre e o `value` muda de identidade → **todos os consumidores re-renderizam em todo render do
   provider** (regressão, já que hoje o `useState` guarda uma referência estável). Usar constantes
   module-level: `const NO_EXPERTS: Expert[] = []` / `const NO_SQUADS: CatalogSquad[] = []`.
2. **`loading` agregado**, não por-recurso: `expertsRes.loading || squadsRes.loading || suggRes.loading || scriptRes.loading`. Isso preserva o "tudo ou nada" de hoje — o `CanvasView` só sai do skeleton com o catálogo inteiro (`CanvasView.tsx:1012`).
3. **`error` continua `Error`**, não `string`. O `useFetch` devolve `string | null`; o contrato público
   é `Error | null` (SQCF-3). Converter na borda, memoizando por mensagem para não criar um `Error`
   novo a cada render (voltaria ao problema 1).
4. **`mapperFn` inline é seguro** — o `useFetch` deliberadamente não a inclui nas deps do efeito
   (`use-fetch.ts:61`). Não é preciso `useCallback`.

**Endpoints como constantes de módulo**, no lugar das funções de `squad-catalog.ts`: o `useFetch`
chama `apiFetch(url)` direto, então `listExperts`/`listSquads`/`getSuggestion`/`getTriageScript`
deixam de ser usados pelo provider. Elas permanecem exportadas e testadas
(`squad-catalog.test.ts`) — outros módulos importam os *tipos* de lá (`use-triage-agent.ts:24`,
`triage-agent.ts:22`). **Não apagar.**

---

## Riscos

| # | Risco | Mitigação |
|---|---|---|
| R1 | **`apps/web` não tem `strictNullChecks`** — o `tsc` **não** vai apontar um `data` nulo tratado como array. O gate de tipos não prova segurança de null aqui. | Todo acesso a `data` passa por constante vazia explícita (design §1); os testes de SQCF-4/SQCF-7 cobrem o caminho nulo, não o compilador. |
| R2 | Os dublês de `useSquadCatalog` em `CanvasView.test.tsx` e `TriageView.test.tsx` são objetos literais que não são checados contra a interface — se o contrato mudar, eles quebram **em silêncio** (mesma armadilha já vista nos dublês de provider do `api-ai-squad`). | SQCF-3 congela o contrato; o gate exige as duas suítes verdes **sem edição** nesses arquivos. Editar um dublê é sinal de que o contrato mudou. |
| R3 | O ganho principal (8→4) só é observável sob StrictMode, ou seja, em dev. Em produção o efeito roda uma vez e o número já era 4. | O teste de SQCF-1 monta explicitamente sob `<React.StrictMode>` — sem isso o critério passa por acaso, provando nada. |
| R4 | Trocar `useState` por `useFetch` muda **quando** cada pedaço chega: hoje os 4 estados são setados juntos; depois, cada um chega no seu tempo. Um consumidor que leia `squads` antes de `triageScript` pode ver estado parcial. | `loading` agregado (design §2) mantém o "tudo ou nada" para quem respeita o flag. `TriageView` e `LibraryView` devem ser lidos na execução para confirmar que nenhum deles ignora `loading`. |

---

## Tarefas

| ID | O quê | Onde | Feito quando |
|---|---|---|---|
| **T1** | Reescrever o provider com 4 `useFetch`, constantes de path, constantes vazias estáveis, `loading` agregado e `error` memoizado. Remover `useEffect`/`Promise.all`/`useState` de dados. | `apps/web/src/features/aira-squad/lib/use-squad-catalog.tsx` | SQCF-2, SQCF-3, SQCF-4, SQCF-5, SQCF-7; `tsc` limpo. |
| **T2** | Ler `TriageView.tsx:83+` e `LibraryView.tsx:93+` e confirmar que ambos respeitam `catalog.loading` antes de usar os dados (R4). Corrigir apenas se houver leitura de estado parcial. | `apps/web/src/features/aira-squad/` | Confirmação registrada; nenhuma mudança, ou mudança mínima justificada. |
| **T3** | Criar a suíte do provider: contagem de requisições sob `<React.StrictMode>` (SQCF-1), `refresh` (SQCF-6), sem-token (SQCF-4), 204 da sugestão (SQCF-7), falha parcial (SQCF-5), estabilidade de identidade (SQCF-8). Espionar `apiFetch` e `useAuth`. | `apps/web/src/features/aira-squad/lib/use-squad-catalog.test.tsx` (novo) | Todos os 6 casos verdes; o caso SQCF-1 **falha** se rodado contra o código antigo (verificar com `git stash`). |
| **T4** | Gate: `pnpm --filter web test` e `pnpm --filter web exec tsc --noEmit`. | `apps/web` | Suíte verde ou **exatamente** as mesmas falhas pré-existentes (comparar por **ID de teste**, não por contagem); `tsc` com 0 erros. |

**Ordem:** T1 → T2 → T3 → T4. Sequencial, sem `[P]` — T3 depende do contrato final de T1 e a
sobreposição não compensa em 2 arquivos.

**Nota sobre o gate (T4):** `pnpm lint` está quebrado em `apps/web` (eslint ausente) e **não** entra
no gate. A suíte de `apps/web` tem falhas pré-existentes conhecidas; o critério é *o mesmo conjunto
de IDs*, nunca "o mesmo número".

---

## Execução — o que aconteceu (2026-07-26)

**T1** feita como desenhada. **T2** não exigiu mudança: `TriageView.tsx:128` e `LibraryView.tsx:176`
já fazem gate em `catalog.loading`, e o `useTriageAgent` não tem nenhum `useEffect` (é só
`useMemo`/`useCallback`/`useReducer`, disparado por chamada explícita) — dado parcial nunca é
consumido. R4 fechado por leitura, não por suposição.

**O R3 materializou-se, e de uma forma que o gate quase não pegou.** A primeira versão da suíte
montava o provider com `renderHook(..., { wrapper })`, com `<StrictMode>` dentro do wrapper. Os 8
casos ficaram verdes — **e continuaram verdes rodando contra o código ANTIGO**, que é exatamente o
que o passo de mutação da T3 existe para detectar. Medindo o helper diretamente (matriz
`render` × `renderHook` × componente simples × provider):

| montagem | invocações do efeito sob `<StrictMode>` |
|---|---|
| `render(<StrictMode><C/></StrictMode>)` | **2** (igual ao browser) |
| `renderHook(hook, { wrapper: StrictMode })` | **1** |

Ou seja: `renderHook` com wrapper **não reproduz o double-invoke do StrictMode**. O critério SQCF-1
media 4 chamadas nos dois códigos porque o efeito só rodava uma vez — verde provando nada. A suíte
foi reescrita com `render()` + componente-sonda; contra o código antigo ela passa a falhar com
`experts foi pedido 2x` e `expected 4 times, but got 8 times`, e contra o novo fica verde.
Está registrado como aviso no topo do arquivo de teste, porque a troca de helper é uma edição
inocente que reabre o buraco em silêncio.

**Resultado do gate (T4):**

- Suíte nova: **8/8 verdes** no código novo; **3 falham** no código antigo (SQCF-1, SQCF-4, SQCF-6).
- `pnpm exec tsc --noEmit`: **0 erros**.
- Suíte completa (`948` testes): sem regressão. O conjunto de IDs que falham com a mudança é
  **subconjunto** do baseline em `HEAD`. Os IDs que oscilaram (`aira-squad-legacy/LibraryView.test.tsx`,
  `tenants/CreateTenantModal.test.tsx`) são **flaky por timeout sob carga**, provado de duas formas:
  passam 23/23 em isolamento com e sem a mudança, e **duas rodadas idênticas do mesmo código**
  diferem exatamente nesses IDs. Comparar por contagem aqui teria dado falso positivo de regressão
  (18 vs 14) — a comparação por ID é o que sustenta a conclusão.
- Dublês de `CanvasView.test.tsx` e `TriageView.test.tsx`: **não editados** (SQCF-3 satisfeito).

---

## Verificação manual (pendente, pós-T4)

Abrir `/canvas` com o DevTools na aba Network filtrando `catalog`: hoje aparecem 8 linhas
(`experts`, `squads`, `suggestion`, `triage-script`, cada uma duas vezes); depois, 4.
