# Propagação da feature flag do plano — Context

**Gathered:** 2026-09-22
**Spec:** `.specs/features/propagacao-da-flag-do-plano/spec.md`
**Status:** Ready for design

---

## Feature Boundary

Alterar uma feature flag ao **editar um plano** em `/settings/plans` passa a refletir o novo
valor em todos os tenants associados àquele plano e nos usuários deles. Fora da fronteira:
trocar o plano de um cliente, o backfill retroativo, e qualquer campo do plano que não seja
`featureFlags`.

## Decisões

### D-1 — Direção: só o que mudou, nos dois sentidos

**Pergunta:** ao salvar o plano, a propagação deve ligar tools também, ou só desligar?

**Escolhido:** diff entre as tools do plano antes e depois. Tool **removida** do plano →
`false` em todos os tenants e usuários. Tool **adicionada** → `true` em todos. Tool que **não
mudou** no plano fica intocada.

**Descartado:**

- *Só revogar* — alinharia com a D-1 do backfill e com o "o teto barra ganhar acesso, não
  perder" do `plan-tools.ts`, mas deixaria o upgrade de plano sem efeito: adicionar uma tool
  não daria a tool a ninguém, e cada cliente teria de ser visitado no drill-in.
- *Reescrever as 3 tools sempre* — espelho literal, e apaga todos os overrides individuais a
  cada save do plano, inclusive os que o admin do cliente acabou de fazer.

**Por quê:** é exatamente o que `UpdateTenantToolsUseCase.computeChangedFeatures` já faz um
nível abaixo. O diff é o que separa "refletir a mudança" de "apagar a configuração alheia":
sem ele, salvar o nome do plano reescreveria a permissão de todo mundo.

**Consequência que o usuário aceitou:** a tool que o plano concede volta ligada até para o
membro que o admin havia desligado individualmente — porque para o diff aquela tool *mudou*.
O override individual só é preservado nas tools que o plano não tocou.

