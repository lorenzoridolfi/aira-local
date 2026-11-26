# Propagação da feature flag do plano aos tenants e usuários — Specification

> ⚠️ **Superada por `ferramentas-so-no-tenant` (30/09/2026):** o plano não tem mais ferramentas; menu e área seguem o `tools_enabled` do tenant; sem cascata.

**Escopo:** Large (api-app: domain + application + infrastructure + presentation · apps/web: diálogo de edição)
**Apps:** `apps/api-app` · `apps/web`
**Decisões do usuário:** D-1 a D-5 (ver `context.md`) — **D-5 emenda a D-1 em 22/09/2026**
**Design:** `design.md`
**Tarefas:** `tasks.md`
**Data:** 2026-09-22
**Origem:** pedido de 22/09/2026 — *"na página /settings/plans, quando clicar em editar e o
usuário alterar o valor de uma feature flag, o sistema DEVE refletir o valor dessa feature flag
em TODOS os tenants associados a este plano e seus respectivos usuários."*

---

## Problem Statement

Hoje o plano tem **dois** papéis, e nenhum dos dois alcança o dado já gravado:

1. **Template** do cliente novo (regra 5 de `feature-flags-tools.md`).
2. **Teto** — de escrita (`assertToolsWithinPlan`, 21/09/2026) e de leitura
   (`resolveUserFeatureFlags`, 21/09/2026).

O próprio `feature-flags-tools.md` registra o buraco, em letra miúda:

> ⚠️ Trocar o plano de um cliente ainda **não sanea** as flags gravadas. Com o teto de leitura
> isso deixou de dar acesso indevido, mas a tool continua gravada como ligada e volta se o
> plano voltar.

A consequência tem duas metades, e a segunda é a que o pedido ataca:

- **Revogar no plano não revoga de fato.** Tirar `ai_squad` do plano faz a leitura mascarar,
  mas `tenants.tools_enabled`, `users.feature_flags` e
  `mjv_customer_assignments.feature_flags` seguem dizendo `true`. Qualquer consumidor que não
  passe pelo `resolveUserFeatureFlags` — relatório, export, painel, integração futura — enxerga
  acesso que o produto nega. E se a tool voltar ao plano, o acesso **ressuscita** para quem o
  admin havia desligado no meio-tempo.
- **Conceder no plano não concede nada.** Adicionar `ai_squad` a um plano derruba o teto, mas
  ninguém ganha a tool: as flags gravadas continuam `false`, e cada cliente precisaria ser
  visitado um a um no drill-in. Hoje é isto que acontece quando um cliente faz upgrade de plano.

Esta entrega dá ao plano um **terceiro papel: gatilho de propagação**. O `PATCH /admin/plans/:id`
deixa de ser uma escrita numa linha e passa a ser a mesma cascata que o
`UpdateTenantToolsUseCase` já faz um nível abaixo — só que um nível acima, atingindo todos os
tenants do plano de uma vez.

### O que esta entrega NÃO é

Não é o **backfill**. `.specs/features/sanitizacao-flags-pelo-plano/` é a correção retroativa,
one-shot, do dado que já divergiu (migration `20260922000000_backfill_sanitize_flags_by_plan`,
ainda não executada em homolog). Esta spec é o caminho **vivo**: a partir dela, a divergência
deixa de nascer. As duas são independentes e comutativas — ver **G6**.

## Precedente que esta entrega copia

`apps/api-app/src/application/customer/update-tenant-tools.usecase.ts` já faz, para **um**
cliente, exatamente a cascata pedida:

| Passo | `UpdateTenantToolsUseCase` (existe) | Esta entrega |
|---|---|---|
| Gatilho | `PATCH /admin/customers/:id/tools` | `PATCH /admin/plans/:id` |
| Diff | `computeChangedFeatures(prev, next)` sobre as 3 tools | `diffPlanTools(antes, depois)` sobre as 3 tools **resolvidas** |
| Alvo | membros + atribuições MJV **de um tenant** | `tools_enabled` + membros + atribuições **de todos os tenants do plano** |
| Legados | `removeFeatureFlag(legado)` por tool alterada | idêntico |
| Auditoria | 1 evento, silencioso | 1 evento **por tenant**, silencioso |
| Transação | nenhuma (loop de `save`) | **uma só** (D-3) |

