---
tipo: entidade
tags: [acervo, studio, personas, v4]
aliases: [Participantes, Galeria de participantes, Agentes e personas, participants]
data: 2026-11-02
versao: v4
fontes:
  - apps/api-ai-squad/app/modules/admin/interfaces/http/compat/participants_router.py
  - apps/api-ai-squad/app/modules/admin/domain/participants.py
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/participants.py
  - apps/api-ai-squad/docs/decisions.md (AD-12, AD-13, AD-14)
  - .specs/features/api-ai-squad-v4-participants/
  - apps/web/src/features/aira-squad/studio/lib/participants-api.ts
  - apps/web/src/features/aira-squad/studio/lib/use-studio-participants.ts
  - apps/web/src/features/aira-squad/studio/lib/participant-to-vitrine.ts
  - apps/web/src/features/aira-squad/studio/compose/ComposeView.tsx
  - apps/web/src/features/aira-squad/library/library-nav.ts
  - D:/Git/aira-v1/skills/aira-ux-writing/KNOWLEDGE.md (termos)
---

# Participantes

> [!abstract] Em uma frase
> A galeria de participantes é a lista única, no Squad Studio, que mostra lado a lado os agentes do acervo e as personas sintéticas do cliente, em ordem alfabética e com busca.

## Para que serve

Quem monta um squad precisa ver, num lugar só, quem pode entrar nele: os [[agente|agentes]] especialistas e stakeholders da MJV e do cliente, e as personas sintéticas que o cliente já tem na ferramenta Personas Sintéticas. A galeria junta as duas fontes numa lista, para a pessoa procurar por nome, filtrar por tipo ou por grupo de persona e abrir a ficha.

Para o produto, persona é uma variante de agente. Por isso a aba se chama **Agentes** e a persona aparece nela, na sub-aba **Personas** e também em **Todos**.

Regra de escopo: cada um vê o que é do seu cliente. O cliente vê os agentes compartilhados, os agentes dele e as personas dele. A MJV com um cliente escolhido vê o mesmo que esse cliente; sem cliente escolhido, vê tudo de todos.

## Como funciona

1. A tela pede a primeira página (30 itens) ao abrir a aba e a cada troca de sub-aba, busca, grupo ou cliente.
2. O serviço junta agentes e personas numa consulta só, em ordem alfabética, com acento e caixa tratados como o navegador trata. Agente e persona aparecem intercalados, e o espaço conta: "Ana Oliveira" vem antes de "Analisador de Padrões", que vem antes de "Analista de Mercado".
3. Se o cliente tem uma cópia própria de um agente compartilhado, a cópia esconde o original.
4. Ao rolar até o fim, a tela pede a próxima página e acumula.
5. A barra de grupos da sub-aba Personas vem de outra chamada, com a contagem de pessoas de cada grupo do escopo.

As personas não moram no serviço de squads. Elas são do serviço de personas sintéticas, e a galeria lê as tabelas dele direto no banco. Se essas tabelas não existirem no ambiente, a parte das personas falha e a parte só de agentes continua funcionando.

## O que a pessoa vê na tela

No [[squad-studio]], aba **Agentes**:

| Elemento | Na tela |
|---|---|
| Sub-abas | **Todos** · **Especialistas** · **Stakeholders** · **Personas**, e no Studio também **Arquivados** |
| Card de agente | nome, descrição, avatar, crachá da classe (Especialista ou Stakeholder) |
| Card de persona | o **nome** da pessoa no título e o **grupo** no descritivo; uma linha por pessoa |
| Grupos | na sub-aba Personas, a barra **Todos** + um botão por grupo |
| Vazio e erro | "Carregando personas…" e "Não foi possível carregar as personas: …" |

## Limites de hoje

