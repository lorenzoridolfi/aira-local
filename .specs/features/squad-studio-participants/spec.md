# Participantes do Squad Studio (agentes + personas numa rota): especificação

**Escopo:** Large. Dois apps (`api-ai-squad`, `web`), 1 migration (view), 1 rota nova, 1 hook novo.
**Decisões:** `context.md` (D-1 a D-5)
**Data:** 2026-09-30

---

## Problema

A listagem de participantes do Squad Studio (`/canvas/studio/agents`, `ComposeView.tsx` →
`AgentsExplorer`) mostra agentes e personas vindos de dois serviços, por caminhos diferentes:

- agentes por `GET /squad/v3/agents`, só o acervo compartilhado (`tenant_id IS NULL`,
  `leitura.py:92`) e sem header de cliente (`use-studio-agents.ts`);
- personas por `GET /personas/grupos` e depois `GET /personas/grupos/{id}/personas`, uma chamada
  por grupo, com `x-customer-id` (`use-studio-personas.ts`).

Os dois formatos são diferentes (slug × uuid, `AgentResumo` × `PersonaDetalheResponse`), e o
front converte cada um à mão (`studio-to-vitrine.ts`, `PersonaMember`). Não existe um lugar que
diga "estes são os participantes que este usuário pode ver".

## Objetivos

- [ ] **G1**: uma chamada devolve agentes e personas visíveis para quem chama, num formato
      único que o card e a busca consomem sem saber de qual serviço veio o item.
- [ ] **G2**: o escopo segue a tabela de D-3. Nenhum cliente vê agente de outro tenant nem
      persona de outro tenant.
- [ ] **G3**: a aba de participantes do Studio mostra agentes e personas a partir dessa rota.

## Fora do escopo

| Item | Razão |
|---|---|
| Alterar `GET /squad/v3/agents` ou o store de edição do Studio | D-1. O CRUD de agentes continua como está. |
| Ficha completa na lista (persona, métodos, dossiês, narrativa da persona) | A ficha continua sob demanda: `GET /squad/v3/agents/{slug}` e `GET /personas/grupos/{id}/personas` (design DV-1). |
| Criar ou editar persona pelo Studio | A sub-aba de personas é leitura. |
| Rota para gravar agente de cliente | A v3 só grava o acervo compartilhado (D-4 de `squad-v3-crud-ai-crew`). A lista **suporta** agentes de tenant, mas hoje não há rota que os crie. |
| Paginação | `/squad/v3/agents` também não pagina. Ver R-5. |
| Métodos e dossiês na lista | Não são participantes. |
| Mudar o escopo das rotas de `/personas/*` | A inconsistência delas (por `user_id` × por tenant × sem filtro) é registrada, não corrigida aqui. |

---

## User Stories

### P1: Listar participantes numa rota ⭐ MVP

**User Story**: Como front do Studio, quero uma rota que devolva agentes e personas no mesmo
formato para montar a lista de participantes com uma chamada.

**Acceptance Criteria**:

1. WHEN `GET /squad/v3/participants` é chamado THEN o serviço SHALL responder
   `{ "items": Participante[] }`, com agentes e personas na mesma lista.
2. WHEN um item é agente THEN ele SHALL ter `kind: "agent"`, `ref: "agent:<id>"`, `slug`,
   `name`, `description`, `avatar_url`, `group` (`{ id: null, label }` ou `null`), `tags`
   (os `traits`), `archetype` e `tenant_id` (`null` = acervo compartilhado).
3. WHEN um item é persona THEN ele SHALL ter `kind: "persona"`, `ref: "persona:<uuid>"`, `id`,
   `name`, `description: null`, `avatar_url: null`, `group: { id, label, description }` (o grupo),
   `tags` (idade, profissão e cidade presentes, em texto), `demographics`
   (`{ idade, genero, profissao, cidade }`, cada um anulável) e `tenant_id`.
4. WHEN dois itens têm o mesmo `slug` (agentes de tenants diferentes no escopo "tudo") THEN os
   `ref` SHALL ser diferentes. `ref` é a chave única da lista.
5. WHEN a resposta é montada THEN nenhum campo de modelo de LLM (`expert_version.model`) SHALL
   sair, nem o `dados` bruto da persona, nem `prompt_simulacao`.
6. WHEN a lista é ordenada THEN agentes SHALL vir antes das personas, e dentro de cada tipo por
   `name` (ordem da aba "Todos" hoje em `AgentsExplorer`).
7. WHEN o agente está arquivado (`archived_at` preenchido) THEN ele SHALL não aparecer.
8. WHEN o agente tem versão publicada e rascunho THEN os campos SHALL vir da mesma versão que
   `GET /squad/v3/agents` mostra (`leitura.vigente`).

**Independent Test**: suíte `-m pg` semeia 2 agentes compartilhados e 2 personas de um grupo do
tenant T; como `mjv-admin` com `x-customer-id: T`, a rota devolve os 4 itens com os campos acima.

