# Agentes do Squad Studio sem mock — Design

**Spec**: `.specs/features/studio-agentes-sem-mock/spec.md`
**Decisões**: `.specs/features/studio-agentes-sem-mock/context.md` (D-1 a D-4)
**Status**: Draft — aguardando aprovação
**Data**: 2026-09-28

---

## Achados da pesquisa que mudam o desenho

Quatro coisas apareceram na leitura do código e não estavam na spec. Três delas
(F-1, F-2, F-4) causariam defeito silencioso se descobertas só na implementação.

### F-1 — O `alembic/versions` tem DOIS heads nesta branch 🔴

Grafo conferido arquivo a arquivo (13 revisões) e cruzado com o git:

```
c9f2a7d31b04  (tenant e autoria)
├── a7c3e9f1b2d4  ← JÁ EM develop (6b4ccb2b)
│                   arquivamento de expert, method, dossier, squad
│                   + source_path anulável em expert/method/dossier_version
└── d1a4b7e92c05  ← só nesta branch (407c5858)
    └── e3c6d9a15b28   ← só nesta branch (be3ceec9)
        └── f2b8c5a91d47  ← só nesta branch (be3ceec9)
```

**Como aconteceu**: `be3ceec9` (dossiês) veio **antes** de `08aa9012` (merge de develop). A
entrega de dossiês empilhou sobre `d1a4b7e92c05`, que era o head da branch na época — a
`tasks.md` dela registra `alembic heads` = um head, `d1a4b7e92c05`. O merge trouxe
`a7c3e9f1b2d4`, que declara substituir `d1a4b7e92c05`, e o fork nasceu aí. É o R-2 da spec
`squad-v3-crud-ai-crew` concretizado.

#### Comparação operação por operação

| operação | `a7c3` (develop) | cadeia da branch | colisão |
|---|---|---|---|
| `expert.archived_at/by` + `ix_expert_ativo` | ✅ | ✅ `d1a4` | 🔴 coluna e índice duplicados |
| `dossier.archived_at/by` + `ix_dossier_ativo` | ✅ | ✅ `e3c6` | 🔴 duplicados |
| `method.archived_at/by` + índice | ✅ | ❌ | só develop |
| `squad.archived_at/by` + índice | ✅ | ❌ | só develop |
| `dossier_slice.archived_at/by` + `ix_dossier_slice_ativa` | ❌ | ✅ `e3c6` | **só a branch** |
| `expert_version.source_path` anulável | ✅ | ❌ | só develop |
| `method_version.source_path` anulável | ✅ | ❌ | só develop |
| `dossier_version.source_path` anulável | ✅ | ✅ `f2b8` | 🟢 inócuo (`DROP NOT NULL` repetido é no-op) |

Duas conclusões:

1. **As cadeias não são alternativas.** Cada uma tem algo que a outra não tem. Sem
   `dossier_slice.archived_at` o CRUD de dossiês quebra (`writer.py:1196`); sem `a7c3`,
   faltam `method`, `squad` e dois `source_path`.
2. **`alembic merge` sozinho não resolve.** Num banco novo o Alembic executa os dois ramos
   antes do merge, e os `ADD COLUMN` duplicados estouram. Merge exigiria guardas de
   idempotência — estilo que nenhuma migration deste repositório usa.

#### Decisão: caminho A — rebase-squash sobre `a7c3e9f1b2d4`

Escolhido pelo usuário em 28/09. Alternativas recusadas: revisão de merge com guardas
(introduz precedente de migration condicional) e reverter a cadeia de dossiês (mexe em
trabalho concluído por outra entrega).

O plano:

| revisão | destino |
|---|---|
| `d1a4b7e92c05` | **apagada** — `a7c3` declara substituí-la, e a D-1 da spec da v3 já decidiu isso |
| `e3c6d9a15b28` | **reescrita**: `down_revision` = `a7c3e9f1b2d4`, e o corpo guarda **só** `dossier_slice` (as partes de `dossier` já estão em `a7c3`) |
| `f2b8c5a91d47` | **apagada** — vira redundante: `a7c3` já torna `dossier_version.source_path` anulável |

