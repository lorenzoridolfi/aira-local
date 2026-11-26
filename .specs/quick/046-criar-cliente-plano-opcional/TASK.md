# 046 — Criar cliente sem plano (plano opcional)

**Pedido (10/11):** no `apps/web`, o modal "Adicionar cliente" não deixava criar o
cliente porque o Plano era obrigatório. Decisão do usuário: **o plano passa a ser
opcional**, em todos os ambientes.

## Causa

Só o front exigia: `canSubmit` dependia de `selectedPlan !== undefined`. O
`POST /app/admin/customers` nunca recebeu plano (ele vai depois, por
`POST /admin/customers/:id/plan`, e só quando `plan_id` vem preenchido). Com o
catálogo vazio ou não carregado, o select ficava desabilitado e o botão também.

## O quê

- `CreateTenantModal.tsx`: opção **"Sem plano"** no select; rótulo sem `*`;
  `canSubmit` sem a exigência de plano; `plan_id` só vai quando há plano (sem
  o fallback `activePlans[0]`/`'p'`). O default ao abrir continua sendo trial /
  1º plano ativo — quem não quer plano escolhe "Sem plano".
- `types.ts`: `CreateTenantInput.plan_id` opcional.

## Feito quando

- Botão habilita sem plano (com catálogo vazio e com "Sem plano" escolhido).
- `onCreate` recebe `plan_id: undefined`, `is_trial: false` → o provider não
  chama a atribuição de plano.
- Gate: `vitest run CreateTenantModal.test.tsx` + `tsc` do web.

⚠ Cliente sem plano nasce sem tool nenhuma (D-1, `sidebar-menus-pelo-plano`);
plano pode ser atribuído depois em Editar cliente.