A regra de negócio já está escrita e testada; o que muda é o **alcance** e a **atomicidade**.

## Decisões

Levantadas em `context.md`. Resumo:

| ID | Decisão | Consequência |
|---|---|---|
| **D-1** | **Só o que mudou, nos dois sentidos.** Diff entre as tools do plano antes e depois; tool removida → `false` em todos; tool adicionada → `true` em todos; tool inalterada → intocada. ⚠️ **Emendada pela D-5** no lado da revogação. | Espelha `computeChangedFeatures`. Preserva o override individual das tools que o admin não mexeu, e não transforma cada save do plano num apagador de configuração alheia. |
| **D-2** | Alcance: as **três** colunas — `tenants.tools_enabled`, `users.feature_flags`, `mjv_customer_assignments.feature_flags`. | Mesmo escopo da D-3 do backfill. Deixar uma de fora mantém a divergência que a entrega existe para fechar. |
| **D-3** | Execução **síncrona, em transação única**. | Ou todos os tenants do plano mudam, ou nenhum muda e o `PATCH` falha. Sem estado parcial — o modo de falha que o loop não-transacional do precedente aceita. ✅ Viabilidade confirmada em **T0** (R-1 fechado). |
| **D-4** | O diálogo de editar **confirma com contagem** antes de salvar quando a edição revoga tool. | Revogação em massa disparada por um clique passa a exigir um segundo. Exige uma rota de *preview* read-only. |
| **D-5** | **Revogação é reafirmada; concessão continua delta.** Tool que o plano **não cobre** é propagada `false` em **todo** save; tool que ele cobre, só quando acabou de entrar. `propagar = { t : depois[t] = false } ∪ { t : antes[t] ≠ depois[t] }`. | Sem isto, um tenant que divergiu ficava divergente para sempre — salvar o plano de novo dava diff vazio (defeito medido em 22/09). Reafirmar `false` não tira acesso de ninguém: a leitura já intersecta com a allowlist do plano desde 21/09. A confirmação da D-4 segue calculada sobre o **delta**. |

## Goals

- [ ] **G1** — Alterar uma tool no plano reflete o novo valor nas três colunas de **todos** os
      tenants daquele plano e de todos os usuários deles, numa operação só.
- [ ] **G2** — Tool que o plano **cobre** e não mudou sai intocada em todo mundo (D-1) — é o
      que preserva o override individual. Tool que o plano **não cobre** é reafirmada `false`
      a cada save (D-5).
- [ ] **G3** — Atômico: falha no meio não deixa metade dos tenants propagados (D-3).
- [ ] **G4** — Idempotente: salvar o plano sem mexer em tool nenhuma não escreve nada **em
      quem já está conforme** — nem `updated_at`, nem auditoria de cascata. Com a D-5 a
      propagação passa a rodar em quase todo save; quem garante o "zero escritas" é o
      `IS DISTINCT FROM` de cada `UPDATE`, e resumo zerado ⇒ nenhum evento de auditoria.
- [ ] **G5** — O `mjv-admin` sabe **quem perde o quê** antes de confirmar (D-4).
- [ ] **G6** — Comutativo com o backfill (`sanitizacao-flags-pelo-plano`): rodar esta
      propagação antes ou depois da migration dá o mesmo resultado final.
- [ ] **G7** — O `feature-flags-tools.md` deixa de registrar o buraco: a regra 5 passa a
      descrever o plano como gatilho, e o ⚠️ "trocar o plano ainda não sanea" sai.

## Requisitos

### Diff — o que conta como "alterar uma feature flag"

