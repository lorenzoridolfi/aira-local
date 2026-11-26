# Lista de clientes só para contas MJV

**Pedido**: quando o usuário logado não for `mjv-*`, o frontend não deve
requisitar a lista de clientes.

## Problema

`TenantsProvider` é montado na **raiz** do `App.tsx` (linha 58), sem gate de
role, e seu efeito dispara `GET /app/admin/customers` para **todo** usuário
logado.

O endpoint é a lista GLOBAL de clientes e o backend a restringe a
`mjv-admin`/`mjv-member` — `CustomersController` declara `@Roles` por método
(`customers.controller.ts:42`). Resultado para qualquer conta não-MJV
(`customer-admin`, `customer-member`, ou uma `app_role` fora da lista):

1. 403 do `RolesGuard`
2. `toast.error("Não foi possível carregar os clientes")` a cada boot
3. `error` preenchido no contexto, sem que nada na tela dependa dele

A lista não serve a essas contas: quem a consome é o `TenantSwitcher` e as telas
de administração, todos exclusivos de MJV.

## Solução

`refresh()` só chama o endpoint quando `useIsMJV()`. O `loading` nasce `false`
em conta não-MJV — não há carga a fazer, e nascer "carregando" para nunca
resolver deixaria consumidores presos em spinner.

`useIsMJV()` cobre `mjv-admin` **e** `mjv-member`, espelhando exatamente o
`@Roles` do backend. Isso é deliberado: `mjv-member` é consumidor projetado da
lista — o `TenantSwitcher` filtra por `mjv_scope_tenants`
(`TenantSwitcher.tsx:61-67`) e a spec `visualizacoes-membro-mjv` (US-005)
garante que ele "pode visualizar clientes associados". Gatear em `mjv-admin`
sozinho tiraria a troca de cliente do membro MJV.

⚠️ **O gate é de ruído, não de segurança.** Quem autoriza continua sendo o
`RolesGuard`. Nenhum `@Roles` foi tocado, e um 403 vindo daqui nunca deve ser
"resolvido" afrouxando o backend.

## Arquivos

| Arquivo | Mudança |
| --- | --- |
| `providers/TenantsProvider.tsx` | `useIsMJV()` no guard do `refresh` e no estado inicial de `loading` |
| `providers/TenantsProvider.test.tsx` | 3 casos novos: não-MJV não chama nem no boot nem no refresh manual; MJV segue buscando |
| `features/tenants/hooks/use-tenants.test.tsx` | mock do `AuthProvider` passa a expor `useIsMJV` (sem isso o hook vinha `undefined` e as duas suítes de carga quebravam) |

## Fora de escopo

O `NoAccessView` não diz qual `app_role` foi recusada, o que torna um bloqueio
por role desconhecida indistinguível de "sem acesso mesmo". Há um diagnóstico
escrito para isso (`warnUnknownAppRole`) arquivado em
`scratchpad/fix-tenants-provider-gate-mjv/0001-*.patch`, deixado de fora por não
fazer parte deste pedido.

## Verificação

- `pnpm exec tsc --noEmit` limpo
- `vitest src/providers/TenantsProvider.test.tsx src/features/tenants` — 13
  arquivos / 190 testes, 0 falhas
- **Mutação**: remover `!isMjv` do guard reprova os 2 testes novos
