# 023 — Lista de clientes em ordem alfabética

**Pedido**: a lista de clientes carregada no sidebar deve estar em ordem
alfabética.

## Escolha: ordenar na fonte, não no sidebar

O `TenantsProvider` fazia `setCustomers(data.map(customerDtoToTenant))` — ordem
do backend, sem ordenação em lugar nenhum. Sete consumidores leem essa lista;
**nenhum** ordenava e **nenhum** depende de posição (`grep` por `tenants[0]`/
`.at(` não achou nada).

Ordenar só no `ClientesCard` resolveria o pedido ao pé da letra, mas o
`TenantSwitcher` do header lista os mesmos clientes e passaria a discordar da
ordem do sidebar. Por isso a ordenação foi para o valor derivado do provider.

Dentro do provider, ficou no `useMemo` do `value` e **não** no `setCustomers` da
busca: criar e atualizar cliente também passam por esse estado, e ordenar só na
chegada deixaria o recém-criado no fim da lista.

## Comparação

`a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base', numeric: true })`

Três motivos para não usar `<`/`>` de string, um teste para cada:
- **acento** — "Álvares" (U+00C1) cairia depois de "Bravo" numa comparação crua;
- **caixa** — "beta" cairia depois de "Gama";
- **número** — "Cliente 10" viria antes de "Cliente 2".

`toSorted` não está na `lib` do tsconfig, daí a cópia antes do `sort`.

## Verificação

`TenantsProvider.test.tsx` 26 → 30 (+4, um por motivo acima) ·
`providers` + `components/shared` + `features/settings` 737 em 54 arquivos ·
`tsc -b` limpo.
