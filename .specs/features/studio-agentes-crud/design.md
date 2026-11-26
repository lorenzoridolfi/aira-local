# Design — CRUD de agentes do Squad Studio

Referência: `spec.md` (requisitos R1–R20) e `context.md` (decisões D-1 a D-12).

---

## 1 · O retrato, antes e depois

```mermaid
flowchart LR
  subgraph HOJE
    MD1["crew_data/<br/>library/agents/*.md"]
    MD1 --> IC["ingest_crew_data.py"] --> CA["crew.crew_agents"]
    MD1 --> IA["ingest_ai_crew.py"] --> AE["ai_crew.expert"]
    CA --> CP["GET /squad/catalog/profiles"]
    CP --> LIB["/canvas/library/agents"]
    CP --> STU["/canvas/studio/agents"]
    FIX["studio-fixture.ts"] -.-> STU
    AE -.- SEM["sem rota"]
    CA --> MOT["motor (engine/loader)"]
  end
```

```mermaid
flowchart LR
  subgraph DEPOIS
    MD2["crew_data/<br/>library/agents/*.md<br/><i>legado</i>"]
    MD2 --> IC2["ingest_crew_data.py"] --> CA2["crew.crew_agents"]
    MD2 -. "expert sai (D-10)" .-> IA2["ingest_ai_crew.py"]
    IA2 --> SQ["ai_crew.squad"]
    CA2 --> CP2["GET /squad/catalog/profiles"]
    CP2 --> LIB2["/canvas/library/agents"]
    CA2 --> MOT2["motor (engine/loader)"]
    AE2["ai_crew.expert<br/><b>fonte de verdade</b>"] <--> NEW["/squad/studio/agents<br/>GET · POST · PUT · DELETE"]
    NEW --> STU2["/canvas/studio/agents"]
  end
```

> A seta que **some** é a do ingestor para `expert`. A que **nasce** é a de escrita. O
> motor e a biblioteca não mudam — é a divergência do Risco R-2, aceita por D-9.

*(Não há `mermaid-studio` instalado neste ambiente; os diagramas ficam inline. Instalá-lo
daria renderização em SVG/PNG e validação — recomendação única.)*

---

## 2 · Contrato das rotas

Montadas sob `/squad` (ver `main.py`), logo os paths externos são `/squad/studio/agents*`.

### `GET /squad/studio/agents`

Lista o acervo **não arquivado**. Shape idêntico ao que `catalog_profiles._to_expert_dict`
produz — é o `Expert` que o `AgentsExplorer` já consome, e reusá-lo evita um segundo
mapeador no front.

```jsonc
[
  {
    "id": "pesquisador-de-design",     // = slug
    "name": "Pesquisador de Design",
    "role": "Especialista",            // rótulo do arquétipo
    "description": "…",
    "kind": "expert",                  // "stakeholder" quando archetype = stakeholder
    "archetype": "expert",
    "traits": [],
    "sexo": "Feminino", "idade": 35, "tone": "blue",
    "skills": [ { "id": "empathy-map", "name": "…", "description": "<purpose>",
                  "icon": "empathy", "files": [], "folders": [] } ]
  }
]
```

⚠ **Sem `persona`** e **sem `model`** (R7/R20). A lista alimenta a galeria, que não mostra
prosa.

`avatarUrl`, `group`, `knowledgeIds` **não** são emitidos aqui: por D-11 eles vêm da
vitrine, e `withSeedPresentation` (`lib/corpus-agents.ts`) já os aplica no cliente sobre
qualquer fonte. Repeti-los no servidor duplicaria a regra de apresentação em dois lugares —
exatamente o que aquele módulo foi criado para impedir.

### `GET /squad/studio/agents/{slug}`

A **ficha**: o de cima, mais o que só a edição precisa.

```jsonc
{
  "slug": "pesquisador-de-design",
  "name": "…", "archetype": "expert", "description": "…",
  "persona": "…markdown…",              // ⚠ ver Risco R-1
  "tensions": ["provocador"],
  "usesMethods": true, "usesDossiers": true, "usesDatasets": false,
  "defaultKnowledge": [],
  "methodBindings": [ { "methodSlug": "empathy-map", "purpose": "…",
                        "modes": ["workshop"], "ordinal": 0 } ],
  "dossierBindings": [ { "dossierSlug": "ux-research", "files": ["a.md"],
                         "purpose": "…", "ordinal": 0 } ],
  "version": 3, "updatedAt": "2026-09-24T…"
}
```

