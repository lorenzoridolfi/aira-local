# 034 — Desafios da home com o cliente Febraban selecionado

**Pedido:** a seleção do cliente Febraban no seletor de clientes basta para mostrar
os desafios ("Me sugira um desafio") na home, junto do prompt "Qual desafio vamos
trabalhar?". Nada além disso muda (sidebar, biblioteca, wizard da Quali, backend).

**Critérios**
- QD-01 MJV com o cliente de slug `febraban2026` selecionado vê o gatilho de desafios na home.
- QD-02 Outro cliente, nenhum cliente, ou lista ainda vazia → não vê.
- QD-03 O perfil `demo_febraban` por flag segue funcionando como antes.
- QD-04 Casamento por slug (o id do tenant muda entre ambientes).

**Arquivos**
- `apps/web/src/providers/demo-profile.ts` — `FEBRABAN_TENANT_SLUG` + `useIsFebrabanTenantSelected()`
- `apps/web/src/features/home/HomeView.tsx` — `isDemoFebraban || isFebrabanTenant`
- Testes: `providers/demo-profile.tenant.test.tsx` (novo), `features/home/HomeView.test.tsx`