---

### P1: Escopo por tenant ⭐ MVP

**User Story**: Como plataforma, quero que cada chamador veja só os participantes a que tem
direito, pela tabela de D-3.

**Acceptance Criteria**:

1. WHEN `mjv-admin` chama sem `x-customer-id` THEN a rota SHALL devolver todos os agentes não
   arquivados (compartilhados e de todos os tenants) e as personas de todos os tenants.
2. WHEN a chamada tem tenant resolvido T (qualquer papel, pela D-3) THEN a rota SHALL devolver
   os agentes compartilhados, os agentes de T e as personas cujo **grupo** é de T.
3. WHEN, no escopo de T, existe agente de T e agente compartilhado com o mesmo `slug` THEN SHALL
   aparecer só o de T (precedência de `ai_crew/scoping.py:resolver`).
4. WHEN a chamada tem tenant T THEN nenhum agente ou persona de outro tenant SHALL aparecer.
5. WHEN falta `x-user-sub` THEN a rota SHALL responder 401.
6. WHEN um `mjv-member` pede um `x-customer-id` ao qual não está atribuído THEN a rota SHALL
   responder 403.
7. WHEN `public.*` não responde durante a resolução de tenant THEN a rota SHALL responder 503
   opaco (semântica de `get_resolved_tenant_id`).
8. WHEN um usuário de cliente manda `x-customer-id` de outro tenant THEN o header SHALL ser
   ignorado e valer o tenant do JWT (comportamento atual do resolvedor).

**Independent Test**: suíte `-m pg` com agentes em T1, T2 e compartilhado, e personas em grupos de
T1 e T2; um caso por linha da tabela D-3.

---

### P1: A lista do Studio consome a rota ⭐ MVP

**User Story**: Como consultor no Studio, quero ver agentes e personas na lista de participantes
de `/canvas/studio/agents` para escolher quem entra no squad.

**Acceptance Criteria**:

1. WHEN a aba de participantes abre THEN o front SHALL buscar `GET /squad/v3/participants` uma
   vez, com `customerHeaders` de `useTenantScope()` (ausente quando não há cliente, nunca vazio).
2. WHEN o cliente selecionado muda THEN o front SHALL buscar de novo com o novo escopo.
3. WHEN a aba é "Todos" THEN SHALL aparecer agentes e personas; "Especialistas" e
   "Stakeholders" SHALL filtrar agentes pelo `archetype` (regra de `studio-to-vitrine.ts:76`);
   "Personas" SHALL mostrar só `kind: "persona"`.
4. WHEN a busca é usada THEN ela SHALL filtrar pelos campos comuns (`name`, `description`,
   `tags`, `group.label`) nos dois tipos.
5. WHEN o item é persona e não tem `avatar_url` THEN o card SHALL usar o avatar gerado por nome, sexo e
   idade (`personaAvatarSrc`), como hoje.
6. WHEN um agente é aberto THEN a ficha SHALL vir de `/squad/v3/agents/{slug}`, como hoje.
   WHEN uma persona é aberta THEN o perfil completo SHALL vir de
   `/personas/grupos/{grupo_id}/personas` (a busca de hoje, agora no clique), também no escopo
   "tudo". Não de `/personas/{id}`, que filtra por `user_id` (design DV-1, DV-2).
7. WHEN a rota falha THEN a aba SHALL mostrar o estado de erro do Studio e não uma lista vazia
   silenciosa.

**Independent Test**: no app, como `mjv-admin`, abrir `/canvas/studio/agents` com um cliente
escolhido e ver agentes e personas desse cliente; trocar o cliente e ver a lista mudar; sem
cliente, ver personas de todos.

---

### P2: Seletor de grupo sem outra chamada

**User Story**: Como front, quero montar o seletor de grupo da aba Personas com o que a rota já
devolveu.

> Revisado no design (DV-3): o `groups` no backend saiu. Os grupos são derivados dos itens, que
> já trazem `group: { id, label, description }`.

**Acceptance Criteria**:

1. WHEN a aba Personas abre THEN o seletor SHALL listar os grupos dos itens de persona, sem
   repetição, sem chamar `GET /personas/grupos`.

---

### P3: Filtro por tipo

**Acceptance Criteria**:

1. WHEN `?kind=agent` ou `?kind=persona` é passado THEN a rota SHALL devolver só aquele tipo.
2. WHEN `kind` tem outro valor THEN a rota SHALL responder 422.

---

## Edge Cases

- WHEN uma persona tem `dados` que não é JSON válido THEN ela SHALL aparecer com `demographics`
  todo nulo e `tags` vazio, e a listagem SHALL não falhar (R-3).