Cadeia resultante, linear:
`c9f2a7d31b04 → a7c3e9f1b2d4 → <e3c6 reescrita: dossier_slice arquivável> → <esta entrega: 3 colunas>`

⚠ **Pré-condição não verificada**: se algum ambiente compartilhado já aplicou a cadeia da
branch, o rebase precisa vir com migration de reparo. Conferir com `alembic current` antes
de tocar em arquivo — é o primeiro passo da T-B1.

### F-2 — O `PUT` apagaria campos que o front não modela 🔴

`AgentCorpo` tem quatro campos que `StudioAgent` **não tem**: `uses_methods`,
`uses_dossiers`, `uses_datasets` (bool, default `False`) e `default_knowledge` (lista,
default `[]`). Como o `PUT` é substituição total e o pydantic preenche o default quando a
chave falta, **todo salvamento pela tela zeraria os quatro em silêncio**.

**Desenho que resolve**: `agent-ficha-v3.ts` guarda a **ficha crua** recebida do servidor e
o corpo do `PUT` nasce dela (`{...fichaCrua, ...oQueAFichaEditou}`). Nenhum campo não
modelado é inventado nem perdido. É a mesma razão pela qual o teste
`test_pg_routes_v3_agents.py:101-108` afirma que `GET` → `PUT` sem mexer devolve
`inalterado`.

### F-3 — 8 avatares da biblioteca apontam para arquivos inexistentes 🟡

`AVATAR_LIBRARY` (`expert-avatar.ts:76-86`) soma 49 entradas de `MOCK_EXPERTS_ALL` com 8 de
`SO_NO_ACERVO` — estas últimas digitadas à mão, com o comentário afirmando que as artes
foram copiadas para `public/`. **Não foram**: `git ls-files` conta 98 arquivos
(49 avatares + 49 corpos, correspondência 1:1), e nenhum dos 8 slugs de `SO_NO_ACERVO`
está entre eles. Hoje o diálogo de avatares anuncia 57 artes e renderiza **8 imagens
quebradas**, nas duas vistas.

Ou seja: trocar o mock por um manifesto derivado dos arquivos **também corrige um bug
visível**.

### F-4 — O 409 da v3 tem contrato DIFERENTE do 409 dos dossiês 🔴

As duas famílias de rota recusam a exclusão por uso, mas não falam a mesma língua:

| | dossiês (`/squad/studio/dossiers`, `writer.py`) | v3 (`/squad/v3/*`, `schemas.RespostaEmUso`) |
|---|---|---|
| chave do envelope | `bloqueadores` | **`referenciado_por`** |
| chave do tipo no item | `tipo` | **`entidade`** |

`bloqueadoresDe` (`dossiers-api.ts:236-240`) lê `corpoDoErro(e)?.bloqueadores`. Copiado como
está para os agentes, ele devolveria **`[]` para todo 409 da v3** — e o código trata lista
vazia como sucesso na leitura e como "erro genérico" no toast. O resultado seria uma
exclusão recusada que não abre diálogo nenhum e mostra a frase errada.

**Desenho que resolve**: `agents-api.ts` tem parser próprio sobre `referenciado_por` e
normaliza `entidade` → `tipo` ao devolver, para a tela reusar o `Dialog` de bloqueio sem
saber de qual família veio a recusa. O tipo `Bloqueador` é compartilhado; **o parser não é**.

---

## Architecture Overview

O desenho copia, linha por linha, o molde que a aba Dossiês já usa: **transporte puro** →
**hook que junta transporte e store** → **tela**. A regra de ouro do molde é a ordem:
*escreve na rota PRIMEIRO, despacha DEPOIS*. Sem optimistic update.

