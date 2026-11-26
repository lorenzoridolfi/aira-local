# Squads da biblioteca vindos do corpus — Design

**Spec:** `.specs/features/library-squads-do-corpus/spec.md`
**Decisões do usuário:** `context.md` (D-0 a D-5)
**Status:** Implementado — 3 achados de execução registrados no `SUMMARY.md`

---

## Architecture Overview

A aba **Squads** deixa de renderizar `crew.squads` (seed do mock) e passa a renderizar
**só os 6 squads do corpus**, servidos por uma rota nova (D-1, revista em 2026-07-31 —
originalmente a aba concatenava também os 14 `preview` do seed).

A rota nova compõe, **no servidor**, três leituras: o catálogo de manifestos e cada
manifesto (pela porta `corpus_source`, única a decidir `CREW_CORPUS_SOURCE`), os perfis do
corpus (mesma porta — é de onde saem as habilidades de cada membro) e a vitrine
`crew.squads`, só para os campos de apresentação que o manifesto não tem (D-5).

O front não junta fontes nem traduz shape: recebe `ExpertSquad` pronto, como já recebe hoje.

```mermaid
graph TD
    UI["SquadsExplorer<br/>(aba Squads)"] -->|GET /squad/catalog/library-squads| R[routes/catalog.py]
    UI -->|GET /squad/catalog/squads?status=all<br/>INTOCADO — só os preview são usados| R2[routes/catalog.py]

    R --> CSQ["catalog_squads.py<br/>composição + orquestrador sintético"]
    CSQ -->|"list_squads() + load_squad(slug)"| CS[corpus_source<br/>PORTA]
    CSQ -->|"list_agent_profiles()<br/>habilidades por agente"| CS
    CSQ -.->|"campos de vitrine<br/>best-effort em modo files"| SC[store_catalog.py]

    CS -->|CREW_CORPUS_SOURCE=db| STC["store_corpus<br/>crew_squad_manifests<br/>crew_squad_manifest_members"]
    CS -->|CREW_CORPUS_SOURCE=files| CF["corpus_files<br/>crew_data/squads/*.yaml<br/>crew_data/library/agents/*.md"]
    R2 --> SC
    SC --> T["tabela crew.squads<br/>(seed do mock — intocada)"]

    UI3["Canvas / Triagem / Atividades"] -->|"GET /squad/catalog/squads<br/>INTOCADO"| R2
```

O ponto de corte é o mesmo da spec irmã: **nada** no caminho `/catalog/squads` muda. Canvas,
Triagem e Atividades seguem no seed (D-4).

---

## Code Reuse Analysis

### Componentes existentes aproveitados

| Componente | Local | Como usar |
|---|---|---|
| Porta do corpus | `src/corpus_source.py` | **Sem alteração**: `list_squads`, `load_squad` e `list_agent_profiles` já estão em `FUNCOES` e nos dois adaptadores. Esta feature não estende a porta |
| Composição irmã | `src/catalog_profiles.py` | Modelo de arquitetura (módulo que enxerga corpus + vitrine) e do fallback de avatar (`_hash_slug`, `_TONES`) |
| Guarda de 503 | `src/routes/_guard.py::guard` | Banco fora vira 503, como as demais rotas de catálogo (R1.9) |
| Dict de squad da vitrine | `src/store_catalog.py::list_squads` | Já devolve camelCase com `engineSlug`; indexado por `engineSlug` vira o mapa de merge |
| DTO seguro do agente | `src/corpus_contract.py::AgentProfile` | Já carrega `methods` (slug/name/purpose) e **não** carrega `model`/`persona` — a defesa contra vazamento é estrutural e vem de graça |
| Hook de leitura | `apps/web/src/hooks/use-fetch.ts` | Dedup por `url::token::invalidateKey` — é o que impede o double-invoke do StrictMode de virar duas requisições (R2.2) |
| Hook irmão | `.../lib/use-library-profiles.ts` | Molde exato do hook novo (vazio com identidade estável, `error: Error`) |
| Explorer de times | `.../components/SquadsExplorer.tsx` | **Sem alteração**: já recebe `squads` e `experts` por prop |
| Card e detalhe | `.../components/SquadCard.tsx`, `SquadDetail.tsx` | **Sem alteração**: já tratam `status: "preview"` e resolvem lead por `experts.find` |
| Seeds do LibraryView | `LibraryView.tsx` (2 effects de seed) | Terceiro seed no mesmo padrão: `useRef` + `if (loading) return` |
| CRUD espelhado | `LibraryView.tsx::handleSaveExpert` | Já escreve nas DUAS coleções (`setExperts` + `setProfiles`); o CRUD de squad passa a fazer o mesmo (DD-7) |

