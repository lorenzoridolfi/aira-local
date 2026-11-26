---
tipo: entidade
tags: [entidade, cliente, squad, acesso, v4]
aliases: [Audiência, Audiência do squad, Clientes associados, Associar a clientes, Geral, Interno, squad_tenant, all_clients]
data: 2026-11-02
versao: v4
fontes:
  - apps/api-ai-squad/migrations/versions/20261015_v4_0004_squad_audience.py
  - apps/api-ai-squad/app/modules/admin/domain/audience.py
  - apps/api-ai-squad/app/modules/admin/application/use_cases/audience.py
  - apps/api-ai-squad/app/modules/admin/interfaces/http/compat/audience_router.py
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/audience.py
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/identities.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/workflow_projection.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/squad_audience_gate.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/triage_candidates.py
  - apps/api-ai-squad/app/modules/orchestration/application/use_cases/start_run.py
  - apps/api-ai-squad/docs/decisions.md (D-4, D-5, MAP-6)
  - apps/web/src/lib/audience.ts
  - apps/web/src/features/aira-squad/components/AudienceBadge.tsx
  - apps/web/src/features/aira-squad/components/SquadCard.tsx
  - apps/web/src/features/aira-squad/studio/client/ClientSquadsView.tsx
  - apps/web/src/features/aira-squad/studio/lib/cliente-do-studio.tsx
  - apps/web/src/features/aira-squad/studio/lib/escopo-do-cliente.ts
  - D:\Git\aira-v1\skills\aira-ux-writing\KNOWLEDGE.md
---
# Audiência

> [!abstract] Em uma frase
> A audiência de um squad diz quais clientes podem ver e rodar esse squad: todos (Geral), só a MJV (Interno) ou uma lista de clientes associados.

## Para que serve

A MJV monta squads para clientes específicos e squads de uso geral. A audiência garante que cada cliente veja na plataforma só o que é para ele, e que um squad feito para um banco não apareça para uma seguradora. O squad em si não pertence a nenhum cliente: ele mora no acervo da MJV, e a audiência é a lista de quem o enxerga.

## Como funciona

| Audiência | Selo na tela | Quem vê e roda |
|---|---|---|
| **Geral** | Geral | todo cliente |
| **Clientes associados** | "1 cliente", "N clientes" (ou os nomes) | só os clientes da lista |
| **Interno** | Interno | só a MJV (nenhum cliente associado e Geral desligado) |

```mermaid
flowchart TB
  A["Squad no acervo"] --> B{"Geral?"}
  B -- sim --> T["Todo cliente vê e roda"]
  B -- não --> C{"Cliente na lista?"}
  C -- sim --> V["Esse cliente vê e roda"]
  C -- não --> I["Não aparece; iniciar sessão é recusado"]
  V --> TR["Triagem sugere"]
  T -. "Geral não entra<br/>na sugestão" .-> TR
```

1. **Associar.** O mjv-admin escolhe, em **Associar a clientes**, os clientes ou **Todos os clientes**. A troca substitui a audiência inteira de uma vez.
2. **Squad criado na aba do cliente** já nasce associado àquele cliente.
3. **Ver.** O cliente só vê na plataforma os squads da audiência dele. A MJV sem cliente escolhido (**Nenhum cliente**) vê todos.
4. **Rodar.** Iniciar uma sessão confere a audiência no servidor: fora dela, a sessão é recusada. Sessões já existentes não são conferidas de novo se a audiência mudar depois.
5. **Triagem.** A home sugere **só squads associados ao cliente**, nunca os Geral, embora o cliente possa rodar os Geral. Sem nenhum squad associado, a sugestão volta vazia sem chamar o modelo (regra D-5; ver [[triagem]]).
6. **Leitura do acervo.** Agentes, métodos e dossiês seguem outra regra (D-4): o cliente lê o acervo compartilhado mais o próprio, e o dele vence em caso de mesmo nome. O squad não tem dono: o identificador (slug) dele é único no acervo inteiro.

### Personalizar mora junto, mas é outra coisa

Cada squad tem também o interruptor **personalizar**, que liga a [[camada-do-cliente]] nas sessões dele. Ele viaja no mesmo mapa da audiência e **não muda quem vê** o squad.

## O que a pessoa vê na tela