> ⚠️ **Emendada pela [D-5](#d-5--revogação-é-reafirmada-concessão-é-delta) em 22/09/2026.** O
> lado da **revogação** deixou de ser delta. O lado da **concessão** — inclusive esta
> consequência aceita — segue exatamente como está escrito acima.


### D-2 — Alcance: as três colunas

**Escolhido:** `tenants.tools_enabled` + `users.feature_flags` + `mjv_customer_assignments.feature_flags`.

**Descartado:** *só as flags de usuário* (o `tools_enabled` seguiria afirmando tool que o
contrato não cobre); *só o `tools_enabled`* (os usuários `customer-*` só sentiriam pelo teto de
leitura, com o dado deles divergente).

**Por quê:** mesmo escopo da D-3 do backfill — o teto do plano vale para as três na leitura, e
deixar uma de fora mantém a divergência que a entrega existe para fechar.

### D-3 — Execução: síncrona, em transação única

**Escolhido:** tudo ou nada. Ou todos os tenants do plano mudam, ou nenhum muda e o `PATCH`
falha.

**Descartado:** *síncrono sem transação* (é o precedente do repo, e aceita deixar metade dos
tenants propagados sem retomada); *assíncrono via fila* (infra nova nesta rota, e abre janela
em que o plano já mudou e os usuários ainda não).

**Por quê:** permissão de acesso em estado parcial é o pior desfecho dos três — metade dos
clientes de um plano com uma tool e metade sem, sem ninguém saber quais.

**Custo aceito:** o `$transaction` existe no repo (`disableWithUsers`, `withTenant`), mas
atravessar N tenants numa transação só esbarra no RLS de `users` — é o risco **R-1** da spec,
e a tarefa **T0** o mede antes de qualquer código.

### D-4 — Confirmação com contagem antes de revogar

**Escolhido:** ao desmarcar uma tool no diálogo de editar, mostrar *"N clientes e M usuários
perderão acesso a X"* e exigir confirmação.

**Descartado:** *salvar direto* (um clique errado revogaria acesso de todos os clientes do
plano sem aviso); *backend agora, UI depois* (deixaria a ação mais destrutiva da tela sem
nenhum freio no intervalo).

**Por quê:** é a única ação do produto em que um clique atinge vários clientes de uma vez.

**Consequência:** exige rota de preview read-only (`PV1`–`PV5`), que não existe hoje.

### D-5 — Revogação é reafirmada, concessão é delta

**Quando:** 22/09/2026, depois de a entrega estar no ar em dev. Emenda a D-1.

**O defeito que a motivou.** Requisição `PATCH /app/admin/plans/26289a48-…` no ambiente local,
e nada refletia nos tenants. Medido no banco de dev, não inferido:

| Fato | Medição |
|---|---|
| `plans.updated_at` | 3min atrás |
| `tenants.updated_at` do único tenant do plano | 5h19m atrás |
| evento `Tools do plano propagadas` em `internal_audits` | **nunca existiu** |
| plano `Padrão` | `[personas_sinteticas, workspaces]` — sem `ai_squad` |
| tenant `UAT Cliente Teste` + 4 usuários ativos | `ai_squad: true` |

A propagação **não tinha defeito**: replay do SQL de `savePlanAndPropagate` dentro de uma
transação com `ROLLBACK` mostrou que `ai_squad → false` atingiria 1 tenant e 5 usuários. O que
houve foi diff vazio — o plano já estava sem `ai_squad` havia tempo, a divergência era
anterior, e pela D-1 **nenhum save futuro do plano jamais a corrigiria**.

**Pergunta:** o teto do plano vale só no instante em que é baixado, ou vale sempre?

**Escolhido:** vale sempre, e só na direção negativa.

| Direção | D-1 | D-5 |
|---|---|---|
| tool **`false`** no plano | propaga se *acabou de sair* | propaga **em todo save** |
| tool **`true`** no plano | propaga se *acabou de entrar* | **inalterado** |

Formalmente: `propagar = { t : depois[t] = false } ∪ { t : antes[t] ≠ depois[t] }`.

**Descartado:**

- *Backfill e só* — a migration irmã (`sanitizacao-flags-pelo-plano`) conserta o passado, mas
  roda uma vez por ambiente. A divergência volta a nascer: a cascata do drill-in grava com o
  teto de **hoje**, e amanhã o plano pode perder a tool.
- *Reescrever as três tools sempre* — o descarte da D-1 continua de pé: apagaria, a cada save,
  o override individual em tool que o plano concede.

**Por quê o lado negativo é seguro e o positivo não.** A leitura já intersecta as flags com a
allowlist do plano desde 21/09 (`resolveUserFeatureFlags`). Reafirmar `false` não tira acesso
de ninguém — alinha o dado persistido ao que o produto **já** nega, com efeito observável
zero. É a mesma D-1 do backfill: *só capar o excesso, nunca ligar*.

**Consequências:**

- A confirmação do diálogo continua calculada sobre `diffPlanTools` (o delta), não sobre a
  reafirmação: só é preciso confirmar o que de fato tira acesso de alguém.
- A propagação passa a rodar em quase todo save do plano. Quem impede que isso vire escrita e
  auditoria a cada `PATCH` é o `IS DISTINCT FROM` de cada `UPDATE` (resumo zerado ⇒ nada
  escrito ⇒ nenhum evento — ver G4).
- Tenant do plano com `tools_enabled` NULL passa a materializar as três chaves no primeiro
  save, se o plano não cobrir alguma tool (TE2 já previa isso na revogação). Mesmo efeito de
  leitura, dado diferente.
- **DF4 mudou de forma:** um `PATCH` sem `featureFlags` segue sem alterar o plano, mas ainda
  reafirma o teto negativo — que não depende do corpo da requisição. Só o plano que cobre as
  **três** tools sai de um save sem propagar.

## Decisões de design tomadas pelo agente

Não vieram do usuário; ficam registradas para poderem ser contestadas.

| # | Decisão | Racional |
|---|---|---|
| **A-1** | O diff roda sobre `resolvePlanTools(...)`, não sobre o `string[]` cru (DF1). | O array é vocabulário; as tools são a regra. Diffar strings erraria o plano legado (`aira_insights` liga duas tools) e acusaria mudança ao trocar um alias de Personas por outro. |
| **A-2** | A regra do plano **não** é reimplementada em SQL (R-3). O TypeScript resolve as tools e passa ao SQL uma lista já decidida. | A migration do backfill pôde duplicar a regra porque congela no histórico. Código vivo que a duplica passa a mentir na primeira mudança de `resolvePlanTools`. |
| **A-3** | Auditoria fica **fora** da transação (AT3). | O precedente já trata auditoria como silenciosa: falha nela não pode reverter a permissão. Dentro da transação, reverteria. |
| **A-4** | Tenants e usuários `disabled`/`removed` são propagados (TE4, UF6). | Desabilitado não é fora do plano. Pular significa que religar o cliente ou o membro ressuscita a tool revogada — o mesmo defeito que a entrega fecha. |
| **A-5** | O `/impact` conta **quem efetivamente tem a tool hoje** (PV2), não o total de usuários do plano. | "N usuários perderão acesso" precisa ser verdade. Contar todo mundo inflaria o número e ensinaria o admin a ignorá-lo. |

## Perguntas em aberto

| # | Pergunta | Quando decidir |
|---|---|---|
| ~~**Q-1**~~ | ~~O RLS de `users` é efetivo para a role da aplicação?~~ | ✅ **RESPONDIDA em T0 (2026-09-22)** — não é. Ver abaixo. **D-3 é implementável como desenhada**; o plano B do `design.md` não é necessário. |
| **Q-2** | Qual o maior plano real (tenants × usuários) em homolog e produção? | Antes do merge. Em **dev** o maior plano é `Padrão` com **1 tenant / 5 usuários** (medido em T0) — ordem de grandeza irrelevante, e insuficiente para julgar R-2. Se homolog/produção invalidarem a transação única, D-3 volta à mesa como decisão do usuário, não como conserto silencioso. |

### T0 — medição do RLS (2026-09-22, RDS dev `airadb`)

Somente leitura, sessão `read_only`. Script: `scratchpad/t0_rls.py`.

```
current_user : airaadmin      rolsuper: False      rolbypassrls: False

tabela                       RLS on   FORCE    owner       owner==app?
mjv_customer_assignments     False    False    airaadmin   True
tenants                      False    False    airaadmin   True
users                        True     False    airaadmin   True

policy: users.tenant_isolation  cmd=ALL
        qual=((tenant_id)::text = current_setting('app.tenant_id'::text, true))

-- prova empírica, com app.tenant_id AUSENTE na sessão:
app.tenant_id está ausente                = True
SELECT count(*) FROM users                = 24
SELECT count(*) FROM tenants              = 10
SELECT count(*) FROM mjv_customer_assignments = 4
SELECT count(DISTINCT tenant_id) FROM users   = 8
```

**Resposta: o RLS de `users` está INERTE para a role da aplicação.** Dois fatos independentes,
e qualquer um bastaria:

1. **Metadata** — `airaadmin` é o **owner** da tabela e `relforcerowsecurity` é `False`. No
   Postgres o dono da tabela contorna RLS a menos que `FORCE ROW LEVEL SECURITY` esteja ligado.
   E `tenants` e `mjv_customer_assignments` nem têm RLS habilitado.
2. **Empírico** — sem `app.tenant_id` setado, uma leitura devolve **24 linhas de 8 tenants
   distintos**. Com o RLS efetivo, a policy compararia contra `NULL` e devolveria **0**.

Uma transação atravessa vários tenants. **D-3 confirmada.**

⚠️ **Dois limites desta medição, e os dois importam:**

- **Foi medida em dev.** Se em homolog ou produção a aplicação conectar com uma role que **não**
  é dona de `users`, o RLS volta a valer — e o `UPDATE` da propagação casaria **zero linhas sem
  erro nenhum**, porque a policy filtra em vez de recusar. Silêncio, não falha. É o motivo do
  requisito **AT5**, criado depois desta medição: a propagação confere o que escreveu contra o
  que esperava escrever e aborta se divergir. Com AT5 o modo de falha deixa de ser silencioso,
  em qualquer ambiente, sem depender de medir os outros dois.
- **O RLS de `users` não protege nada hoje.** O comentário do `PrismaService.withTenant` descreve
  a policy como isolamento ativo (*"o que ativa a policy RLS das tabelas tenant-scoped"*), e ela
  está inerte. Isso **não** é escopo desta feature e não foi introduzido por ela — fica
  registrado como achado, em `STATE.md`.
