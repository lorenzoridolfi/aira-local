# Participantes do Squad Studio: decisões

**Data:** 2026-09-30
**Spec:** `spec.md`

Decisões tomadas com o usuário antes da spec. Travadas: o design as segue, não as reabre.

---

## D-1 — Uma rota só, nova, ao lado de `/squad/v3/agents`

`GET /squad/v3/participants` devolve agentes e personas numa lista única. `GET /squad/v3/agents`
**não muda**: ela sai da fábrica de CRUD (`src/v3/routes/_crud.py:57`) e alimenta o store de
edição do Studio (`use-studio-agents.ts`). Alterar o contrato dela quebraria os dois.

Descartadas:
- **BFF no `api-app`**: o serviço não tem modelo de persona nem cliente HTTP para os outros
  dois; seriam dois clientes novos sem ganho.
- **HTTP do squad para o personas**: não há rota "personas do tenant"; seriam N+1 chamadas
  (grupos e depois personas de cada grupo), uma URL nova no secret e as falhas dos dois serviços
  somadas.
- **Composição no front**: não atende a rota única e mantém o N+1 de `use-studio-personas.ts`.
- **Agregação no gateway**: o gateway é proxy e não guarda regra de domínio.

## D-2 — A leitura é uma VIEW no schema `ai_crew`, versionada pelo Alembic do squad

Escolha do usuário, com os riscos apresentados. `ai_crew.v_participants` junta, via `UNION ALL`,
os agentes (`ai_crew.expert` + versão vigente) e as personas (`personas.personas` +
`personas.grupos_persona`), com as mesmas colunas para os dois e uma coluna `kind`.

Mesmo banco (`airadb`), mesma engine, schemas diferentes: é o precedente de
`src/user_directory.py` (cross-schema para `public.*`, decisão C-4).

**Ganhos:** o formato da lista é controlado pelo time do squad, sem PR nem deploy no personas;
a rota vira um `SELECT` só; a regra de tenant fica num `WHERE` único.

**Custos aceitos (ver `spec.md`, Riscos):**
- R-1: a migration depende de `personas.*` já existir (ordem de deploy e suíte `-m pg`).
- R-2: o Postgres impede o personas de alterar ou apagar as colunas lidas pela view. Mudança de
  coluna usada exige `DROP VIEW` do lado deles e recriação do lado do squad.

## D-3 — Escopo por quem chama

| Quem chama | `x-customer-id` | Agentes | Personas |
|---|---|---|---|
| `mjv-admin` | ausente | **todos**: compartilhados + de todos os tenants | **de todos os tenants** |
| `mjv-admin` | presente (T) | compartilhados + os de T | as de T |
| `mjv-member` | presente (T, atribuído) | compartilhados + os de T | as de T |
| `mjv-member` | presente (T, não atribuído) | 403 | 403 |
| `mjv-member` | ausente | tenant resolvido como hoje (`get_resolved_tenant_id`) | idem |
| usuário de cliente | (ignorado) | compartilhados + os do tenant do JWT | as do tenant do JWT |

- O ramo "`mjv-admin` sem cliente = tudo" **é novo**. O `get_resolved_tenant_id` atual, nesse caso,
  cai para o customer padrão do usuário e depois para o `x-tenant-id`. Por isso o escopo "tudo"
  é resolvido por uma dependency **própria** desta rota, que delega ao resolvedor atual em todos
  os outros casos. O `get_resolved_tenant_id` não muda (ele protege `sessions`).
- Precedência de slug no escopo de um tenant: **o agente do tenant vence o compartilhado de mesmo
  slug**, igual a `ai_crew/scoping.py:resolver` (`ORDER BY (tenant_id IS NOT NULL) DESC`). No
  escopo "tudo" não há precedência: todos aparecem, cada um com o seu `tenant_id`.

## D-4 — Personas são escopadas pelo tenant do GRUPO

O tenant de uma persona é `personas.grupos_persona.tenant_id` (via `grupo_id`). Não
`personas.personas.tenant_id`, que tem default de dev e não é o que o serviço de personas usa
para listar grupos (`repositories.py:274-290`). A view faz `JOIN` (não `LEFT JOIN`) com o grupo.
Consequência aceita: persona sem `grupo_id` não aparece **em escopo nenhum**, nem no "tudo". Uma
persona com `tenant_id` nulo na lista seria confundida com o acervo compartilhado, e isso só vale
para agentes.

## D-5 — Nome da feature

`squad-studio-participants` (pedido do usuário). O nome da rota segue o padrão em inglês da v3
(`agents`, `methods`, `dossiers`): `/squad/v3/participants`.