| ID | Requisito | Verificação |
|---|---|---|
| **DF1** | O diff é calculado sobre as **tools resolvidas** (`resolvePlanTools`), nunca sobre o `string[]` cru de `plans.feature_flags`. | T1 |
| **DF2** | Consequência de DF1 — adicionar `aira_insights` ou `radar_trends` (plano legado) liga `workspaces` **e** `ai_squad` no diff, mesmo sem essas duas strings entrarem no array. | T1 |
| **DF3** | Consequência de DF1 — adicionar/remover qualquer alias de Personas (`Personas`, `Pesquisa Quali`, `pesquisa_quali`) conta como mudança em `personas_sinteticas`, e **só** se o resultado do OR mudar: trocar `Personas` por `pesquisa_quali` é diff **vazio**. | T1 |
| **DF4** | `PATCH` que não envia `featureFlags` não propaga nada, ainda que altere nome, assentos ou preço. | T1, T7 |
| **DF5** | Lista de propagação vazia (só plano que cobre as três) ⇒ **nenhuma** escrita e **nenhum** evento. O `PATCH` segue gravando o plano por `planRepo.save`. | T7 |
| **DF6** | **D-5** — tool com `false` no plano entra na propagação em **todo** save, tenha mudado ou não; tool com `true` entra só quando mudou. Uma tool nunca aparece duas vezes na lista. | T13 |
| **DF7** | **D-5** — resumo de propagação zerado (ninguém divergia) ⇒ **nenhum** evento de auditoria, e nem a leitura dos tenants do plano acontece. | T14 |

### Escrita — `tenants.tools_enabled`

| ID | Requisito | Verificação |
|---|---|---|
| **TE1** | Para cada tenant com `plan_id = :id`: a chave de cada tool **alterada** recebe o novo valor; as demais chaves ficam como estão. | T5, T6 |
| **TE2** | `tools_enabled` **NULL** e a mudança **desliga** alguma tool ⇒ materializa as **3** chaves: a(s) desligada(s) em `false`, as demais em `true`. NULL é default permissivo, e gravar objeto parcial faria o teto de `mjv-*` ler chave ausente como negativa. | T5 |
| **TE3** | `tools_enabled` **NULL** e a mudança **só liga** tools ⇒ continua **NULL**. Materializar seria inventar um teto onde não havia. | T5 |
| **TE4** | Tenant com `status = 'disabled'` é propagado igual. Desabilitado não é fora do plano; religar o cliente depois não pode ressuscitar a tool. | T6 |

### Escrita — `users.feature_flags` e `mjv_customer_assignments.feature_flags`

| ID | Requisito | Verificação |
|---|---|---|
| **UF1** | Para cada tool alterada, a entrada `{name:<tool>, enable:<novo valor>}` **existe** ao final — substituída se havia, inserida se não. | T5, T6 |
| **UF2** | Grava valor explícito, **nunca remove a chave da tool**: ausência vale *ligada* nos dois lados (`DEFAULT_ON` do `toEffectiveFeatureFlags` e do `useCanUseFeature`). | T5 |
| **UF3** | Os **nomes legados** da tool alterada são **removidos** (`removeFeatureFlag`), não gravados em `false` — é o que o `UpdateTenantToolsUseCase` já faz. Duas entradas para a mesma tool seriam duas verdades, e a leitura as agrega por OR. | T5, T6 |
| **UF4** | Entradas que não são tool (`demo_febraban`, `create_workspace`, restos de vocabulário) atravessam **intactas**. | T5 |
| **UF5** | `feature_flags` que não é array (SQL `NULL` **e** o JSON `null`) é tratado como `[]` sem abortar. | T5 |
| **UF6** | Usuários de **todos** os status são propagados, inclusive `removed` e `disabled` — pelo mesmo motivo de TE4. ⚠️ `CustomerMemberRepository.findAllByTenant` filtra `status != 'removed'`: o caminho de propagação **não pode** reusá-lo sem ajuste. | T5, T6 |
| **UF7** | `users` com `app_role LIKE 'mjv-%'` ficam **fora**: as flags próprias do consultor não respondem ao plano de cliente nenhum (a leitura usa as da atribuição). | T5 |
| **UF8** | Toda atribuição MJV do tenant é propagada, **independente** de quem é o consultor. | T6 |

### Atomicidade e auditoria

| ID | Requisito | Verificação |
|---|---|---|
| **AT1** | A gravação do plano **e** toda a propagação acontecem na **mesma** transação. Erro em qualquer ponto desfaz tudo, inclusive o `plans.feature_flags`. | T5, T10 |
| **AT2** | Nenhum `UPDATE` toca linha que já está conforme — a contagem de linhas afetadas é o relatório da operação. | T5 |
| **AT3** | Um evento `internal_audit` **por tenant** propagado, com o nome do plano, as tools alteradas e o ator. Falha ao auditar **não** reverte a propagação (auditoria silenciosa, como no precedente) — logo o registro fica **fora** da transação de AT1. | T8 |
| **AT4** | A resposta do `PATCH` inclui o resumo: `{ tenants, members, assignments }` afetados. | T7, T10 |
| **AT5** | A transação **recusa rodar** se o RLS estiver ativo para a sessão: primeira instrução é `SELECT row_security_active('users')`, e `true` lança antes de qualquer escrita. | T3 |

