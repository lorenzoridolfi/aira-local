# UAT — Sessões do AI Squad vinculadas ao tenant

**Status**: ⏸ **NÃO EXECUTADA** — roteiro pronto para execução manual.

**Decisão do usuário (2026-08-17)**: implementar T1–T13 e parar antes da T14. Os
pré-requisitos abaixo (gateway, auth, web e **duas contas em tenants distintos + uma conta
`mjv-admin` com ≥2 customers**) não estavam de pé nesta máquina, e a task manda parar e
reportar em vez de improvisar.

⚠ **O que isto NÃO é**: a UAT não substitui teste automatizado de nada. Os cenários C1–C4 já
são afirmados por teste em T5/T6/T7/T9/T10 (`test_pg_store_tenant.py`,
`test_routes_sessions_tenant.py`, `tests/v2/test_v2_tenant.py`, `test_create_idempotency.py`,
`squad-engine.rotas.test.ts`). Ela existe porque `TESTING.md` registra **zero** suítes
cross-service: é o único lugar onde gateway + serviço + front são exercitados juntos.

---

## Pré-requisitos (se algum faltar, PARE e reporte — não improvise)

| # | Item | Como conferir |
|---|---|---|
| 1 | Postgres + Redis de pé | `docker ps` mostra `aira-postgres` e `aira-redis` |
| 2 | Schema `crew` migrado **até `e5f6a7b8c9d0`** | `scripts/migrate.sh`; a coluna `sessions.tenant_id` tem de existir |
| 3 | `api-ai-squad` na **5803** | `pnpm --filter api-ai-squad dev` (porta local, ver `D-SQD-01`) |
| 4 | `api-gateway`, `api-auth` e `web` rodando | as três sobem juntas no fluxo normal de dev |
| 5 | **Duas contas em tenants distintos** (A e B) | `public.users.tenant_id` diferente para cada uma |
| 6 | **Uma conta `mjv-admin` com ≥2 customers atribuídos** | linhas em `public.mjv_customer_assignments` |
| 7 | Provider de LLM com crédito **ou** `CREW_LLM_PROVIDER=stub` | o stub basta: o que se verifica é isolamento, não qualidade |

> O item 5 é o que não dá para simular: sem duas identidades reais atravessando o gateway,
> o que se estaria testando é o dublê, e isso os testes automatizados já fazem melhor.

---

## Cenários

### C1 — Isolamento na tela

1. Entre como **tenant A**, crie uma sessão (qualquer time do catálogo, desafio livre).
2. Aguarde a sessão aparecer na biblioteca de atividades.
3. Saia e entre como **tenant B**. Abra a biblioteca.

**Esperado**: B **não** vê a sessão de A na lista — nem o card, nem o texto do desafio.

- [ ] Resultado:

---

### C2 — Deep-link cruzado

1. Como A, copie a URL da sessão (`/canvas/<sessionId>/entregavel`).
2. Como B, cole a URL.

**Esperado**: estado de "não encontrada" na interface. **Não** um 403, **não** um erro cru,
**não** a sessão de A.

- [ ] Resultado:

---

### C3 — Colisão de `client_key` (o vetor ativo)

1. Como A, rode **um time X** com o desafio *"Monetizar o Open Finance"* (texto exato).
2. Como B, rode **o mesmo time X** com **o mesmo texto**.
3. Abra a aba de rede e compare o `session_id` das duas respostas de `POST /squad/v2/sessions`.

**Esperado**: `session_id` **distintos**, e a resposta de B **sem** `"reused": true`.
Cada um fica com a sua sessão.

- [ ] Resultado:

---

### C4 — Seletor de customer do MJV

1. Entre como **`mjv-admin`**. Selecione o **customer 1** e abra a biblioteca do AI Squad.
2. Na aba de rede, confirme que as chamadas de sessão levam o header **`x-customer-id`**.
3. Troque para o **customer 2**.

**Esperado**: a lista de sessões muda com a troca (passa a mostrar as do customer 2), e o
`x-customer-id` de cada requisição acompanha o seletor. É o que diferencia esta entrega de um
filtro ingênuo por header — sem isso, o MJV veria sempre o balde do próprio tenant.

- [ ] Resultado:

---

### C5 — SSE não regrediu (o caminho que a feature NÃO tocou)

1. Crie uma sessão nova e acompanhe as fases chegando ao vivo.
2. Dê **F5 no meio** da execução.

**Esperado**: o stream reconecta e o catch-up traz as fases já concluídas; a sessão continua
até o entregável. O `GET /sessions/{sid}/stream` ficou sem exigência de identidade de
propósito (o `EventSource` não manda header) — quem autoriza é o ticket, emitido por rota já
escopada. Este cenário existe para provar que essa decisão não quebrou o vivo.

- [ ] Resultado:

---

## Registro

| Cenário | Resultado | Evidência |
|---|---|---|
| C1 — isolamento na lista | ⏸ não executado | — |
| C2 — deep-link cruzado | ⏸ não executado | — |
| C3 — colisão de `client_key` | ⏸ não executado | — |
| C4 — seletor MJV | ⏸ não executado | — |
| C5 — SSE ao vivo | ⏸ não executado | — |

**Regra de fechamento**: falha em qualquer cenário → a feature **não** é marcada como pronta.
Reporte o cenário, o comportamento observado e um screenshot do que falhou.
