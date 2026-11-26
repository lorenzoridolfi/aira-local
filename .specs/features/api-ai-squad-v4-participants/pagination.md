# Participantes paginados (30 em 30) + rolagem infinita na galeria do Estúdio

Decisões do usuário (06/10/2026): busca NO SERVIDOR; uma paginação POR SUB-ABA; filtro de
grupo de persona NO SERVIDOR (lista de grupos vem do escopo, não do que carregou).

## Contrato (v4) — fonte única para backend e front

### GET /squad/v1/participants
Query (todas opcionais):
| param | valores | efeito |
|---|---|---|
| `kind` | `agent` \| `persona` | só um tipo (422 se outro valor) |
| `agent_class` | `expert` \| `stakeholder` | só agentes: `stakeholder` = `archetype='stakeholder'`; `expert` = `archetype<>'stakeholder'`. Exclui personas. Combinado com `kind=persona` → 422 |
| `group_id` | id do grupo de persona | só personas desse grupo. Exclui agentes. Combinado com `kind=agent`/`agent_class` → 422 |
| `q` | texto (1–200, trim; vazio = sem filtro) | `ILIKE %q%` (sem acento-sensível não é exigido): agente em name, description, group_label, archetype; persona em nome, label e description do grupo |
| `limit` | 1–100, default **30** | tamanho da página |
| `cursor` | opaco (o `next_cursor` da página anterior) | continua a sequência; cursor inválido → 422 |
Resposta: `{ "items": [...mesmo formato de hoje...], "next_cursor": "<opaco>" | null }`.
Ordem estável (keyset em SQL): **alfabética, agentes e personas intercalados** — `lower(name)` sob a
collation ICU explícita `und-x-icu` (= `Intl.Collator` do front; não a padrão do banco), `ref` desempata (AD-14, substitui "agentes antes de personas"). Cursor `{n, r}`.
Escopo e precedência de slug (tenant vence compartilhado) iguais a hoje, agora em SQL
(DISTINCT ON slug) porque a página não pode depender de pós-processamento em Python.

### GET /squad/v1/participants/groups
Os grupos de persona do MESMO escopo (mesma regra mjv-admin/x-customer-id), com `q` opcional
não aplicado. Resposta: `{ "items": [{ "id", "label", "description", "count" }] }` ordenado
por `lower(label)`, `id`. `count` = personas do grupo no escopo. Sem paginação.

## Front (apps/web, feature aira-squad/studio)
- Mapeamento sub-aba → query: Todos → (nada); Especialistas → `agent_class=expert`;
  Stakeholders → `agent_class=stakeholder`; Personas → `kind=persona` (+ `group_id` quando um
  grupo está escolhido; "Todos" do grupo = sem `group_id`).
- `useStudioParticipants` vira paginado: recebe `{tab, q, groupId, revisao}` + escopo do
  cliente; 1ª página de 30 ao montar e a cada mudança de tab/q(debounce ~300 ms)/grupo/
  cliente/revisao (descarta respostas velhas); `loadMore()` pede `next_cursor` e ACUMULA;
  expõe `agentes`, `personas`, `loading` (1ª página), `loadingMore`, `hasMore`, `error`.
  Modelo: `features/admin/hooks/use-internal-audit.ts` (reqId para descartar resposta velha).
- Rolagem: sentinela com `IntersectionObserver` no fim da grade da galeria (modelo:
  `features/tenants/components/OperationsPanel.tsx`); visível + `hasMore` + não carregando →
  `loadMore()`. Indicador "carregando mais…" enquanto `loadingMore`.
- Busca: o filtro local de participantes em `ComposeView` (`agentesBuscados`) deixa de filtrar
  a lista do servidor — o `q` vai para a rota. O agente em branco (criação) continua local.
- Grupos: barra de grupos da aba Personas alimentada por `/participants/groups` (com "Todos"),
  e a escolha vira `group_id` na rota.