### Preview — a contagem que a confirmação mostra

| ID | Requisito | Verificação |
|---|---|---|
| **PV1** | Rota **read-only** `POST /admin/plans/:id/impact`, corpo `{ featureFlags: string[] }`, devolve por tool alterada: `{ tool, direcao: 'revoga'\|'concede', tenants, usuarios }`. | T9 |
| **PV2** | Em `revoga`, `usuarios` conta **apenas quem tem a tool efetivamente ligada hoje** (a agregação por OR com os legados, igual ao `toEffectiveFeatureFlags`) — é quem de fato *perde* acesso. | T9 |
| **PV3** | Em `concede`, `usuarios` conta quem está com a tool desligada hoje — é quem *ganha*. | T9 |
| **PV4** | A rota **não escreve nada**, e nenhum `POST` a ela altera o plano. | T9 |
| **PV5** | Mesma guarda do `PATCH`: `@Roles('mjv-admin')`. | T9 |

### Front — o diálogo de editar

| ID | Requisito | Verificação |
|---|---|---|
| **FE1** | Em modo edição, ao confirmar com **alguma tool desmarcada** em relação ao plano salvo, o front chama `/impact` e abre confirmação antes do `PATCH`. | T12 |
| **FE2** | A confirmação nomeia **cada** tool revogada com a contagem: *"N clientes e M usuários perderão acesso a Espaços"*. Plural/singular corretos. | T12 |
| **FE3** | Edição que **só concede** tool salva direto, sem confirmação — ninguém perde acesso. | T12 |
| **FE4** | Cancelar na confirmação **não** envia o `PATCH` e mantém o diálogo de edição aberto com o que foi preenchido. | T12 |
| **FE5** | Falha ao buscar o `/impact` **não** deixa salvar em silêncio: mostra a confirmação sem os números, dizendo que a contagem não pôde ser obtida. Nunca converte indisponibilidade em "0 afetados". | T12 |
| **FE6** | Criar plano novo (`isEditMode === false`) não chama `/impact` nem confirma — não há tenant associado. | T12 |

## Out of Scope

- **Executar o backfill** (`sanitizacao-flags-pelo-plano`) — entrega irmã, decisão de ambiente à parte.
- **Normalizar o vocabulário legado** (`tools-cliente-workspaces-ai-squad/RUNBOOK.md`).
- **Trocar o plano de um cliente** (`AssignPlanUseCase`): propagar na troca de plano é o mesmo
  problema pela outra porta, e merece spec própria. Registrado em *Deferred*.
- **Validar a regra 6 no backend** ("Personas ou AI Squads, sempre uma") — hoje é só UI; ver *Riscos*.
- **Propagar seats/tokens/storage** do plano: esta entrega é sobre `featureFlags`.
- **Desfazer** uma propagação (rollback pós-commit): o `internal_audit` registra, não reverte.

## Riscos

