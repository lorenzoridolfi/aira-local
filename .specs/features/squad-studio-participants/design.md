# Participantes do Squad Studio: design

**Spec:** `spec.md` · **Decisões:** `context.md` (D-1 a D-5)
**Status:** Draft
**Data:** 2026-09-30

---

## Visão geral

```mermaid
graph LR
  subgraph web["apps/web · Studio (/canvas/studio/agents)"]
    CV[ComposeView] --> UP[useStudioParticipants]
    CV --> UA[useStudioAgents<br/>(store + CRUD, fica)]
    CV --> PG[usePersonasDoGrupo<br/>(perfil completo no clique)]
  end
  UP -- "GET /squad/v3/participants<br/>+ customerHeaders" --> R
  UA -- "GET /squad/v3/agents" --> A[(rota atual)]
  PG -- "GET /personas/grupos/{id}/personas" --> P[(api-personas, sem mudança)]
  subgraph squad["api-ai-squad"]
    R[v3/routes/participants.py] --> E[tenant.get_escopo_de_leitura]
    R --> L[ai_crew/participantes.listar]
    L --> V[[ai_crew.v_participants]]
  end
  V --> X[(ai_crew.expert + expert_version)]
  V --> PP[(personas.personas + personas.grupos_persona)]
  E --> U[(public.users / mjv_customer_assignments)]
```

Um `GET` resolve o escopo, lê uma view e devolve a lista. A view é só projeção: não recebe
parâmetro e não sabe de tenant. O escopo e a precedência de slug ficam na consulta Python
(`participantes.listar`), porque dependem de quem chama.

---

## Achados que mudam a spec (SPEC_DEVIATION)

| # | Achado | Consequência |
|---|---|---|
| DV-1 | A pré-visualização da persona no Studio (`PersonaUserPreview`, `PersonaProfileSections`) lê o **perfil completo** (`narrativa`, `personalidade`, `axiomas`, `badges`…) e hoje o tira da própria lista: não há busca de detalhe no clique (`AgentsExplorer.tsx:217-222`). | O item enxuto da rota não alimenta a pré-visualização. O perfil é buscado no clique, por grupo. |
| DV-2 | `GET /personas/{id}` filtra por `user_id` (`repositories.py:66-112`): um mjv-admin que abre persona criada por outro usuário recebe 404. | A busca do DV-1 usa `GET /personas/grupos/{grupo_id}/personas`, a mesma de hoje, e acha a persona pelo `id`. SSP-16 muda de texto. |
| DV-3 | O seletor de grupo em modo controlado precisa da lista de grupos; `PersonaGroup` exige `description`, e a busca lê `group.description` (`ComposeView.tsx:430-440`). | O grupo do item de persona leva `description`. Os grupos são derivados dos itens no front. **O `groups` do backend (SSP-18) sai**: não há o que ele traga que os itens não tragam. |
| DV-4 | Hoje a aba "Todos" não mostra persona nenhuma: sem grupo ativo, nada é buscado (`AgentsExplorer.tsx:229-254`). | Com a rota, "Todos" passa a mostrar as personas do escopo. É mudança de comportamento visível, e é o que a spec pede. |
| DV-5 | `state.agents` tem ~10 consumidores fora da lista (plano, prateleiras, editor, rascunho). | `useStudioAgents` continua montado. A rota nova troca só a **fonte da lista**, e as duas buscas precisam recarregar juntas depois de uma escrita. |

---

## Reuso