### Pontos de integração

| Sistema | Método |
|---|---|
| `crew_squad_manifests` + `crew_squad_manifest_members` | Leitura via `corpus_source` no modo `db` |
| `crew_data/squads/*.yaml` | Leitura via `corpus_source` no modo `files` |
| `crew_agents` / `crew_data/library/agents` | Leitura via `corpus_source.list_agent_profiles()` — habilidades por membro |
| `crew.squads` (vitrine) | Leitura via `store_catalog.list_squads("all")`, indexada por `engineSlug` |
| `GET /squad/catalog/squads` e `/catalog/experts` | **Nenhuma** — permanecem byte a byte como estão |

### Concerns que o design mitiga

`/squad/*` é publicado pelo ALB **sem auth** (regra prio 10 desvia do gateway). A rota nova
lê `crew_squad_manifests`, que tem `context`, `posture` e `quality_gate_*` — conteúdo de
prompt do motor —, e resolve agentes cujo ORM tem `model` e `persona`.

Mitigação **estrutural**, não por disciplina:

1. Os agentes atravessam a porta como `AgentProfile`, tipo que **não tem** `model`/`persona`.
2. O manifesto atravessa como `engine.models.Squad`, que tem `context`/`posture` — então a
   composição **não faz `model_dump()`**: monta o dict campo a campo, com uma lista
   explícita de chaves (R3.1). O teste de vazamento fixa isso (T5).

---

## Componentes

### 1. `catalog_squads.py` — composição (backend)

- **Purpose**: transformar manifestos do corpus + vitrine em `ExpertSquad` do front.
- **Location**: `apps/api-ai-squad/src/catalog_squads.py` (novo)
- **Dependências**: `corpus_source`, `store_catalog`, `config`, `corpus_contract`
- **Reusa**: `catalog_profiles._hash_slug` / `_TONES` (fallback do avatar do orquestrador)

Interface:

```python
async def list_library_squads() -> dict:
    """{"squads": [...], "orchestrators": [...]} — os squads do corpus no shape do front."""
```

Algoritmo:

1. `manifestos = await corpus_source.list_squads()` → `[{slug, name, recipe, description}]`
2. Para cada slug, `await corpus_source.load_squad(slug)` → `Squad` (membros, orquestrador,
   synthesizer). **N+1 aceito** (DD-8).
3. `perfis = {p.slug: p for p in await corpus_source.list_agent_profiles()}` — uma leitura só,
   fonte dos `skillIds` (R1.6) e do teste de existência do membro (R1.11).
4. `vitrine = {s["engineSlug"]: s for s in await store_catalog.list_squads("all") if s.get("engineSlug")}`
   — dentro de `try/except (OperationalError, InterfaceError)`, com a concessão do modo
   `files` (R1.10), idêntica à de `catalog_profiles.list_profiles`.
5. Monta squad + orquestrador campo a campo.

### 2. Rota `GET /squad/catalog/library-squads`

- **Location**: `apps/api-ai-squad/src/routes/catalog.py` (bloco novo, ao lado de `/catalog/profiles`)
- **Interface**: `async def list_library_squads() -> dict` → `await _guard(catalog_squads.list_library_squads())`
- **Auth**: nenhuma (R1.12), como as demais `/catalog/*`

### 3. `listLibrarySquads` — cliente (front)

- **Location**: `apps/web/src/features/aira-squad/lib/squad-catalog.ts` (função nova)
- **Interface**:

```ts
export interface LibrarySquad extends ExpertSquad { engineSlug: string; recipe: string }
export interface LibrarySquadsResponse { squads: LibrarySquad[]; orchestrators: Expert[] }
export function listLibrarySquads(token?: string | null): Promise<LibrarySquadsResponse>
```

### 4. `useLibrarySquads` — hook (front)

- **Location**: `apps/web/src/features/aira-squad/lib/use-library-squads.ts` (novo)
- **Reusa**: `useFetch` (R2.2); molde de `use-library-profiles.ts`
- **Interface**: `{ squads: LibrarySquad[]; orchestrators: Expert[]; loading: boolean; error: Error | null }`
- **Detalhe**: dois vazios com identidade estável (`NO_SQUADS`, `NO_ORCHESTRATORS`), pelo
  mesmo motivo documentado no hook irmão.

