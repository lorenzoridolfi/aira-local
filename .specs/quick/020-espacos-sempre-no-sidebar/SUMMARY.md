# 020 — "Espaços" sempre visível no sidebar

**Pedido**: o `mjv-admin` autenticado precisa ver a opção de Espaços; ampliado
durante a execução para `mjv-member` e, por fim, para **todo usuário**.

## Causa

`useCanUseFeature('workspaces')` negava a chave para todo `mjv-*` sem cliente
selecionado (`AuthProvider.tsx`), e o sidebar só renderizava o card com
`canSeeWorkspaces && renderWorkspacesCard()`.

## O que se descobriu ao investigar

A flag `workspaces` tinha **um único consumidor no app inteiro**: a visibilidade
desse card. A rota `/workspaces` **nunca teve guarda** — sempre foi alcançável
por URL direta, e a própria `WorkspacesView` chama `useWorkspaces()` sem
consultar a flag. Ou seja: nunca foi controle de acesso, só de menu. O efeito
prático era deixar o usuário sem caminho até uma tela que ele já podia abrir.

Para o MJV o efeito era pior: escondia justamente o caminho até a tela que PEDE
a escolha do cliente (`SelectCustomerState`, entregue em
`mjv-admin-tenant-fetch-gate`).

## Mudança

- `AuthProvider.tsx` — removida a guarda de `workspaces` no `useCanUseFeature`,
  com comentário explicando por que não deve voltar (ela já tinha sido perdida e
  restaurada uma vez). O import órfão de `useTenant` saiu junto, o que também
  desfaz um ciclo `AuthProvider ↔ TenantProvider`.
- `AppSidebarMVP.tsx` — o card não depende mais da flag, nem para renderizar nem
  para habilitar o fetch da lista.

Quem impede leitura fora de contexto continua sendo o `useTenantScope`, no hook
de dados — não a visibilidade do menu.

## Verificação

`useCanUseFeature.test.tsx` 10 · `AppSidebarMVP.test.tsx` 18 · áreas afetadas
(`components/shared` + `providers` + `features/workspaces`) 890 em 67 arquivos ·
suíte do web 3305 de 3307 (as 2 falhas são as pré-existentes do `SquadSessionCard`
em develop) · `tsc -b` limpo.