⚠ **Sem `model`**, sem `source_path`, sem `content_hash`. A mesma lista de quatro campos
que o docstring de `corpus_contract.AgentProfile` já proíbe — menos `persona`, que é a
exceção desta rota e o motivo do Risco R-1.

### `POST /squad/studio/agents` → 201

Corpo = a ficha **sem** `version`/`updatedAt`, **com** `slug`. Modelo pydantic com
`extra="forbid"` (herdado de `_Corpo` em `routes/studio.py`): mandar `tenant_id`,
`created_by`, `model`, `source_path` ou `content_hash` é **422** — quem os mandasse estaria
escolhendo o próprio dono, que é o defeito que a regra 1 do módulo existe para fechar.

### `PUT /squad/studio/agents/{slug}` → 200

Mesmo corpo, sem `slug` (vem do path). 404 se não existe **ou** está arquivado.

### `DELETE /squad/studio/agents/{slug}` → 204 · `POST /{slug}/restore` → 200

### Tabela de erros

| Status | Quando | Frase no front |
|---|---|---|
| 401 | sem `x-user-sub` | "Sua sessão expirou. Entre de novo para continuar." |
| 403 | sem `mjv-admin` numa rota de escrita | "Só a curadoria da MJV pode alterar o acervo de agentes." |
| 404 | slug inexistente ou arquivado | "Este agente não existe mais." |
| 409 | `POST` com slug tomado (ou arquivado) | "Já existe um agente com este identificador. Renomeie para salvar." |
| 409 | `DELETE` com agente escalado | "N squads usam este agente: …" |
| 422 | corpo inválido · nome vazio · método/dossiê desconhecido | "Há algo incompleto no agente — confira o nome e os vínculos." |
| 503 | banco fora (`_guard`) | "O serviço de agentes está indisponível no momento." |

A tradução vive num `erroDoAgente()` no cliente novo, moldado em `erroDoEstudio` de
`studio-api.ts`.

---

## 3 · Onde o código mora

### Rotas: módulo novo, não `studio.py`

`routes/studio.py` já tem 2 assuntos (gravar squad + sugerir elenco pela LLM) e ~450
linhas. Cinco rotas de agente fariam três. **`src/routes/studio_agents.py`**, registrado em
`main.py` com o mesmo `API_PREFIX`, mantém a regra de um assunto por módulo que o resto de
`routes/` segue (`catalog`, `sessions`, `triage`, `triage_v2`).

Os contratos compartilhados (`_Corpo`, com `extra="forbid"`) sobem para
`routes/_contratos.py` — hoje `_Corpo` é privado de `studio.py` e copiá-lo criaria duas
bases que divergem no primeiro ajuste.

### Gate de papel: `tenant.py`

```python
MJV_ADMIN_ROLE = "mjv-admin"   # já existe

def require_mjv_admin(request: Request, sub: str = Depends(get_current_user_id)) -> str:
    """403 para quem não cura a biblioteca. O 401 por `x-user-sub` ausente vem ANTES,
    de `get_current_user_id` — a ordem importa: portão antes da forma."""
```

Mora em `tenant.py` porque é lá que `x-app-roles` já é lido (a máquina de decisão do tenant
efetivo o consome) e porque um segundo leitor do mesmo header em outro módulo é a semente
de dois critérios de "é admin".

### Escritor: `writer.gravar_expert`

Assinatura espelhando `gravar_squad`:

```python
def gravar_expert(conn, schema, doc, vinculos, *, tenant_id, created_by) -> ResultadoGravacao
```

Três diferenças em relação a `gravar_squad`, todas por decisão:

| | `gravar_squad` | `gravar_expert` | Por quê |
|---|---|---|---|
| `created_by` divergente | `raise SlugEmUso` | **passa** | D-2: acervo compartilhado curado por um time; e os 22 ingeridos têm `created_by IS NULL` (`context.md`, consequência 3) |
| `status` da versão | sempre `draft` | sempre **`published`** | D-6 |
| identidade por dono | `tenant_id = :t` | `tenant_id IS NULL` | D-2 — o agente nasce compartilhado |

**A mecânica de "publica direto"**, respeitando a INV-10 (trigger recusa `UPDATE` em linha
já publicada):

```
conteúdo igual ao publicado   → "inalterado", zero escrita          (plan() já decide)
conteúdo diferente / novo     → INSERT de versão com status='published',
                                published_at = now(),
                                UPDATE expert.published_version_id → a nova
```