- WHEN a persona não tem `grupo_id` THEN ela SHALL não aparecer (D-4).
- WHEN um grupo não tem personas THEN ele SHALL não aparecer em `groups`.
- WHEN não há nenhum participante no escopo THEN a rota SHALL responder `200` com
  `{ "items": [] }`.
- WHEN os campos de demografia vêm de fontes diferentes (`demografia`, `identity_core`,
  `perfil_basico`) THEN a view SHALL usar a primeira não nula por campo (R-4).
- WHEN `expert_version.traits` é nulo THEN `tags` SHALL ser `[]`.

---

## Riscos

| # | Risco | Mitigação exigida |
|---|---|---|
| R-1 | O `CREATE VIEW` falha se `personas.personas`/`grupos_persona` não existirem: banco novo, suíte `-m pg` (`conftest.py:447` roda `upgrade head` sem o schema `personas`). | A suíte cria dublês de `personas.*` (tipos iguais aos de produção) **antes** do `upgrade`, no molde de `_PUBLIC_DDL`. Verificar e documentar a ordem de deploy (personas migra antes do squad) em dev e homolog. |
| R-2 | Com a view existindo, migrations do personas que alterem ou apaguem colunas lidas falham (`cannot alter type of a column used by a view`). | A migration lista as colunas lidas no docstring; `ARCHITECTURE.md` registra o acoplamento e o procedimento (`DROP VIEW` do lado do personas, recriação pelo squad). Avisar o time do personas. |
| R-3 | `dados` é `Text`. Um `::jsonb` sobre linha inválida derruba a consulta inteira. | Cast protegido: `pg_input_is_valid` (Postgres 16+) ou função com tratamento de erro. **Versão do RDS a verificar no design.** |
| R-4 | O `COALESCE` por campo não reproduz exatamente `resumo_fields` (que escolhe o bloco inteiro). | Aceito. A diferença só aparece em personas com dados parciais. |
| R-5 | `mjv-admin` sem cliente recebe personas de todos os tenants, sem paginação. | Medir o volume em dev e homolog no design. Se passar do aceitável, paginação vira P1. |
| R-6 | A regra de "versão vigente" passa a existir em dois lugares: `leitura.vigente()` e o SQL da view. | Um teste que compara, para os mesmos agentes, os campos de `/v3/agents` e os de `/v3/participants`. |

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
|---|---|---|---|
| SSP-01 | P1 Listar: rota e envelope `items` | In Tasks | Pending |
| SSP-02 | P1 Listar: campos do item agente | In Tasks | Pending |
| SSP-03 | P1 Listar: campos do item persona | In Tasks | Pending |
| SSP-04 | P1 Listar: `ref` único | In Tasks | Pending |
| SSP-05 | P1 Listar: nada de LLM, `dados` ou prompt na resposta | In Tasks | Pending |
| SSP-06 | P1 Listar: ordem, arquivados fora, versão vigente | In Tasks | Pending |
| SSP-07 | P1 Escopo: `mjv-admin` sem cliente = tudo | In Tasks | Pending |
| SSP-08 | P1 Escopo: tenant T = compartilhado + de T, personas do grupo de T | In Tasks | Pending |
| SSP-09 | P1 Escopo: precedência de slug do tenant | In Tasks | Pending |
| SSP-10 | P1 Escopo: 401 / 403 / 503 / header de cliente ignorado | In Tasks | Pending |
| SSP-11 | P1 View `ai_crew.v_participants` na migration do squad | In Tasks | Pending |
| SSP-12 | P1 Dublês de `personas.*` na suíte `-m pg` antes do `upgrade` (R-1) | In Tasks | Pending |
| SSP-13 | P1 Cast protegido de `dados` (R-3) | In Tasks | Pending |
| SSP-14 | P1 Front: hook da rota com `customerHeaders` e recarga por cliente | In Tasks | Pending |
| SSP-15 | P1 Front: abas, busca e avatar sobre o formato único | In Tasks | Pending |
| SSP-16 | P1 Front: ficha do agente como hoje, perfil da persona por grupo no clique, estado de erro | In Tasks | Pending |
| SSP-17 | P1 Teste de paridade `/agents` × `/participants` (R-6) | In Tasks | Pending |
| SSP-18 | P2 Seletor de grupo derivado dos itens (sem `groups` no backend) | In Tasks | Pending |
| SSP-19 | P3 `?kind=` | In Tasks | Pending |

**Coverage:** 19 total, 19 mapped to tasks (`tasks.md`), 0 unmapped.

---

## Success Criteria

- [ ] A aba de participantes do Studio faz **uma** chamada para listar agentes e personas (hoje
      são 1 + 1 + N por grupo).
- [ ] Cada linha da tabela D-3 tem um teste `-m pg` que passa.
- [ ] `alembic upgrade head` passa num banco limpo com os dublês e num banco com o schema
      `personas` real (dev).
- [ ] Uma persona com `dados` inválido não derruba a listagem (teste).