- **Selo de audiência** no card e na ficha do squad, só para a MJV: **Geral**, **Interno** ou **N clientes**. Para o mjv-admin, o selo é o gatilho de **Associar a clientes**. O card mostra os clientes em chips (até três e "+n"), nada quando é Geral, e "Sem associação" quando é Interno.
- **Seletor de cliente do Squad Studio** (no header): recorta a lista de squads e abre a aba do cliente, sem trocar o cliente da sidebar. **Nenhum cliente** mostra o acervo inteiro. Ver [[squad-studio]].
- **Aba do cliente, seção Squads**: só os squads associados, com **Desassociar squad** no ⋮ (o diálogo **Desassociar este squad?**).
- O cliente (papéis customer-*) não vê selo: só enxerga o que é dele.

## Limites de hoje

| O quê | Estado | Nota |
|---|---|---|
| Geral, Interno, clientes associados | ✅ | `v4_0004` |
| Recusa de sessão fora da audiência | ✅ | checagem no `start_run` |
| Triagem só com os associados | ✅ | D-5; os Geral ficam fora da sugestão |
| Leitura do acervo escopada por cliente | ✅ | D-4, em SQL |
| Audiência por versão do squad | 🎯 | a audiência é do squad, não da versão |
| Isolamento no banco (RLS) | 🎯 | o recorte é na aplicação |
| Ligar personalizar pela tela | 🟡 | só pela API; ver [[camada-do-cliente]] |

## Relações

- [[squad]]: a audiência é do squad.
- [[camada-do-cliente]]: o material do cliente que entra nas sessões dos squads da audiência dele.
- [[triagem]]: sugere só os squads associados.
- [[sessao]]: iniciar confere a audiência.
- [[chaves-do-cliente]] e [[chaves-do-squad]]: os campos.
- [[preparar-um-cliente]]: associar squads é o primeiro passo da jornada.

> [!example]- Para devs e agentes de IA
> **Banco.** `ai_crew.squad.all_clients` (Geral) e `ai_crew.squad.personalizar`, ambos `boolean NOT NULL DEFAULT false`; `ai_crew.squad_tenant(squad_id, tenant_id, created_at, created_by)` com PK composta e `ON DELETE CASCADE`. `squad.tenant_id` saiu na `v4_0004`; `uq_squad_slug UNIQUE(slug)` global. A migration renomeou cópias de tenant que colidiam (`<slug>-<left(tenant_id, 8)>`).
>
> **Regras no código.** `squad_visible_to(tenant, unscoped)` = ativo e (`all_clients` ou linha em `squad_tenant`); `unscoped` vê tudo (`workflow_projection.py`). `squad_associated_to` = ativo e com linha (sem o Geral), usado pela triagem (`triage_candidates.py`, TSA-01). `SqlAlchemySquadAudienceGate.can_run` → `None` (404) sem squad ativo e publicado, `False` → `SquadUnavailableError` (403).
>
> **Rotas.** `GET /squad/catalog/audience` → `{slug: {tenantIds, allClients, personalizar}}` (qualquer `mjv-*`); `PUT /squad/catalog/squads/{slug}/audience {tenantIds, allClients}` (mjv-admin, substitui tudo, não toca `personalizar`); `PUT /squad/catalog/squads/{slug}/personalizar {ligado}` (mjv-admin). Squad inexistente ou arquivado → 404.
>
> **Front.** `use-squad-audience.ts` (`audienceOf`, `setAudience`, `setPersonalizar` sem chamador), `lib/audience.ts` (`describeAudience`: Geral, Interno, "N clientes"), `AudienceBadge.tsx`, `SquadCard.tsx`. Escopo das buscas do Studio por `x-customer-id` (`escopo-do-cliente.ts`); a escolha mora em `cliente-do-studio.tsx`.
>
> **Armadilhas**
> - Há duas numerações "D-": a de `decisions.md` (D-4 leitura escopada, D-5 triagem) e a da spec `api-ai-squad-v4-squad-audience` (D-1 a D-10, com D-10 = visibilidade). Os comentários do código citam a segunda.
> - D-5 em `decisions.md` fala em `tenant_id = :t` do squad; desde a `v4_0004` o squad não tem `tenant_id`, e a regra virou "linha em `squad_tenant`".
> - No banco "Interno" é a ausência de linhas com `all_clients = false`; com `all_clients` as linhas ficam guardadas e não são consultadas.