O `UPDATE` do ponteiro é em `expert`, não em `expert_version` — o trigger não o alcança, e
o comentário da própria migration `8b1e4c9a2d70` diz que repontar é o que uma publicação
nova faz.

`versioning.plan()` é reusado sem alteração: ele decide `criar_identidade` /
`criar_rascunho` / `inalterado` por `content_hash`. O que `gravar_expert` faz por cima é
promover a decisão a `published` antes de escrever — nunca existe rascunho, e a INV-08
(um rascunho por identidade) nunca é exercida.

`content_hash` sai de `hash_do_payload(doc)`, que já é genérico (`doc.model_dump`).

### Arquivamento: `writer.arquivar_expert`

```python
def arquivar_expert(conn, schema, slug, *, arquivado_por) -> list[SquadQueUsa]
```

Devolve **vazio** quando arquivou; devolve a lista quando recusou. Uma consulta só:

```sql
SELECT DISTINCT s.slug, sv.name
  FROM {schema}.squad_expert se
  JOIN {schema}.squad_version sv ON sv.id = se.squad_version_id
  JOIN {schema}.squad          s  ON s.id  = sv.squad_id
 WHERE se.expert_id = :expert_id
```

⚠ `squad_expert.expert_id` aponta para a **identidade** (`expert.id`), não para a versão —
ao contrário de `expert_method`/`expert_dossier`, que são por versão. Duas consequências:

1. A consulta não passa por `expert_version`: o vínculo squad→agente independe de qual
   versão do agente está publicada.
2. A FK já é `ondelete="RESTRICT"`, então um **hard delete** falharia no banco de
   qualquer forma. O arquivamento não é só cortesia com o histórico — é a única forma de
   "excluir" que este schema admite sem reescrever a aresta.

Vazia → `UPDATE expert SET archived_at = now(), archived_by = :sub`. Não vazia → a rota
traduz em 409 e **nada** é escrito (R11).

### Migration

```python
op.add_column("expert", sa.Column("archived_at", sa.DateTime(timezone=True)), schema=_SCHEMA)
op.add_column("expert", sa.Column("archived_by", sa.Text()), schema=_SCHEMA)
op.create_index("ix_expert_ativo", "expert", ["slug"],
                schema=_SCHEMA, postgresql_where=sa.text("archived_at IS NULL"))
```

O schema vem de `AI_CREW_DB_SCHEMA` e a migration **falha alto** sem ela — o padrão que
`8b1e4c9a2d70` estabelece e que existe porque o banco é compartilhado com `crew`,
`ai_squad` e `personas`.

⚠ Os índices de unicidade de slug (`uq_expert_slug_compartilhado`) **não** mudam: um slug
arquivado segue reservado, e é por isso que `POST` sobre ele é 409 e não criação (R9). A
saída é `restore`.

### `scoping.experts_visiveis`

Ganha `AND i.archived_at IS NULL` no `WHERE`. É o que tira o arquivado da sugestão de
elenco da LLM (R14) — o mesmo lugar em que o recorte por tenant já mora, pela mesma razão
que o docstring dá: *"recortá-lo aqui, e não filtrar depois"*.

### Ingestor

Em `writer.coletar()`, a família `expert` sai do dicionário; em `_arestas()`, os ramos
`expert_method` / `expert_dossier` / `expert_dossier_slice` saem. `squad_expert` **fica** —
ele resolve contra os experts que já estão no banco, via `_ref()`.

O resumo do ingestor ganha a linha `expert: fora (D-10 — painel é a fonte)`. R15 cobra isso
porque uma família que some sem ser dita vira "sumiu e ninguém notou".

---

## 4 · Front — o que muda, e o que deliberadamente não muda

### O princípio

`state.agents` **continua existindo no store**, com o mesmo tipo (`StudioAgent[]`) e os
mesmos consumidores. O que muda é **quem o semeia** e **o que as mutações fazem antes de
tocá-lo**. Isso é o que mantém o Risco R-3 pequeno: nenhum dos sete consumidores
(`CastSection`, `PickAgentDialog`, `AgentRepertoire`, `DeliverableView`, `squadsUsingAgent`,
`studioAgentsToExperts`, `perspectivaDoAgente`) muda de assinatura.

É o desenho que o próprio store prometeu:

> *"quando elas nascerem, `studio-api.ts` troca o reducer por `apiFetch` e os consumidores
> (hooks/telas) não mudam"*

### `studio/lib/agents-api.ts` (novo)