```mermaid
graph TD
    UI["ComposeView · aba Agentes"] --> HA["use-studio-agents.ts"]
    UI --> HP["use-studio-personas.ts"]
    UI --> HM["use-studio-methods.ts (só leitura)"]

    HA -->|"useFetch + invalidateKey"| API["agents-api.ts"]
    HA -->|"useMutation · onSuccess: recarregar"| API
    HA -->|"dispatch agents/loaded"| ST["studio-store.tsx"]
    HA --> MAP["agent-ficha-v3.ts<br/>AgentFicha ⇄ StudioAgent"]

    API -->|apiFetch| GW["gateway /squad/v3/agents"]
    HM -->|apiFetch| GW
    HP -->|"apiFetch + x-customer-id"| GWP["gateway /personas"]

    GW --> V3["api-ai-squad · v3/routes/_crud.py"]
    V3 --> DB[("ai_crew.expert<br/>+ expert_version")]
    GWP --> PS["api-personas-sinteticas-quali"]

    AV["avatar-library.ts<br/>(manifesto, sem mock)"] --> UI
```

**O que NÃO muda**: `escrita.py` do backend (monta colunas a partir de `CAMPOS`), o
gateway (proxy por prefixo, sem allowlist) e o `AgentsExplorer` como componente — ele ganha
uma prop opcional, não uma reescrita.

---

## Code Reuse Analysis

### Moldes a copiar literalmente

| Molde | Onde | O que se copia |
|---|---|---|
| Transporte puro sobre `apiFetch` | `studio/lib/dossiers-api.ts` | estrutura de módulo, `caminhoDo`, tradução de erro por status, `Bloqueador`/`bloqueadoresDe` |
| Hook que junta rota e store | `studio/lib/use-studio-dossiers.ts` | `useFetch` + `invalidateKey`, `useMutation` com `onSuccess: recarregar`, despacho num `useEffect`, e o **escape do `useMutation` para o 409** |
| Ficha do servidor → tipos do Studio | `studio/lib/squad-ficha-v3.ts` | o formato do módulo de mapeamento |
| Diálogo de bloqueadores | `studio/knowledge/KnowledgeExplorer.tsx:338-355, 1078-1095` | confirma → chama → se `quem.length`, abre `Dialog` nomeando quem impede |
| Escopo de cliente no `useFetch` | `features/synthetic-users/hooks/use-personas.ts:20-49` | `useTenantScope()` → `deferred` some no gate da URL, `customerHeaders` no 4º argumento |
| Teste de hook de escrita | `studio/lib/use-studio-dossiers.test.ts` | `roteia([[metodo, trecho, corpo, status]])`, cadeia real, `fetch` stubado |
| Estilo de migration | `alembic/versions/a7c3e9f1b2d4_*.py` | `AI_CREW_DB_SCHEMA` fail-loud, `schema=_SCHEMA` em toda operação, `downgrade` honesto |

### Peças existentes reaproveitadas

| Peça | Onde | Uso |
|---|---|---|
| `useConfirm` | `hooks/use-confirm.tsx` | confirmação de exclusão, `tone: "destructive"` |
| `useMutation` | `hooks/use-mutation.ts` | POST/PUT com toast e "Tentar de novo" |
| `comPerspectiva` / `perspectivaDoAgente` | `studio/lib/agent-persona.ts` | a prosa continua indo e voltando dentro de `persona` |
| `_RESUMO_EXTRA` | `src/ai_crew/leitura.py:50-58` | uma string por entidade — estender a do `expert` é uma linha |
| `IconButton` do `@aira/ui` | já importado em `AgentCard.tsx:22` | botão de excluir |

---

## Components

### 1. `studio/lib/agents-api.ts` — transporte puro

- **Propósito**: falar com `/squad/v3/agents`. Sem React, sem store.
- **Reusa**: `apiFetch` de `@/lib/api` (base URL, Bearer, retry no 401). Nunca `fetch` cru.
- **Interfaces**:
  - `listarAgentes(token): Promise<AgentResumoV3[]>`
  - `lerAgente(slug, token): Promise<AgentFichaV3>`
  - `criarAgente(corpo, token): Promise<RespostaDaGravacao>`
  - `salvarAgente(slug, corpo, token): Promise<RespostaDaGravacao>`
  - `arquivarAgente(slug, token): Promise<void>`
  - `restaurarAgente(slug, token): Promise<AgentFichaV3>`
  - `bloqueadoresDe(e): Bloqueador[]` — `[]` se não for `ApiError` 409 com corpo
  - `erroDoAgente(e): string` — status → frase
