# Escopo de cliente nas mutações de personas

**Escopo:** Medium — correção de defeito com superfície conhecida. Sem fase de Design
(nenhuma decisão de arquitetura nova: o padrão `headers?` já existe em
`workspace-api-service.ts` e as leituras de personas já o aplicam em `use-personas.ts`).

## Problema

`DELETE /personas/grupos/{id}` devolve **404 para um grupo visível na tela**.

Não é grupo inexistente: é resolução de tenant divergente entre leitura e escrita.

| Caminho | Header | Tenant efetivo resolvido |
|---|---|---|
| lista (SSE) — `PersonaGruposProvider.tsx:116` | `x-customer-id: <cliente>` | cliente selecionado |
| exclusão — `personas-api.ts` | *ausente* | tenant de ORIGEM do usuário |

`_resolve_tenant_id` (`api-personas-sinteticas-quali/src/.../adapters/http/auth.py`) é
híbrido **de propósito**: para papéis MJV (`mjv-admin`/`mjv-member`) o tenant efetivo é o
`x-customer-id`; sem ele desce para `customer_default_mjv(sub)` e, como
`public.mjv_customer_assignments` está vazia em dev, cai no `x-tenant-id` do próprio
usuário. `SQLAlchemyGrupoRepository.deletar` filtra `tenant_id`, não acha a linha, e
`GrupoService.deletar` levanta `GrupoNaoEncontrado` → 404.

Usuário `customer-*` não vê o defeito: os dois lados usam o `x-tenant-id` do token.

**O backend está correto.** O defeito é do front: `personas-api.ts` (18 métodos, 9 call
sites) nunca carimbou o escopo de cliente, enquanto as leituras do mesmo domínio
(`use-personas.ts`) sempre carimbaram.

### Defeito adjacente (destrutivo)

`HomePersonasView` excluía as personas em lote **antes** do grupo. A rota de bulk-delete é
escopada só por `user_id` (sem tenant), então ela tinha sucesso e só depois o grupo 404ava:
o usuário via "Erro ao excluir grupo" com as personas já apagadas.

## Requisitos

- **R1** — Toda chamada de `personas-api.ts` aceita e repassa o escopo de cliente
  (`headers?: Record<string, string>`), no padrão de `workspace-api-service.ts`.
- **R2** — Os 4 componentes consumidores passam `customerHeaders` do `useTenantScope()`:
  `HomePersonasView`, `SyntheticUsersGrid`, `ReviewAttributesView`, `UsersView`.
- **R3** — Os dois tickets do wizard (`fetchGerarDiretoTicket`, `solicitarOrquestracao`)
  também carimbam: é o tenant resolvido neles que a geração grava nas personas e usa para
  escopar o consumo de LLM.
- **R4** — A exclusão de grupo remove o GRUPO primeiro; falha nele aborta antes de apagar
  qualquer persona. As duas rotas aplicam a mesma guarda de pesquisa ativa (409), e excluir
  o grupo apenas desassocia as personas (`repositories.py`, `values(grupo_id=None)`).
- **R5** — `x-customer-id` nunca vai como string vazia: `useTenantScope` já devolve
  `undefined` sem cliente, porque `''` faz o backend resolver o customer DEFAULT.

## Verificação

- `pnpm --filter web typecheck` — limpo, antes e depois.
- `pnpm --filter web test` — 4 falhas em 2 arquivos, subconjunto da baseline de 19 em 8
  (timeouts de `userEvent` em `KnowledgeExplorer` e `SquadSessionCard`); nenhum arquivo
  tocado falha.
- Teste de regressão de R4 (`HomePersonasView.test.tsx`, "falha ao excluir o grupo não
  apaga as personas") provado vermelho contra a versão anterior do componente.

## Fora de escopo

- `gerarPersonas` / `confirmarPreview` / `gerarAtributosSSE` (`streamSSE` em
  `personas-sse.ts`): exportados sem nenhum consumidor no app. Mexer neles seria mudar
  código morto.
- Backfill de grupos/personas já gravados no tenant errado por este defeito — é operação
  de banco, não de front.