| O quê | Onde | Como |
|---|---|---|
| Versão vigente | `ai_crew/leitura.py:73-80` (`vigente`) | Mesma ordenação, escrita literal na migration (migration não importa código do app). R-6 cobre a divergência. |
| Precedência do tenant | `ai_crew/scoping.py:90-92` | Mesma regra, em `DISTINCT ON (slug) … ORDER BY (tenant_id IS NOT NULL) DESC`. |
| Resolução de tenant | `tenant._resolve_tenant_id` (`tenant.py:141`) | Chamada sem alteração em todo caso que não é "mjv-admin sem cliente". |
| Leitura no banco | `_crud._ler` → `db.read` + `routes._guard` | Mesmo caminho (e o mesmo 503 do guard). |
| Fallback de demografia | `domain/persona_dados.py:163` (`resumo_fields`, no personas) | Caminhos do JSON copiados para o `COALESCE` (R-4). |
| Dublês de schema alheio | `conftest.py:507` (`_PUBLIC_DDL`, `public_doubles`) | Mesmo molde para `personas.*`. |
| Busca com headers | `hooks/use-fetch.ts` + `useTenantScope()` | Os headers entram na chave: trocar de cliente já recarrega. |
| Avatar da persona | `personaAvatarSrc` (`lib/persona-profile.ts:51`) | Recebe `nome`, `sexo`, `idade`, que o item carrega. |
| Card e explorer | `AgentsExplorer`, `AgentCard`, `PersonaAgentCard` | Sem mudança de props: o front converte o item para `Expert` / `PersonaMember`. |

---

## Backend (`apps/api-ai-squad`)

### B1 · Migration: `ai_crew.v_participants`

- **Onde:** `alembic/versions/<rev>_ai_crew_v_participants.py`. `down_revision` = a cabeça no dia
  (hoje `b4d7f2e6c318`; a árvore tem migrations apagadas não commitadas, então conferir com
  `alembic heads` antes).
- **Schema:** `ai_crew.models.SCHEMA` (vem de `AI_CREW_DB_SCHEMA`), como as outras migrations do
  `ai_crew`. `personas` é literal: é o nome fixo no Alembic do personas (`alembic/env.py:35-49`).
- **Downgrade:** `DROP VIEW IF EXISTS {S}.v_participants`.
- **Docstring obrigatória:** lista as colunas lidas de `personas.*` e o procedimento de R-2.

```sql
CREATE OR REPLACE VIEW {S}.v_participants AS
SELECT 'agent'::text                 AS kind,
       i.id::text                    AS ref_id,
       i.slug                        AS slug,
       v.name                        AS name,
       v.description                 AS description,
       v.avatar_url                  AS avatar_url,
       NULL::text                    AS group_id,
       v.group_label                 AS group_label,
       NULL::text                    AS group_description,
       v.traits                      AS traits,
       v.archetype                   AS archetype,
       i.tenant_id                   AS tenant_id,
       NULL::text AS idade, NULL::text AS genero, NULL::text AS profissao, NULL::text AS cidade
  FROM {S}.expert i
  JOIN LATERAL (SELECT * FROM {S}.expert_version x WHERE x.expert_id = i.id
                ORDER BY (x.id = i.published_version_id) DESC, x.version DESC LIMIT 1) v ON true
 WHERE i.archived_at IS NULL
UNION ALL
SELECT 'persona', p.id, NULL, p.nome, NULL, NULL,
       g.id, g.label, g.description, '{}'::text[], NULL,
       g.tenant_id,                                   -- D-4: o tenant é o do GRUPO
       COALESCE(j.d #>> '{demografia,idade}',
                j.d #>> '{identidade_completa,identity_core,demographics,idade}',
                j.d #>> '{perfil_basico,idade}'),
       COALESCE(j.d #>> '{demografia,genero}',
                j.d #>> '{identidade_completa,identity_core,demographics,genero}',
                j.d #>> '{perfil_basico,genero}'),
       COALESCE(j.d #>> '{perfil_basico,profissao}',
                j.d #>> '{demografia,socioeconomico,ocupacao}',
                j.d #>> '{identidade_completa,identity_core,demographics,socioeconomico,ocupacao}'),
       COALESCE(j.d #>> '{demografia,localizacao,cidade}',
                j.d #>> '{identidade_completa,identity_core,demographics,localizacao,cidade}',
                j.d #>> '{perfil_basico,cidade}')
  FROM personas.personas p
  JOIN personas.grupos_persona g ON g.id = p.grupo_id  -- D-4: sem grupo, fora
  CROSS JOIN LATERAL (
      SELECT CASE WHEN pg_input_is_valid(p.dados, 'jsonb') THEN p.dados::jsonb END AS d
  ) j;
```