### 5. `LibraryView` — ligação

- **Location**: `apps/web/src/features/aira-squad/LibraryView.tsx`
- Estado novo `librarySquads: ExpertSquad[]`, semeado uma vez com `hook.squads` mais o
  squad injetado por router state, quando houver (R2.3, R2.6).
- Memo `squadExpertPool` = união deduplicada por id (DD-6).
- `SquadsExplorer` passa a receber `squads={librarySquads}` e `experts={squadExpertPool}`.
- CRUD de squad escreve nas DUAS coleções (DD-7).

---

## Data Models

### Payload da rota

```jsonc
{
  "squads": [
    {
      "id": "innovation-crew-v3",          // slug do manifesto (R1.4)
      "name": "Inovação v3",               // do manifesto (D-5)
      "mission": "Inovação com qualidade endurecida (…).",  // description do manifesto
      "recipe": "ideation-workshop-v3",
      "engineSlug": "innovation-crew-v3",  // = id; mantido para simetria com CatalogSquad
      "status": "live",
      "leadId": "orch:innovation-crew-v3",
      "leadTitle": "Facilitador",          // orchestrator.title do manifesto
      "members": [
        { "expertId": "pesquisador-de-design", "skillIds": ["target-group", "…"] }
      ],
      "category": "innovation",            // da vitrine, omitido sem par
      "keywords": ["inovacao", "…"],       // da vitrine, [] sem par
      "knowledgeIds": ["k-…"]              // da vitrine, omitido quando vazio
    }
  ],
  "orchestrators": [
    {
      "id": "orch:innovation-crew-v3",
      "name": "Facilitador",
      "role": "Orquestrador da sessão",
      "description": "Conduz a sessão e consolida a síntese final.",
      "traits": [],
      "kind": "expert",
      "avatarUrl": "/assets/…/facilitador-avatar.webp",  // da vitrine, quando existir
      "sexo": "Masculino", "idade": 35, "tone": "blue",
      "skills": []
    }
  ]
}
```

### Campos que NÃO entram (R3.1)

`context`, `posture`, `quality_gate`, `language`, `synthesizer` (cru), `dossier` do membro,
`role` da receita, e qualquer coluna de `crew_agents`. A montagem é campo a campo — nunca
`model_dump()`.

---

## Decisões de design

### DD-1 — Rota nova, não parâmetro em `/catalog/squads`

`?source=corpus` na rota existente pareceria mais econômico, mas o payload divergiria
(orquestradores à parte) e o mesmo path passaria a ter dois contratos. Rota separada mantém
a antiga byte a byte (D-4) e é o precedente de `/catalog/profiles`.

### DD-2 — Payload objeto `{squads, orchestrators}`, não array

Os leads são **sintéticos** (D-3): não são agentes do corpus e não podem entrar em
`/catalog/profiles` (poluiriam a aba Perfis). Devolvê-los no mesmo payload evita uma segunda
requisição e mantém a regra "o front não compõe".

### DD-3 — `id` do squad = slug do manifesto

Medido: nenhum slug de manifesto colide com id do seed (`innovation-crew-v3` ×
`squad-innovation-v3`). Sem colisão, a lista concatenada de D-1 é segura — e um teste de
guarda fixa isso, porque a colisão abriria o registro errado na seleção.

### DD-4 — O `synthesizer` entra como último membro

O manifesto o declara **fora** de `members` (campo próprio), mas o motor o spawna e a
vitrine já o trata como membro em 2 dos 6 squads. Omiti-lo mostraria um time menor do que o
que executa. Entra ao final, e só quando ainda não estiver em `members` (R1.5).

### DD-5 — Orquestrador sintético com `id = "orch:<slug>"`

Um por manifesto, porque o título varia ("Facilitador", "Coordenador do Comitê"). `name` e
`leadTitle` vêm do manifesto; `role` e `description` são **copy de UI fixa** — não conteúdo
inventado do corpus: descrevem o que o orquestrador faz em qualquer receita. O `avatarUrl`
vem do expert `facilitador` da vitrine quando existir (ativo de design já pronto); sem ele,
DiceBear determinístico por slug, como em `catalog_profiles`.