- **⚠ O parser de bloqueadores do dossiê NÃO serve aqui** (ver F-4). `agents-api.ts`
  precisa do seu próprio, lendo `referenciado_por[].entidade`.

### 2. `studio/lib/agent-ficha-v3.ts` — o mapeamento, e a rede contra F-2

- **Propósito**: converter `AgentFicha` ⇄ `StudioAgent` **sem perder campo não modelado**.
- **Interfaces**:
  - `agenteDaFicha(ficha: AgentFichaV3): StudioAgent & { _cru: AgentFichaV3 }`
  - `corpoDoAgente(cru: AgentFichaV3, edicoes: Partial<StudioAgent>): AgentCorpoV3`
- **Regra**: `corpoDoAgente` parte de `_cru`, remove os 4 metadados (`version`, `status`,
  `updated_at`, `published_at`) e aplica as edições por cima. `uses_*` e
  `default_knowledge` viajam intactos.

### 3. `studio/lib/use-studio-agents.ts` — a junção

- **Propósito**: o único lugar que junta transporte e store. Absorve
  `use-studio-agents-v3.ts`.
- **Superfície** (espelha `AcervoDeDossies`):
  ```ts
  interface AcervoDeAgentes {
    agents: StudioAgent[];       // do STORE, não do data do fetch
    loading: boolean;
    error: string | null;
    recarregar: () => void;
    salvando: boolean;           // OR dos isPending
    criarAgente: (corpo) => Promise<void>;
    salvarAgente: (slug, corpo) => Promise<void>;
    apagarAgente: (slug) => Promise<Bloqueador[]>;   // [] = arquivou
    restaurarAgente: (slug) => Promise<void>;
    carregarFicha: (slug) => Promise<void>;          // sob demanda, como carregarCorpo
  }
  ```
- **Por que `apagarAgente` não usa `useMutation`**: o `useMutation` **sempre** dá
  `toast.error` no erro (`use-mutation.ts:72-90`), e o 409 precisa de um diálogo que
  nomeie. É o mesmo escape documentado em `use-studio-dossiers.ts:151-163`.
- **⚠ Sem `customerHeaders`**: o acervo de agentes é compartilhado. Vai um comentário
  explícito no ponto onde o hook de personas diverge — é o R-9.

### 4. `studio/lib/use-studio-personas.ts` — grupos e pessoas, por cliente

- **Propósito**: substituir `MOCK_PERSONA_GROUPS`/`MOCK_USERS`.
- **Interfaces**: `{ grupos, personasDoGrupo(id), loading, error, deferred }`
- **Reusa**: `useTenantScope()` e o padrão literal de `use-personas.ts:20-49`.
- **Rede**: `GET /personas/grupos` (uma chamada, via `useFetch` com `customerHeaders`), e
  as pessoas **por grupo, sob demanda** — ver TD-4.
- **`deferred`**: quando `true`, a URL vira `null` e a sub-aba mostra o estado vazio de
  seleção de cliente (ASM-17). Nunca mandar `x-customer-id: ""`.

### 5. `lib/avatar-library.ts` — o manifesto que aposenta `MOCK_EXPERTS_ALL`

- **Propósito**: dar a `expert-avatar.ts` os dados que hoje ele tira do mock.
- **Formato**: JSON versionado com uma entrada por arte —
  `{ id, nome, sexo }`. `avatarUrl` e o corpo são **derivados** do `id`
  (`/assets/experts-aira-squad/webp/avatars/<id>-avatar.webp` e `…/webp/<id>.webp`).