Por que assim:
- **Colunas fixas e só as de card.** `model`, `persona` (system prompt), `dados` e
  `prompt_simulacao` não entram na view. O que não é coluna não tem como vazar (SSP-05), e é a
  regra de `leitura.py` ("não é filtrar depois: é não trazer").
- **`pg_input_is_valid` (R-3).** Existe desde o Postgres 16. O CDK declara RDS `VER_16_12`
  (`infra/cdk/lib/rds-construct.ts:37`), e o compose local usa `postgres:17-alpine`. **A versão
  real do RDS de dev e homolog é conferida em T0**, antes da migration. JSON válido que não é
  objeto (array, string) cai em `NULL` no `#>>`, sem erro.
- **`#>>` devolve texto.** A conversão de `idade` para número é feita no Python, com tolerância a
  lixo (`"35 anos"` → `None`).
- **Diferença conhecida (R-4):** `resumo_fields` escolhe o bloco inteiro (`demografia` **ou**
  `identity_core`); o `COALESCE` cai campo a campo. Aceito na spec.

### B2 · Escopo de leitura: `tenant.get_escopo_de_leitura`

- **Onde:** `src/tenant.py`, ao lado de `_resolve_tenant_id`. O comentário de
  `require_mjv_admin` pede um único leitor de `x-app-roles` por arquivo, e o critério de "é
  admin" tem de ser o mesmo.
- **Interface:**
  ```python
  @dataclass(frozen=True)
  class EscopoDeLeitura:
      tenant_id: str | None   # None SÓ quando `todos` é True
      @property
      def todos(self) -> bool: ...

  async def get_escopo_de_leitura(
      request: Request, directory: UserDirectory = Depends(get_user_directory)
  ) -> EscopoDeLeitura
  ```
- **Regra:**
  1. Sem `x-user-sub` → 401 (mesmo texto de `_resolve_tenant_id`).
  2. `mjv-admin` em `x-app-roles` **e** `x-customer-id` ausente ou vazio → `EscopoDeLeitura(None)`,
     que é "tudo".
  3. Todo o resto → `EscopoDeLeitura(await _resolve_tenant_id(request, directory))`. Os 403, 503,
     401 e o header de cliente ignorado para quem não é MJV continuam como estão.
- **Por que um objeto e não `str | None`:** um `None` esquecido em outro chamador viraria "ver
  tudo" em silêncio. Com o objeto, "tudo" só existe se alguém o pedir por nome.
- `get_resolved_tenant_id` **não muda**: ele protege `sessions`, e lá "mjv-admin sem cliente"
  continua caindo no customer padrão.

### B3 · Leitura: `ai_crew/participantes.py`

- **Interface:** `listar(conn, escopo: EscopoDeLeitura, kind: str | None) -> list[dict]`. Síncrona
  sobre `conn`, como `leitura.listar`, e chamada por `db.read(lambda s: s.run_sync(...))`.
- **Consulta, escopo "tudo":**
  `SELECT … FROM {S}.v_participants WHERE (:kind IS NULL OR kind = :kind)`
- **Consulta, escopo T:**
  ```sql
  SELECT * FROM (
    SELECT DISTINCT ON (slug) *
      FROM {S}.v_participants
     WHERE kind = 'agent' AND (tenant_id IS NULL OR tenant_id = :t)
     ORDER BY slug, (tenant_id IS NOT NULL) DESC      -- SSP-09
  ) a
  UNION ALL
  SELECT * FROM {S}.v_participants WHERE kind = 'persona' AND tenant_id = :t
  ```
  mais o filtro de `kind`, se houver.