Cliente de transporte, no molde exato de `studio-api.ts`: passa por `apiFetch` (base URL,
`Authorization: Bearer`, CSRF, retry no 401), propaga `ApiError`, e traz `erroDoAgente()`.

⚠ Herda a advertência que abre `studio-api.ts`: **nenhum campo de provider, modelo ou
endpoint no tipo do cliente**.

### `studio/lib/use-studio-agents.ts` (novo)

`useFetch` sobre `/squad/studio/agents` — a dedup por chave (`url::token::invalidateKey`) é
o que impede o double-invoke do StrictMode de virar duas requisições, exatamente como
`use-library-agents.ts` documenta. Expõe `{ agents, loading, error, recarregar }`.

Depois de cada escrita bem-sucedida, `recarregar()` bump o `invalidateKey` — é como a lista
reflete a mudança sem F5 (P2/AC4).

### `studio-store.tsx`

| Ação | Antes | Depois |
|---|---|---|
| seed | `loadStudioCorpus().agents` | `[]` |
| — | — | **`agents/loaded`** (nova): substitui a coleção pelo que a rota trouxe |
| `agent/create` | escreve na memória | permanece, mas só é despachada **depois** do 201 |
| `agent/update` | idem | idem, depois do 200 |
| `agent/remove` | desfaz create não confirmado | passa a ser também o efeito local do 204 |

O reducer segue sendo a fonte que a tela lê; a rede é quem decide se a mutação acontece.
"Escreve, e só então reflete" é o que faz o `return false` do `onSaveAgent` continuar
válido (P2/AC3): falhou a rota, o store não muda, a ficha fica aberta.

### `studio-fixture.ts`

Para de semear `agents`. Continua semeando `squads`, `recipes`, `methods` e `dossiers` —
eles seguem em memória (Out of Scope).

### `ComposeView.tsx` — aba `agents`

- `useCorpusAgents()` → `useStudioAgents()` na **aba do estúdio**. `withSeedPresentation`
  segue aplicado (P2/AC5), então os 22 do corpus não perdem a ilustração.
- O merge `doCorpus`/`daApi`/`soDaLoja` some: passa a haver **uma** fonte.
- `onSaveAgent` chama `atualizarAgente()` e só despacha no sucesso.
- `criarAgente` chama `criarAgente()` da API.
- `Criar agente` / `Editar` / `Excluir` atrás de `useCanCurateLibrary()` (R18) — o helper já
  existe, criado por `library-curadoria-somente-mjv-admin`.

### `AgentEditorView.tsx`

O `salvar()` deixa de ser `dispatch` síncrono: vira `async`, com estado de envio no botão.
Os dois toasts mudam de texto — hoje eles **dizem ao usuário que nada persiste**
(*"Válido nesta aba até a rota de escrita do painel existir."*), e essa frase deixa de ser
verdade. O mesmo vale para a fala de abertura do chat.

### `AgentsExplorer.tsx` (🟡)

Ganha **uma** prop opcional: `onExcluirAgente?: (expert: Expert) => Promise<boolean>`.
Ausente (o caso da biblioteca) → nenhum gesto de excluir aparece. Presente (o caso do
estúdio) → item no menu da ficha, com o `confirm()` que o `ComposeView` já monta para
descartar alterações.

Prop **opcional e ausente por padrão** é o que garante que o `LibraryView` não ganhe o
gesto sem pedir. (O contrário — obrigatória com default — seria fail-open, o erro que
`library-curadoria-somente-mjv-admin` registrou em `canUpload`.)

---

## 5 · Ordem de construção

Backend inteiro antes do front: o front não tem como ser verificado contra uma rota que não
existe, e um front que fala com mock volta a ser o problema que esta entrega fecha.

```
1. migration + models          → o banco aceita arquivar
2. writer.gravar_expert        → escrita transacional, testada sem HTTP
3. writer.arquivar_expert      → recusa por uso, testada sem HTTP
4. scoping + ingestor          → o arquivado some; o ingestor larga a família
5. require_mjv_admin           → gate de papel, testado sem banco
6. routes/studio_agents.py     → as 5 rotas
   ────── backend verde ──────
7. agents-api.ts + hook        → transporte
8. store + fixture             → a origem
9. ComposeView + AgentEditorView → os gestos
10. AgentsExplorer             → excluir (🟡 — diff antes de entregar)
```

1–3 e 5 são independentes entre si depois da migration; 7 pode começar assim que o contrato
de 6 estiver escrito (o `.md` das rotas basta), mas só fecha contra o servidor de verdade.