| Item | Estado | Nota |
|---|---|---|
| Lista única paginada, agentes e personas intercalados | ✅ | AD-14 |
| Busca e filtro no servidor (`q`, tipo, classe, grupo) | ✅ | AD-13 |
| Escopo por cliente | ✅ | |
| Personas sem o schema `personas` no banco | 🟡 | a consulta que inclui personas responde erro; só agentes segue de pé |
| Persona ocupando assento de squad | não verificado | a galeria mostra e abre a ficha; não confirmei se a composição aceita persona num assento |
| Criar persona pelo Studio | 🎯 | a classe Persona fica indisponível na ficha: "Personas se criam em Minhas Personas." |
| Minhas Squads (biblioteca) usar a mesma galeria | 🎯 | a biblioteca lê outras rotas (`/squad/v1/catalog/*`) |

## Relações

- [[agente]]: o agente é a primitiva; especialista, stakeholder e persona são variantes.
- [[squad-studio]]: onde a galeria aparece.
- [[assento]]: o lugar no squad que um agente ocupa.
- [[acervo]]: de onde vêm os agentes.
- [[camada-do-cliente]]: o mesmo recorte por cliente vale aqui.

> [!example]- Para devs e agentes de IA
> **Rotas** (`admin/interfaces/http/compat/participants_router.py`, fora do OpenAPI, escopo `runs:read`, não exige `mjv-admin`):
> - `GET /squad/v1/participants?kind=&agent_class=&group_id=&q=&limit=&cursor=` → `{items, next_cursor}`. `limit` 1 a 100, padrão 30. Item discriminado por `kind`: agente (`ref`, `slug`, `archetype`, `name`, `description`, `avatar_url`, `group {id: null, label}`, `tags`, `tenant_id`) ou persona (`ref`, `id`, `name`, `group`, `demographics {idade, genero, profissao, cidade}`, `tags`, `tenant_id`). Nunca devolve `model`, o system prompt da persona nem `dados`.
> - `GET /squad/v1/participants/groups` → `{items: [{id, label, description, count}]}`, sem paginação.
>
> **Escopo.** `ReadScope.for_caller`: `mjv-admin` sem `x-customer-id` → `all_tenants()`; senão `of_tenant(T)` com T do token ou do header. Nunca `None` como "tudo".
>
> **Ordem e cursor (AD-14).** `ORDER BY lower(coalesce(name,'')) COLLATE "und-x-icu", ref`, com o mesmo collation dos dois lados do keyset. O merge é `UNION ALL` em SQL, uma consulta por página; intercalar em Python quebraria a fronteira da página. Cursor `{n, r}` em base64url; cursor antigo `{k, n, r}` ou inválido → 422. Postgres sem ICU falha a consulta.
>
> **Filtros.** `agent_class=stakeholder` é `archetype='stakeholder'`; `expert` é o resto; ambos excluem personas. `group_id` exclui agentes. Contradição (`kind=persona` com `agent_class`, ou `group_id` com `kind=agent`) → 422. `q` vira `ILIKE` com `%`, `_` e `\` escapados.
>
> **Acoplamento com `api-personas-sinteticas-quali` (AD-12).** O adaptador `SqlAlchemyParticipantReader` (`admin/infrastructure/persistence/participants.py`) lê `personas.personas(id, nome, dados, grupo_id)` e `personas.grupos_persona(id, label, description, tenant_id)`. Não há dependência registrada no Postgres. Schema, tabela ou coluna ausente → 503 em toda consulta que inclui personas; `kind=agent` ou `agent_class` → 200. A v4 lê as tabelas-base, não a view `ai_crew.v_participants` do serviço antigo. Persona sem grupo fica de fora. `avatar_url`, `group_label` e `traits` do agente só onde a coluna existe (MAP-5).
>
> **Front.** `studio/lib/participants-api.ts` (contrato), `studio/lib/use-studio-participants.ts` (paginação, descarta resposta velha, esvazia a lista ao trocar filtro ou cliente; manda `x-customer-id` só com cliente escolhido), `studio/lib/participant-to-vitrine.ts` (converte para os cards existentes), consumido pelo `ComposeView.tsx`. Sub-abas em `library/library-nav.ts` (`AGENT_TABS`).