- **Pós-processamento (Python):**
  - `ref = f"{kind}:{ref_id}"` (SSP-04).
  - `demographics.idade`: `int` se o texto for um número inteiro, senão `None`.
  - `tags`: `traits` no agente; na persona, `["{idade} anos", profissao, cidade]` sem os nulos.
  - Ordem (SSP-06): agentes antes de personas, e dentro de cada tipo por `name.casefold()`, com
    `ref` desempatando para a ordem ser estável.

### B4 · Schemas: `v3/schemas.py`

```python
class GrupoDoParticipante(BaseModel):
    id: str | None
    label: str
    description: str | None = None

class _Participante(BaseModel):
    ref: str
    name: str
    description: str | None
    avatar_url: str | None
    group: GrupoDoParticipante | None
    tags: list[str]
    tenant_id: str | None

class ParticipanteAgente(_Participante):
    kind: Literal["agent"]
    slug: str
    archetype: str

class Demografia(BaseModel):
    idade: int | None; genero: str | None; profissao: str | None; cidade: str | None

class ParticipantePersona(_Participante):
    kind: Literal["persona"]
    id: str
    demographics: Demografia

Participante = Annotated[ParticipanteAgente | ParticipantePersona, Field(discriminator="kind")]

class RespostaDosParticipantes(BaseModel):
    items: list[Participante]
```

- `group` do agente é `{id: null, label: group_label}` quando há rótulo, senão `null`.
- `extra` fica no default do Pydantic (ignora). O que protege contra vazamento é a view (B1), não
  o schema.

### B5 · Rota: `v3/routes/participants.py`

```python
router = APIRouter(prefix="/participants", tags=["v3"])

@router.get("", response_model=RespostaDosParticipantes)
async def listar(
    kind: Literal["agent", "persona"] | None = None,        # SSP-19: outro valor → 422
    escopo: EscopoDeLeitura = Depends(get_escopo_de_leitura),
): ...
```

- Montada no mesmo laço de `main.py:171-174`, com prefixo `/squad/v3`.
- Não usa `montar_router`: não é CRUD e não tem escrita.
- Log de uma linha por chamada: escopo (`todos` ou tenant) e contagens por `kind`. Sem nomes de
  personas.

### B6 · Testes (`-m pg` e unitários)

- **`conftest.py`, `prepared_db` (R-1):** antes do `upgrade head`, derruba e recria o schema
  `personas` com dublês de `personas.grupos_persona` e `personas.personas`, com as colunas que a
  view lê e **os tipos de produção** (`String(36)` = `varchar(36)`, `dados` = `text`). Ordem:
  `DROP ai_crew` → `DROP personas` → dublês → `upgrade`. O banco de teste é descartável e já passa
  pelo `guard_not_rds`.
- **Fixture `personas_doubles`:** `TRUNCATE` nas duas tabelas na entrada e na saída, como
  `public_doubles`.
- **`tests/test_pg_routes_v3_participants.py`:**
  - uma linha da tabela D-3 por caso (SSP-07, 08, 10);
  - precedência de slug (SSP-09);
  - agente arquivado fora; rascunho × publicada (SSP-06);
  - `dados` inválido e persona sem grupo (Edge Cases);
  - nenhuma das chaves `model`, `persona`, `dados`, `prompt_simulacao` em nenhum item (SSP-05);
  - paridade com `/squad/v3/agents` no escopo compartilhado: mesmos `slug`, `name`,
    `description`, `avatar_url`, `traits`, `archetype` (R-6, SSP-17);
  - `?kind=` e 422 (SSP-19).
- **`tests/test_tenant_escopo_de_leitura.py` (sem banco):** o `UserDirectory` falso de
  `test_tenant_resolucao.py`. Cobre: mjv-admin sem cliente → `todos`; com cliente → tenant sem
  consultar atribuição; mjv-member sem atribuição → 403; cliente → tenant do token; sem `sub` → 401.

---

## Front (`apps/web/src/features/aira-squad/studio`)

### F1 · Transporte: `lib/participants-api.ts`

Tipos espelhando B4 (`ParticipanteV3 = ParticipanteAgenteV3 | ParticipantePersonaV3`,
discriminado por `kind`) e `PARTICIPANTES = "/squad/v3/participants"`. Só tipos e caminho, como
`agents-api.ts`.

