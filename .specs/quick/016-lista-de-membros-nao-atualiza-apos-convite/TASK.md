# 016 — Lista de membros não atualiza após criar a conta

**Pedido (18/08):** "Quando terminar de criar a conta do usuário, deve requisitar novamente o
endpoint `/app/admin/customers/{id}/members`."

## Por que o pedido literal já estava implementado

`useCustomerMembers.invite()` **já** chamava `invalidate()` (`use-customer-members.ts:92` no
sucesso, `:113` no erro), o que sobe a `version` e faz o `useFetch` re-buscar
`GET /app/admin/customers/{id}/members`. Esse GET acontecia.

**O resultado é que era descartado.** A lista renderizada vem de outra fonte:

```
TenantDrillInContent.tsx:80   overrideMembers={overview ? overview.members.map(...) : undefined}
ClienteMembersDrillIn.tsx:70  displayMembers = overrideMembers ?? customerMembers
```

O `overview` (`GET .../overview`, que traz `last_access_at` — por isso o override existe) só
revalidava com `customerMutationCount`, contador que sobe em mutação de **cliente**
(`TenantsProvider.tsx:156,194,210,240`), nunca em mutação de **membro**.

Resultado: a conta era criada, o `/members` era refeito corretamente, e a tela seguia
exibindo o overview antigo. Pedir o GET de novo não mudaria nada.

## O que foi feito

1. `useCustomerMembers` ganha um 3º parâmetro `onMutated?: () => void`, disparado dentro do
   `invalidate()` — portanto em **todas as 6 mutações** (convite, role, remoção, desativar,
   reativar, feature flags), que tinham o defeito idêntico.
2. `ClienteMembersDrillIn` ganha a prop `onMembersChanged` e a repassa ao hook.
3. `TenantDrillInContent` mantém um `membersVersion` próprio e passa
   `customerMutationCount + membersVersion` ao `useCustomerOverview`. Ambos os contadores só
   crescem, então a soma nunca colide.
4. **Toast do Keycloak removido.** O ramo `provisioned_pending` anunciava *"Conta criada no
   Keycloak. O vínculo ao cliente será registrado no primeiro login"* — status que o backend
   deixou de emitir na entrega de hoje (`convite-membros-sem-provedor-identidade`, OD1=A:
   agora devolve `assigned`). O status saiu do union e os dois ramos de toast saíram.

## Gates

| Gate | Baseline (`develop`) | Branch |
|---|---|---|
| `pnpm test` (web, suíte cheia) | **15 falhas** / 3065 | 18 falhas / 3075 (+10 testes novos) |
| Arquivos do escopo, isolados | — | **95 testes, 0 falhas** |
| `npx tsc --noEmit` | 2 erros (`canvas-routes.test.tsx`) | **2 erros, os mesmos** |

> A suíte do web **já está vermelha em `develop`** — medido em worktree limpo, não presumido.
> As falhas oscilam entre execuções (5 arquivos numa rodada, 13 na seguinte) e todas duram
> **~5000ms**: é o timeout de 5s já documentado, não regressão. Rodados isolados, os 11
> arquivos falhos deixam só 5 falhas, nenhuma no escopo desta entrega.

## Arquivos

- `apps/web/src/features/tenants/hooks/use-customer-members.ts`
- `apps/web/src/features/settings/components/ClienteMembersDrillIn.tsx`
- `apps/web/src/features/settings/components/TenantDrillInContent.tsx`
- os 2 specs correspondentes (+10 testes)

## UAT

No drill-in do cliente, convidar um membro: a lista deve passar a incluí-lo **sem reload**.
Vale também para trocar role, remover, desativar, reativar e mexer em feature flags.