> A `description` do `facilitador` do seed **não** é reaproveitada: ela diz "conduz o
> workshop de ideação", falso para os 3 comitês de crise.

### DD-6 — Pool de experts é a UNIÃO, com o corpus vencendo

Três origens convivem na aba: os squads do corpus citam agentes do corpus; o lead de cada um
é um orquestrador sintético que não existe em nenhuma coleção; e um squad criado no dialog
(ou injetado pelo fluxo de criação) cita experts do **seed**, que é o que aquele form
oferece. Passar só uma das coleções ao `SquadsExplorer` esvaziaria esses cards **em
silêncio** (`experts.find` devolve `undefined` e o membro some sem erro). A pool é
`[...experts, ...profiles, ...orchestrators]` deduplicada por id, com os perfis do corpus
sobrescrevendo o homônimo do seed.

> Com a D-1 revista, os `preview` saíram da aba — mas a união continua necessária pelos
> outros dois motivos, e é o teste que a segura.

### DD-7 — O CRUD de squad escreve nas duas coleções

O botão "+ Criar squad" vive na aba Squads. Se `handleSaveSquad` continuasse escrevendo só
em `squads`, o squad criado **não apareceria na aba onde foi criado**. Passa a escrever em
`librarySquads` (o que a aba mostra) e em `squads` (Atividades + `SquadFormDialog`), que é
exatamente o que `handleSaveExpert` já faz com `experts`/`profiles`. Vale para editar e
excluir.

### DD-8 — N+1 no modo banco, aceito e medido

`list_squads` não carrega membros, então são 1 + 6 leituras (+1 de perfis, +1 de vitrine).
São 6 manifestos numa rota de biblioteca, sem loop de UI. Otimizar exigiria um fetcher em
lote novo em `store_corpus` — superfície nova para um ganho não medido. Fica registrado.

### DD-9 — `role` da receita fora do payload

`RecipeRole` no front é união de 6 valores; os manifestos usam 18. Como o `role` não tem
onde ser exibido (`SquadMember` não o carrega), mandá-lo criaria um campo sem consumidor.
Fica fora até existir a UI — ver Out of Scope.

---

## Edge cases

| Caso | Comportamento | Requisito |
|---|---|---|
| Manifesto cujo membro não existe no corpus | Membro descartado + `WARNING` com squad e agente | R1.11 |
| Manifesto sem par na vitrine | Squad aparece sem `category`/`knowledgeIds`, `keywords: []` | R1.7 |
| Vitrine fora do ar em `CREW_CORPUS_SOURCE=files` | Segue sem campos de vitrine + `WARNING` | R1.10 |
| Vitrine fora do ar em `=db` | Propaga → 503 (corpus e vitrine moram no mesmo banco) | R1.9 |
| Corpus vazio / não ingerido | `[]` com `WARNING` do próprio `store_corpus`; a aba mostra só os `preview` | R2.7 |
| Rota nova em erro | Aba renderiza os `preview`; sem tela branca | R2.8 |
| `orchestrator.title` ausente no YAML | `corpus_files` já aplica o default `"Facilitador"` | — |

---

## Testing Strategy

| Camada | Onde | O que prova |
|---|---|---|
| Composição (unit) | `apps/api-ai-squad/tests/test_catalog_squads.py` | Shape, ordem dos membros, synthesizer ao final, merge da vitrine, descarte de membro órfão, fallback do orquestrador |
| Rota (unit, `TestClient`) | idem | 200 com payload composto; 503 com banco fora |
| Paridade da flag | idem | Mesmo payload com `CREW_CORPUS_SOURCE=files` e `=db` (adaptadores stubados) |
| Vazamento | `tests/test_nao_vaza_llm.py` | Nenhum campo de LLM/prompt no payload, pelas duas entradas |
| Cliente + hook | `apps/web/.../lib/use-library-squads.test.tsx` | Uma requisição sob StrictMode; vazios estáveis; erro vira `Error` |
| Tela | `apps/web/.../LibraryView.test.tsx` | 6 + 14 cards; títulos do manifesto; membros do `preview` intactos; CRUD aparece na aba |

Nenhum teste desta feature exige Postgres (`-m pg`): tudo é stubável pela porta.

---

> `mermaid-studio` não está instalado neste ambiente — os diagramas ficam inline. Instalá-lo
> daria render em SVG/PNG e validação. (Aviso único.)