### F2 · Hook: `lib/use-studio-participants.ts`

```ts
useStudioParticipants(revisao: number): {
  agentes: ParticipanteAgenteV3[];
  personas: ParticipantePersonaV3[];
  loading: boolean;
  error: string | null;
}
```

- `useFetch(PARTICIPANTES, separar, revisao, customerHeaders)`, com `customerHeaders` de
  `useTenantScope()`.
- **Não usa `deferred` como trava.** Hoje `deferred` significa "mjv-admin sem cliente"; aqui é o
  caso "tudo" (D-3), que precisa buscar. Um comentário no topo explica, porque é o oposto de
  `use-studio-personas.ts`.
- Os arrays vazios têm identidade estável, no molde de `SEM_AGENTES`.

### F3 · Conversão: `lib/participant-to-vitrine.ts`

- `agenteParaExpert(p, catalogo?)`: monta um `StudioAgent` de lista (o mesmo que `paraOStore`
  monta hoje) e chama `studioAgentToExpert`. O card fica **idêntico** ao de hoje, inclusive
  `skills: []` (DV-5, e o comportamento atual). `group` vira `p.group?.label` (o `Expert.group`
  é string).
- `personaParaMembro(p)`: `PersonaMember` com um `PersonaProfile` parcial (`id`, `nome`,
  `sexo ← genero`, `idade`, `profissao`, `cidade`) e um `PersonaGroup`
  (`{id, label, description}`). Basta para o card, o painel, a trilha e a busca.
- `gruposDasPersonas(personas)`: `PersonaGroup[]` sem repetição, na ordem em que aparecem (DV-3).

### F4 · Perfil no clique: `lib/use-personas-do-grupo.ts`

- `usePersonasDoGrupo(grupoId: string | null): { perfil(id): PersonaProfile | undefined; loading; error }`.
- Busca `GET /personas/grupos/{grupoId}/personas` (a de hoje), com cache por grupo e
  `customerHeaders`. **Não trava em `deferred`**: no escopo "tudo" o mjv-admin também abre a
  persona. A rota do personas não filtra por tenant (é uma pendência de lá, fora desta spec), então
  a busca funciona sem header de cliente.
- Enquanto o perfil não chega, a pré-visualização usa o parcial de F3 com o estado de
  carregamento. Se a busca falha, mostra o erro e mantém o parcial.

### F5 · `useStudioAgents` expõe `revisao`

O número que já invalida `GET /squad/v3/agents` depois de cada escrita passa a sair do hook. O
`ComposeView` o repassa a `useStudioParticipants`, e a lista recarrega junto com o store (DV-5).
Sem isso, um agente recém-salvo apareceria no editor e não na lista.

### F6 · `ComposeView.tsx`

- `experts` = `agentes` de F2 → `agenteParaExpert`, mais o `agenteEmBranco` (o rascunho de
  "Criar agente", como hoje).
- `personas` = `personas` de F2 → `personaParaMembro`; `personaGroups` = `gruposDasPersonas`.
- A busca (`:430-440`) não muda: lê `name/role/description` e `nome/group.label/group.description`,
  que F3 preenche.
- `personasVazio` passa a vir de F2 (carregando, erro, vazio). O caso "Escolha um cliente" some,
  porque sem cliente o mjv-admin vê tudo.
- O clique em persona (`selection.kind === "persona-user"`) aciona F4 com o `personaGroupId`.
- `useStudioPersonas` sai do `ComposeView`. Continua existindo para os outros usos dele, se houver:
  **a confirmar em T-front-1** com `grep`.
- `carregarFicha`, `onSaveAgent`, `perspectiveOf` e os consumidores de `state.agents` **não
  mudam**.

### F7 · Testes do front

- `participant-to-vitrine.test.ts`: conversões, incluindo a paridade do card com `studioAgentToExpert`
  e `sexo ← genero`.
