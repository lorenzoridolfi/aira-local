# 025 — Home do `mjv-admin` sem cliente: a órbita das Personas, sem "Rodar pesquisa"

**Data:** 2026-09-22 · **Modo:** quick (3 arquivos) · **Status:** feito, não commitado

## Pedido

> "Quando o usuário `mjv-admin` se logar, o sistema DEVE apresentar a página home com
> 'Conheça seu público e teste conceitos' e sem o botão 'Rodar Pesquisa'."

## Sintoma

O `mjv-admin` logava e caía na home dos especialistas (avatares + barra "Qual desafio vamos
trabalhar?"), que é a entrada do AI Squad. Não é uma home de administrador: o primeiro passo
dele é escolher um cliente em "Clientes", e a sidebar já refletia isso desde 21/09 — as três
tools somem do menu enquanto ele não escolhe (regra 9).

## Causa

Não era defeito: era lacuna **registrada** no próprio doc, no fim da regra 9 de
`feature-flags-tools.md`:

> "A **home** não muda com isto: ela lê `useCanUseFeature`, que segue com o escape, então o
> `mjv-admin` sem cliente continua vendo a home dos especialistas."

A `HomeView` decide entre as duas homes por `useCanUseFeature('ai_squad')`, e esse hook tem um
**escape deliberado** (`CLIENT_TOOLS`, `AuthProvider.tsx:477-479`): `mjv-*` sem cliente vê
**tudo ligado**. O escape existe porque todo `@mjv.com.br` nasce com `workspaces: false` na
baseline do api-app — sem ele, o MJV ficava sem caminho até as telas "Escolha um cliente".
Logo, o `mjv-admin` nunca podia cair no ramo da órbita.

## Decisões do usuário (22/09/2026)

| Pergunta | Decisão | Por quê |
|---|---|---|
| Vale para todo `mjv-admin` ou só sem cliente escolhido? | **só sem cliente** | é o recorte da regra 9; a tabela dela promete que **com** cliente valem `tools_enabled` e o plano DELE. Escolher o cliente é a saída |
| A barra "Pergunte algo à Aira" do rodapé fica? | **some** | a regra 10 já tirou "Novo chat" do menu desse mesmo usuário; manter a barra devolveria o chat por outra porta |

## Mudança

Duas linhas de comportamento em `HomeView.tsx`, com o predicado **reutilizado**:

```diff
+ const { deferred: semClienteEscolhido } = useTenantScope();
- const canUseAiSquad  = useCanUseFeature("ai_squad");
+ const canUseAiSquad  = useCanUseFeature("ai_squad") && !semClienteEscolhido;
- const canUsePersonas = useCanUseFeature("personas_sinteticas");
+ const canUsePersonas = useCanUseFeature("personas_sinteticas") && !semClienteEscolhido;
```

`useTenantScope().deferred` (`TenantProvider.tsx:126`) **já é** `isMjvAdmin &&
currentTenantId === null`, documentado como "o cliente ainda não foi escolhido por quem
PRECISA escolher — o `mjv-admin`". Usá-lo evita a **terceira cópia** do predicado: a primeira
está inline no `AppSidebarMVP` (`semClienteEscolhido`, linha 81), a segunda é o próprio
`deferred`.

**O recorte é de TELA, não de acesso.** Nada foi tocado no `useCanUseFeature` — mexer nele
fecharia as rotas junto (`RequireFeature`) e levaria embora as telas `SelectCustomerState`,
que moram **dentro** dessas rotas e são justamente a saída. É o defeito que o `66ea6602` já
pagou uma vez, e que os comentários do `AuthProvider` e do `AppSidebarMVP` descrevem.

## Resultado na tela

| | `mjv-admin` sem cliente | `mjv-admin` com cliente |
|---|---|---|
| "Conheça seu público e teste conceitos" + apoio | ✅ aparece | segue as flags do cliente |
| órbita de avatares (`HomeHeroOrbit`) | ✅ aparece | idem |
| botão "Rodar pesquisa" | ❌ não | idem |
| barra "Pergunte algo à Aira" | ❌ não | idem |
| home dos especialistas | ❌ não | ✅ com `ai_squad` ligada |

`mjv-member`, `customer-admin` e `customer-member` **não mudam**: o `deferred` é só do
`mjv-admin` ("Não amplie", diz o comentário do hook).

## Arquivos

- `apps/web/src/features/home/HomeView.tsx` — o recorte (+ o racional no comentário)
- `apps/web/src/features/home/HomeView.test.tsx` — mock de `@/providers/TenantProvider`
  (mesma superfície de `App.routes.test.tsx:54-58`) + 6 casos
- `feature-flags-tools.md` — regras 7 e 9 passam a descrever o código (como o `58f43897` fez
  com a regra 7)

## Verificação

`HomeView.test.tsx` 15 → 21 (+6) · `features/home` + `providers` + `components/shared` +
`layouts` + `App.routes`: **371 passed em 33 arquivos** · `tsc --noEmit` e `tsc -b` limpos.

A suíte **completa** do web não foi rodada (interrompida pelo usuário). O recorte tocado é o
das 33 áreas acima.

## Armadilha evitada

O `HomeView.test.tsx` mocka `@/providers/AuthProvider` **parcialmente** (só
`useCanUseFeature`). Se o recorte tivesse vindo de um `useIsMjvAdmin` do mesmo módulo, o mock
não o exportaria e os 15 testes existentes quebrariam — ou, pior, um mock permissivo os
deixaria verdes sem provar nada. O caso "com cliente escolhido, a home volta a ser a dos
especialistas" é o que impede um recorte por **role** (em vez de por **cliente**) passar verde.
