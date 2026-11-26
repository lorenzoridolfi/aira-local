# Tasks — Detalhe da persona por id no modal

Ordem: backend (contrato/mapper) → front (tipo/contrato) → front (fetch/wiring) → verificação.
Marcação `[P]` = paralelizável. Gate por task.

---

## T1 — Mapper `_perfil_from_dados` no backend (fonte da verdade)
- **O quê:** criar `_perfil_from_dados(dados, *, id_, nome, criado_em, grupo) -> dict` em `db.py`,
  implementando a tabela de mapeamento do design.md, com acesso defensivo (`.get`, defaults).
- **Onde:** `apps/api-personas-sinteticas-quali/db.py` (perto de `_resumo_fields`).
- **Reusa:** padrão de `_resumo_fields`; helper de extração de `demographics`.
- **Depends on:** —
- **Done when:** função retorna o shape do contrato; campos ✅ mapeados; ⚠️ opcionais com default;
  nenhuma exceção com `dados={}`.
- **Tests:** pytest unit do mapper (caso feliz + `dados` vazio/parcial).
- **Gate:** `cd apps/api-personas-sinteticas-quali && pytest`
- **Rastreia:** RF-02, RF-03, RNF-04

## T2 — DTO `PersonaDetalheResponse` + response_model
- **O quê:** definir `PersonaDetalheResponse` (Pydantic) com os blocos do contrato (incertos `Optional`);
  `obter_persona` (db.py) passa a devolver `_perfil_from_dados(...)`; route com
  `response_model=PersonaDetalheResponse`.
- **Onde:** `schemas_personas.py`, `db.py:obter_persona`, `routes/personas.py:167`.
- **Depends on:** T1
- **Done when:** `GET /personas/{id}` responde no contrato; 404 preservado; isolamento por `user_id` intacto.
- **Tests:** estende o teste de T1 / smoke do endpoint se houver client de teste.
- **Gate:** `cd apps/api-personas-sinteticas-quali && pytest`
- **Rastreia:** RF-02, RNF-02

## T3 — Alinhar `PersonaProfile` ao contrato (id: string) [P com T2]
- **O quê:** `PersonaProfile.id: number → string`; conferir que os campos do contrato existem no tipo.
  Ajustar consumidores que tratam `id` como número (mapear ripple).
- **Onde:** `apps/web/src/features/users/types.ts` + usos de `PersonaProfile.id`/`initialUserId`.
- **Depends on:** — (mas validar contra T2)
- **Done when:** `pnpm typecheck` verde com `id: string`.
- **Tests:** typecheck (sem novo teste unitário).
- **Gate:** `cd apps/web && pnpm typecheck` (ou raiz `pnpm typecheck`)
- **Rastreia:** RNF-01, RNF-03, R2

## T4 — Hook `usePersonaDetalhe(id)` + service
- **O quê:** garantir `personasApi.fetchPersona(token, id)` retornando `PersonaProfile`; criar
  `usePersonaDetalhe(id?: string)` via `useFetch('/personas/{id}')` com guarda de id nulo e estados
  loading/error.
- **Onde:** `apps/web/src/features/synthetic-users/hooks/use-personas.ts` (+ `services/personas-api.ts` se preciso).
- **Depends on:** T3
- **Done when:** hook busca por id, expõe `{persona, loading, error}` e não dispara com id vazio.
- **Tests:** vitest do service/hook com fetch mockado (contrato + erro).
- **Gate:** `cd apps/web && pnpm test`
- **Rastreia:** RF-01, RF-04

## T5 — Wiring do modal (detalhe por id no clique)
- **O quê:** `PersonaExplorerModal` passa a buscar o detalhe por id ao selecionar (usa `usePersonaDetalhe`);
  `selectedUserId`/`initialUserId` → `string`; painel principal mostra loading/erro/empty; sidebar
  segue alimentada pela lista (resumo) existente. Cache simples por id p/ evitar refetch.
- **Onde:** `apps/web/src/features/synthetic-users/components/PersonaExplorerModal.tsx` (e o pai que
  passa `users`/`initialUserId`, se o tipo de id mudar a assinatura).
- **Depends on:** T4
- **Done when:** clicar numa persona dispara `GET /personas/{id}` e o `ProfileContent` renderiza o
  contrato; loading/erro visíveis; sem regressão na sidebar.
- **Tests:** vitest do modal (testing-library) — seleção dispara fetch, render do detalhe, estado de erro.
- **Gate:** `cd apps/web && pnpm test`
- **Rastreia:** RF-01, RF-04, RF-05

## T6 — Verificação ponta-a-ponta + gate de build
- **O quê:** rodar o fluxo (gateway → personas) localmente se possível; conferir Network/log do gateway;
  validar contra os critérios de aceite. Anotar em STATE qualquer campo ⚠️ confirmado/ausente no dado real.
- **Depends on:** T2, T5
- **Done when:** critérios de aceite atendidos; gates verdes.
- **Gate (build):** `pnpm typecheck` + `cd apps/api-personas-sinteticas-quali && pytest` + `cd apps/web && pnpm test`
- **Rastreia:** todos

---

## Rastreabilidade

| Req | Tasks |
|---|---|
| RF-01 | T4, T5 |
| RF-02 | T1, T2 |
| RF-03 | T1 |
| RF-04 | T4, T5 |
| RF-05 | T5 |
| RNF-01 | T3 |
| RNF-02 | T2 |
| RNF-03 | T3, T5 |
| RNF-04 | T1 |

## Notas / riscos a vigiar na execução
- **R1:** conteúdo real de `dados` não verificável sem VPN → mapper defensivo; validar em T6.
- **R2:** ripple do `id: number→string` pode aparecer em T3 (typecheck) — corrigir no mesmo passo.
- **R3:** `badges`, `idadeFilhos`, `conhecimento.pontos`, `axiomas.resumo` sem origem → opcionais/defaults,
  UI já tem fallback. Não inventar caminho.
</content>