- `use-studio-participants.test.ts`: `apiFetch` mockado (molde de `use-studio-personas.test.ts`);
  headers com e sem cliente, recarga ao trocar de cliente e ao mudar `revisao`.
- `ComposeView.test.tsx`: o mock de `use-studio-personas` dá lugar a um de `use-studio-participants`
  e outro de `use-personas-do-grupo`. As suítes ASM-16..19 são reescritas para o novo contrato. O
  caso "sem-cliente" passa a afirmar "vê tudo". Entra um caso novo: "Todos" mostra personas (DV-4).
- O portão manual da skill `aira-front` vale na execução.

---

## T0 · Verificações antes de codar

| # | Verificação | Como | Se falhar |
|---|---|---|---|
| T0-1 | Versão do Postgres em dev e homolog ≥ 16 | `SHOW server_version` | Trocar `pg_input_is_valid` por uma função `plpgsql` com `EXCEPTION` no `ai_crew`. |
| T0-2 | O papel do squad lê `personas.*` | `SELECT has_table_privilege('personas.personas','SELECT')` com a URL do squad | `GRANT` pelo dono do schema: é pedido para plataforma, e bloqueia a entrega. |
| T0-3 | O schema `personas` existe antes do `upgrade` do squad em todo ambiente | O personas migra no `entrypoint.sh` a cada boot; o squad migra fora do boot (`entrypoint.sh:5`). Confirmar em dev e homolog que o schema já existe. | Documentar a ordem no README do squad. |
| T0-4 | Volume no escopo "tudo" | `SELECT count(*) FROM personas.personas p JOIN personas.grupos_persona g ON g.id = p.grupo_id` | Acima de ~2 mil, paginação vira P1 (R-5). |
| T0-5 | O filtro por tenant desce para dentro do `UNION ALL` | `EXPLAIN` da consulta de B3 no dev: tem de aparecer `Index Scan` em `grupos_persona.tenant_id` | Trocar a view por duas (`v_participant_agents`, `v_participant_personas`). |

---

## Riscos: o que o design resolve e o que sobra

| Risco | Tratamento |
|---|---|
| R-1 ordem de migration | B6 (dublês antes do `upgrade`) e T0-3. |
| R-2 a view trava o personas | Docstring de B1 e nota em `.specs/codebase/ARCHITECTURE.md`. Só afeta **ação manual**: nenhum deploy roda `downgrade` (o `entrypoint.sh` do personas e o migrate do squad só fazem `upgrade head`). Um `alembic downgrade` do personas que passe por `g7b8c9d0e1f2` (`drop_column grupo_id`) ou pela inicial (`drop_table personas`) **falha com erro explícito** do Postgres, antes de chegar ao `DROP SCHEMA personas CASCADE` de `a81d87e05bca:129`. A view só sumiria em silêncio com um `DROP SCHEMA personas CASCADE` rodado à mão, fora do Alembic. Procedimento na nota: no squad, `alembic downgrade <revisão anterior à da view>` (o `downgrade()` de B1 faz o `DROP VIEW` e o `alembic_version` fica coerente); depois, a operação do personas; por fim, `alembic upgrade head` no squad, que recria a view. Um `DROP VIEW` à mão **não** serve: o Alembic do squad continuaria achando a migration aplicada e não a recriaria. |
| R-3 JSON inválido | `pg_input_is_valid` (B1) e T0-1. |
| R-4 fallback | Aceito. |
| R-5 volume | T0-4. |
| R-6 duas regras de "vigente" | Teste de paridade em B6. |
| Novo: store e lista desencontrados | F5. |
| Novo: `/personas/grupos/{id}/personas` sem filtro de tenant | É a rota que já está em uso hoje. Registrada como pendência do personas, sem correção aqui. |
| Novo: agente de tenant sem ficha | `GET /squad/v3/agents/{slug}` só lê o acervo compartilhado. Hoje não existe agente de tenant (nenhuma rota os grava), então não há impacto. Quando existir, a ficha precisa de escopo. Registrado como pendência. |