| # | Risco | Mitigação |
|---|---|---|
| ~~**R-1**~~ | ~~**RLS de `users`** bloquearia a transação única de D-3.~~ | ✅ **FECHADO em T0 (2026-09-22).** Medido no RDS dev: `airaadmin` é **owner** de `users` e `relforcerowsecurity` é `False` (o dono contorna RLS sem `FORCE`); `tenants` e `mjv_customer_assignments` nem têm RLS. Prova empírica: sem `app.tenant_id`, uma leitura devolve **24 linhas de 8 tenants distintos**. D-3 é implementável; o plano B do `design.md` não é necessário. Saída completa em `context.md`. |
| **R-1b** | O RLS foi medido **só em dev**. Se homolog ou produção conectarem com role que **não** é dona de `users`, a policy volta a valer — e o `UPDATE` da propagação casaria **zero linhas sem erro nenhum**, porque RLS filtra em vez de recusar. Falha silenciosa, e do tipo pior: o admin vê "salvo" e ninguém perde nem ganha a tool. | **AT5.** ⚠️ A primeira formulação deste requisito — *"contar antes com o mesmo `WHERE` e comparar com as linhas afetadas"* — **não funcionava**: o RLS filtra leitura e escrita igualmente, então a contagem viria 0, o `UPDATE` viria 0, os dois bateriam e a guarda passaria sem gravar nada. A formulação válida pergunta direto: `SELECT row_security_active('users')` responde se a policy está ativa **para esta sessão e este usuário**, e `true` aborta antes da primeira escrita. |
| **R-2** | Volume: plano com muitos tenants × muitos usuários numa transação só segura locks e pode estourar o timeout do request. | T5 grava por conjunto (`UPDATE ... WHERE tenant_id IN (...)`), não linha a linha em loop de ORM. T10 mede com volume. Se estourar, D-3 vira decisão nova (assíncrono), não conserto às escondidas. |
| **R-3** | A regra do plano estará duplicada em **três** lugares após esta entrega, se T5 usar SQL: `plan-tools.ts`, a migration do backfill e o SQL da propagação. A migration congela no histórico; o SQL da propagação **não** — ele passa a mentir se `resolvePlanTools` mudar. | Preferência explícita do design: o diff é calculado em **TypeScript** por `resolvePlanTools` e desce ao SQL como lista de tools já resolvida. O SQL nunca reimplementa a regra do plano — só aplica o resultado dela. |
| **R-4** | A regra 6 ("Personas ou AI Squads, sempre uma") vive só na UI. Um `PATCH` direto pode salvar um plano sem as duas, e a propagação obedece — deixando todos os tenants do plano sem nenhuma das duas. | Fora de escopo conserta; **dentro** de escopo é não piorar: registrado aqui e em *Deferred*. A propagação não inventa a violação, só a executa. |
| **R-5** | Um `mjv-admin` edita o plano enquanto outro edita as tools de um cliente daquele plano: a última escrita vence e a cascata do cliente pode ser sobrescrita. | Aceito. As duas são escritas de admin sobre o mesmo dado; a auditoria registra as duas e a ordem. Não há lock otimista no `Plan` hoje. |
| **R-6** | O `quem-perde-acesso-pelo-plano.sql`, base natural para o `/impact`, tem dois defeitos conhecidos: trata `plans.feature_flags IS NULL` como "nada liberado" (o código trata como **sem teto**) e o `COALESCE(col,'[]')` não cobre o JSON `null`. | O `/impact` **não** reusa aquele SQL. Ele consulta pelo mesmo caminho do código (`resolvePlanTools` + agregação por OR), e T9 tem caso para os dois valores de `null`. |

## Estado medido (2026-09-22, dev / `airadb`)

Herdado do levantamento da spec do backfill; as linhas marcadas **(T0)** foram remedidas em 22/09:

- **1 de 10** tenants tem `plan_id` (`UAT Cliente Teste`); os outros 9 não têm plano.
- **1** plano cadastrado: `Padrão` → `['personas_sinteticas','workspaces','ai_squad']`.
- **(T0)** O maior plano de dev é esse `Padrão`: **1 tenant / 5 usuários**. Volume irrelevante — e insuficiente para julgar R-2.
- **(T0)** `users` = 24 linhas em **8** tenants distintos; `tenants` = 10; `mjv_customer_assignments` = 4.
- `users.feature_flags`: 17 array, 5 SQL `NULL`, **2 JSON `null`** (motivo de UF5).

⚠️ Em dev, **um único tenant** tem plano. Isso torna dev incapaz de provar o requisito central
(propagar para *todos* os tenants de um plano): com N=1, uma implementação que só acerte o
primeiro tenant passa. T6 e T10 cobrem N>1 com dados de teste próprios — **não** confiar em dev
como evidência.

## Deferred

- Propagar também no `AssignPlanUseCase` (trocar o plano de um cliente).
- Validar a regra 6 no backend, nos três caminhos de escrita e no `PATCH /admin/plans/:id`.
- Lock otimista no `Plan` (R-5).
- Unificar as **3 cópias** de `TOOL_KEYS` no `api-app` (`plan-tools.ts`, `resolve-user-feature-flags.ts`, `update-tenant-tools.usecase.ts`) — notado na T1.
- Corrigir os dois defeitos do `quem-perde-acesso-pelo-plano.sql` (R-6) — quick mode à parte,
  já registrado como *Out of Scope* pela spec do backfill.
