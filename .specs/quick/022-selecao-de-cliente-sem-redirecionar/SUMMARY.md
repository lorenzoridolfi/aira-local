# 022 — Selecionar cliente não redireciona para a Home

**Pedido**: ao selecionar o cliente, não redirecionar para a página principal.

## Contexto

`ClientesCard.handleSelect` fazia `setCurrentTenant(id)` seguido de
`navigate('/')`. Isso existia por um motivo real: **antes**, trocar de cliente
com uma rota aberta não recarregava nada — o guard do efeito de cada sítio olhava
só o `accessToken`, então a tela continuava mostrando o cliente anterior. Mandar
para a Home era a forma de não deixar dado velho na tela.

Esse motivo caiu com a feature `mjv-admin-tenant-fetch-gate`: cada sítio de
leitura passou a ter o cliente na chave do efeito (`useTenantScope`), com testes
de transição `A → B` provando a recarga. O redirecionamento virou só perda de
contexto — tirava a pessoa do lugar onde ela estava justamente quando aquele
lugar passava a fazer sentido.

## Mudança

- `ClientesCard.tsx` — `navigate('/')` sai do `handleSelect`; `setCurrentTenant`
  e o fechamento do dropdown ficam. O arquivo é CRLF; preservado (diff de 4
  linhas, não do arquivo inteiro).
- O atalho **preservado**: sem nenhum cliente cadastrado, abrir o card ainda leva
  à Home — ali não há o que escolher.

Efeito colateral bom: a ressalva registrada em `spec.md` da feature
(`mjv-admin-tenant-fetch-gate`), que dizia que MTFG-07 só era observável ao
voltar à rota, deixou de valer e foi marcada como resolvida.

## Verificação

`ClientesCard.test.tsx` **criado** (o componente não tinha teste): 4 casos —
selecionar não navega, trocar de cliente não navega, o mesmo no formato
colapsado, e o cliente atual não aparece entre as opções de troca.
`src/components/shared` 105 em 10 arquivos · `tsc -b` limpo.
