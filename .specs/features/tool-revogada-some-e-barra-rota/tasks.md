# Tool revogada some do menu e barra a rota — Tasks

**Spec:** `spec.md` · **Decisões:** `context.md`
**Branch:** continua em `feat/tools-cliente-workspaces-ai-squad` (esta entrega altera o que aquela acabou de escrever)
**Data:** 2026-09-18

---

## Gate por tarefa

| Comando | Quando |
|---|---|
| `cd apps/web && pnpm exec vitest run <arquivo>` | por tarefa |
| `cd apps/web && pnpm test` **e** `pnpm exec tsc -b` | no fecho (T6) |

Baseline conhecido: `tsc -b` **0 erros**; `pnpm test` **2 falhas pré-existentes**
em `SquadSessionCard.test.tsx` (vermelhas em isolamento, sem relação).

---

## T1 — `RequireFeature` [P]

**O quê:** o guard, espelhando o `RequirePhase`.
**Onde:** `apps/web/src/providers/FeatureGuard.tsx` (novo)
**Reusa:** `providers/ReviewGuard.tsx` como molde; `useCanUseFeature`; `toast` do sonner
**Feito quando:**
- [ ] `RequireFeature({ feature, redirectTo = '/', message })` devolve `<Outlet />` quando permitido (R1)
- [ ] Bloqueado: `toast.error(message)` + `<Navigate to={redirectTo} replace />` (R1)
- [ ] O toast dispara **uma vez** por bloqueio — `useEffect` com as mesmas deps do `RequirePhase` (R2)
- [ ] Teste novo monta a árvore com `AuthProvider` + `TenantProvider` + `MemoryRouter` (R-5)
- [ ] Casos: permitido renderiza o filho; bloqueado redireciona; bloqueado chama `toast.error` uma vez
**Testes:** `apps/web/src/providers/FeatureGuard.test.tsx` (novo)

---

## T2 — Rotas guardadas

**O quê:** envolver os quatro blocos no `App.tsx`.
**Onde:** `apps/web/src/App.tsx`
**Depende de:** T1
**Feito quando:**
- [ ] `/personas`, `/personas/briefing`, `/personas/selection` sob `personas_sinteticas` (R3)
- [ ] `/quali`, `/quali/setup`, `/quali/forms`, `/quali/research`, `/quali/:entrevistaId/research` sob `pesquisa_quali` (R4)
- [ ] `/workspaces`, `/workspaces/:id`, `/workspaces/:id/chat` sob `workspaces` (R5)
- [ ] O bloco inteiro do `SquadCatalogProvider` sob `ai_squad` (R6)
- [ ] Os `RequirePhase` existentes **continuam aninhados** dentro dos novos guards, na ordem atual
- [ ] Mensagens de bloqueio reusam `COPY.revoked.*` onde existe; as de Personas/Quali entram no `COPY.revoked`
**Atenção:** Personas e Quali dividem o `PersonaGruposRouteProvider` — são **dois**
`RequireFeature` irmãos dentro dele, não um só por fora.
**Testes:** teste de rota novo ou ampliado (R3–R8), cobrindo um caso permitido e um bloqueado por área, e um redirect legacy (R8)

---

## T3 — `AppSidebarMVP`: esconder

**O quê:** trocar `disabled + tooltip` por não-renderizar, e cuidar dos wrappers.
**Onde:** `apps/web/src/components/shared/AppSidebarMVP.tsx`
**Feito quando:**
- [ ] Espaços: o ramo `if (!canUseWorkspaces)` deixa de renderizar o card desabilitado e passa a devolver `null` — conferir que **os três formatos** ficam cobertos (S1)
- [ ] "Squads de trabalho": item e `SidebarGroup` não renderizam com `ai_squad` false (S2)
- [ ] `renderPersonasGroup`: cada item sai com a sua flag; o grupo inteiro (com o `SidebarGroupLabel`) sai quando **nenhum** dos dois sobra (S3, S4)
- [ ] "Criar novo espaço": o `DropdownMenuItem` não renderiza com `create_workspace` false (S5); o `DropdownMenuSeparator` seguinte não fica órfão
- [ ] `COPY.revoked.workspaces` / `.aiSquad` e os tooltips "desativad{o,a} pelo admin" saem deste arquivo (S8)
- [ ] O comentário que cita o `66ea6602` é **reescrito**, não apagado: dizer que esconder voltou, que o guard agora acompanha, e que o que sustenta isso é o escape do `useCanUseFeature` para `mjv-*` sem cliente (R-1)
**Testes:** `AppSidebarMVP.test.tsx` — os casos hoje verdes que afirmam "ainda mostra"/"desabilitado" **invertem**; acrescentar o caso do grupo vazio e o de `mjv-*` sem cliente vendo tudo

---

## T4 — `AppSidebarDemoFebraban`: esconder

**O quê:** o mesmo, na sidebar do demo.
**Onde:** `apps/web/src/components/shared/AppSidebarDemoFebraban.tsx`
**Feito quando:**
- [ ] AI Squads **e** Sessões somem com `ai_squad` false, e o `SidebarGroup` das duas some junto (S6)
- [ ] Personas / Quali somem com a sua flag; o grupo com o rótulo some quando as duas somem (S7)
- [ ] `COPY.revoked.aiSquad` e os tooltips de revogação saem deste arquivo (S8)
**Testes:** `AppSidebarDemoFebraban.test.tsx` — inverter os dois casos de `ai_squad` revogado escritos na entrega anterior

---

## T5 — `HomeView`: o caminho que não passa pela sidebar [P]

**O quê:** gatear o `PromptBar`, que leva a `/canvas/triage`.
**Onde:** `apps/web/src/features/home/HomeView.tsx`
**Referência:** `aira-squad-mock/apps/web/src/features/home/HomeView.tsx` (l. 48–104) — já resolvido lá
**Feito quando:**
- [ ] `canUseAiSquad` gateia o `onSubmit` **e** o `disabled` do `PromptBar` (H1)
- [ ] `COPY.revoked.aiSquad` abaixo da barra quando revogado (H2)
- [ ] `ChallengeSuggestions` (demo-febraban) não aparece sem a flag (H3)
- [ ] Aqui é **desabilitar, não esconder**: a Home ficaria vazia sem a barra, e o
      pedido da D-1 é sobre a entrada do side. Divergência deliberada — registrar no comentário
**Testes:** `HomeView.test.tsx` — o arquivo hoje mocka `@/providers/demo-profile`; o `useCanUseFeature` precisa entrar no mock também

---

## T6 — Fecho

**Depende de:** T1–T5
**Feito quando:**
- [ ] `cd apps/web && pnpm exec tsc -b` — 0 erros, igual ao baseline
- [ ] `cd apps/web && pnpm test` — só as 2 falhas pré-existentes do `SquadSessionCard`
- [ ] `grep -rn "revoked\." apps/web/src/components/shared/` não devolve nada (S8)
- [ ] UAT: cliente com `ai_squad` false **não vê** AI Squads, e `/canvas/library` na
      barra de endereço volta para `/` com aviso
- [ ] UAT: `mjv-admin` **sem cliente selecionado** vê e navega em tudo (G5 / R-1)
- [ ] `SUMMARY.md` com o que mudou em relação à D-3 anterior e por quê

---

## Paralelismo

```
T1 ─► T2 ─┐
T3 ───────┼─► T6
T4 ───────┤
T5 ───────┘
```

`[P]`: T1, T3, T4 e T5 são independentes entre si; só T2 espera T1.