- **Por que não é derivável só dos arquivos**: o nome legível ("Especialista de Crédito PJ
  e Garantias") não sai de um de-slugify sem errar siglas, e `sexo` — usado pelo filtro de
  gênero do diálogo e como semente do DiceBear — não existe no sistema de arquivos.
- **Conteúdo inicial**: as 49 artes reais. **`SO_NO_ACERVO` sai** (F-3), e com ele as 8
  imagens quebradas.
- **`NAME_ALIASES`** (`expert-avatar.ts:108-122`) é conhecimento de domínio, não dado de
  arquivo: continua como tabela própria no módulo, agora sem depender de `AVATAR_BY_ID`.

### 6. `studio-store.tsx` — menos ações, não mais

- `agents: []` no `seed()` (hoje `corpus.agents`).
- Flag `agentesCarregados: boolean`, espelhando `dossiersCarregados` e pela mesma razão:
  separar "não há agente" de "ainda não chegou".
- Ação nova `agents/loaded` — **substituição pura**. O `case` de dossiês preserva `body`
  já carregado; agente não tem campo preguiçoso equivalente, então o caso é trivial.
- **`agent/create` e `agent/remove` são REMOVIDAS.** Ver TD-3.
- `agent/update` fica, mas só como eco local pós-`PUT` bem-sucedido — ou sai também, se o
  `recarregar` já cobrir. Decidir na implementação, com o teste de "aparece sem F5".

### 7. `AgentCard` / `AgentsExplorer` — uma prop, não uma reescrita

- Prop opcional nova: `onDeleteAgent?: (expert: Expert) => Promise<void>`, no padrão do
  arquivo (prop-opcional-habilita-affordance, como `onSaveAgent` e `confirmarDescarte`).
- **Onde**: dentro da const `acoes` (`AgentCard.tsx:902-936`), ramo `!editando`, à esquerda
  de "Editar conteúdo", como `IconButton` com `Trash2`.
- `AgentsExplorer` só repassa (props em `:60-94`).
- A confirmação e o diálogo de bloqueadores ficam no **`ComposeView`**, porque `useConfirm`
  exige o `ConfirmProvider` na árvore e os testes montam a ficha sem provider
  (`AgentCard.tsx:220-224` documenta isso).

### 8. Backend — três colunas e uma string

| Arquivo | Mudança |
|---|---|
| `alembic/versions/<nova>.py` | `avatar_url TEXT NULL`, `group_label TEXT NULL`, `traits TEXT[] NOT NULL DEFAULT '{}'` em `expert_version` |
| `src/ai_crew/models.py` | os três em `ExpertVersion` |
| `src/ai_crew/leitura.py` | `CAMPOS["expert"]` += os três · `_RESUMO_EXTRA["expert"]` vira `"v.archetype, v.avatar_url, v.group_label, v.traits"` |
| `src/v3/schemas.py` | `AgentCorpo` += os três (com alias `group`) · `_Resumo` do agente idem |
| `src/v3/__init__.py` | texto do R-1 (ASM-24) |

`escrita.py` **não muda**: monta as colunas a partir de `CAMPOS`.

---

## Data Models

### `AgentFicha` (servidor) ⇄ `StudioAgent` (tela)

| Servidor | Tela | Observação |
|---|---|---|
| `slug` | `slug` | — |
| `name` | `name` | — |
| `archetype` | `archetype` | `Arquetipo` = 5 literais; a tela deriva `kind` daí (stakeholder vs resto) |
| `description` | `description` | `null` → `""` |
| `persona` | `persona` | a prosa; a ficha edita só duas seções dela |
| `tensions` | `tensions` | hoje sempre `[]` no banco — o `PUT` passa a popular |
| `methods[{method_slug, purpose, modes, ordinal}]` | `methodBindings[{methodSlug, purpose, modes, ordinal}]` | só renomeia |
| `dossiers[{dossier_slug, slices[{filename, purpose}]}]` | `dossierBindings[{dossierSlug, files[], purpose, ordinal}]` | ⚠ **assimétrico** — ver TD-5 |
| **`avatar_url`** (nova) | `avatarUrl` | D-1 |
| **`group`** (nova, coluna `group_label`) | `group` | ⚠ `ExpertGroup` é união fechada — ver TD-2 |
| **`traits`** (nova) | `traits` | novo em `StudioAgent` |
| `uses_methods`, `uses_dossiers`, `uses_datasets`, `default_knowledge` | **não modelados** | **viajam no `_cru`** (F-2) |
| `model` | nunca sai do servidor | herdado da versão anterior por `_herdados` |
| `version`, `status`, `updated_at`, `published_at` | metadados | removidos antes do `PUT` |

---

## Error Handling Strategy

| Cenário | Status | Tratamento | O que a pessoa vê |
|---|---|---|---|
| Slug já existe ao criar | 409 | `erroDoAgente` | "Já existe um agente com este identificador." |
| Slug de arquivado | 409 | idem, frase própria | "Existe um agente arquivado com este identificador — restaure-o." |
| Agente em uso ao excluir | 409 **com corpo** | `bloqueadoresDe` → `Dialog` | diálogo com os nomes dos squads; o agente **fica** na lista |
| Referência a método/dossiê inexistente | 422 | `erroDoAgente` | "Um método ou dossiê vinculado não existe mais." |
| Corpo inválido / campo de LLM | 422 | idem | mensagem genérica de validação |
| Sem `mjv-admin` | 403 | `erroDoAgente` | "Só a curadoria da MJV pode editar o acervo." |
| Sessão expirada | 401 | `apiFetch` já faz 1 refresh + 1 retry | transparente, ou volta ao login |
| Gravação concorrente | 409 | `erroDoAgente` | "Outra gravação terminou antes; recarregue e tente de novo." |
| `acao: "inalterado"` | 200 | **sucesso silencioso** (ASM-05) | nada |
| Personas sem cliente | — | `deferred` → URL `null` | estado vazio pedindo seleção de cliente |
| Personas falham | 4xx/5xx | estado de erro da sub-aba | mensagem, sem quebrar as outras sub-abas |

---

## Tech Decisions

| # | Decisão | Escolha | Razão |
|---|---|---|---|
| **TD-1** | Nome da coluna de grupo | **`group_label`** no banco, exposto como `group` no schema | `group` é palavra reservada em SQL, e `leitura.py`/`escrita.py` montam SQL por f-string a partir de `CAMPOS`. Uma coluna `group` exigiria aspas em todos esses pontos e criaria uma armadilha para a próxima entidade. |
| **TD-2** | Tipo de `group` no front | **alargar `ExpertGroup` para `string`** no caminho do Studio | Hoje é união fechada de quatro valores (`Design`, `Pesquisa`, `Estratégia`, `Execução`). Coluna de texto livre + união fechada = dado do banco que não compila. Alternativa (constranger a coluna a 4 valores) foi descartada: engessa a curadoria. |
| **TD-3** | `agent/create` e `agent/remove` | **removidas do reducer** | Com escrita por rota, o agente em branco vive em **estado do componente** até o `POST` dar 201; aí o `recarregar` o traz. Isso elimina a guarda `origin !== "panel"` (que hoje impediria excluir agente do corpus) e honra a ordem do molde: escreve na rota, depois despacha. |
| **TD-4** | N+1 das personas | **carregar pessoas por grupo, sob demanda**, com cache por `grupo.id` | Não existe endpoint em lote. Carregar todos os grupos de uma vez é N chamadas contra um rate limit de 100/min. ⚠ **Consequência de UX a confirmar**: na sub-aba "Todos", as personas passam a ser as do grupo ativo, não as de todos os grupos. |
| **TD-5** | `dossierBindings` assimétrico | **manter o `_cru` como fonte** e só reescrever o que a ficha edita | A tela tem `files[] + purpose` (um propósito por dossiê); a API tem `slices[{filename, purpose}]` (um por fatia). Converter ida e volta perderia propósito por fatia. A ficha **não edita dossiês** hoje (o painel é leitura), então o `_cru` resolve sem conversão lossy. |
| **TD-6** | `sexo`/`idade` do `Expert` | **continuam derivados por hash do slug** | São obrigatórios no tipo e alimentam só o DiceBear de fallback. Derivação determinística não é mock — não há fixture por trás. Documentar como derivação explícita. |
| **TD-7** | Catálogo de métodos | **hook próprio de leitura**, `use-studio-methods.ts` | `GET /squad/v3/methods` já existe. Hook separado mantém o `use-studio-agents` com um assunto só, e é o que a spec `studio-metodos-crud` vai estender depois. |

---

## Ordem de implementação

Backend primeiro: o front não tem o que consumir enquanto as colunas não existirem.

```
T-B0  Baseline dos portões (obrigatória)            ─┐
T-B1  RESOLVER OS DOIS HEADS do alembic  🔴          │  backend
T-B2  Migration das 3 colunas         [depende B1]   │
T-B3  models + leitura + schemas      [depende B2]   │
T-B4  Testes -m pg das 3 colunas      [depende B3]  ─┘
T-B5  Texto do R-1 (ASM-24)           [P]

T-F1  avatar-library.ts (manifesto)   [P]           ─┐
T-F2  agents-api.ts                   [P]            │
T-F3  agent-ficha-v3.ts               [depende B3]   │  front
T-F4  store: agents/loaded            [P]            │
T-F5  use-studio-agents               [F2,F3,F4]     │
T-F6  use-studio-methods              [P]            │
T-F7  use-studio-personas             [P]            │
T-F8  ComposeView: listar/abrir/criar/salvar [F5]    │
T-F9  ComposeView: excluir + bloqueadores    [F8]    │
T-F10 ComposeView: sub-aba Personas          [F7]    │
T-F11 Limpeza: mocks, import morto, toast    [todas]─┘
```

`[P]` = paralelizável.

**T-B1 é bloqueante e agora tem escopo definido** (caminho A, ver F-1): apagar
`d1a4b7e92c05` e `f2b8c5a91d47`, reescrever `e3c6d9a15b28` sobre `a7c3e9f1b2d4` com só a
parte de `dossier_slice`. ⚠ É reescrita de migrations de **outra entrega** — alinhar com
quem fez os dossiês antes de commitar.

---

## Verificação por camada

| Camada | Como se prova |
|---|---|
| Migration | `alembic upgrade head` → `downgrade -1` → `upgrade head` em Postgres local |
| Contrato v3 | `test_pg_routes_v3_agents.py`: os 3 campos no round-trip, e **`GET` → `PUT` sem mexer = `inalterado`** (é o teste que prova F-2) |
| Transporte | `agents-api.test.ts`: tradução de erro por status, e o parser de `referenciado_por` com um corpo 409 **literal da v3** — é o teste que prova F-4 |
| Hook | `use-studio-agents.test.ts` no molde do `roteia`: cadeia real, `fetch` stubado, ordem rota→store, `[]` vs bloqueadores |
| Mapeamento | `agent-ficha-v3.test.ts`: round-trip preserva `uses_*` e `default_knowledge` |
| Tela | `ComposeView.test.tsx`: as seis operações, o diálogo de bloqueio, o estado `deferred` das personas |
| Ausência de mock | o `grep` do ASM-22 — hoje **23 ocorrências não-teste**, alvo zero |

---

## Notas

- **Diagramas**: a skill `mermaid-studio` não está instalada neste ambiente; o diagrama
  acima é mermaid inline. Instalá-la daria renderização e validação.
- **Fronteiras do front** (`aira-front/fronteiras.md`): tudo em
  `features/aira-squad/**` é 🟢. ⚠ `lib/expert-avatar.ts` e `lib/agent-repertoire.ts` são
  consumidos também por `LibraryView` e pela superfície `Experts*` — rodar o `grep` de
  alcance antes de editar; se cruzar feature, vira 🟡 e pede revisão.
- **Nenhum `VITE_*` novo** — o que exigiria entrada no pipeline.
