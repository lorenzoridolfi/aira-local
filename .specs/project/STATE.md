# Project State

## Decisions

### D-CTXCARD-01 — Contexto novo com a sessão em curso vira card de três opções (2026-11-17)

**Feature:** `api-ai-squad-v4-pausar-sessao`, Parte 2 (spec CTX-01..16, D-9..D-12, design AD-12..AD-23, tasks C1–C11).

- **Card, não pergunta em aberto:** o chat classifica cada mensagem (`chat_intent`: `pergunta` | `contexto_novo`). Com a sessão rodando ou pausada, o contexto novo vira um card com três opções. "Só dali em diante" é a padrão: entra na primeira fase ainda sem passo. "Refazer a fase atual" e "Refazer de uma fase anterior" (com fase sugerida) estão nas outras duas.
- **Refazer apaga, no mesmo run:** os passos das fases ≥ K saem, sem versão nova. A remoção é feita pelo worker que segura o lease, ao assumir o run (status `REWINDING`), nunca pela rota.
- **Na pausa:** a escolha fica gravada e passa a valer no Retomar. Isso revoga o "chat da pausa só lê" (D-4/PAU-20).
- **Nota 43:** com a sessão em curso, a R9 (contexto automático na próxima fase) e a `NO_PHASE_LEFT_ANSWER` foram substituídas pelo card. A nota precisa ser revista quando for implementada.

### D-V4GRAPH-01 — Motor de sessão do v4 em LangGraph com o fluxo do motor v2 (2026-10-09)

**Feature:** `api-ai-squad-v4-motor-langgraph` (spec, context D-1..D-12, design, tasks). Detalhe em `apps/api-ai-squad-v4/docs/decisions.md` AD-24.

- **Segundo motor:** o v4 ganhou o motor `graph` (LangGraph), escolhido por run em `orch_run.engine` com `RUN_ENGINE_DEFAULT`, default `loop`. Ele executa o fluxo e os prompts verbatim do motor v2 do `api-ai-squad`.
- **Dados:** usa só os dados que o admin do v4 grava.
- **LangChain:** fica só no adaptador de LLM (`LLM_CLIENT`).
- **Checkpoint:** feito no `orch_run_step`, sem o checkpointer do LangGraph.
- **Fora desta onda (fica para a onda 2):** entregável por template, quality-gate, grounding e chat.
- **Onda 2 (`api-ai-squad-v4-motor-langgraph-entregavel`, AD-25):** entregável por template com o `data` nativo do canvas, quality-gate (juiz, grounding e um reparo), chat, knowledge, rename/delete e rerun no v4, e o front apontado para as rotas novas. Smoke com Azure passou.
- **Pendente:** decidir quando virar `RUN_ENGINE_DEFAULT=graph` em dev, fazer o deploy do v4 e a conferência na tela do canvas.

### D-TOOLTEN-01 — Ferramentas só no tenant: o plano sai, e acaba a cascata (2026-09-30)

**Feature:** `ferramentas-so-no-tenant` (spec, context D-1..D-8, design, tasks, RUNBOOK).

**Contexto.** O plano acumulava três papéis sobre as tools — teto de escrita (`TOOL_NOT_IN_PLAN`),
teto de leitura da sessão e fonte do sidebar (`planTools`) —, trocar o plano gravava `false` no
tenant e nos membros, e o `PATCH /admin/customers/:id/tools` sobrescrevia as flags de todos os
membros e atribuições MJV do cliente. O usuário pediu tirar as ferramentas do plano, fazer o
sidebar seguir o tenant e parar de o tenant escrever nos usuários.

**Decisão.**

- **Plano sem ferramentas (D-1, D-2).** Migration `20260930000000_drop_plan_feature_flags` dropa
  `plans.feature_flags` — **irreversível**; guardar o `SELECT` do RUNBOOK antes, em cada ambiente.
  Saem teto, propagação, `POST /admin/plans/:id/impact` e os toggles de `/settings/plans`.
- **Dois níveis independentes.** `tenants.tools_enabled` do cliente em contexto → `tenantTools` na
  sessão (`resolveTenantTools`, NULL/ausente = ligada) → menu do sidebar e guard de ÁREA
  (`useTenantTool`, `RequireTenantTool`) (D-3, D-4, D-7). A flag do usuário (membro ou atribuição
  MJV) chega **crua** em `featureFlags` → AÇÕES, o modo leitura de Personas/Quali (`RequireFeature`,
  `useCanUseFeature`) (D-5, D-8). Espaços segue `ai_squad` do tenant na rota também (D-6).
- **Sem cascata.** O PATCH de tools do tenant grava só o tenant; trocar o plano não mexe em
  ferramenta; os PATCHs de flag do membro/atribuição não consultam plano nem tenant.

**Consequências.** Ordem de deploy api-app → api-auth → web (front novo sem `tenantTools` esconde
todos os menus). Desligar tool no cliente revoga por menu e área, não por gravação. Flags zeradas
pela sanitização de 22/09 não voltam sozinhas; em homolog ela ainda roda antes do drop (RUNBOOK).
Regras de produto em `feature-flags-tools.md` (regras 1, 5, 8, 9, 10).

**Supera** D-PROPFLAG-01 (abaixo), D-FF-03 (a cascata do tenant) e as specs
`sidebar-menus-so-pelo-plano`, `sidebar-menus-pelo-plano`, `propagacao-da-flag-do-plano`,
`tool-fora-do-plano-some-do-cliente`, `sanitizacao-flags-pelo-plano` e
`feature-flags-do-plano-na-lista-de-usuarios` (marcadas no topo de cada `spec.md`).

### D-PROPFLAG-01 — Editar as flags do PLANO propaga aos tenants e usuários dele (2026-09-22)

> ⚠️ Superada por D-TOOLTEN-01 (2026-09-30).

**Contexto.** O plano tinha dois papéis — template do cliente novo e teto (de escrita desde
21/09, de leitura desde 21/09) — e nenhum alcançava o dado já gravado. O próprio
`feature-flags-tools.md` registrava o buraco: *"trocar o plano de um cliente ainda não sanea as
flags gravadas"*. Consequência em duas metades: revogar no plano não revoga de fato (o dado
segue `true` nas três colunas, e a tool ressuscita se voltar ao plano), e conceder no plano não
concede nada (upgrade de plano exigia visitar cliente a cliente no drill-in).

**Decisão.** O `PATCH /admin/plans/:id` vira gatilho de propagação — o terceiro papel do plano.
Quatro escolhas, todas do usuário:

- **D-1 Direção:** diff sobre as tools **resolvidas** (`resolvePlanTools`), propagando só o que
  mudou, nos dois sentidos. Espelha `UpdateTenantToolsUseCase.computeChangedFeatures` um nível
  acima. Consequência aceita: a tool concedida volta ligada até para quem o admin havia
  desligado individualmente; o override só sobrevive nas tools que o plano não tocou.
- **D-2 Alcance:** as três colunas (`tenants.tools_enabled`, `users.feature_flags`,
  `mjv_customer_assignments.feature_flags`), mesmo escopo da D-3 do backfill.
- **D-3 Execução:** síncrona, em **transação única**. Permissão em estado parcial — metade dos
  clientes de um plano com a tool e metade sem — é o pior dos três desfechos.
- **D-4 UI:** o diálogo de editar confirma com contagem ("N clientes e M usuários perderão
  acesso a X") quando a edição revoga. Exige rota read-only `POST /admin/plans/:id/impact`.

**Não é o backfill.** `sanitizacao-flags-pelo-plano` é a correção retroativa one-shot (migration
`20260922000000_...`, ainda não executada em homolog). Esta é o caminho vivo: a partir dela a
divergência deixa de nascer. As duas são comutativas.

**Risco aberto e bloqueante (Q-1 / T0).** `users` tem `ENABLE ROW LEVEL SECURITY` com policy por
`current_setting('app.tenant_id')`, e `withTenant` fixa **um** tenant por transação — o que
tornaria D-3 impossível como desenhada. A evidência disponível diz que o RLS está **inerte** para
a role da aplicação (`prisma-customer-member.repository.findAllByTenant` consulta
`prisma.user.findMany` sem `withTenant` e devolve linhas; não há `FORCE ROW LEVEL SECURITY` em
migration nenhuma), mas isso é **inferência, não medição**. T0 mede antes de qualquer código.

**Dev não prova esta feature.** Só 1 dos 10 tenants tem plano: com N=1 uma implementação que
acerte apenas o primeiro tenant passa. A prova é T11 (e2e com N>1).

**Spec:** `.specs/features/propagacao-da-flag-do-plano/` (spec + context + design + tasks).

### D-CLA-01 — Convite vira entidade com token de aceite; o `User` nasce só no aceite (2026-09-10)

**Contexto.** O botão "Convidar" do `customer-admin`, entregue por `org-access-management`
(`14d5dc48`), não convida ninguém de verdade. Três fatos empilhados, verificados contra
`develop`: (1) não existe tabela de convites — `grep -i invit` no `schema.prisma` dá zero, e
"pendente" é só `User.status='pending'` (`customer-member.entity.ts:40`); (2) o envio do e-mail
está atrás de `provision.provisioned` (`invite-customer-members.usecase.ts:183`), e o provedor
dessa flag é o stub `501` de `/internal/roles/users/provision-admin` — a D2 de
`convite-membros-sem-provedor-identidade` decidiu explicitamente **não enviar e-mail** nesse
caminho, que é o único caminho existente; (3) mesmo recebendo, o convidado não teria como definir
senha, porque `/auth/forgot-password` e `/auth/reset-password` são `NotImplementedException`
(`api-auth/.../auth.controller.ts:256-264`). As duas "consequências conhecidas" daquela spec eram
exatamente isto, e esta entrega as fecha.

**Decisão.** Tabela `invitations` com `token_hash`, `expires_at`, `role` e `invited_by`; o registro
em `User` é criado **apenas** quando o convidado define a senha. O aceite é rota **pública na
`api-app`** (`GET/POST /app/invitations/:token`), não uma reimplementação de `reset-password` na
`api-auth` — a `api-app` já é a fonte de verdade de usuário e senha (`PasswordService` argon2id,
`internal/users`), e assim a entrega não fica atrás da spec de reimplementação da auth. Os stubs
`501` continuam de pé, apenas deixam de ser dependência.

**Expiração sem job.** Não há scheduler na `api-app` (`grep -E 'Cron|@nestjs/schedule'` → zero).
Expirado é derivado de `expires_at <= now()`: a contagem de assentos e a listagem filtram por isso,
e o assento é liberado no instante do vencimento. Um cron traria `@nestjs/schedule` e, com múltiplas
instâncias do container, rodaria N vezes sem lock. Materializar `status='expired'` fica como
housekeeping opcional, não como requisito.

**Assentos.** A RN-OAM-010 é substituída: usados = usuários `active` + convites `pending` **não
expirados**. Antes era `countActiveByTenant` puro (`active` + `pending` de `User`).

**O endpoint segue único.** `POST /admin/customers/:customerId/members/invite` é compartilhado pelo
drill-in MJV (`use-customer-members.ts:86`) e pela Visão geral do cliente
(`use-org-access.ts:137`). Só o ramo de cliente migra para convite; o ramo `@mjv.com.br`
(`MjvAssignment`) fica **idêntico**. Dois endpoints significariam duas maneiras de convidar e a
dívida do `User pending` de pé no caminho MJV.

**Contragosto registrado.** O usuário decidiu que o aceite **revalida o assento e recusa** quando
não há vaga (D11). Recomendei honrar o convite — o assento foi reservado na criação, e recusar no
aceite pune o convidado por um rebaixamento de plano alheio a ele. A decisão preserva o teto
contratual em todo momento; a spec exige mensagem acionável e evento auditado para o admin
diagnosticar.

**Cenário de e-mail novo, não reescrito.** `onboarding.invite.accept` nasce ao lado dos existentes.
`onboarding.invite.customer_member` e `...customer_admin` são construídos sobre
`{{senha_temporaria}}` + `{{link_redefinir_senha}}` com o texto *"expira em 30 minutos"*
(`scenario-defaults.ts:112-120`), e são **editáveis pelo mjv-admin** — linhas já customizadas no
banco continuariam com `{{senha_temporaria}}` renderizando vazio.

**Legado.** Migration faz backfill: cada `User status='pending'` gera uma `Invitation` já expirada e
o `User` pending é removido, liberando assentos no deploy. Essas linhas não têm senha nem token e
nunca conseguiriam entrar.

**Aceite é neutro em assento — medido na implementação (11/09/2026).** O desenho previa lock ou
transação serializável para impedir que dois aceites concorrentes furassem o teto. A janela **não
existe**: o aceite converte um convite pendente (que já reserva assento) em um usuário ativo, 1 para
1, então o consumo nunca sobe. Cada transação exclui o próprio convite da contagem — o CAS vem antes
— e inclui o do outro, de modo que a soma do par é a mesma dos dois pendentes iniciais. Um
`pg_advisory_xact_lock` por tenant chegou a ser escrito e foi **removido**: além de desnecessário,
serializaria uma rota pública e sem sessão, oferecendo uma fila para encher de graça. Corolário: a
recusa por assento só dispara quando a organização **já estava acima do teto** (rebaixamento de plano
entre convite e aceite) e, nesse caso, recusa **todos** os aceites — alguém precisa revogar um convite
ou remover um membro. A invariante está fixada em dois testes de concorrência.

Decisões completas (D1–D12, com o que cada uma custa) em
`.specs/features/convite-por-link-de-aceite/context.md`; requisitos em `spec.md`.

### D-CLA-02 — "Um usuário, um cliente" é regra de ADMISSÃO: vale no convite, não no aceite (2026-09-11)

**Contexto.** A T8 deixou a pendência explícita para T15/T30: `acceptAtomically` recusa por
`user-exists` olhando **só o tenant do convite**, enquanto a regra de plataforma "um usuário pertence a
um cliente" é aplicada no **momento do convite** (`findByEmailGlobally`,
`invite-customer-members.usecase.ts:196-199`). Entre os dois momentos existe janela: Ana é convidada
para A, vira usuária de B, aceita o convite de A e passa a existir nas duas.

**Decisão.** A regra **permanece só no convite**. A checagem dentro da transação de aceite segue
escopada ao tenant (`prisma-invitation.repository.ts:231-236`).

**Por quê — e não é preferência.** Repetir a busca global dentro da transação seria **pior**. No dia em
que a RLS entrar em vigor (hoje ela não roda; ver o todo sobre a role superuser), a consulta seria
filtrada ao tenant corrente e a checagem "global" passaria a **mentir em silêncio** — aprovando o que
deveria recusar, sem sintoma nenhum. Já a checagem escopada ao tenant cobre o risco que importa: é o
`@@unique([tenantId, email])` e é onde mora a possibilidade de sobrescrever a senha de uma conta
existente — fechada por `INSERT` explícito (nunca `createForTenant`, que é idempotente por e-mail e
devolveria o usuário existente), com teste de regressão comparando o hash antes e depois.

**Consequência aceita, não mascarada.** A janela fica aberta. Fechá-la de verdade pede a checagem
global subir para o caso de uso do aceite, **fora** do `withTenant` — trabalho pequeno, a ser feito
**junto** com a entrada da RLS, não antes. O todo correspondente carrega essa condição.

### D-USRID-01 — O `user_id` do ledger de custo vem do `x-user-sub`, sem tocar o banco (2026-09-02)

**Contexto.** 46 de 46 eventos do `api-ai-squad` em `llm_usage_events` saíram com `user_id`
nulo, contra 247 de 247 **preenchidos** no `api-personas-sinteticas-quali` — mesma tabela,
mesmo DTO. A causa era declarada: a RN-014 da feature `ai-squad-llm-usage` fixava `null` no
`to_payload()`, justificada por "o motor roda a sessão numa thread que não recebe o
`x-user-sub`".

**Decisão.** A premissa era meia verdade e a RN-014 foi revista. A thread não recebe o
header, mas a ROTA que a dispara recebe — e é ela que já passa o `tenant_id`. O que fecha a
conta é que **não há resolução a fazer**: o `sub` já É o `public.users.id`, porque o
`api-auth` assina `sub: user.id` nos três caminhos de emissão
(`login-google.usecase.ts:63`, `login-local.usecase.ts:54`, `refresh-token.usecase.ts:73`).
O `api-personas` chegou a essa conclusão antes e REMOVEU o round-trip por e-mail que tinha
(`auth.py:61-73`) — é por isso que este serviço não porta cache algum: não há nada a cachear.

**Guarda que sobrevive da versão antiga.** O `sub` só viaja como `user_id` quando parseia
como UUID; fora dessa forma o evento sai sem autor, com log. O DTO exige
`z.string().uuid()`, e 5 rejeições em série abrem o circuit breaker do sink — calando a
coleta de TODOS os tenants por causa da forma de um header. A disciplina da RN-014 original
("um id quase certo é pior que nenhum") continua valendo; o que mudou é que agora existe um
id certo.

**Assimetria com o `tenant_id`, deliberada.** `tenant_id` é posicional obrigatório no worker;
`user_id` é keyword-only com default. O critério é o que cada ausência custa: sem tenant o
evento é descartado antes do POST (RN-015) e o custo desaparece; sem autor ele é publicado e
atribuído ao cliente, só não diz quem disparou. Execução sem chamador HTTP (reconciliação de
órfãs no boot) mantém `null` — o campo é `nullable` no DTO e a coluna não tem FK.

**Não confundir com `user_directory.py`**, que casa o `sub` contra `users.keycloak_id`.
Aquela premissa é anterior à D-AJR-01 e segue registrada como pendência em Todos — ela não
governa este campo.

Detalhes: RN-014 revista + RN-034 – RN-037 e T18–T22 em
`.specs/features/ai-squad-llm-usage/`.

### D-QCID-01 — Pesquisa quali passa a ter UM `correlation_id`; `setup_correlation_id` sai (2026-08-26)

**Contexto:** a feature [`llm-usage-cobertura-total`](../features/llm-usage-cobertura-total/spec.md)
resolveu a cobertura do ledger, mas deixou a pesquisa quali com **dois** `correlation_id`:
`quali_questionnaire` agrega pelo `setup_id` (cunhado pelo front) e as outras quatro etapas pelo
`entrevista_id`. A ponte era a coluna `personas.entrevistas.setup_correlation_id` (D-02 daquela
feature). Teste manual em 2026-08-26 confirmou o efeito: toda pergunta de auditoria exige join
entre schemas. A causa raiz é ordem temporal — o roteiro é gerado antes de a entrevista existir.

Ao levantar o fluxo, apareceu um **bug pré-existente**: `useCriarQuestionario` gera roteiro para
todos os grupos sob um `setup_id` só, mas `use-iniciar-pesquisa.ts:118` faz reset global no
`finally`. A pesquisa de um segundo grupo recebe um `setup_id` novo, sem nenhum evento
`quali_questionnaire` embaixo — o vínculo já aponta para o vazio hoje.

**Alternativas consideradas:** (a) front pré-gerar o `entrevista_id` — mais barato, mas põe a PK da
entrevista sob controle do cliente; (b) reescrever o `correlation_id` dos eventos Q1 via `UPDATE`
quando a entrevista nasce — muta ledger append-only, corre contra a publicação fail-open com retry,
e quebra quando duas pesquisas nascem do mesmo setup; (c) manter a emissão e unificar na leitura via
view — mais seguro e preserva a separação setup × pesquisa, mas não entrega um id só de fato.

**Decisão:** inverter a ordem — o **backend cunha o id no início do setup** (`POST
/personas/pesquisas/setup`), registra em Redis com TTL, e a entrevista **adota** esse id em vez de
gerar um novo. Um id **por grupo**, não por sessão de setup, o que também corrige o bug acima.
Coluna `setup_correlation_id` **removida**. Reversão consciente da D-02 anterior.

**Consequências:**

- Auditoria vira `WHERE correlation_id = ?`, sem join.
- Pesquisas **já criadas** perdem a auditoria do custo de setup — não há migração possível. Mitigado
  por exportação obrigatória dos pares antes do drop (RN-011) e por rodar a migration **por último**,
  depois de o front estar em produção (RN-014), para não abrir janela sem nenhum dos dois vínculos.
- Assimetria de validação deliberada: `/questionarios/gerar` **não** consulta o Redis (TTL expirado
  não pode impedir gerar roteiro); só as rotas de entrevista consultam, porque só nelas o id vira PK.
- Toda falha nova é fail-safe: Redis fora, TTL expirado, id de outro tenant, id duplicado — todos
  caem em `uuid4()` local sem erro ao usuário. O pior caso é voltar ao comportamento de hoje.
- `tests/unit/test_setup_correlation_id.py` sai, substituído por teste de id único nas 5 operações.

**Spec:** [`quali-correlation-id-unico`](../features/quali-correlation-id-unico/spec.md) —
19 requisitos, 13 tasks, 6 fases. Ainda **não implementada**.

### D-PERS-01 — Excluir grupo com geração em voo devolve 409, e a geração cancela limpo (2026-08-20)

**Contexto:** o incidente [I-PERS-01](#i-pers-01--8-personas-perdidas-na-geração-nul-do-llm--grupo-apagado-em-voo-2026-08-19).
`GrupoService.deletar` (`grupo_service.py:113`) já recusa exclusão com 409
(`PersonaEmEntrevistaAtiva`) quando há personas em pesquisa ativa, mas **não** há nada equivalente
para geração em andamento — e `grupos_persona` não tem coluna de status, então o estado "gerando"
não existe em lugar nenhum.

**Alternativas consideradas:** (a) permitir o DELETE e apenas cancelar a geração; (b) só trocar a
mensagem de erro vazada, deixando os workers queimarem o LLM.

**Decisão:** bloquear com **409**, seguindo o precedente do `PersonaEmEntrevistaAtiva`, **e**
cancelar limpo como defesa em profundidade. O marcador de "em voo" vai para Redis (já wired via
`get_redis_async_client`, padrão `set(key,"1",ex=TTL)` de `grupos_stream_service.py:79`) atrás de
um `Protocol` em `ports/messaging.py` — a camada `application` não importa redis.

**Fail-open é parte da decisão:** Redis fora do ar não pode bloquear nem derrubar o DELETE. A
confirmação do grupo antes do INSERT, no worker, é que garante o banco limpo.

**Segunda decisão do mesmo dia:** o saneamento do `\x00` cobre **todo** texto vindo do LLM (personas,
roteiro, respostas, sínteses), não só o caminho de persona — a exposição é idêntica em
`respostas_entrevista.resposta` e `sinteses_*.sintese`.

### D-SQTEN-01 — Sessões do `api-ai-squad` passam a ser escopadas por tenant (2026-08-17)

**Contexto:** as sessões do serviço **não tinham vínculo nenhum com tenant**. Não era filtro
faltando numa rota: `grep -i tenant` em todo `apps/api-ai-squad/` (src, tests, alembic,
scripts, docs) devolvia **zero** ocorrências — o conceito não existia. `GET /squad/sessions`
listava as sessões de **todos os clientes**, com o texto do desafio; `GET/PATCH/DELETE
/squad/sessions/{id}` operavam sobre qualquer sessão por id; e a idempotência por
`client_key` fazia um tenant **receber a sessão de outro**.

**Decisão:** portar o desenho que o `api-personas-sinteticas-quali` já usa no mesmo monorepo,
com a mesma stack — resolução do tenant efetivo a partir de `x-user-sub` + `x-app-roles` +
`x-customer-id`, consultando `public.users` e `public.mjv_customer_assignments` na mesma
engine; `sessions.tenant_id` como predicado de toda leitura escopada; 404 (nunca 403) para
sessão de outro tenant; 401 sem identidade.

**As cinco decisões de contexto que fecharam as áreas cinzentas:**

| | Decisão | Por quê |
|---|---|---|
| **C-1** | Escopo por **TENANT**, não por usuário | É o desenho de `grupos`/`entrevistas` no personas. Escopo por usuário quebraria o uso colaborativo: outro membro do cliente não retomaria a sessão de um colega. `sessions` ganha `tenant_id` e **não** ganha `user_id` |
| **C-2** | Backfill pelo **`server_default`** (tenant de dev) | A coluna nasce `NOT NULL` com default, então o backfill é o próprio default — um passo, sem `UPDATE` separado e sem um `NULL` permanente que todo filtro tivesse de tratar |
| **C-3** | Entrada pelo ALB: **fail-closed** (401) | A regra prioridade 10 do ALB publica `/squad/*` sem passar pelo gateway. Um filtro que confiasse no header sem exigi-lo deixaria essa porta escancarada. **Fechar a regra do ALB seguiu fora de escopo** — a feature torna a porta inútil, não a fecha |
| **C-4** | **Portar a resolução do personas**, não confiar no `x-tenant-id` | O gateway deriva `x-tenant-id` do claim do JWT e **ignora** o `x-customer-id`. Com o header puro, um `mjv-admin` que troca de cliente veria as sessões do próprio tenant MJV, nunca as do cliente selecionado |
| **C-5** | `sub` presente que não resolve → **tenant de dev** | Paridade com o personas (`auth.py:149`). A diferença de comportamento entre dois produtos da mesma tela custa mais em suporte do que o balde de dev custa em risco |

**⚠ PENDÊNCIA CONHECIDA (de C-5):** dois `sub` **não resolvidos** compartilham o balde de dev
e **se veem mutuamente**. Isto NÃO afrouxa o fail-closed — a **ausência** de `x-user-sub`
continua sendo 401, e é ela que fecha a entrada do ALB. A pendência fecha quando o
provisionamento garantir `public.users` para todo `sub` emitido — a mesma condição que já
pende para o personas.

**A decisão de desenho mais delicada, e por que ela é assim:** `get_session` se dividiu em
`get_session(sid, tenant_id)` (segura) e `get_session_sem_escopo(sid)` (explícita). **O nome
curto ficou com a versão SEGURA** de propósito: um call site novo que esqueça o tenant recebe
`TypeError` na hora, em vez de vazar em silêncio. O inverso — nome curto na insegura — é
exatamente como o bug volta. A versão sem escopo existe porque o gerador SSE (autorizado por
**ticket**, já que o `EventSource` não envia header nenhum) e o worker em thread (autorizado
na admissão) não têm `Request` de onde resolver tenant.

**Duas ordens que a implementação teve de respeitar, ambas afirmadas por teste:**

1. Em `POST /sessions/{sid}/approve`, o 404 de tenant sai **antes** do `try_acquire()` — do
   contrário, um pedido de outro tenant consumiria uma das poucas vagas simultâneas antes de
   ser recusado, e daria para esgotar a capacidade do motor sem acesso a nada.
2. `POST /chat` é rota `def` síncrona com dependency `async`. **Confirmado por teste** (era
   ponto aberto do design): o FastAPI resolve as dependencies no event loop e só então
   despacha o handler para o threadpool, sem tocar a guarda anti-deadlock do `db_call`.

**Efeito colateral corrigido de passagem:** `DELETE /sessions/{sid}` apagava `artifacts` e
`chat` por `session_id` **incondicionalmente**. Com o predicado só na sessão, um pedido de
outro tenant receberia `False` e ainda levaria os artefatos e o chat da sessão alheia junto —
um 404 que apaga. Os `DELETE` filhos passaram a ser condicionados ao da sessão.

**Verificação:** UAT interativa (`uat.md`) **não executada** — decisão do usuário, por falta
dos pré-requisitos (duas contas em tenants distintos e uma `mjv-admin` com ≥2 customers). Os
cenários C1–C4 já são afirmados por teste automatizado; o roteiro está pronto.

### D-RUFF-01 — O `api-ai-squad` ganha `ruff` com `select` estreito e enumerado (2026-08-16)

**Contexto:** o serviço tinha **13.200 linhas de Python e nenhum linter** — sem `ruff`, `flake8`
ou `pylint` no `requirements-dev.txt`, no venv ou no `buildspec.yml` (não há `pyproject.toml`). O
único vestígio de que a ideia já passara por ali era o script `clean` do `package.json`, que apaga
um `.ruff_cache` que nunca existiu, e duas entradas de `.gitignore` para ele.

**O custo, medido:** TRÊS ondas seguidas de "rastro do refactor" (`S1854`, `S1481`, `S1172`) só
apareceram **depois do build de `homolog`** — horas depois do commit. As três são `F841`, `RUF059`
e `ARG001`: um segundo de linter local.

**Decisão:** `ruff==0.16.3` (versão **fixa**) no `requirements-dev.txt`, config em `ruff.toml`
(não `pyproject.toml` — as deps deste serviço vivem em `requirements*.txt` e o `venv-utils.mjs`
conta com isso), rodando no gate local **antes** da suíte e como passo **não-bloqueante** no CI.

**`select` enumerado, e o número é o argumento:**

```
este select ..........  31 achados  ← contém os 22 que o Sonar cobrava
default do ruff ...... 293 achados  ← 144 UP045, 34 ISC004, 26 BLE001, 15 UP037…
```

Adotar o conjunto largo seria uma onda por si e afogaria o sinal. As 10 regras escolhidas casam
uma a uma com o que o Sonar deste projeto cobra — exceto `F821`, que entra pelo motivo oposto.

**⭐⭐ A lição que justifica tudo: `bugs = 0` do Sonar NÃO significa ausência de defeito.** Ao
ligar o `ruff` pela primeira vez, o `F821` apontou **dois `NameError`/`UnboundLocalError` em ramos
vivos do motor v2** — `_repara_headline` (o reparo de coerência do entregável) e
`_registra_a_lente` (a auditoria de spawn, que com `AUDIT_LOG` ligado **matava a sessão inteira**).
O Sonar publicava `bugs = 0` e `reliability_rating = A` com os dois presentes: o analisador Python
dele **não faz análise de fluxo de nomes**.

**⚠️ Pior que não ver: prescrever o remédio errado.** O Sonar reportava o primeiro apenas como um
`S1481` **LOW** — *"remove the unused local variable `structured`"*. Obedecer ao conselho ao pé da
letra **apagaria a linha que quebra e manteria o defeito**, porque o `m.raw = raw` da linha
seguinte continuaria lá. Mesmo padrão do `S6395`×`S5850` da onda 3.

**Não-bloqueante no CI, e é decisão:** mesma política do passo de cobertura e da guarda
`sonar-buildspec-check.mjs`. O enforcement de verdade é local, onde o lint reprova e a suíte nem
roda. Achado de estilo não pode derrubar o deploy — o front já ficou 6 dias sem deploy por
buildspec quebrado.

**Dívida consciente registrada no `per-file-ignores`, por caminho e datada:** 11 `ARG` de
assinatura imposta de fora (porta do pydantic-settings, contrato de `LLMProvider.complete`,
callback de progresso) e 1 `N806` de constante local. O ignore é por caminho, nunca tirando a
regra do `select` — assim ela segue ligada em todo arquivo novo.

**Spec:** `.specs/features/sonar-api-squad-onda-4/`.

---

### D-DFEB-01 — O demo da Febraban vira um PERFIL por feature flag, não role/build/rota (2026-08-12)

**Contexto:** o fork `aira-demo-febraban` tem dois elementos que a plataforma não tinha — o
componente de desafios sugeridos na home e uma sidebar de navegação plana. Para demonstrar a
experiência era preciso rodar outro projeto.

**Decisão:** trazer os dois para `apps/web` atrás da feature flag `demo_febraban`, resolvida pelo
caminho normal (backend → `user.featureFlags` → `useCanUseFeature`). Fonte única da pergunta "o
perfil está ativo?": `apps/web/src/providers/demo-profile.ts` (`useIsDemoFebraban`), no mesmo
padrão de `app-role.ts`. Só dois pontos de decisão consomem: `AppLayout` (qual sidebar montar) e
`HomeView` (montar ou não os desafios).

**Por quê, e não as alternativas** (decisão do usuário, `.specs/features/perfil-demo-febraban/context.md`):
role nova no Keycloak acoplaria apresentação a autorização e exigiria provisionar no KC
compartilhado; env de build (`VITE_PROFILE`) impediria perfil padrão e demo coexistirem no mesmo
deploy; rota dedicada duplicaria o roteamento.

**Sem migração:** o modelo `FeatureFlag { name, enable }[]` já é livre. Ligar = gravar a entrada em
`users.feature_flags` ou `mjv_customer_assignments.feature_flags`.

**⚠️ Invariante:** `demo_febraban` **nunca** pode entrar num `DEFAULT_ON` — nem em
`apps/web/src/providers/AuthProvider.tsx`, nem em `apps/api-app/src/domain/shared/feature-flags.ts`.
Nos dois, chave ausente significa "ligada por padrão": uma entrada ali ligaria o demo para toda a
base. Ambos os lados travados por teste e **verificados por mutação** (1 teste vermelho no front, 5
no backend).

**Estado:** MR !329 (`feat/perfil-demo-febraban` → develop). O merge é **inerte** — a flag não está
gravada em conta nenhuma, em nenhum ambiente. Spec: `.specs/features/perfil-demo-febraban/`
(inclui `README-operacao.md` com o SQL de ligar/conferir/desligar).

---

### D-CAPTCHA-02 — `RECAPTCHA_ENABLED` sai de `z.coerce.boolean()` para parser explícito (2026-08-12)

**Contexto:** login local por Google devolvia `422 CAPTCHA_FAILED`. O log do `api-auth` mostrou
`errorCodes: ["browser-error"]` — token de erro emitido pelo **navegador**, não token inválido
(token inválido dá `invalid-input-response`; confirmado chamando o `siteverify` direto). Causa da
falha de origem: `localhost` não está nos domínios permitidos da chave `6Lercnot…`, que foi alinhada
para o domínio publicado (ver D-CAPTCHA-01).

**O bug de verdade apareceu ao tentar contornar:** `RECAPTCHA_ENABLED: z.coerce.boolean()` é
`Boolean(string)` — `"false"` e `"0"` viram `true`, e a única string que desligava era a **vazia**.
O comentário logo acima da linha prometia o oposto, e o `.env.example:88` do repo distribui
`RECAPTCHA_ENABLED=false` para dev local. O setup documentado do projeto caía na armadilha em
silêncio.

**Decisão:** helper `envBoolean(default)` em `apps/api-auth/src/config/env.ts`, que respeita
`false/0/no/off` (case-insensitive, com trim). **Fail-safe:** ausente, vazio ou valor não
reconhecido mantém **ligado** — é controle de segurança, e antes o vazio era o bypass acidental.

**Escopo:** só `RECAPTCHA_ENABLED`. `COOKIE_SECURE` tem a mesma armadilha e ficou marcado com `TODO`
no arquivo — trocar exige revisar quem depende do comportamento atual em dev/homolog.

**Teste:** `apps/api-auth/src/config/env.spec.ts`, 7 casos pela SOURCE (`loadEnv()`, não um helper
privado). Red: 4 falhas → green: 7/7. Commit `fbdaab6d`, entregue junto da MR !329 por conveniência
(é de outra feature — separar se o revisor pedir).

---

### D-CAPTCHA-01 — Site key do reCAPTCHA literal no buildspec do web, não via Secret Manager (2026-08-07)

**Contexto:** o `apps/web/buildspec.yml` montava o `.env.production` sem
`VITE_RECAPTCHA_SITE_KEY`, então `src/lib/env.ts:19` resolvia `''` e o
`<GoogleReCaptchaProvider>` de `src/main.tsx:20` subia sem chave desde que o reCAPTCHA v3
entrou no login (`66192919` → homolog em `adc2ec08`).

**Decisão:** escrever a site key **literal**, como já se faz com `VITE_GOOGLE_CLIENT_ID`.

**Por quê, e não `env.secrets-manager`:** medido em 07/08 — a
`codebuild-FRONTEND-service-role` tem uma única policy de secret,
`Acesso_Secret_Managar_Sonar`, com `Resource: ...secret:sonar/auth-jbeaH7*`. A
`CodeBuildBasePolicy-FRONTEND` não menciona `secretsmanager`. `dev/aira/app-CyRVet` está
fora. Como o CodeBuild resolve `env.secrets-manager` **antes da primeira fase**, um
`AccessDeniedException` ali derruba o build inteiro — o mesmo modo de falha que deixou o
front sem deploy de 28/07 a 03/08. E a site key é **pública por design** (o navegador
precisa dela), então nada é exposto.

**Escopo:** 1 das 6 variáveis pedidas. As outras 5 não têm efeito neste build — ver
Pendências abaixo. Spec: `.specs/features/recaptcha-site-key-buildspec-web/`.

---

### D-SONARSQD-01 — `api-ai-squad` é o 2º alvo do Sonar local, e SEM gate espelhado (2026-07-30)

**Contexto:** o `api-ai-squad` — o motor que executa os times de agentes — nunca passou por
análise estática **em lugar nenhum**. A stack local de Sonar existia mas estava amarrada ao
`apps/web` em três pontos (`docker-compose.yml:186`, `sonar-local.mjs:280,283`).

**Decisão:** registro de alvos no `sonar-local.mjs` (`web` default + `api-ai-squad`), um serviço de
scanner por alvo no compose, `projectKey` = `Aira-Platform-Dev-Api-Ai-Squad` (convenção do único
projeto real conhecido), cobertura via `pytest-cov` → `coverage.xml`, e **nenhum quality gate
espelhado** para o projeto Python: as 16 condições do `Sonar way (legacy)` foram medidas no projeto
**FRONTEND** do `sonarlab` e não há evidência de que o remoto as cobra das APIs Python — não é
conferível (VPN + secret `sonar/auth` negado ao papel SSO, ver `D-SONARGATE-01`). Espelhá-las
produziria um ❌ inventado por nós. `pnpm sonar:gate --target=api-ai-squad` **recusa**.

**Reverte parcialmente o D4 de `sonar-local-docker-compose`**, que pôs as 5 APIs Python fora de
escopo. O argumento original ("retrato novo, sem linha de base, sem gate e sem dono") **continua
valendo para as outras 4** — o registro de alvos deixa cada uma barata quando alguém pedir.

**Linha de base medida** (host local, 2026-07-30): `ncloc` 9.684 · `line_coverage` **85,3%** (contra
85% do `pytest-cov`) · **63** issues HIGH · 11 MEDIUM · 1 hotspot · duplicação 0,0% · complexidade
cognitiva 1.027 (pior: `src/llm/provider.py` = 172). Escala contra o front: 1/7 do `ncloc`, 1,5× a
cobertura de linha e 63 HIGH contra 0 — o front passou por duas ondas de correção, este por nenhuma.

Spec, decisões e os 3 achados de execução: `.specs/features/sonar-local-api-ai-squad/`.
Branch `feat/sonar-local-docker-compose` (não pushada).

**Deferred:**

- **`alembic/` e `scripts/*.py` em `sonar.sources`** — ficaram fora para não encher de ruído uma
  linha de base que ainda não existia. Reavaliar agora que ela existe.
- **As outras 4 APIs Python no registro de alvos** (`api-app`, `api-auth`, `api-gateway`,
  `api-personas-sinteticas-quali`) — ~5 linhas cada + 1 serviço no compose.
- **Conferir no `sonarlab` se existe projeto remoto do `api-ai-squad`** quando houver VPN e um User
  Token (`squ_`). Se existir com outra chave, migrar a chave local antes de acumular histórico.
- **`--cov-branch` no `test:coverage`** — hoje não há cobertura de condição, e é por isso que
  `coverage` e `line_coverage` coincidem em 85,3%. Ativar tornaria o número mais severo e
  comparável ao do front.

### D-SONARLOC-01 — SonarQube 26.2 local no docker-compose, sob profile (2026-07-29)

**Problema:** a única análise Sonar do projeto roda no buildspec **inline** do CodeBuild
`FRONTEND` contra o `sonarlab.mjv.com.br`, e esse caminho está bloqueado por permissão IAM
(`B-SONAR-01`). Com a onda 2 do quality gate à frente, não havia **onde** medir o efeito de uma
correção antes de abrir MR.

**Decisão:** SonarQube **26.2 Community** (paridade exata com o remoto) + `sonar-scanner-cli`
containerizado, atrás dos profiles `sonar` / `sonar-scan`. Comandos:
`pnpm sonar:up | sonar:scan [--coverage] | sonar:down | sonar:reset`.
Branch `feat/sonar-local-docker-compose` (15 commits, **não pushada**).
Spec, decisões e achados: `.specs/features/sonar-local-docker-compose/`.

**⚠️ O painel local NÃO decide o quality gate.** As 16 condições do `Sonar way (legacy)` não foram
replicadas (decisão do usuário): o local **mede métricas**, o veredito ✅/❌ continua sendo do
remoto. O `projectKey` é o mesmo nos dois hosts — ao citar um número, dizer de onde veio.

**Resultado do UAT (2026-07-29) — e é ele que dá valor à entrega:** a análise local reproduz
exatamente os ganhos da onda 1 que **ninguém conseguia observar** porque a publicação no CI está
bloqueada:

| Métrica | Local | Remoto | Por quê |
| --- | ---: | ---: | --- |
| `coverage` | 37,3% | **0,0% publicado** | o `lcov` chega no local e não chega no CI |
| `line_coverage` | 40,6% | — | contra 41,03% do `vitest` — 0,4pp, das `coverage.exclusions` |
| duplicação | **1,5%** | 20,0% | `cpd.exclusions` + os forks mortos removidos |
| hotspots | **20** | 28 | 8 menos, exatamente os que vinham de arquivos de teste |
| `bugs` | 4 | 4 | idêntico (3 são falsos positivos do Tailwind v4) |
| `ncloc` | 67.332 | 93.321 | `aira-squad-legacy` + `home-legacy` removidos; testes agora contam como teste |

**Armadilhas medidas (não inferidas):**
1. **`vm.max_map_count` da VM do Docker é 262144; o SonarQube 26.x exige 524288** e o valor **não
   é namespaced** — `sysctls:` no serviço não resolve. Serviço `sonar-sysctl` (busybox
   `privileged`) escreve no kernel da VM compartilhada e sai; roda em **todo** `up` porque o valor
   volta ao default quando a VM reinicia.
2. **`docker compose up`/`down` sem nome de serviço opera no PROJETO inteiro** — `--profile` não
   restringe. Todo comando do Sonar **nomeia** os serviços.
3. **`coverage` do Sonar ≠ cobertura de linha.** É `(linhas+condições cobertas)/(total)`.
   Comparar com o `Lines` do vitest leva à conclusão falsa de que o `lcov` não chegou.
4. **A suíte do `apps/web` é intermitente** (uma execução: 4 falhas/784; a seguinte: 0). O
   `scan --coverage` avisa e segue, mas só com `lcov.info` **novo** (`mtime`).
5. **Token de análise:** `admin/admin` gera token via API normalmente numa instância virgem — a
   troca de senha que a spec previa era **desnecessária**. Depois que a senha é trocada pela UI
   (o SonarQube força no 1º login), use `SONAR_ADMIN_PASSWORD=<senha> pnpm sonar:up` ou gere o
   token pela UI. O token sobrevive a trocas de senha.

**Status:** ✅ 12/12 tarefas, UAT fechado — MR não aberta

**➕ 2026-07-30:** as 4 condições Overall que motivaram tudo isso foram FECHADAS (hotspots 100%, high 0, medium 0, reliability A). 15 das 16 condições do gate estão verdes; a única vermelha é `coverage` (55,6% × ≥80%), que é a onda 2 e sempre esteve fora de escopo.

### D-SONARGATE-01 — As 16 condições do gate do `sonarlab` espelhadas no local (2026-07-29)

**Reverte o D1 de `sonar-local-docker-compose`**, a pedido do usuário. `pnpm sonar:up` agora
replica o gate `Sonar way (legacy)` (8 New Code + 8 Overall) e o atribui ao projeto.
Spec e análise condição por condição: `.specs/features/sonar-local-quality-gate/spec.md`.

**⚠️ Só o bloco Overall é comparável ao remoto.** O local não tem baseline de release, então
"código novo" é conjunto vazio: 3 das 8 condições `new_*` saem **não avaliadas** e as outras 5
passam **trivialmente**. O remoto avalia sobre 277 linhas novas e reprova 4. Ler "New Code verde"
no local como progresso é o erro que este espelho induz.

**Placar Overall — remoto 2/8 aprovadas → local 3/8:**
- `duplicated_lines_density` **20,0% → 1,5% ✅** — a única que virou, e é exatamente o que a onda 1
  atacou. Primeira comprovação direta do ganho, já que o CI não publica.
- `coverage` **0,0% relatado → 37,3%** (ainda reprova o ≥ 80%, mas o número passou a ser real)
- `software_quality_high_issues` 90 → **88** · `medium` 368 → **297** · `reliability_rating`
  **continua D** — a onda 1 previa que corrigir um `typescript:S7767` levaria a C; **não levou**
- hotspots **0% revisados** (28 → 20 a revisar). No remoto revisar exige permissão que não temos;
  **no local o token de admin é nosso**, então os 20 podem ser classificados aqui para ensaiar o
  efeito no gate antes de pedir a permissão.

**A cópia das 16 pode envelhecer** — é o risco que tinha motivado o fora-de-escopo. Mitigação:
`pnpm sonar:gate --check` falha (exit 1) se o gate local divergir da definição, e com
`SONAR_REMOTE_TOKEN=<token>` lê o gate do `sonarlab` **ao vivo** e aponta o que divergiu da cópia.
⚠️ Não foi possível ler o gate ao vivo nesta sessão: o `sonarlab` responde (HTTP 200, mesma build
`26.2.0.119303`), mas `/api/qualitygates/show` exige token e `secretsmanager:GetSecretValue` em
`sonar/auth` é **negado** ao papel SSO. A definição usada é medição do mesmo dia registrada em
`.specs/features/sonar-quality-gate-conditions/context.md`.

**Status:** ✅ implementado e verificado — validação contra o remoto ao vivo pendente de token

### D-TSQ-01 — A triagem do aira-squad sugere times por LLM no backend (2026-07-25)

**Problema:** o front simulava a triagem inteira. O "time sugerido" saía de `selectSquad()`
(`lib/select-squad.ts`), um ranking por keywords no NAVEGADOR partindo de
`DEFAULT_SQUAD_ID = "squad-innovation-v3"` que só perdia para um score estritamente maior — quase
todo desafio caía no mesmo time. A máquina de estados avançava por `setTimeout(900ms)` com falha
injetada por `mockErrorRate()`. E o Executar mandava `engineSlugOf(id) ?? DEFAULT_ENGINE_SQUAD`:
faltando o slug, o backend rodava **um time diferente do que estava na tela, em silêncio**. O
backend não tinha nenhum endpoint de sugestão (só `/catalog/suggestion`, que é o banner proativo
do hub, e `/catalog/triage-script`, que são templates de narração).

**Entrega (2 repos):**
- **api-ai-squad**: `POST /squad/triage/suggest` (`routes/triage.py`). Candidatos = times `live`
  **com `engineSlug`**; a LLM (`get_llm_provider()`, sem env nova) devolve ids; o servidor
  **descarta id fora do catálogo**, deduplica, corta em `limit` (contrato 1..5, default 3) e
  preenche `engineSlug`/`name` **do banco, nunca do texto do modelo**. Fail-loud: 502 (nada válido
  / catálogo sem time executável / LLM fora), 503 (banco fora), 422 (desafio vazio, limit
  inválido). O `structured()` bloqueante vai por `run_in_threadpool` — numa rota async ele
  travaria o loop do pool asyncpg e dos SSE em curso. O `_guard` de 503 virou `routes/_guard.py`,
  compartilhado com `catalog.py`. 14 casos em `tests/test_routes_triage.py`.
- **web**: `lib/triage-suggest.ts` (cliente + mapa de erro→frase); reducer e hook reescritos
  (`suggestions`/`selectedSquadId`/`errorMessage`, eventos MATCH_*/FINALIZE_*, guarda de
  obsolescência por `requestIdRef`); **`select-squad.ts` apagado** e `DEFAULT_ENGINE_SQUAD`/
  `engineSquadFor`/`MOCK_SESSION_NAMES` removidos; `TriagePlan` ganhou `engineSlug`;
  `startSquadSession` com slug obrigatório; canvas em `idle` sem time vai à triagem;
  "Rodar de novo" usa `SquadSessionSummary.squad` (o slug estava persistido o tempo todo).

**Decisões do usuário** (em `.specs/features/squad-times-sugeridos-llm/context.md`): top-N com
ranking; fail-loud sem executar; Executar manda só o time (experts ficam fora — exigiria mudar
`CreateSession` e o `CrewRunner`); narração amarrada à chamada real.

**Verificação:** front 208/208 nas suítes de `aira-squad` e `typecheck` 0; backend 231 passed.
As falhas restantes (22 no backend, 12 em 7 arquivos do front) são pré-existentes — confirmado
rodando as mesmas suítes num worktree do HEAD. **UAT com serviço de pé (T11) NÃO executada.**

**Pendência herdada:** o endpoint novo nasce sob `/squad/*`, que a regra prioridade 10 do ALB
expõe sem auth (ver `project_squad_alb_bypassa_gateway_sem_auth`). A UAT tem de testar as duas
entradas.

### D-SQD-01 — Container do api-ai-squad escuta 5802 (porta da infra), não 5803 (2026-07-24)

**Problema:** o deploy da rev 5 do `AIRA-SQUAD-SERVICE` em dev ficou preso em `IN_PROGRESS` desde
20:37. O `entrypoint.sh` subia o uvicorn em `${API_PORT:-5803}`, mas a task definition mapeia
`containerPort: 5802` e **não define `API_PORT`**; o target group `AiraPl-Squad-FWYTL1OUEUZY`
(regra ALB prioridade 10 para `/squad`, `/squad/*`) faz `GET /health` na 5802. Nada escutava lá ⇒
health check nunca passava ⇒ com `unhealthyThreshold=10 × interval=120s` a task levava ~20 min para
ser reprovada e o ECS a matava, em loop. Descoberta colateral: a task "healthy" que serve `/squad/*`
em dev desde 17/07 é um **Apache httpd placeholder** (`AH00489 Apache/2.4.68`), não o squad.

**Decisão:** alinhar o APP à infra (5802), não o contrário. O papel SSO é read-only — não há como
registrar nova task definition — e o app entra em dev pelo pipeline (`homolog`). O **dev local
continua em 5803**: `scripts/dev.mjs`/`start.mjs` fixam a porta e não leem `API_PORT`, e a 5802
local já é do `api-personas`. A divergência container≠local está documentada nos 5 pontos que
afirmavam "5803 alinhada ao gateway/ALB" (eram falsos).

**Verificação:** `sh entrypoint.sh` com um uvicorn falso na PATH → `--port 5802` no default e
`--port 9999` com `API_PORT=9999`.

### D-SQD-02 — Boot do api-ai-squad tolera blip transiente do banco (2026-07-24)

**Problema:** a task `90ada0fb` morreu com exit 3 — `TimeoutError` no connect asyncpg dentro do
lifespan (teto `CONNECT_TIMEOUT_S = 10`). Não era config: a MESMA imagem (`sha256:37a1a98f`) e a
mesma task def subiram íntegras 6 min depois; RDS `available` com 7 conexões e CPU 4%, SG do RDS
liberando `172.18.32.0/24` (IP da task era `.39`), egress `0.0.0.0/0`, NACL allow-all e CloudTrail
sem alteração de SG no dia.

**Entrega:** `db.with_boot_retry` — backoff exponencial (5 tentativas, 1s→8s) só para erro
transiente de conexão (`TimeoutError`/`ConnectionError`/`OSError` + `OperationalError`/
`InterfaceError` da SQLAlchemy). O `lifespan` roda `store.reconcile_interrupted` sob ele. Continua
fail-loud: erro permanente não é retentado, e ao esgotar as tentativas a exceção ORIGINAL é
propagada. `tests/test_boot_retry.py`, 7 casos.

**Pendências de INFRA (fora de escopo, papel SSO read-only):** health check do container é
`CMD-SHELL echo "health check"` — sempre passa e mascarou a task morta como `HEALTHY`; o par
`interval=120s`/`unhealthyThreshold=10` dá ~20 min de tolerância a um target quebrado; e
`API_AI_SQUAD_URL` no secret aponta para a raiz do gateway público, fazendo hairpin pela internet
(mesmo padrão do bug conhecido de `/api/personas`).

### D-SQA-01 — Requisições /squad da feature `aira-squad` autenticadas via apiFetch (2026-07-24)

**Problema:** ao abrir `/canvas/library`, todas as chamadas `/squad/*` davam 401 — os clientes
`lib/squad-catalog.ts` e `lib/squad-engine.ts` (feature ativa `aira-squad`) falavam com o gateway
por `fetch` cru via `CREW_ENGINE_URL`, sem `Authorization: Bearer`. A feature `aira-squad-legacy`
já threadava `useAuth().accessToken`; a ativa copiou o transporte sem auth.

**Entrega:** clientes migrados para `apiFetch` (`lib/api.ts`, anexa Bearer + retry single-flight no
401). Cada função ganhou `token: string | null`; o `accessToken` do `useAuth()` é threaded pelo
`SquadCatalogProvider` e por `CanvasView`/`TriageView`/`SquadSessionsActivity`. `isEngineBusy` passou
a detectar `ApiError.status === 429`; `getSuggestion`/`getSquadEditCapability` coalescem 204→null/false.
Testes de catálogo/engine ajustados (Response real + asserção por `ApiError.status`); `tsc` 0.
Spec em `.specs/features/squad-apifetch-auth/`. Branch NÃO commitada.

**Pendência (fora de escopo):** `streamSquadSession` usa `EventSource` sem auth → **RESOLVIDO em D-SQA-02**.

### D-SQA-02 — Auth do SSE do squad por ticket (espelhando personas) (2026-07-24)

**Problema:** `GET /squad/sessions/{id}/stream` dava **401** (do gateway). O `EventSource` nativo é
GET-only e não envia `Authorization`; o path não estava na allowlist. (Pendência aberta em D-SQA-01.)

**Entrega (padrão de ticket das personas), 3 repos:**
- **api-ai-squad**: `src/stream_ticket.py` — `emitir(sid)` (JWT HS256, claims `sid/jti/iat/exp`) +
  `validar(ticket, sid)` **síncrono** com `redis.Redis` (uso único `set nx`, fail-open em RedisError).
  Rotas em `routes/sessions.py`: `POST /sessions/{sid}/stream/ticket` (mint, 404 se sessão inexiste) e
  `GET /sessions/{sid}/stream?ticket=` valida ANTES de abrir o stream (401 se inválido). Config
  `CREW_SSE_TICKET_SECRET`/`CREW_SSE_TICKET_TTL`(60)/`REDIS_URL`. Deps `pyjwt`+`redis` no requirements.
- **api-gateway**: `isPublicPath` isenta de JWT só `^/squad/sessions/[^/]+/stream$` (o `/stream/ticket`
  segue JWT). +4 asserções no teste do auth.helpers.
- **web**: `squad-engine.ts` ganhou `fetchStreamTicket(sid, token)`; `streamSquadSession(sid, handlers,
  token)` minta o ticket e abre o `EventSource` com `?ticket=` (handle síncrono preservado; ES no `.then`,
  respeitando `close()`). `CanvasView` passa `accessToken` nas 2 chamadas.

**Divergência vs personas (deliberada):** cliente Redis **síncrono** (a rota do stream é síncrona; evita
o loop-binding do `db.db_call`). Mecanismo JWT+Redis+uso-único é idêntico.

**Verificação:** backend `test_stream_ticket.py` 7/7 (fake redis: uso único, sid divergente, assinatura,
expiração, fail-open, 401 do wiring); gateway 65/65; front 32/32; `tsc` 0. Falhas pré-existentes das
suítes committee/sprint são por dados de skill ausentes (`docs_skill`/CREW_SKILL_DIR), não regressão.
Spec em `.specs/features/squad-sse-ticket-auth/`. Branch NÃO commitada.

**Flags de infra (não-código):** prod — a task ECS do `api-ai-squad` passa a exigir `REDIS_URL` + rede
até o ElastiCache + `CREW_SSE_TICKET_SECRET` no secret; sem Redis o uso único cai no fail-open (stream
ainda funciona). Dev roda imagem antiga — a rota `/ticket` só aparece após rebuild da branch.

### D-SQA-03 — Config de LLM do api-ai-squad vinda do Secret Manager (2026-07-24)

**Problema:** com o stream já em 200, a sessão falhava com `orquestrador falhou: Connection error`
(retries em `/chat/completions`). Causa: o crew lê a config de LLM de constantes `os.getenv`
(`CREW_*`) e, sem elas, cai no default `ollama` (localhost:11434, fora do ar). Além disso, o crew
**não consumia o secret para LLM** (só o `DATABASE_URL` via pydantic); o `LlmEnvSettings` citado no
docstring do `aws_secret_source` NÃO existe. O secret compartilhado já tinha Azure, mas com nomes que
o crew não lê (`LLM_PROVIDER`/`AZURE_OPENAI_CHAT_DEPLOYMENT` vs `CREW_LLM_PROVIDER`/`CREW_AZURE_OPENAI_MODEL`).

**Decisão do usuário:** injetar o secret→env no boot (o secret vira a fonte da config, local e prod);
atualizar LocalStack **e** o dev real.

**Entrega:**
- `config.py`: `_inject_secret_env()` roda no import (antes das constantes), busca o secret (reusa
  `_load_aws_secret`) e faz `os.environ.setdefault` das chaves — precedência env>secret. Pula
  `DATABASE_URL` (segue exclusivo do pydantic, sem vazar no env) e as chaves de bootstrap AWS
  (`_SECRET_ENV_SKIP`). Fail-soft (erro só loga). **No-op sob pytest** (suíte hermética). Parte pura
  `_apply_secret_to_env` testável (`test_config_secret_env.py`, 4 casos).
- `scripts/dev/provision-aws.mjs`: payload do secret ganhou `CREW_LLM_PROVIDER`, `CREW_AZURE_OPENAI_MODEL`
  (=deployment de chat), `CREW_SSE_TICKET_SECRET` (derivados dos valores Azure/SSE já presentes).
- **Secrets atualizados (merge cirúrgico, sem full-provision):** LocalStack `local/aira/app` (95 chaves)
  e **dev real `dev/aira/app`** (AIRA-DEV 546494700342 via SSO `aws_aira_plataform`, 102 chaves) — as 3
  `CREW_*` adicionadas preservando todas as outras. Dumps de secret apagados do scratchpad.

**Verificação local:** import de `config` (fora do pytest) resolve `LLM_PROVIDER=azure`, deployment
`gpt-5.4`, endpoint/key setados, `api_version=2025-03-01-preview`, `REDIS_URL`, `SSE_TICKET_SECRET`; o
`build_provider('azure')` constrói o cliente. Backend 141 passed / 46 skipped (exclui committee/sprint
pré-quebrados por dados de skill). Spec em `.specs/features/squad-llm-secret-config/` (a criar).

**Ação pendente do usuário:** **reiniciar o processo do api-ai-squad** local (a injeção roda no import
do `config`) para pegar as novas chaves. Prod: o secret real já tem as chaves; falta o deploy da imagem
nova (dev roda imagem antiga) + `REDIS_URL` alcançável do ECS (ver D-SQA-02).

### D-CUST-01 — Atributos demográficos e firmográficos custom ponta-a-ponta (2026-07-08)
**Feature:** `personas-atributo-demografico-custom` (`.specs/features/personas-atributo-demografico-custom/`) — spec+design+tasks completos.
**Contexto:** no briefing (`/personas/briefing`) um atributo custom adicionado em "Demográficos" ou "Profissional" era **enviado mas descartado** — "demográficos" e "firmográficos" eram whitelists fechados em TODA camada (indexação `gerador_personas.py:406`, schema de saída, correção, persistência, projeção `perfil_detalhe`, contrato, ficha, PDF). Só `atributos_comportamentais` (lista livre) fluía ponta-a-ponta. Firmográfico custom ainda **vazava** p/ a seção demográfica (frontend fundia `b2b`→`demograficos` em `map-chips-to-atributos.ts`) e a seção B2B era gateada por `tipo_publico=="B2B"` **case-sensitive**.
**Decisões do usuário:** (D1) estratégia = **lista demográfica/firmográfica livre** (correto, seção certa), não reusar bucket comportamental; (D2) alcance = **demográfico + firmográfico** custom (comportamental já funciona; campos B2B fixos não editáveis).
**Estratégia (baixo risco):** espelhar a máquina do comportamental em 2 listas livres novas `atributos_demograficos`/`atributos_firmograficos`; atribuição **determinística** (round-robin sobre tags, no loop de correção — sem alterar schema do LLM); firmográfico custom tem `id ∉ B2B_IDS` → roteável p/ categoria `firmograficos` **sem** afetar B2B padrão (inferência intacta); `_normalizar_demograficos`/`_indexar_atributos` intocados.
**Entrega (branch `feat/personas-atributos-custom`, 8 commits `7241fe08..867440fc`, NÃO pushado):**
- BE `gerador_personas.py`: `_IDS_DEMOGRAFICOS_PADRAO`/`_IDS_FIRMOGRAFICOS_PADRAO` + helper `_extrair_atributos_customizados` + 2 loops round-robin em `_validar_e_corrigir_perfis`.
- BE `persona_generation.py:240`: persiste as 2 listas. BE `schemas_v3.py`: `atributos{Demograficos,Firmograficos}` em `PersonaDetalheResponse`.
- BE `persona_dados.py`: helpers `atributos_{demograficos,firmograficos}_frontend` (dedupe por rótulo vs campos fixos) + **gate B2B `str(x).strip().upper()=="B2B"`** (corrige `project_pdf_b2b_firmografico_case_gate`) + wiring.
- FE `map-chips-to-atributos.ts` (+export `B2B_IDS`): roteia custom b2b→`firmograficos`. FE `types.ts`, `PersonaCoreDataAccordions.tsx` (ficha), `export-research-pdf.ts` (PDF).
**Gate:** pytest unit **180 passed** (+1 falha pré-existente conhecida `test_personas_concurrency_sanitization`, flaky/não-relacionada — DK-REN-01); web typecheck limpo; **15 testes web novos** verdes (T4/T6/T7); **T1 9 + T3 23 testes py novos**.
**Débito RESOLVIDO (2026-07-08):** o `.capitalize()` do `valor` custom foi removido a pedido do usuário — `valor` agora preservado EXATO como veio das tags do briefing ("R$ 10-50M" fica intacto). Só afeta os atributos custom (comportamental mantém `.capitalize()`).
**Correção pós-UAT (2026-07-08, commit `f16c28e8`):** o PDF da `/personas` demográfica não mostrava o custom porque T7 alterou o arquivo **errado** — o PDF real é `apps/web/src/lib/export-persona.ts` (`exportPDF` modal + `exportGroupPDF` grid), NÃO `export-research-pdf.ts` (esse é do fluxo de research). Erro de escopo meu no design: `find "*pdf*"` não pegou `export-persona.ts` (sem "pdf" no nome), apesar de a memória do gate B2B citá-lo. Fix aplicado: extraí `demografiaSectionHtml`/`firmograficosSectionHtml` (DRY dos 2 blocos duplicados) com os custom + teste (4 verdes). `exportPersonasBulk`/`bulk-export` server-side = código morto (sem caller). **Lição:** ao mapear "o PDF/export de X", rastrear o **caller do botão** na UI, não confiar em busca por nome de arquivo.

**Correção #2 pós-UAT (2026-07-08):** na página `/quali/{id}/research` (PDF e "visualizar"), o custom demográfico/firmográfico não aparecia — a projeção da entrevista é OUTRA (`entrevista_service.py` `resultados_entrevista`/`resultados_por_persona`, montam dict com `atributos_comportamentais` mas não demo/firmo), não `perfil_detalhe`. Fix (espelha comportamental, 5 arquivos): BE `entrevista_service.py` (import + 2 locais) adiciona `atributos_demograficos`/`atributos_firmograficos` via helpers; FE `types.ts` (`EntrevistaPersona`), `entrevistas-api.ts` (`ResultadosApi` + `mapResultados`), `ResearchView.tsx` (`entrevistaPersonaToProfile`). Rota `/resultados` sem `response_model` (dict cru passa). Teste `entrevistas-api.resultados.test.ts` estendido (6 verdes). Nota: research não projeta B2B fixo (só o custom firmográfico aparece lá). Falha `QualiResearchView.test.tsx` é pré-existente (heading "Selecione"≠regex "seleciona"), confirmada via stash.

**Status:** ✅ T1–T7 + fix PDF /personas + fix research implementadas, testadas, commitadas (não pushado; 12 commits). ⏳ **T8 UAT (B2C + B2B) pendente** — exige VPN + credenciais LLM no ambiente do usuário; geração real não roda offline. UAT parcial já pegou o bug do arquivo de PDF errado (agora corrigido).

### D-ACC-01 — Acentuação dos atributos comportamentais (geração + migração) (2026-07-07)
**Feature:** `personas-comportamentais-acentuacao` (`.specs/features/personas-comportamentais-acentuacao/spec.md`)
**Contexto:** nome/valor dos atributos comportamentais na ficha vinham sem acento. Causa raiz: atributo nasce só como `chave` snake_case ASCII; `nome` derivado com `.title()`. Não há rótulo acentuado em lugar nenhum → re-acentuar é não-determinístico. Usuário escolheu **Ambos** (fonte + migração).
**Parte A — geração (novos):**
- `schemas_v3.py`: `rotulo` **obrigatório** em `AtributoGrupoV3` e **opcional** em `AtributoPersonaV3` (chave segue snake_case). Seguro: esses schemas só são `response_model` da geração (não validam dado salvo).
- Prompts `gerador_personas.py:244` (Fase 1) e `:645` (Fase 2): pedem `rotulo` acentuado + valores/valor com acentuação PT-BR.
- Montagem `:351` e `:685`: `nome = rotulo or title(chave)` (fallback retrocompat p/ briefings legados).
**Parte B — migração (existentes):**
- Helpers puros no domínio (`persona_dados.py`): `strip_diacritics`, `mesmo_texto` (guarda anti-alucinação: aceita só se removidos acento/caixa/"_" o texto é idêntico), `remapear_comportamentais`.
- Script `scripts/migrations/reaccent_comportamentais.py`: coleta strings distintas → LLM re-acentua em lotes (dedupe) → aplica em `dados` (`--dry-run` padrão / `--apply` grava em transação; idempotente). **Roda pelo usuário sob VPN + credenciais LLM** — não executável no ambiente atual.
**Gate:** unit `tests/unit` = **152 passed, 1 failed** (a falha `test_personas_concurrency_sanitization[None-3]` é **pré-existente e não-relacionada**, cf. D-REN-01). Schema valida; script compila+importa. Geração real e migração pendentes de validação do usuário (dry-run + 1 grupo novo).
**Riscos:** R1 prompt sensível (validar 1 geração real); R2 migração muta RDS dev (dry-run antes); R3 alucinação (mitigada por `mesmo_texto`). Compõe com a normalização de leitura D-COMP-01 (title-case/sentence-case).
**Status:** ✅ Implementado e verificado (o que é verificável offline). Não commitado.

### D-COMP-01 — Seção "Dados comportamentais" na ficha da persona (2026-07-07)
**Feature:** `persona-ficha-dados-comportamentais` (`.specs/features/persona-ficha-dados-comportamentais/spec.md`)
**Contexto:** os atributos comportamentais só apareciam como badges soltos (só `valor`) no topo da ficha (`PersonaExplorerModal.ProfileContent`). Pedido: seção estruturada `rótulo: valor` **acima** de "Dados demográficos".
**Decisões do usuário:** (D1) formato = espelhar **"Dados firmográficos"** (accordion `ghost xs`, grid 1 col), NÃO demográficos; (D2) posição = acima do accordion demográfico; (D3) badges soltos do topo = **mantidos** (resumo glanceável; recomendação aceita).
**Entrega (4 arquivos, aditivo):**
- BE `schemas_v3.py`: sub-model `AtributoComportamentalDetalhe{nome,valor}` + campo `atributosComportamentais: Optional[List[...]]` em `PersonaDetalheResponse`.
- BE `domain/persona_dados.py` (`perfil_detalhe`): projeta `atributosComportamentais` de `atributos_comportamentais`, filtrando itens sem `nome` OU `valor`; vazio→`None`. `badges` inalterado (retrocompat).
- FE `features/users/types.ts`: `atributosComportamentais?: {nome,valor}[]` em `PersonaProfile`.
- FE `components/shared/PersonaProfileSections.tsx`: accordion "Dados comportamentais" (padrão firmográficos) como 1º filho, acima do demográfico; condicional a `atributosComportamentais?.length`.
**Follow-ups (2026-07-07, mesma sessão):**
- (D4) **Remove os badges soltos do topo** da ficha (`PersonaExplorerModal.ProfileContent`, bloco inteiro incl. fallback demográfico) — reverte D3; import `Badge` removido. Dados agora vivem só nas seções.
- (D5) **Title-case PT-BR nos rótulos comportamentais**: `str.title()` ingênuo (`gerador_personas.py:685,351`) capitalizava preposições/artigos ("Frequência De Compra"). Fix na **leitura** (`perfil_detalhe`) via novo helper `titlecase_ptbr` (domain/persona_dados.py) — corrige personas existentes sem regerar. Fonte (gerador 685/351) mantida com `.title()`; débito menor (group chips da 351 têm o mesmo problema, fora de escopo).
- (D6) **Normaliza o `valor` comportamental**: às vezes chega snake_case ("compra_frequente"); na projeção troca "_"→espaço e aplica o mesmo `titlecase_ptbr` (nome e valor). "compra_frequente" → "Compra Frequente".
**Gate:** typecheck web = 0 erros; unit BE `test_persona_dados.py` = **23 passed** (pares+None+titlecase). `import` + schema validam. PG/integração não rodados (aditivo, sem tocar SQL).
**Status:** ✅ Implementado e verificado. Não commitado.

### D-REN-01 — Rename api-personas-quali → api-personas-sinteticas-quali (2026-07-05)
**Data:** 2026-07-05
**Feature:** renomeação do app hexagonal novo para o nome canônico (drop-in do pipeline) — branch `feat/reescrita-personas-quali`
**Contexto:** a reescrita hexagonal vivia em `apps/api-personas-quali`; o legado foi movido p/ `-legacy` (24e6eae6). O pipeline GitLab `repo:api-personas` builda de `apps/api-personas-sinteticas-quali` (.gitlab-ci:37), que ficou vazio — o rename completa o drop-in.
**Escopo (decisão do usuário: "tudo, incluindo pacote Python"):**
- Diretório `apps/api-personas-quali` → `apps/api-personas-sinteticas-quali` (`git mv`).
- Pacote importável `personas_quali` → `personas_sinteticas_quali` (`src/`, `packages` no pyproject, `entrypoint.sh` `uvicorn personas_sinteticas_quali.main:app`, imports em ~78 arquivos, Dockerfile).
- `name` em `package.json` e `pyproject.toml` → `api-personas-sinteticas-quali`.
- Refs externos: `scripts/dev/provision-aws.mjs` (caminho `.env`) e `pnpm-lock.yaml` (entrada do workspace).
**Preservado de propósito:**
- Env var de teste `PERSONAS_QUALI_TEST_DB` (maiúsculo) — contrato com o setup docker local do usuário (`pq-test-pg` :55432); renomear quebraria o shell/CI existente.
- `.specs/**` e entradas antigas do STATE — registro histórico (descrevem quando o app novo era `api-personas-quali` em contraste com o legado); reescrever criaria contradições legado↔novo.
**Gate:** `import personas_sinteticas_quali` OK; `from personas_sinteticas_quali.main import app` OK (FastAPI); `pytest --collect-only` = **244 coletados**; unit = **142 passed, 1 failed**. A falha (`test_config.py::test_personas_concurrency_sanitization[None-3]`: espera 3, default é 5) é **pré-existente e não-relacionada** — no HEAD o default já era `personas_concurrency: int = 5` e o teste já esperava 3 (mismatch teste↔default). Integração/PG não rodada (exige docker `pq-test-pg`).
**Status:** ✅ Implementado e verificado (imports/coleta). Não commitado. Dívida herdada: DK-REN-01 (teste `personas_concurrency` desalinhado do default).

### D-PEM-01 — PersonaExplorerModal: reset ao fechar, loading e perfil da lista (2026-07-04)
**Data:** 2026-07-04
**Feature:** ajustes do modal de personas em `/personas` — branch `feat/reescrita-personas-quali` (pushed → origin; MR p/ `develop` pendente)
**Contexto:** o `PersonaExplorerModal` (`apps/web/src/features/synthetic-users/components/PersonaExplorerModal.tsx`) fica sempre montado (só `open` alterna) e fazia `GET /personas/{id}` por persona via `usePersonaDetalhe`.
**Entrega (3 commits atômicos frontend):**
- `0e9ae8f5` **fix** — reset do estado interno ao fechar (`selectedUserId`→null, `collapsed`→true): eliminava o "reabre no estado antigo" (perfil da abertura anterior reaparecia, inclusive de outro grupo).
- `06b71dad` **fix** — exibe "Carregando personas…" ao abrir (nova prop `loading` no modal, passada de `SyntheticUsersGrid` como `!!viewedCluster && (personasLoading || allPersonas === null)`); removida a mensagem "Selecione uma persona". O sinal `allPersonas === null` evita flash de "sem personas" no frame inicial.
- `91b4f990` **perf** — `selectedUser` sai direto da lista (`sidebarUsers.find`), removendo `usePersonaDetalhe`/cache/estados de detalhe. Justificativa comprovada no backend: `GET /personas/grupos/{id}/personas` e `GET /personas/{id}` usam a **mesma projeção `p.detalhe()`** (grupo_service.py / persona_service.py), então a lista já traz o perfil completo. Navegar entre personas no modal não dispara mais requisição.
- **`f3b163d3` refactor (backend, alteração do usuário)** — remove filtro `user_id` de `listar_personas_grupo`/`por_grupo` (rota, service, repo SQLAlchemy + assinatura do port alinhada); a listagem passa a depender só do `grupo_id`.
**Gates:** typecheck web limpo nos arquivos tocados; vitest `synthetic-users` verde (falha pré-existente e não-relacionada em `HomeQualiView.test.tsx`). Backend: sem testes referenciando as assinaturas alteradas.
**⚠️ Risco a revisar antes do merge (RK-PEM-01):** remover o `user_id` de `por_grupo` faz `GET /personas/grupos/{id}/personas` retornar as personas do grupo **para qualquer usuário autenticado que conheça o `grupo_id`** — sem escopo por dono/tenant. Se o objetivo era só corrigir lista vazia (mismatch de `user_id` — cf. remapeamento em D-PFK-01/migration j0e1f2a3b4c5), o correto seria escopar por tenant/dono do grupo em vez de remover a checagem.
**Status:** ✅ Implementado, testado e **pushed** (`284acc45..f3b163d3`); MR a abrir; risco de autorização pendente de decisão do usuário.

### D-PFK-01 — PK/FK e mapeamento relacional das entidades (api-personas-quali) (2026-07-04)
**Data:** 2026-07-04
**Feature:** personas-quali-pk-fk-relacionamentos (`.specs/features/personas-quali-pk-fk-relacionamentos/`) — branch `feat/reescrita-personas-quali`
**Contexto:** o schema `personas` (drop-in compartilhado com o legado) tinha PKs mas **nenhuma FK** nem `relationship()`; relações só implícitas nos JOINs. `user_id` foi remapeado (j0e1f2a3b4c5) para `public.users.id`, que é `uuid`.
**Decisões (usuário):**
- **D1 — Escopo:** FKs intra-schema **+** cross-schema `user_id → public.users.id`.
- **D2 — Órfãos:** FKs adicionadas `NOT VALID` + `VALIDATE` best-effort (SAVEPOINT por constraint; órfão → aviso e segue). Deploy nunca aborta.
- **D3 — ON DELETE:** `RESTRICT` em todas as 12 FKs.
- **D4 — Tipo:** `user_id` alinhado para `uuid` (`ALTER ... USING user_id::uuid` nas 4 tabelas; ORM `Uuid(as_uuid=False)` → Python segue `str`).
**Design-chave:** relações no ORM via `relationship()` + `foreign()`/`viewonly` (SEM `ForeignKey` na coluna) — assim o `create_all` dos testes NÃO impõe FK e a suíte que insere filhos órfãos continua verde; as FKs físicas vivem só no Alembic. `tenant_id` **sem FK** (tenant all-zeros não existe em `public.tenants`).
**Entrega:** T01 doc (`apps/api-personas-quali/docs/MODELO-RELACIONAL.md` com ERD) · T02 ORM (`models.py`) · T03 migration `k1f2a3b4c5d6` · T04 testes migration/navegação · T05 RESTRICT. Gate: **225 passed** (pg via `pq-test-pg` :55432, `PERSONAS_QUALI_TEST_DB`). Corrigidos literais de `user_id` não-uuid em 3 testes de integração (`"nao-dono"`/`"outro-user"` → uuid válido).
**Follow-up / riscos (pré-deploy RDS):**
- **RK-01:** role da migration precisa de privilégio `REFERENCES` em `public.users` (cross-schema) — validar no RDS dev antes de aplicar.
- **RK-02:** `ALTER user_id::uuid` aborta se houver `user_id` não-nulo não-uuid (a migration sonda e falha com mensagem clara antes do cast).
- **RK-03:** schema drop-in — as FKs passam a valer p/ o app **legado**; confirmar que ele não insere filhos órfãos.
- **RK-04:** `RESTRICT` passa a **bloquear apagar persona** que tenha respostas/status (entrevista é soft-delete → sem impacto). Se o produto exigir apagar persona usada, tratar como follow-up (mudar delete p/ apagar filhos antes, ou reavaliar on-delete).
**Aplicado no RDS dev (2026-07-04):** `alembic upgrade head` → `k1f2a3b4c5d6` no `aira-postgres-dev` (via VPN, user `airaadmin`). Pré-flight: 0 user_id não-uuid, `REFERENCES` ok. Resultado: `user_id` uuid nas 4 tabelas; 12 FKs criadas — **10 VALID, 2 NOT VALID** (`fk_respostas_entrevista_persona_id`=652 órfãos, `fk_entrevista_persona_status_persona_id`=40 órfãos; VALIDATE pulado por design, valem p/ escritas novas). Os 692 órfãos revelam que o fluxo já cria respostas/status para personas inexistentes (personas apagadas com filhos preservados) — daí RESTRICT agora bloquear apagar persona com filhos.
**Status:** ✅ Implementado, testado (225 passed) e **aplicado no RDS dev**. Código ainda não commitado/pushado.

### D-LMC-01 — LLM_MODEL governado pelo Secret Manager + structured output resiliente (2026-06-29)
**Data:** 2026-06-29
**Feature:** personas-llm-model-from-config (`.specs/features/personas-llm-model-from-config/`) — branch `fix/personas-llm-model-from-config` (pushed → origin; MR p/ `develop` pendente)
**Contexto:** `config.py` da api-personas lia `LLM_PROVIDER` do secret mas **nunca** `LLM_MODEL`; a geração tirava o modelo de `db.get_setting("llm_model","gpt-4o")` (SQLite), ignorando o secret.
**Decisões (usuário):**
- **Secret manda (espelha o provider):** o modelo passa a vir de `config.LLM_MODEL` (Secret Manager); valor do DB/UI é ignorado. `temperature/max_tokens/top_p` seguem do DB.
- **Scripts CLI legados:** aplicado o **guard** da Responses API (o default `--model` → config segue como T6 pendente).
- **Fix do 400 strict:** **centralizado** em `_llm_structured` (não `extra="forbid"` nem upgrade de SDK).
**Entrega:** T1–T5 + fixes pós-impl; 9 commits atômicos. Gates verdes: test_config 25, test_llm_client_provider 23, test_settings_service 2, test_camada_helper 3, test_camada_structured_output 4. As 26 falhas da suíte completa são **pré-existentes** (drift Postgres `grupo_id`, ver Concern #14).
**Fixes pós-implementação:**
- **Responses API guard** (`hasattr(client,"responses")`): `openai==1.58.1` não tem Responses API → gpt-5+ quebrava; agora usa `chat.completions`. Aplicado no runtime (`camada_psicografica.py`) e nos 3 scripts legados.
- **`_strict_response_format`**: corrige bug do SDK que inlina `$ref` aninhado sem `additionalProperties:false` → Azure strict 400.
**Pendências:** T6 (default `--model` dos scripts → config.LLM_MODEL); T7 (gravar `LLM_MODEL` no secret prod `dev/aira/app`); remover `print(provider.model)` de debug em `services/persona.py` (commit `9b39e19`); avaliar upgrade `openai` ≥1.66.
**Status:** ✅ Implementado/pushed; MR a abrir.

### D-AJR-01 — Autenticação JWT RS256 própria (substituto do Keycloak) (2026-06-13)
**Data:** 2026-06-13
**Feature:** auth-jwt-rs256 (`.specs/features/auth-jwt-rs256/`) — branch `feat/auth-jwt-rs256` (sem push)
**Contexto:** pós `remover-keycloak`, as rotas `/auth/*` retornavam 501. Reimplementada a auth como serviço próprio: access JWT RS256 (15m) + refresh rotativo (7d) com reuse detection, login local (email/senha) e Google (ID token).
**Decisões confirmadas com o usuário (Discuss):**
- **D1 — validação no GATEWAY re-apontado p/ api-auth** (chave pública estática via env `AUTH_JWT_PUBLIC_KEY`, `AUTH_ISSUER`), NÃO na api-app. api-app/personas inalterados (seguem confiando em `x-app-roles` do `GatewayContextGuard`). Claims mimetizam Keycloak (`realm_access.roles`, `azp:'aira-auth'` — já na `KEYCLOAK_AZP_ALLOWLIST`). **SD-1** vs. texto do prompt ("api-app valida localmente").
- **D2 — senha argon2id na api-app/Postgres** (coluna nova `password_hash` nullable) + endpoints internos `POST /internal/users/verify-credentials` e `GET /internal/users/by-email` (`x-internal-token`). **Refresh + reuse detection no Redis da api-auth**, por **família** (`refresh:{familyId}`, hash sha256, rotação atômica via Lua/`eval`). **DR-1:** o registro guarda `email` p/ o refresh re-buscar o usuário e re-emitir o access.
- **D3 — Google por ID token** (`google-auth-library` `verifyIdToken`), substituindo o userinfo/access-token. Front migrou p/ `<GoogleLogin>` (credential = id_token).
- **D4 — refresh em cookie HttpOnly/Secure/SameSite=Lax + CSRF double-submit** (cookie `aira_csrf` não-HttpOnly espelhado em `X-CSRF-Token`). Access no corpo, em memória no front. Gateway: CORS `credentials:true` + passthrough de cookie em `/auth/*`. Front removeu refresh do `localStorage`.
- **SD-2:** `POST /auth/google` canônica + alias `/auth/google/verify`; `GET /auth/google` e `/auth/callback` (redirect/popup) removidos; `SsoCallbackView` deletado.
**Entrega:** 18 tasks atômicas (Specify→Design→Tasks→Execute via subagentes). Gates: api-auth 58/58 + nest build + boot DI; gateway 72/72; api-app 624/626 (baseline) + integração `internal-users` 8/8; web 232/234 (baseline). **Smoke cross-component 11/11** (par RS256 real assina↔valida com claim shape + issuer/chave errados rejeitados; rotação/reuso/revogação contra Redis ao vivo).
**Pendências:** UAT manual (browser + Google + DB; DB do api-app aponta p/ RDS dev — VPN) — checklist no SUMMARY. ~~migrate deploy da password_hash~~ **APLICADO 2026-06-13** no RDS dev `airadb` (AWS, via VPN) e no container local `aira` (ambos "schema up to date"). em prod definir `COOKIE_DOMAIN`/`CORS_ORIGIN` explícitos p/ o CSRF cross-subdomínio; limpeza de resíduos `KEYCLOAK_*` (follow-up de remover-keycloak). `forgot/reset-password` seguem 501 (fora de escopo).
**Chaves:** par RS256 de dev em `apps/api-auth/.keys/` (gitignored; `.keys/` adicionado ao `.gitignore`).
**Verificação UAT (2026-06-13):** **login local e2e OK** contra RDS dev — `POST /auth/login` 200 com access RS256 (claims do design) + cookies `aira_rt`(HttpOnly)/`aira_csrf`; senha errada 401. Usuário de teste semeado via `scripts/dev/seed-test-user.mjs` (`uat@cliente-teste.com`/`Aira@uat-2026`, customer-admin). **Bugs corrigidos no caminho:** secret-loader resiliente nos 3 serviços (`10b7b06`/`d33b9c6`/`058b92c`); **boot-order do api-app** (`a659396`) — main.ts importava AppModule/env estático ANTES do secret-load → `INTERNAL_UPLOAD_TOKEN` ficava no default → token interno divergia do api-auth → login 401 (resolvido com import dinâmico, espelhando api-auth).
**Status:** ✅ Backend+front implementados e verificados (unit/integração/smoke + login local e2e); login Google e push/MR pendentes (decisão do usuário).

### D-FF-03 — Feature flag do tenant vira bulk-apply; override por membro liberado (2026-06-09)
> ⚠️ A cascata (bulk-apply) foi removida por D-TOOLTEN-01 (2026-09-30); o override por membro segue.
**Data:** 2026-06-09
**Feature:** feature-flags-por-usuario (Incremento 3 — FF-17..FF-20, substitui FF-10)
**Contexto:** Na página do cliente, com uma tool OFF no nível do tenant, o toggle individual de cada membro ficava `disabled` + `checked:false` (regra de "teto" do Inc. 1, `FeatureToggleMatrix.tsx:110-112`), impedindo habilitar/desabilitar um membro específico. O usuário pediu que a flag do cliente continue aplicando em massa (cascata), mas que o override por membro funcione em qualquer direção.
**Decisões/entregas:**
- **Modelo confirmado com o usuário:** flag global do tenant = bulk-apply (cascata mantida, Inc. 2), NÃO é teto. Toggle individual reflete/edita só a flag do próprio membro.
- **Mudança confinada ao frontend:** `FeatureToggleMatrix.tsx` — `checked = individuallyOn`; `disabled = viewerContext === 'mjv' || !onFeatureFlagChange` (removido `!globallyOn`); helper `isToolEnabledGlobally` removido; prop `toolsEnabled` mantida por backward-compat mas não usada no cálculo.
- **Backend inalterado:** `PATCH .../feature-flags` já persistia override por membro sem checar `tools_enabled`.
- **Teste novo:** `FeatureToggleMatrix.test.tsx` (6 casos) cobrindo override com global OFF + regressões MJV/sem-callback.
**Ressalva (lição):** o gate de runtime `useCanUseFeature` (`AuthProvider.tsx:286-291`) ainda é placeholder que sempre retorna `true` — as flags por membro só afetam a UI admin, não bloqueiam acesso real no app. Bloqueio efetivo depende de implementar esse gate (fora de escopo).
**Gates:** typecheck EXIT=0 (0 erros); vitest 6/6 novo + 21/21 MembersList.

### D-IMC-01 — Convidar Usuário MJV para Cliente: fork MJV + e-mail + statuses (2026-06-07)
**Data:** 2026-06-07
**Feature:** convidar-mjv-cliente (`.specs/features/convidar-mjv-cliente/`)
**Contexto:** Ao convidar @mjv.com.br na página do cliente, o sistema aplicava fluxo de membro regular, falhando com "Usuário já cadastrado em outro cliente" (cross-tenant check) para MJV já autenticados no sistema.
**Decisões/entregas:**
- **Detecção de domínio MJV:** `email.toLowerCase().endsWith('@mjv.com.br')` bifurca o loop em `InviteCustomerMembersUseCase.execute()` ANTES das verificações cross-tenant e de assentos. Ambas ignoradas para MJV.
- **Fluxo MJV (`handleMjvInvite`):** método privado com 4 ramificações — (1) não em `users` → provisiona KC com role `'mjv-member'`, retorna `provisioned_pending`; (2) em `users` com role não-MJV → retorna `error`; (3) em `users` com role MJV, já vinculado → retorna `already_assigned`; (4) em `users` com role MJV, sem vínculo → cria `MjvCustomerAssignment`, retorna `assigned`.
- **`MjvMemberRepository.findByEmail`:** novo método na interface + implementação Prisma (`WHERE email = ? AND appRole IN ('mjv-admin', 'mjv-member')`).
- **Template de e-mail MJV:** cenário `onboarding.invite.mjv_member` em `SCENARIO_DEFAULTS` (pt-BR, en, es); variáveis `{{nome_convidado}}`, `{{nome_cliente}}`, `{{link_plataforma}}`; SEM senha temporária (SSO Google). `customerName` passado como parâmetro real (não placeholder).
- **`provisioned_pending` sem `mjv_customer_assignment`:** FK `mjvUserId` requer `users.id` válido — assignment criado no primeiro login. Conta KC provisionada antecipadamente.
- **Cap de assentos:** contagem pré-loop alterada para excluir e-mails MJV (`nonMjvCount`), garantindo que MJV nunca consuma seats.
- **Module wiring:** T5 foi no-op — `PersistenceModule` (já importado em `CustomerMembersModule`) já exporta os dois tokens MJV.
- **UI (sonner):** `toast.success` para `assigned`, `toast.info` para `already_assigned`, `toast.warning` para `provisioned_pending` com mensagem informativa de pendência de primeiro login.
**Arquivos backend:** `domain/mjv-assignment/mjv-member.repository.ts` (+`findByEmail`), `infrastructure/persistence/prisma-mjv-member.repository.ts` (+impl), `application/email-template/scenario-defaults.ts` (+cenário MJV), `application/customer-member/invite-customer-members.usecase.ts` (fork), `application/customer-member/__tests__/invite-customer-members.usecase.spec.ts` (+6 testes MJV).
**Arquivos frontend:** `apps/web/src/features/tenants/hooks/use-customer-members.ts` (+3 statuses), `apps/web/src/features/tenants/hooks/use-customer-members.test.tsx` (+3 testes).
**Gate:** api-app 17/17 (use case: 11 reg + 6 MJV) · prisma-mjv-member 16/16 · web hook 8/8 (5+3) ✓. Falhas pré-existentes (jest.mock em vectors, delete-document 1/7) não introduzidas por esta feature.
**SPEC_DEVIATIONs:** (1) `nonMjvCount` filtra seats antes do loop (spec previa fork apenas dentro do loop); (2) `customerName` passado como param ao `handleMjvInvite` (spec sugeria placeholder 'Aira').
**Status:** ✅ Done

### D-CMC-01 — Convidar Membro do Cliente: Keycloak + e-mail + auditoria + cap de assentos (2026-06-07)
**Data:** 2026-06-07
**Feature:** convidar-membro-cliente (`.specs/features/convidar-membro-cliente/`)
**Contexto:** O botão de convite de membros existia mas não provisionava conta no Keycloak, não enviava e-mail, não auditava e não respeitava o limite de assentos do plano.
**Decisões/entregas:**
- **Cap de assentos (UI):** `ClienteMembersDrillIn` computa `seatsFull` (`customerMembers.length >= tenant.seats_limit`) e propaga `inviteDisabledReason` quando atingido. `seats_limit=null` (sem plano) não bloqueia.
- **Cap de assentos (backend):** `InviteCustomerMembersUseCase` chama `countActiveByTenant` e lança `SeatLimitExceededError` (422 `SEATS_LIMIT_EXCEEDED`) antes de processar o batch.
- **Provisão Keycloak:** `provisionAdminUser` via `IUserProvisionPort` (→ `AuthProvisionClient`) antes do `save` do membro — KC falha → nenhum registro órfão no banco (idempotente em retry). `keycloakId` salvo via `assignKeycloakId()`.
- **E-mail com template:** `GetMessageUseCase` busca `onboarding.invite.customer_member` (locale `pt-BR`); variáveis `{{nome_convidado}}`, `{{nome_cliente}}`, `{{senha_temporaria}}`, `{{link_redefinir_senha}}` substituídas. Falha no e-mail não reverte criação do membro (inner try/catch).
- **Auditoria:** 2 eventos por convite bem-sucedido (`Membro convidado` + `E-mail de convite enviado`); `Falha no envio de convite` (severity `warning`) quando SES falha. `actorName` extraído de `req.user?.name` no controller e propagado até os eventos.
- **Scenario default:** `onboarding.invite.customer_member` adicionado ao `SCENARIO_DEFAULTS` com pt-BR, en, es.
- **Module wiring:** `CustomerMembersModule` importa `MailerModule`; providers: `GetMessageUseCase` + `USER_PROVISION_PORT/AuthProvisionClient`.
**Arquivos backend:** `domain/customer-member/customer-member.entity.ts` (+`assignKeycloakId`), `domain/customer-member/customer-member.errors.ts` (+`SeatLimitExceededError`), `domain/customer-member/customer-member.repository.ts` (+`countActiveByTenant`), `infrastructure/persistence/prisma-customer-member.repository.ts`, `infrastructure/persistence/prisma-customer.repository.ts` (findById +plan join), `application/email-template/scenario-defaults.ts`, `application/customer-member/invite-customer-members.usecase.ts`, `presentation/admin/customer-members/customer-members.module.ts`, `presentation/admin/customer-members/customer-members.controller.ts`.
**Arquivos frontend:** `apps/web/src/features/settings/components/ClienteMembersDrillIn.tsx`.
**Gate:** api-app unit 11/11 (use case) + 12/12 (controller) ✓ · tsc --noEmit limpo ✓ · web typecheck ✓.
**Status:** ✅ Done

### D-TDO-01 — Tenant Detail Overview: endpoint + frontend concluídos (2026-06-06)
**Data:** 2026-06-06
**Feature:** tenant-detail-overview (`.specs/features/tenant-detail-overview/`)
**Contexto:** Página `/settings/tenant/:id` usava `MOCK_TENANTS_USAGE`, `MOCK_INVOICES` e `MOCK_MJV_TEAM` espalhados em 4 componentes. O endpoint único `GET /admin/customers/:id/overview` unifica KPIs, payment, plano com feature flags struct e membros (customer + MJV) em uma chamada.
**Decisões de design:**
- Novo método `findOneByTenantId` no `TenantUsageRepository` (evita duplicar lógica de mock)
- DTO `CustomerOverviewDto` com 4 campos: `kpis`, `payment`, `plan`, `members`
- `plan.featureFlags` mapeado de `string[]` para struct com 4 booleans (personas_sinteticas, pesquisa_quali, aira_insights, radar_trends)
- Membros unificados com campo discriminante `source: 'customer' | 'mjv'`
- Props de override nos componentes (retrocompatível com fallback mock para customer-admin)
- Permissões: `mjv-admin` e `mjv-member` (403 para customer-admin)
**Arquivos backend:** `domain/tenant-usage/tenant-usage.repository.ts`, `infrastructure/persistence/prisma-tenant-usage.repository.ts`, `application/customer/get-customer-overview.usecase.ts`, `presentation/admin/customers/{customers.controller.ts,customers.module.ts,dto/customer-overview.dto.ts}`, `application/customer/__tests__/get-customer-overview.usecase.spec.ts`, `test/e2e/customer-overview.e2e.spec.ts`
**Arquivos frontend:** `features/admin/types/customer-overview.ts`, `features/admin/hooks/use-customer-overview.ts`, `features/tenants/components/{TenantStoragePanel.tsx,TenantTokensPanel.tsx,TenantSnapshotHeader.tsx}`, `features/settings/components/ClienteMembersDrillIn.tsx`, `features/settings/SettingsView.tsx`
**Gate:** `pnpm -F api-app test` ✓ (3/3 novos unit) · `pnpm -F api-app test:e2e` 55/55 (9 arquivos) ✓ · `pnpm -F web typecheck` ✓
**Bug fix pós-impl (2026-06-06):** `planRepo.findById('')` em coluna `@db.Uuid` quando `planId` é null lançava `PrismaClientKnownRequestError` (UUID inválido), não capturado pelo `DomainExceptionFilter` → 500 para tenants sem plano. Fix: query ao plan só executada quando `planId` não é null (commit `444cd4d`). Unit test "tenant sem plano" passava com repositório in-memory (retorna null p/ string vazia) mascarando o bug real contra Prisma.
**Deferred:** TDO-16 — badge visual de payment status em `/settings/tenant/:id`; dados disponíveis no endpoint via `overridePayment`.
**Status:** ✅ Done (P2 badge TDO-16 deferred)

### D-STR-01 — Drill-in de cliente migrado para path segment (2026-06-06)
**Data:** 2026-06-06
**Feature:** settings-tenant-route (`.specs/features/settings-tenant-route/`)
**Decisões/entregas:**
- URL do drill-in de cliente: `/settings?tenantId=<uuid>` → `/settings/tenant/<uuid>`
- Nova rota `settings/tenant/:tenantId` adicionada ao `App.tsx` (mesmo `SettingsView`)
- `tenantIdParam` agora lido de `useParams()` (params.tenantId) em vez de `useSearchParams()`
- Novo effect de redirect legacy: `?tenantId=` ou `?clienteId=` → `/settings/tenant/<id>` (replace)
- `setActiveTenant` navega para `${SETTINGS_TENANT_PATH}/${tenantId}` (antes: pathname+search)
- `UsoGlobalView.onRowClick` atualizado de template string `?tenantId=` para path
- Bloco de migração `clienteId→tenantId` removido do effect `showDrillIn` (substituído pelo redirect dedicado)
**Arquivos:** `apps/web/src/App.tsx`, `apps/web/src/features/settings/hooks/use-settings-navigation.ts`, `apps/web/src/features/settings/components/uso-global/UsoGlobalView.tsx`
**Gate:** `pnpm -F web typecheck` ✓

### D-CWE-01 — Email de boas-vindas ao admin do cliente na criação (2026-06-06)
**Data:** 2026-06-06
**Feature:** customer-welcome-email (`.specs/features/customer-welcome-email/`)
**Branch:** `feat/customer-welcome-email`
**Contexto:** ao criar um cliente com toggle de boas-vindas ativo, o email não era enviado; `firstAdminName`/`firstAdminEmail` eram ignorados no POST do frontend e não persistidos no banco.
**Decisões/entregas:**
- **Bug fix (3 camadas):** (1) `CustomerAccount.create()` passou a aceitar `firstAdminName`/`firstAdminEmail`; (2) repositório `prisma-customer.repository.ts` adicionou os campos ao bloco `create` do upsert (estavam só no `update`); (3) `TenantsProvider` passou a incluir os campos no corpo do POST.
- **MailerService (api-app):** `SesMailerService` + `MailerModule` criados usando nodemailer/SMTP (mesmo padrão do api-auth). Variáveis `SES_SMTP_HOST/PORT/USER/PASS/FROM_EMAIL` adicionadas ao `config/env.ts`.
- **Template do banco:** `CreateCustomerUseCase` integra `GetMessageUseCase` para buscar subject/bodyHtml do scenario `onboarding.invite.customer_admin` (locale `pt-BR`) com substituição de `{{nome_cliente}}`.
- **Validação condicional (frontend):** `CreateTenantModal` torna adminName/adminEmail obrigatórios apenas quando `sendWelcome=true`; label `*` condicionado ao toggle.
- **Validação condicional (backend):** `CreateCustomerSchema` usa `superRefine` para exigir os campos só quando `sendWelcomeEmail=true`.
- **Auditoria:** após tentativa de envio, `InternalAudit` salvo com `severity: 'info'` (sucesso) ou `severity: 'error'` (falha), com detail incluindo destinatário, cliente e (em erro) a mensagem de erro.
- **10 testes unitários** cobrindo: criação normal, slug, duplicata, envio com template, omissão quando toggle off, ausência de email, falha de mailer, falha de GetMessageUseCase.
**Arquivos:** `apps/api-app/src/infrastructure/mailer/{ses-mailer.service.ts,mailer.module.ts}`, `apps/api-app/src/config/env.ts`, `apps/api-app/src/domain/customer/customer-account.entity.ts`, `apps/api-app/src/infrastructure/persistence/prisma-customer.repository.ts`, `apps/api-app/src/application/customer/create-customer.usecase.ts`, `apps/api-app/src/application/customer/__tests__/create-customer.usecase.spec.ts`, `apps/api-app/src/presentation/admin/customers/{customers.module.ts,customers.controller.ts,dto/create-customer.dto.ts}`, `apps/web/src/providers/TenantsProvider.tsx`, `apps/web/src/features/tenants/components/CreateTenantModal.tsx`.
**Gate:** 10 unit tests ✓ (vitest).
**Observação:** host SMTP (`SES_SMTP_HOST`) no `.env` local é um hostname interno — requer VPN/DNS específico para ser resolvido. `SES_FROM_EMAIL` usa default `noreply@aira.com`; garantir remetente verificado no SES em staging/prod.

### D-IAP-01 — Auditoria Internos: actorRole + paginação + infinite scroll (2026-06-06)
**Data:** 2026-06-06
**Feature:** internos-auditoria-paginacao (`.specs/features/internos-auditoria-paginacao/`)
**Decisões/entregas:**
- **`actorRole` em `InternalAudit`:** campo `actorRole String @default("mjv-admin") @map("actor_role")` adicionado ao model Prisma + migration `20260606000000_add_actor_role_to_internal_audit`. Entidade, entity props, repositório Prisma e mock atualizados. Repositório filtra `WHERE actorRole LIKE 'mjv-%'` em `findPaginated`.
- **Propagação nos usecases:** 5 usecases (`CreateCustomer`, `UpdateCustomer`, `UpdateMjvMemberRole`, `EnableInternalMember`, `DisableInternalMember`) recebem `actorRole?: string` no input; controllers extraem `req.user.roles.find(r => r.startsWith('mjv-'))` e passam para os usecases.
- **Paginação no endpoint:** `GET /admin/internals/audit-events?page=1&limit=10`; `GetInternalAuditUseCase` agora aceita `{ page, limit }` e retorna `{ items, total, page, limit }`.
- **Frontend — hook paginado:** `useInternalAuditPaginated(open, pageSize)` em `use-internal-audit.ts` (análogo a `useGlobalAuditEventsPaginated`). `useInternalAudit` original mantido para compatibilidade.
- **Frontend — infinite scroll:** `AuditSectionInternal` recebe `open: boolean` do `OperationsPanel` (que passou a usar `Accordion` controlado com `value`+`onValueChange`). `IntersectionObserver` no sentinel ao fim da lista dispara `loadMore()`; spinner `Loader2` enquanto carrega.
**Arquivos:** `prisma/schema.prisma`, `migrations/20260606…`, `domain/internal-audit/internal-audit.ts`, `domain/internal-audit/internal-audit.entity.ts`, `infrastructure/persistence/prisma-internal-audit.repository.ts`, `infrastructure/persistence/internal-audit/mock-internal-audit.repository.ts`, `application/internal-audit/get-internal-audit.usecase.ts`, `application/customer/{create,update}-customer.usecase.ts`, `application/mjv-assignment/{update-mjv-member-role,enable,disable}-internal-member.usecase.ts`, `presentation/admin/internals/internals.controller.ts`, `presentation/admin/customers/customers.controller.ts`, `presentation/admin/mjv-assignments/mjv-assignments.controller.ts`, `web/features/admin/hooks/use-internal-audit.ts`, `web/features/tenants/components/OperationsPanel.tsx`, `web/src/mocks/tenant-detail-mock-data.ts`.
**Bug fixes pós-impl (2026-06-06):**
- `InternalAuditEvent` (interface de resposta) não tinha `actorRole` → use case não enviava o campo → UI não exibia. Corrigido em `domain/internal-audit/internal-audit.ts` + `get-internal-audit.usecase.ts`.
- `AuditEvent` (tipo UI) + `InternalAuditEventApi` (hook) não declaravam `actorRole?` → mapper descartava o campo. Corrigido em `tenant-detail-mock-data.ts` + `use-internal-audit.ts`. Display adicionado no subtitle do `ItemRow` em `OperationsPanel.tsx`.
**Gate:** `pnpm -F api-app test` (internals 6/6, customer+mjv 38/38 ✓) · `pnpm -F web typecheck` ✓.

### D-ALC-01 — Audit log para criação e atualização de clientes com nome do ator (2026-06-06)
**Data:** 2026-06-06
**Feature:** audit-log-clientes (`.specs/features/audit-log-clientes/`)
**Branch:** `feat/audit-log-clientes`
**Contexto:** ao criar ou atualizar um cliente, nenhum evento era registrado na tabela `internal_audits`. Além disso, o campo `actor` sempre caía no fallback `'mjv-admin'` porque o gateway não propagava o nome do usuário autenticado para o api-app.
**Decisões/entregas:**
- **Gateway (`x-user-name`):** claim `name` do JWT Keycloak extraído em `deriveAuthHeaders` e encaminhado como `x-user-name`. Header sanitizado (deletado se forjado pelo cliente) antes de ser re-injetado do token validado. `tenant-context.ts` propaga; `auth.helpers.ts` deriva; guard do api-app consome.
- **`GatewayContextGuard` (api-app):** lê `x-user-name` e popula `req.user.name`. Sem `x-user-name`, campo ausente (sem fallback no guard — fallback fica no use case).
- **`CreateCustomerUseCase` / `UpdateCustomerUseCase`:** injetam `INTERNAL_AUDIT_REPOSITORY`; após o `save` no repositório de clientes, criam `InternalAudit` com `event: 'Cliente criado'|'Cliente atualizado'`, `severity: 'info'`, `actor: input.actorName ?? 'mjv-admin'`, `detail: customer.name`. Bloco try/catch silencioso (auditoria não deve derrubar a operação principal).
- **`CustomersController`:** extrai `actorName` de `req.user?.name` nos handlers `create` e `update`; passa para os use cases. Padrão idêntico ao `MjvAssignmentsController`.
- **Frontend — reload:** `TenantsProvider` expõe `customerMutationCount` (incrementado após chamadas à API em `create` e nos dois branches de `update` com persistência). `InternalMembersDrillIn` observa via `useEffect` e incrementa `auditRefreshKey`, forçando remount de `AuditSectionInternal`.
**Arquivos:** `api-gateway/plugins/auth.helpers.ts`, `api-gateway/plugins/tenant-context.ts`, `api-app/guards/gateway-context.guard.ts`, `api-app/application/customer/create-customer.usecase.ts`, `api-app/application/customer/update-customer.usecase.ts`, `api-app/presentation/admin/customers/customers.controller.ts`, `web/providers/TenantsProvider.tsx`, `web/features/settings/components/InternalMembersDrillIn.tsx`.
**Verificação:** api-gateway 62 ✓, api-app guards 17 ✓, api-app create-customer 4 ✓, web InternalMembersDrillIn 9 ✓.

### D-SC-01 — SubscriptionCycle: campo `createdById` + consultas por usuário MJV (2026-06-05)
**Data:** 2026-06-05
**Contexto:** a entidade `SubscriptionCycle` não registrava quem criou o ciclo, e o repositório não tinha consultas orientadas a usuários MJV (necessárias para views futuras de resumo por consultor).
**Decisões/entregas:**
- **`createdById` nullable** (`String? @map("created_by_id") @db.Uuid`) adicionado ao model `SubscriptionCycle` com relação `createdBy User? (onDelete SetNull)`. Nullable porque ciclos podem ser criados por processos de sistema sem contexto de usuário.
- Relação inversa `createdSubscriptionCycles SubscriptionCycle[]` adicionada ao model `User`.
- Migração `20260605043235_add_subscription_cycle` editada in-place (ainda não aplicada via `migrate deploy`).
- **`findByMjvUserId(mjvUserId)`** adicionado ao repositório: busca todos os ciclos de assinatura de tenants atribuídos a um dado usuário MJV (via `tenant.mjvAssignments.some`).
- **`findMjvUsers(filter: FindMjvUsersFilter)`** adicionado: lista paginada de usuários com `appRole in ['mjv-admin','mjv-member']` que possuam pelo menos um tenant atribuído com ciclos ativos. Retorna `PaginatedMjvUsers { data: MjvUserSummary[]; total }`. Paginação `page`/`limit` com `skip/take`; `total` em paralelo via `Promise.all`.
- Tipos `MjvUserSummary`, `PaginatedMjvUsers`, `FindMjvUsersFilter` declarados **localmente** no domínio `subscription-cycle` (evita dependência cruzada com o domínio `mjv-assignment`).
**Arquivos:** `prisma/schema.prisma`, `prisma/migrations/20260605043235_add_subscription_cycle/migration.sql`, `src/domain/subscription-cycle/subscription-cycle.entity.ts`, `src/domain/subscription-cycle/subscription-cycle.repository.ts`, `src/infrastructure/persistence/prisma-subscription-cycle.repository.ts`.
**Pendente:** rodar `prisma migrate deploy` no banco de runtime (`aira`) antes de usar os novos campos.

### D-ICE-02 — Remoção de `UsageSectionMock` e prop `internalUsage` do OperationsPanel (2026-06-05)
**Data:** 2026-06-05
**Feature:** internos-consumo-endpoint (`.specs/features/internos-consumo-endpoint/`)
**Contexto:** o design original (`.specs/features/internos-consumo-endpoint/design.md`) criou dois containers — `UsageSectionInternal` (hook real) e `UsageSectionMock` (`MOCK_USAGE_ROWS`) — selecionados pela prop `internalUsage` em `OperationsPanel`. Como o endpoint real está implementado e ligado, o container mock deixou de ser necessário.
**Decisão:** simplificação: `UsageSectionMock` removido, `internalUsage` prop removida; `OperationsPanel` usa sempre `UsageSectionInternal` (`{!hideUsage && <UsageSectionInternal />}`). A separação em dois containers havia sido criada para evitar chamada condicional de hook (`rules-of-hooks`) — com a remoção do mock esse constraint desaparece.
**Impacto:** drill-in de Cliente que eventualmente mostrar a seção Consumo passará a chamar `GET /admin/internals/usage` (endpoint global, não tenant-scoped). Aceitável enquanto não existir endpoint por cliente; consumidores que não querem consumo devem passar `hideUsage`.
**Arquivos:** `apps/web/src/features/tenants/components/OperationsPanel.tsx`, `apps/web/src/features/settings/components/InternalMembersDrillIn.tsx`.

### D-SIR-01 — Bug fix: normalização de URL não reconhecia `/settings/internals` (2026-06-05)
**Data:** 2026-06-05
**Feature:** settings-internals-route (`.specs/features/settings-internals-route/`)
**Sintoma:** ao acessar `/settings/internals` diretamente, a tela de Internos podia ser redirecionada para `/settings?tab=dashboard` antes de estabilizar.
**Causa raiz:** o efeito de normalização em `useSettingsNavigation` usa `showDrillIn` como guarda de saída antecipada. `showDrillIn = isMjvAdmin && mjvTeamParam !== null`. No pathname `/settings/internals`, `mjvTeamParam = 'mjv'` depende de `onInternalsRoute`, e `isMjvAdmin` pode resolver como `false` em renders intermediários (mesmo após `AuthGuard` ter passado). Nesses renders `showDrillIn = false`, e o efeito seguia para a lógica de normalização de tabs, que redireciona para o tab default.
**Fix:** adicionada guarda explícita `if (onInternalsRoute) return;` no efeito, imediatamente após a guarda `showDrillIn`. `onInternalsRoute` é derivado de `currentPath === '/settings/internals'` — não depende de role, logo estável desde o primeiro render. `onInternalsRoute` adicionado ao array de dependências do efeito.
**Arquivo:** `apps/web/src/features/settings/hooks/use-settings-navigation.ts`.

### D-PHF-02 — Migração dos hooks CRUD e de detalhe para useFetch (2026-06-06)
**Data:** 2026-06-06
**Feature:** padronizar-hooks-fetching (`.specs/features/padronizar-hooks-fetching/`)
**Branch:** `refactor/padronizar-hooks-crud`
**Contexto:** Após D-PHF-01, os hooks CRUD (`useCustomerMembers`, `useMjvAssignments`) e o hook de detalhe de tenant (`useCustomerOverview`) seguiam com `useState`/`useEffect`/`useCallback` manuais + `apiFetch` direto — débito mapeado em `CONVENTIONS.md`. Esta entrega fecha esse débito para os hooks de detalhe e migra os CRUD para o primitivo `useFetch`.
**Decisões:**
- **`useFetch` estendido (2 melhorias):** aceita `url: string | null` (retorna idle sem fetch) e parâmetro opcional `invalidateKey?: number | string` incluído na dedup key mas não enviado ao endpoint (permite hooks CRUD forçarem re-fetch pós-mutação via incremento de version).
- **`useCustomerOverview` e `useMjvAssignments`:** reescritos com `useFetch` + padrão `{ loadData() }` (espelho de `useAdminDashboard`). URL dinâmica via parâmetro; `null` quando id undefined → sem fetch.
- **`useCustomerMembers`:** usa `useFetch` internamente para o GET; mutations chamam `invalidate()` (incrementa `version` → nova `invalidateKey` → re-fetch). API externa `{ members, loading, invite, updateRole, remove, disable, enable }` preservada — testes existentes (5/5) passam sem alteração.
- **Isolamento de `useCustomerOverview` por rota:** extraído `TenantDrillInContent` de `SettingsView`; hook só é chamado quando o componente está montado (rota `/settings/tenant/:id`). Em `/settings/internals` (isMjvInternal) recebe `undefined` → sem fetch.
**Arquivos:** `apps/web/src/features/admin/hooks/use-fetch.ts`, `apps/web/src/features/admin/hooks/use-customer-overview.ts`, `apps/web/src/features/settings/SettingsView.tsx`, `apps/web/src/features/settings/components/TenantDrillInContent.tsx` (novo), `apps/web/src/features/tenants/hooks/use-mjv-assignments.ts`, `apps/web/src/features/tenants/components/OperationsPanel.tsx`, `apps/web/src/features/tenants/hooks/use-customer-members.ts`.
**Gate:** `pnpm -F web typecheck` ✓ · `pnpm -F web test use-customer-members` 5/5 ✓ · 5 commits atômicos.
**Débito restante:** `useWorkspaces` (CRUD), holdouts em `fetch` nativo (`useEmailScenarios`, `useEmailTemplates`, `PlansProvider`). `*Paginated` inline também pendentes (out of scope desta entrega).

### D-PHF-01 — Padronização dos hooks de data-fetching do web (feature concluída + migração da família filtrada)
**Data:** 2026-06-04
**Feature:** padronizar-hooks-fetching (`.specs/features/padronizar-hooks-fetching/`)
**Contexto:** os hooks de fetch do admin (`features/admin/hooks/*`) eram inconsistentes — `useFetch` com bug de race de token (`hasFetched` ref + deps `[]`), `catch {}` silenciosos e mecânica de effect duplicada por hook. A feature padronizou em torno de dois primitivos: **`useFetch`** (página única simples, load silencioso) e **`useFilteredFetch`** (listas paginadas/filtradas autenticadas — gate `enabled`, race por contador `reqId`, modos replace/`accumulate`, `onError` para toast). Hooks de feature **delegam** a eles.
**Decisões/entregas:**
- **T1–T7 (DONE):** `useFetch` reescrito (deps `[url, accessToken]`, guarda `alive` real, mapper tipado, `setError` sem toast); `useAdminDashboard` validado sobre ele; previews `useGlobalAuditEvents`/`useSystemErrors`/`useOverdueInvoices` migrados; convenção documentada em `CONVENTIONS.md`. `*Paginated` (audit/overdue/system-errors) **intactas**.
- **`useFilteredFetch` consolidado** (commits `893ac43`/`0e4f474`): extraído ao migrar `useTenantsUsage` (replace) e absorvendo o antigo `usePaginatedFetch` (modo `accumulate`). `useSystemErrorsPaginated` já delega (incremental).
- **`useInternalMembers` migrado** (commit `1152860`, SPEC_DEVIATION de T6): em vez de só corrigir o erro, passou a delegar ao `useFilteredFetch` (page/search/role no `useState`; fetch/erro/race no primitivo; `onError` → toast). Removido um `console.log(members)` de debug deixado no working tree antes do commit.
**Débito mapeado (out of scope, em `CONVENTIONS.md`):** `*Paginated` de audit/overdue ainda inline (`loadMore`+`reqIdRef` → migrar ao `accumulate`); CRUD (`useCustomerMembers`/`useMjvAssignments`/`useWorkspaces`); holdouts em `fetch` nativo (`useEmailScenarios`/`useEmailTemplates`/`PlansProvider` — este com `catch` silencioso). Caveat ESLint: chamar hooks dentro de `loadData()` (não-`use*`) é sinalizado por `react-hooks/rules-of-hooks` — runtime OK pela invocação única/ordenada, documentado como dívida.
**Verificação:** suíte web **204 testes** (36 arquivos) verdes, `typecheck` limpo. `use-internal-members` 6/6.

### D-IMJV-01 — Listagem paginada de internos MJV + registro de último acesso (feature concluída: backend + frontend; não commitada)
**Data:** 2026-06-04
**Feature:** listar-internos-mjv (`.specs/features/listar-internos-mjv/`)
**Contexto:** a tela de internos (view `mjv` em `SettingsView`) era 100% mock (`useMjvMembers` → `permissions-mock-data.ts`); o endpoint `GET /admin/mjv-members` existia mas retornava array completo sem paginação/busca/filtro.
**Decisões (usuário):**
- **Evoluir, não duplicar**: endpoint **renomeado** `mjv-members` → **`GET /admin/members/internals`** (proxy `/app/admin/members/internals`). Rename só do contrato público (rota + path no front + DTO); classes `Mjv*` internas mantidas (modelam papéis `mjv-*`).
- **Critério de interno = `appRole` LIKE `mjv-%`** (não por domínio de email). Filtro `role=admin|member` mapeia 1:1 → `mjv-admin`/`mjv-member`. Busca por `name` (contains, `mode:'insensitive'`). Paginação 10/página, envelope `{data,total,page,limit}` (clone do padrão system-errors). `role` inválido → **422** (ValidationError). Query **sem `withTenant`** (internos cruzam tenants, igual ao findAll original). Guard `mjv-admin`.
- **`last_access_at`** (coluna nullable adicionada ao model `User`) gravado no `UserRepository.upsert` (que antes **não atualizava** usuário existente). Como `provision`→`upsert` só rodava no Google One Tap (`/auth/google/verify`), **liguei `provision` também no Google SSO redirect** (`GoogleSsoCallbackUseCase`). **NÃO** no login por senha — esse rejeita emails @mjv.com.br (internos não entram por senha) e `provision` defaultaria `appRole='mjv-member'` (risco de mis-provisão de clientes).
**Frontend:** hook `useInternalMembers` (envelope + page/search/role); wrapper novo `InternalMembersDrillIn` com busca debounced + filtro role + pager **server-side**, reusando `MembersList` (intocado → não quebra tela de clientes/OperationsPanel); mock removido dessa tela (arquivo mantido p/ outros consumidores).
**Verificação:** api-auth 47 ✓, web 189 ✓, escopo api-app 39 ✓ (7 falhas baseline em `vectors`/`document` — L-02/L-07 — não tocadas). 5 testes de integração da rota (200/403/422/filtro/busca) contra Prisma real. **Não commitado** (decisão do usuário); 11 commits atômicos planejados no `tasks.md`.
**Gap conhecido (out of scope):** painel de detalhe da linha (`TenantAssignmentsPanel`) não abre p/ registros reais (ids não batem com mock); ações de membro ficaram fora.

### D-FPV-01 — Feed "Pagamento" (faturas vencidas) ligado a endpoint dedicado (feature concluída: backend + frontend)
**Data:** 2026-06-03
**Feature:** monitoramento-faturas-vencidas (`.specs/features/monitoramento-faturas-vencidas/`)
**Bug de origem:** o feed card "Pagamento" da `UsoGlobalView` (tab=usage) era o único dos 3 feeds ainda 100% mockado no front. A tela dispara `GET /app/admin/customers/usage` (que traz `payment_status` por tenant, `tenant-usage-row.entity.ts:64`), mas o `BillingFeed`/`FullListDrawer` ignoravam isso e renderizavam `MOCK_OVERDUE_INVOICES` via `useOverdueInvoices` (`use-dashboard.ts:47`, mock puro sem fetch). O usuário relatou como "front requisita mas não utiliza"; o `customers/usage` não tem granularidade de fatura (amount/days_overdue/id), daí não servia para o card.
**Decisão (usuário):** novo `GET /admin/overdue-invoices` (só `mjv-admin`) paginado `page`/`limit` (default 1/10, teto 100) → envelope `{ data, total, page, limit }`, ordenado por `daysOverdue` **desc**. **Clone estrutural 1:1 de `system-errors`** (D-MES-01): domain/application/infra/presentation + porta DI `OVERDUE_INVOICE_REPOSITORY` + `MockOverdueInvoiceRepository`. Item camelCase `{ id, tenantId, tenantName, amountBrl, dueDate, daysOverdue }`; **14 itens mockados no backend** (porte de `MOCK_OVERDUE_INVOICES`) — não há model de fatura no Prisma. Mock isolado `// @mock` para troca futura por Prisma sem tocar controller/use-case.
**Frontend:** novo hook `apps/web/src/features/admin/hooks/use-overdue-invoices.ts` (`useOverdueInvoices(limit=100)` API-conectado, `GET /app/admin/overdue-invoices`, `mapOverdueInvoice` camelCase→snake_case); `BillingFeed` (preview 3) e `FullListDrawer > BillingList` repontados pra ele (mesmo padrão de `use-system-errors.ts`/`use-global-audit.ts`). O `useOverdueInvoices` mock antigo em `use-dashboard.ts` ficou intocado (dead code, cleanup deferido — precedent D-MAR-01/D-MES-01).
**Verificação:** branch `feat/overdue-invoices-paginated`. Gates backend: **build ✓**, novos specs **20/20** verdes (4 arquivos), e2e **+7** da rota (401/403/403-mjv-member/paginação/shape/422). Gate frontend: **typecheck limpo**, **test 176** (31 arquivos, +1 mapper). Falhas unit do api-app (7 arquivos em `vectors/*` + 1 assert SQS em `delete-document`) são **baseline pré-existente** (AWS SDK/pgvector/SQS mocks — L-02/L-07), não tocadas. 0 SPEC_DEVIATION. **3 commits atômicos** (`3ca553d` backend, `6c06c1a` frontend, `1ecf2a0` docs). **Sem push** — MR p/ `develop` é decisão do usuário.
**Follow-up (2026-06-03, RN-FPV-005/FPV-09):** o modal "ver todos" do feed Pagamento passou a **paginar 10-em-10**. Backend já suportava `page`/`limit` (sem mudança). Frontend: novo hook `useOverdueInvoicesPaginated(open, pageSize=10)` em `use-overdue-invoices.ts` (busca página 1 ao abrir + `loadMore` acumulativo, com guard de resposta obsoleta via `reqId`); `BillingList` no `FullListDrawer` repontado, com botão "Carregar mais" + contador "X de Y". O `useOverdueInvoices(limit)` de página única segue servindo o preview (`BillingFeed`, limit=3). Gate web: typecheck ✓, test 176 ✓. **Nota:** o "fetch on open" sempre funcionou na branch (Radix Dialog sem `forceMount` → remonta ao abrir); o relato de "não busca" era do estado em `develop` (ainda mock, sem rede). **Ainda não commitado.**

### D-FEED-01 — Drawers "Atividades recentes" e "Erros de sistema" paginam 10-em-10 (paridade com Pagamento)
**Data:** 2026-06-03
**Pedido (usuário):** na tela de monitoramento (`UsoGlobalView`, tab=usage), os 3 feeds mostram preview de 3 itens; ao "ver todos" o de Pagamento já paginava (footer "X de Y" + "Carregar mais"). Replicar o mesmo comportamento nos drawers de **Atividades recentes** e **Erros de sistema**.
**Decisão:** backend dos 3 endpoints já paginava (`page`/`limit` → `{ data, total, page, limit }`, slice `(page-1)*limit` no mock repo) — **zero mudança de backend**. Frontend: dois novos hooks paginados espelhando `useOverdueInvoicesPaginated`:
- `useSystemErrorsPaginated(open, pageSize=10)` em `use-system-errors.ts` (+`SYSTEM_ERRORS_PAGE_SIZE`)
- `useGlobalAuditEventsPaginated(open, pageSize=10)` em `use-global-audit.ts` (+`AUDIT_EVENTS_PAGE_SIZE`)

Ambos: busca página 1 ao montar (drawer só monta quando abre — Radix sem `forceMount`), `loadMore` acumulativo, guard de resposta obsoleta via `reqId`. No `FullListDrawer`, `AuditList`/`SystemErrorsList` repontados para os hooks paginados; extraí `LoadMoreFooter` (footer "X de Y" + "Carregar mais") compartilhado pelos 3 (incl. `BillingList`). Mantida a expansão item-a-item (`ItemList`/`ItemRow`/`ItemRowDetail`). Hooks de página única (`useSystemErrors(3)`/`useGlobalAuditEvents(3)`) seguem servindo os previews. Cobertura: 14 erros + 15 eventos → 2 páginas cada (10 + resto).
**Verificação:** branch `develop`. Gate web: **typecheck ✓**, **vitest 7/7** dos hooks ✓. `eslint` está quebrado no repo inteiro (sem `eslint.config.*`, pré-existente — não-regressão). Specs irmãs atualizadas (MES-09, MAR-09 espelhando FPV-09). Commitado em `b30fa80`.
**Follow-up (2026-06-03):** o badge de contagem dos previews (`BillingFeed`/`SystemErrorsFeed`) mostrava `data.length` (no máx. 3, do preview `limit=3`), não o **total real** do backend (14/15). Fix: os 3 hooks de página única (`useOverdueInvoices`/`useSystemErrors`/`useGlobalAuditEvents`) passaram a expor `total` (do envelope `{ data, total, ... }`), tipo de retorno `MockResourceState<T[]> & { total: number }`; `BillingFeed`/`SystemErrorsFeed` usam `total` no badge. `AuditFeed` não exibe badge — `total` adicionado por simetria (clones). Gate: typecheck ✓, vitest 29 ✓.

### D-MES-01 — Endpoint paginado de Erros de sistema (feature concluída: backend + frontend)
**Data:** 2026-06-03
**Feature:** monitoramento-erros-sistema (`.specs/features/monitoramento-erros-sistema/`)
**Decisão:** Novo `GET /admin/system-errors` (só `mjv-admin`) paginado `page`/`limit` (default 1/10, teto 100) → envelope `{ data, total, page, limit }`, ordenado por `failedAt` desc. Serve o feed "Erros de sistema" da tab=usage (`FailingJobGlobal`). **Clone estrutural 1:1 do `audit-events`** (domain/application/infra/presentation + porta DI `SYSTEM_ERROR_REPOSITORY` + `MockSystemErrorRepository`). **Todos os 6 campos mockados no backend** — não há model de job/erro no Prisma (só Tenant/User/Workspace/WorkspaceMember/Upload/UploadPart/Document/Plan/MjvCustomerAssignment/EmailScenario/EmailMessage). Mock isolado `// @mock` (porte dos 14 itens de `MOCK_FAILING_JOBS`, camelCase) para troca futura por `PrismaSystemErrorRepository` sem tocar controller/use-case.
**Convenção (importante):** segui o **código shippado** do audit-events (`page`/`limit`/`{data,total,page,limit}`), **não** o design original dele (`pageSize`/`items`/`totalPages`) — o audit-events havia registrado SPEC_DEVIATION para alinhar com `tenant-usage` no mesmo screen. `totalPages` derivado no front.
**Frontend (T8/MES-08, concluído):** novo hook `apps/web/src/features/admin/hooks/use-system-errors.ts` (`useFailingJobs` API-conectado, `GET /app/admin/system-errors`, mapeia camelCase→snake_case via `mapSystemError`); `JobsFeed` (preview 3) e `FullListDrawer > JobsList` repontados pra ele (mesmo padrão de `use-global-audit.ts`). O `useFailingJobs` mockado em `use-dashboard.ts` ficou intocado (precedent do audit P2; sem teste de hook — convenção do repo).
**Verificação:** branch `feat/system-errors-paginated`, **8 commits atômicos** (`8c8e1d3`…`d7ce117`). Gates backend: **unit 418** (baseline 398 +20), **e2e 40** (+7 da rota), **build** limpo. Gate frontend: **typecheck** limpo, **test 175** (30 arquivos). 0 SPEC_DEVIATION.
**Nota git:** branch criada sobre `feat/audit-events-paginated`, que carrega WIP não-commitado de `tenant-usage`/`audit-events`-frontend no working tree (não tocado pelos meus commits). **Não foi feito `push` nem MR.**

### D-MAR-01 — "Atividades recorrentes" da tab=usage = feed de auditoria global (spec criada)
**Data:** 2026-06-03
**Feature:** monitoramento-atividades-recentes (`.specs/features/monitoramento-atividades-recentes/spec.md`)
**Decisão:** A "lista de atividades recorrentes" da tela de monitoramento (`tab=usage` → `UsoGlobalView`) foi **confirmada pelo usuário** como o feed **"Atividades recentes"** (auditoria global), não os feeds "Pagamento" (faturas) nem "Erros de sistema" (jobs). Endpoint: `GET /admin/audit-events?page&limit` (paginado 10/página), restrito a `mjv-admin`, item no shape `GlobalAuditEvent` (camelCase).
**Motivo (origem dos dados):** o `schema.prisma` do api-app **não tem** model de auditoria (models: Tenant, User, Workspace, WorkspaceMember, Upload, Document, Plan, MjvCustomerAssignment, EmailScenario, EmailMessage). Os 3 feeds da tela são **100% mockados no frontend** (`MOCK_GLOBAL_AUDIT`/`MOCK_OVERDUE_INVOICES`/`MOCK_FAILING_JOBS` via `use-uso-global.ts`/`use-dashboard.ts`). Logo o novo endpoint serve **dados mockados no backend** (`MockAuditEventRepository`, isolado atrás da porta `AUDIT_EVENT_REPOSITORY`, marcado p/ substituição por Prisma) — conforme pedido "retorne mockado por enquanto".
**Escopo:** Medium — 1 endpoint novo. P1 = backend; P2 = trocar o mock do frontend pelo endpoint.
**Status:** ✅ **P1 + P2 implementados e verificados** (2026-06-03, branch `feat/audit-events-paginated`, 9 commits). Backend T1–T7 `a526d45`…`cb38526`; docs `f3d3a93`; frontend P2 (T8) `9d38afa`. Gate backend: build ✓, **unit 398** (baseline 378 + 20), **e2e 33** (7 novos). Gate web: **test 175** (+2 mapper), **typecheck ✓**. **Contrato alinhado à feature irmã `tenant-usage`** (descoberta no working tree, não-commitada): params `page`+**`limit`** (não `pageSize`), envelope `{ data, total, page, limit }` (sem `totalPages` — derivado no front). Camadas backend: `domain/audit-event/*`, `application/audit-event/*`, `infrastructure/persistence/audit-event/*`, `presentation/admin/audit-events/*` + registro em `app.module.ts`. Frontend: hook novo `apps/web/.../hooks/use-global-audit.ts` (fetch + mapper camelCase→snake_case) consumido por `AuditFeed`/`FullListDrawer`.
**Dívida deixada (cleanup deferido):** o `useGlobalAuditEvents` **mockado** antigo em `apps/web/.../hooks/use-uso-global.ts` virou dead code (consumidores repontados p/ o hook novo). Não removido pois `use-uso-global.ts` tem WIP não-commitada da feature `tenant-usage` — remover quando ela for mergeada. UI de "carregar mais" 10-em-10 no drawer também é follow-up (hoje busca `limit=100`).
**Não dei push** — branch local; MR p/ `develop` (não `main`) é decisão do usuário.

### D-SHT-01 — Internalização dos tipos de `@aira/shared-types` na api-app (feature concluída + deployada)
**Data:** 2026-06-02
**Feature:** internalizar-shared-types-api-app (`.specs/features/internalizar-shared-types-api-app/`)
**Decisão:** A `api-app` deixou de depender de `@aira/shared-types`. Os símbolos consumidos foram movidos para módulos internos: `APP_ROLES`/`AppRole` → `apps/api-app/src/common/roles.ts`; `healthStatusSchema`/`HealthStatus` → `apps/api-app/src/common/health.ts`. Os 4 consumidores (`app.controller.ts`, `common/guards/roles.guard.ts`, `presentation/admin/guards/claims.helpers.ts`, `common/guards/__tests__/roles.guard.spec.ts`) passaram a importar por caminho relativo; a dep foi removida de `apps/api-app/package.json` e do lockfile. **O pacote NÃO foi apagado** — `api-gateway` e `api-auth` seguem consumindo `@aira/shared-types` (intactos).
**Motivo (causa raiz):** `@aira/shared-types` é ESM (`"type":"module"`) com `main`/`types` apontando para o **fonte `.ts` sem build** (`./src/index.ts`, que faz `export * from './schemas/index.js'`). Em runtime no container (api-app é CJS via `nest build`), o `node dist/main.js` quebrava com `ERR_MODULE_NOT_FOUND: .../shared-types/src/schemas/index.js` → pod em **CrashLoopBackOff** (`0/1`). Confirmado nos logs do pod antigo antes do fix.
**Verificação:** api-app `build` ✅, `test` ✅ 348 unit (62 arquivos), grep `@aira/shared-types` em `src` vazio; gateway/auth `typecheck` ✅. Deploy real: imagem ARM64 `aira/api-app:latest`+`:e8ec25b` (digest `sha256:874d8f11…`) buildada/pushada no ECR (`conta-pessoal`/`465004565677`/`us-east-1`) + `rollout restart` → pod `1/1 Running`, log `Nest application successfully started`. 1 commit atômico `e8ec25b` no branch `refactor/api-app-internalize-shared-types` (MR p/ develop pendente).
**Gotcha (deploy):** no `docker buildx ... -t $REPO:latest` a expansão `$REPO:latest` corrompeu a tag para `api-appatest` (o `:l` foi comido) → push falhou com "repository does not exist". Usar **tag literal** (`--tag "…/aira/api-app:latest"`), não `$VAR:latest`.
**Dívida deixada (escopo):** o `apps/api-app/Dockerfile` ainda copia `packages/shared-types/package.json` (cópia de `packages/` em bloco) — inofensivo (não é linkado nem importado), limpeza opcional.

### D-FIX-01 — Correções pós code-review da auth de roles (feature concluída, 1 gate manual pendente)
**Data:** 2026-06-01
**Feature:** auth-roles-keycloak-fixes (`.specs/features/auth-roles-keycloak-fixes/`)
**Decisão:** Corrigir os 10 findings do code-review da `auth-roles-keycloak-nativas`. Principais:
- **Escalonamento (KCF-01):** `callerRole` em `customer-members` passa a derivar do **token** (`primaryAdminRole(req.user.roles)`), não do header `x-app-role` (que o gateway deleta). Fechado.
- **Fonte de roles (KCF-02/#6):** extração lê a **união** `realm_access.roles ∪ resource_access[client].roles` — casa com o token real (azp=`aira-auth`, roles em `realm_access`) e mantém tokens pré-deploy válidos.
- **Client binding (KCF-03):** `azp/aud` validados por **allowlist** configurável (`KEYCLOAK_AZP_ALLOWLIST`, default `aira-auth,nest-app`), não mais `===nest-app`.
- **Issuer (KCF-04):** `iss`/JWKS via `KEYCLOAK_PUBLIC_URL` (alvo realm **`MJV-Aira-dev`**), não o host interno.
- **RS256 (KCF-05)** no `JwtAuthGuard`; **authn global** (`APP_GUARD` + `@Public`) + controllers admin de email protegidos (KCF-07); provisionamento de client role **não-fatal** (KCF-06); secret `nest-app` via env + sem service account (KCF-08); default de role nomeado (KCF-10); sem round-trips redundantes (KCF-11).
**Motivo:** a feature anterior passava nos testes mas **com `jose` mockado** — não funcionava contra o token real (emitido por `aira-auth`, roles em `realm_access`).
**Verificação:** gateway 53, api-app 365 unit + 8 e2e, api-auth 45 — verdes. 11 commits atômicos.
**⚠️ Pendente (você):** **KCF-09 / T11** — introspeccionar um token **real** do `MJV-Aira-dev` (VPN/staging) e confirmar/ajustar `KEYCLOAK_AZP_ALLOWLIST`/realm/issuer. Defaults provisórios até lá. **Não acessível deste ambiente (VPN-only).** Ver também o todo de provisionar client roles no MJV.

### D-KCR-01 — Roles nativas do Keycloak + hardening (feature concluída)
**Data:** 2026-06-01  
**Feature:** auth-roles-keycloak-nativas (spec/design/tasks em `.specs/features/auth-roles-keycloak-nativas/`)  
**Decisão:** Autorização passa a derivar de `resource_access.<client>.roles` (lista nativa), não do atributo custom `app_role`. Client = **`nest-app`**, configurável via `KEYCLOAK_CLIENT_ID` (default `nest-app`) nos 3 serviços. Gateway endurece o `jwtVerify` (RS256 + iss + azp/aud) e higieniza headers de entrada antes de propagar `x-app-roles` (CSV). `api-app` ganha `JwtAuthGuard` (jose/JWKS) que valida o token e popula `req.user.roles`; `AdminRoleGuard` faz match **OR** (401 sem token, 403 sem role). `api-auth` (`ensureUserRole`) atribui a client role do `nest-app` de forma **aditiva** (mantém realm role + atributo `app_role`; nunca DELETE — Keycloak MJV compartilhado). Enum único `AppRole` em `@aira/shared-types`; constante morta `ROLES.ADMIN='admin'` removida.  
**Motivo:** Fecha o escalonamento de privilégio (header forjado) e alinha à referência OIDC. 11/11 requisitos KCR Verified. 10 commits atômicos (77ba86d…cb2a81e).  
**Gotcha (D-5):** access tokens do Keycloak não trazem o client em `aud` (só em `azp`) — validação aceita `azp===client` OU `aud∋client`, tanto no gateway quanto no `JwtAuthGuard`.

### D-KCR-02 — Lições de infra de teste descobertas durante a execução
**Data:** 2026-06-01  
**Feature:** auth-roles-keycloak-nativas  
**Lições (dívida pré-existente, não introduzida por esta feature):**
1. **`pnpm --filter api-app typecheck` é red no baseline** (~75 erros `Cannot find namespace 'vi'` em `__tests__/*.spec.ts`). O gate efetivo do api-app é **lint + test**, não typecheck. `api-app lint` também é red no baseline (43 erros em arquivos não relacionados).
2. **`api-auth` não tem `eslint.config`** — o script `lint` (`eslint .`) quebra. Gate efetivo do api-auth = typecheck + test.
3. **Harness `test/integration` (jest+ts-jest) nunca foi instalado** — está morto. O e2e dos guards admin foi escrito em **vitest** (`vitest.e2e.config.ts` + `test/e2e/`, script `test:e2e`), o runner que de fato funciona no repo. Mocka `jose` e os pacotes AWS-SDK ausentes via `resolve.alias`.
4. **context7 MCP indisponível** no ambiente — as APIs externas (`@fastify/jwt`/`fast-jwt`, `jose`, Keycloak Admin REST) foram confirmadas pelos **types instalados** e docs oficiais (mais preciso para versões pinadas).

### D-ETM-01 — ETM-IT03: código de erro para ID inválido no controller
**Data:** 2026-05-25  
**Feature:** email-template-management  
**Decisão:** O teste ETM-IT03 (POST com ID inválido) retorna `VALIDATION_ERROR`, não `SCENARIO_ID_INVALID`.  
**Motivo:** O DTO Zod (`CreateScenarioSchema`) valida o formato do ID com regex antes de chegar ao domínio. Quando o Zod falha, o controller lança `ValidationError` com code `VALIDATION_ERROR`. O `ScenarioIdInvalidError` (code `SCENARIO_ID_INVALID`) só é lançado se um ID passar o DTO mas falhar na entidade — o que não ocorre porque o DTO é mais restritivo. O spec ETM-IT03 foi ajustado para refletir o comportamento real (422 `VALIDATION_ERROR`).

### D-ETM-02 — Auth nos testes de integração
**Data:** 2026-05-25  
**Feature:** email-template-management  
**Decisão:** Nenhum token de auth necessário nos testes de integração.  
**Motivo:** O `EmailScenariosController` e `EmailMessagesController` não possuem `@UseGuards()` nem guards globais no `AppModule`. Os endpoints são chamados diretamente via SuperTest sem cabeçalho `Authorization`.

### D-KCR-01 — Roles nativas via resource_access + hardening completo (spec)
**Data:** 2026-06-01
**Feature:** auth-roles-keycloak-nativas
**Decisão:** Spec criada a partir do `relatorio-verificacao-roles-keycloak.md` (Rec. #6/§4). Fonte de
roles = `resource_access.<client>.roles` (client roles do nest-app), **não** `realm_access` nem mescla.
Escopo inclui hardening completo: higienizar headers no gateway, allowlist RS256, validar `iss` e
`aud`/`azp`, e **validar JWT no api-app** (401 vs 403). Propagação via header `x-app-roles` (CSV) + guard
OR; mas com JWT validado no api-app o **token vira a fonte autoritativa** (header é compat/tenant).
**Motivo:** Fecha o escalonamento de privilégio (D-ADM-01 vira obsoleta) e alinha com OIDC.
**Restrição:** Keycloak MJV compartilhado — só mudanças aditivas; **não apagar** o mapper `app_role`
([[feedback_keycloak_no_delete]]). Ver `.specs/features/auth-roles-keycloak-nativas/{spec,context}.md`.

## Blockers

### B-RLS-01 — O RLS de `users` é decorativo: a app conecta como DONA da tabela (2026-09-22)
**Impacto:** o isolamento por tenant que `users.tenant_isolation` promete **não existe** em dev. Qualquer consulta que esqueça o `where: { tenantId }` devolve linhas de todos os tenants, e nada no banco avisa. Não bloqueia entrega nenhuma hoje — é achado de **segurança**, medido de passagem pela T0 de `propagacao-da-flag-do-plano`.
**Medido** (RDS dev `airadb`, somente leitura):
```
current_user : airaadmin   rolsuper: False   rolbypassrls: False

tabela                       RLS on   FORCE    owner       owner==app?
mjv_customer_assignments     False    False    airaadmin   True
tenants                      False    False    airaadmin   True
users                        True     False    airaadmin   True

policy users.tenant_isolation  cmd=ALL
       qual=((tenant_id)::text = current_setting('app.tenant_id'::text, true))

-- com app.tenant_id AUSENTE:
SELECT count(*) FROM users                  = 24
SELECT count(DISTINCT tenant_id) FROM users =  8      <- seria 0 se o RLS valesse
```
**Por quê:** no Postgres o **dono** da tabela contorna RLS a menos que `FORCE ROW LEVEL SECURITY` esteja ligado — e não há `FORCE` em migration nenhuma do repo. `airaadmin` é dona das três.
**O repo afirma o contrário em dois lugares**, e os dois enganam quem lê:
- `PrismaService.withTenant`: *"toda query roda com `SET LOCAL app.tenant_id` aplicado, o que **ativa a policy RLS** das tabelas tenant-scoped"*.
- `20260414000000_init/migration.sql`: *"Policy pattern: linhas com tenant_id = current_setting..."*.

O `withTenant` continua valendo como disciplina (e `prisma-invitation.repository` o usa a sério), mas ele é a **única** barreira: a policy atrás dele não segura nada. Metade do `api-app` já não o usa — `prisma-customer-member.repository.findAllByTenant` consulta `prisma.user.findMany({ where: { tenantId } })` direto, e funciona exatamente porque o RLS está inerte.
**Não medido:** homolog e produção. Se lá a role **não** for dona, o RLS acorda — e RLS **filtra** em vez de recusar, então escrita cross-tenant vira **0 linhas com sucesso**, em silêncio. É o risco R-1b da spec, e o motivo do requisito AT5.
**Decidir:** ligar `FORCE ROW LEVEL SECURITY` + role de aplicação não-dona (fecha de verdade, e exige revisar todo caminho que hoje consulta sem `withTenant`), ou assumir que o isolamento é só de aplicação e **corrigir os dois comentários** que afirmam o contrário. Fazer nada é manter uma defesa que existe só no texto.

### B-SONAR-01 — Buildspec do CodeBuild `FRONTEND` não é alterável pela conta de desenvolvimento (2026-07-29)
**Impacto:** o deploy do front **continua parado** e a cobertura **continua sendo publicada como 0,0%**, apesar de toda a onda 1 do quality gate já estar em `homolog`. É o único item no caminho crítico.
**Por quê:** o buildspec é **inline na definição do projeto CodeBuild** (`source.type = CODEPIPELINE`, `source.buildspec` com o YAML embutido) — não existe `buildspec.yml` no monorepo, então nenhum commit o altera.
**Tentativa real de aplicação (não é suposição):**
```
aws codebuild update-project --name FRONTEND --region us-east-1 --source file://source-novo.json

AccessDeniedException: User: arn:aws:sts::546494700342:assumed-role/
AWSReservedSSO_AIRA-DEV_4bfe24fde1476427/diogo.miranda@mjv.com.br is not authorized to
perform: codebuild:UpdateProject on resource:
arn:aws:codebuild:us-east-1:546494700342:project/FRONTEND because no identity-based
policy allows the codebuild:UpdateProject action
```
**Confirmado por segunda via** (`iam:simulate-principal-policy` na role `AWSReservedSSO_AIRA-DEV_4bfe24fde1476427`):

| Ação | Decisão |
|---|---|
| `codebuild:UpdateProject` | `implicitDeny` |
| `codebuild:StartBuild` | `implicitDeny` |
| `codepipeline:StartPipelineExecution` | `implicitDeny` |

**Alternativas descartadas pela mesma simulação:** `StartBuild --buildspec-override` aplicaria o patch numa execução avulsa sem tocar no projeto, mas a ação é negada; disparar o pipeline manualmente também.
**Desbloqueio:** conceder `codebuild:UpdateProject` sobre `arn:aws:codebuild:us-east-1:546494700342:project/FRONTEND`, **ou** alguém com esse acesso aplicar `.specs/features/sonar-quality-gate-conditions/buildspec.patch.yml` pelo console.
**Escopo real da mudança** (conferido por diff de comandos contra o buildspec vigente): 2 comandos acrescentados (`echo` + `pnpm run test:coverage`) e 1 linha do `sonar-scanner` trocada. Nenhum outro comando é tocado.
**Status:** 🔴 Bloqueado por permissão — patch pronto e validado sob Node 20.20.2

### B-FRONT-01 — Pipeline `FRONTEND` deixou de ser disparado pelo push em `homolog` (2026-07-24)
**Impacto:** 40 commits / 235 arquivos de `apps/web` (toda a integração AI Squad) estão em `homolog` e **não chegam em dev**.
**Estado:** o caminho de publicação **existe e está íntegro** (ver I-FRONT-01) — o pipeline só não é acionado. Última execução bem-sucedida em 13/07 (MR !210); **perdeu os pushes de 17/07 (MR !215) e 24/07 (MR !217)**.
**O que já foi descartado como causa:**
- Definição do pipeline: idêntica à dos 5 backends (mesmo repo, branch `homolog`, mesma connection, `DetectChanges=false`) e **inalterada desde 2026-06-15**.
- Webhook do GitLab: existe **um único** hook de CodeConnections no projeto (id 206, `alert_status=executable`, `push_events=true`, todas as branches) — compartilhado pelos 6 pipelines. Ele entregou o evento: 5 pipelines dispararam às 12:46:04, o FRONTEND não.
- Transições de estágio: todas `enabled`; última execução verde ponta a ponta.
- CloudTrail: nenhum `UpdatePipeline` no período, e `StartPipelineExecution` não aparece (partidas por webhook são internas do serviço, não geram evento de API) — essa via não decide a questão.
**Causa da não-partida: ainda não determinada.**
**Desbloqueio imediato:** disparar o pipeline manualmente (`StartPipelineExecution` no `FRONTEND`) — **negado ao papel SSO atual**, que é read-only (ver [[project_inspector_ecr_cve_remediation]]). Precisa de alguém com permissão de escrita em CodePipeline, ou do botão "Release change" no console por um usuário com esse acesso.
**Risco na próxima execução:** o buildspec fixa `corepack prepare pnpm@9.12.0`, mas o `package.json` da raiz em `homolog` declara `packageManager: pnpm@9.15.9` (commit `4042d4ae`). O corepack honra o campo do `package.json` — divergência a observar no primeiro build.

**✅ RESOLVIDO 2026-07-29 — a premissa estava errada: o pipeline DISPARA; o build é que FALHA.**
A investigação de 24/07 procurou a causa no acionamento e nunca leu o log do CodeBuild. Lendo:

```
ERROR: QUALITY GATE STATUS: FAILED - .../dashboard?id=Aira-Platform-Dev-Frontend
Phase complete: BUILD State: FAILED
... Error while executing command: cp -a dist $CODEBUILD_SRC_DIR_devops
```

O buildspec do CodeBuild `FRONTEND` roda `sonar-scanner` com `-Dsonar.qualitygate.wait=true`
na fase `build`. Com o quality gate em ERROR o scanner sai com status 1 e derruba a fase
**antes** do `pnpm run build` — o `dist/` nunca é gerado, e o `cp -a dist` do `post_build`
falha em seguida. O `cp` não é a causa; é a segunda vítima.

Últimos builds (`aws codebuild list-builds-for-project --project-name FRONTEND`):
`29/07 13:25 FAILED` · `29/07 13:20 FAILED` · `28/07 19:46 FAILED` · `28/07 19:41 FAILED`.

**Correção:** onda 1 da spec `.specs/features/sonar-quality-gate-conditions/` — remove a flag
`qualitygate.wait` (com retorno previsto para o fim da onda 2) e faz o buildspec rodar os
testes com cobertura antes do scanner. ⚠️ O buildspec é **inline na definição do CodeBuild**,
não é arquivo do repositório: aplicar exige `codebuild:UpdateProject`. Patch pronto em
`.specs/features/sonar-quality-gate-conditions/buildspec.patch.yml`.

**Status:** ✅ Causa determinada e correção especificada — aplicação do buildspec pendente de DevOps

## Incidents

### I-PERS-01 — 8 personas perdidas na geração: NUL do LLM + grupo apagado em voo (2026-08-19)

**Onde:** `apps/api-personas-sinteticas-quali`, AIRA-DEV (546494700342), 17:21–17:34 BRT.
Log group `AiraPlatformDevStack-...PersonasLogGroupFE40012A-MuVVYzX4wnlt`, task `8d716557…`.

**Como apareceu:** relato de "diversos erros" sem sintoma HTTP. Não havia nenhum: **zero 4xx/5xx
no ALB**, zero restart de task, todas as 124 respostas do serviço na janela foram 200/201/204. Os
8 erros só existem como `WARNING` no log, porque o `except Exception` de `_worker_persona`
(`persona_generation.py:289`) os converte em evento SSE e o stream fecha com 200.

**Duas causas raiz distintas (medidas):**

1. **`CharacterNotInRepertoireError` (1×, 17:21:10)** — byte `\x00` gerado pelo LLM chega cru ao
   Postgres. **Não vem de `dados`**: `_dumps` (`mappers.py:36`) usa `json.dumps`, que escapa
   `\x00` como `\u0000` (verificado executando). Vem das colunas de texto puro do mesmo INSERT,
   `prompt_simulacao` acima de tudo, atribuídas sem passar por JSON.
2. **`ForeignKeyViolationError` (7×, 17:31:36–17:33:53)** — corrida entre `DELETE
   /personas/grupos/{id}` (17:30:21, 204) e os workers do lote de 12 iniciado às 17:27:07. Cinco
   personas já tinham persistido; as sete restantes terminaram a geração e inseriram contra um
   `grupo_id` que não existia mais. **Cada uma queimou 129–150 s de LLM antes de descobrir.**

**Sintoma para o usuário:** a UI recebeu, por persona, a string crua da exceção —
`⚠️ Erro na persona Edson Martins: (sqlalchemy.dialects.postgresql.asyncpg.IntegrityError) <class 'asyncpg.excepti`
(`persona_generation.py:300` monta a mensagem com `str(e)[:80]`). E ao fim o stream **ainda**
emitiu `tipo: "concluido"` com `"5 personas geradas com sucesso!"`.

**Lição de método:** incidente que só vive em `WARNING` de aplicação é invisível para métrica de
infra. Procurar 5xx/restart/UnHealthyHost teria concluído "nada aconteceu".

**Spec da correção:** `.specs/features/personas-geracao-persistencia-resiliente/spec.md`.

**Estado (2026-08-20):** o defeito do NUL está corrigido — **!411 MERGEADA em develop**, **!412 develop→homolog ABERTA** (`fix/personas-saneamento-nul`, T1–T3 + teste de briefing real; gate 396/83/0). A corrida do grupo excluído em voo — 7 das 8 falhas — segue **pendente**, T4–T11.

### I-WEB-01 — Upload de conhecimento conclui e **nada acontece** na UI (2026-07-30)

**Onde:** `apps/web/src/features/workspaces/hooks/use-knowledge-uploads.ts:120-145` e `:187-198`.
**Como apareceu:** achado colateral da fase 1c da spec `sonar-overall-conditions` — um sub-agente
escreveu teste de caracterização antes de refatorar e **4 dos testes "corretos" falharam contra o
código original**. Em vez de ajustar o teste, investigou.

**Causa raiz (medida, não inferida):** `onComplete` e `retryUpload` decidem lendo variável mutada
**dentro** do updater de `setUploadRows` (`stillActive` / `rowToRetry`). Sondagem direta do React
19.2.5 nesta suíte devolveu `[true, false, false, false, false]` para 5 atualizações seguidas: o
updater só roda de forma **síncrona na primeira** atualização de estado após a montagem. Como a
linha de upload só existe **depois** de uma atualização, na prática:

- `stillActive` é **sempre false** → o toast de sucesso, o registro em `uploadedSources`, o
  `onUploadComplete` e a auto-remoção da linha **nunca executam**
- `rowToRetry` é **sempre undefined** → o botão de reenvio **não reenvia**

**Sintoma para o usuário:** o upload termina, a barra chega ao fim, e a linha fica parada na lista
para sempre; o arquivo nunca é registrado como fonte de conhecimento e o "tentar de novo" não faz
nada.

**Por que NÃO foi corrigido junto:** a tarefa era `S2004` (aninhamento). Corrigir mudaria
comportamento observável no meio de uma refatoração, contra o guardrail de escopo. Os testes novos
**fixam o comportamento errado atual**, com comentário no arquivo instruindo a inverter as
asserções quando o bug for corrigido — sem isso não haveria rede para a refatoração.

**Correção natural:** ler o estado por `ref` ou mover o efeito para fora do updater.
**Status:** 🔴 Aberto — diagnosticado, com teste que o documenta; correção não iniciada

### I-SQUAD-01 — Deploy do `API-SQUAD` falha: app nova escuta 5803, ECS/ALB checam 5802 (2026-07-24)
**Onde:** CodePipeline `API-SQUAD`, estágio `deploy` (ECS `Aira-Cluster`/`AIRA-SQUAD-SERVICE`).
**Erro do pipeline:** `The old deployment was still in status 'Active' after the deployment timeout. The configured timeout for this action is 30 minutes.` → ação `Failed`. Source e Build passaram; **só o deploy quebrou.**
**Sintoma no ECS:** deployment PRIMARY (task def `…AiraSquad…:4`) preso em `rolloutState=IN_PROGRESS`; task nova sobe, registra no target group, é marcada `unhealthy` e drena — ciclo de ~6 min. Circuit breaker **desligado** (`enable=false`) ⇒ não faz rollback sozinho; o serviço fica em loop indefinido mantendo a task antiga (`:2`) viva ao lado.
**Causa raiz (confirmada por log + código):**
- A app nova (Crew Engine, FastAPI/uvicorn) **inicia com sucesso** — `Application startup complete`, `provider=ollama db=postgresql (…/airadb, schema=crew)` — e escuta em **`http://0.0.0.0:5803`** (`apps/api-ai-squad/src/config.py:39` `API_PORT` default 5803; `Dockerfile:34` `EXPOSE 5803`, comentário "alinhada ao gateway/ALB").
- Mas a **task definition** (`:4` e `:2`) mapeia `containerPort=5802`, e o **target group** `AiraPl-Squad-FWYTL1OUEUZY` faz health check `GET /health` na `traffic-port=5802` (matcher 200, unhealthy threshold 10 × 120s).
- Nada escuta na 5802 na task nova ⇒ `Target.FailedHealthChecks` ("Health checks failed") ⇒ deployment nunca atinge steady state ⇒ pipeline estoura 30 min.
**Não é o problema:** (a) boot da app — sobe limpo, conecta no RDS schema `crew`; (b) health check do *container* — é um `echo "health check"` falso na task def, sempre passa, por isso o ECS reporta `HEALTHY` enganosamente; o gate real é o ALB; (c) a rota existe — `apps/api-ai-squad/src/routes/health.py:8` serve `/health` (e `/squad/health`), só que na porta errada.
**Diagnóstico de porta — a intenção do código era 5803 em tudo:** app + Dockerfile foram movidos p/ 5803; o gateway usa `API_AI_SQUAD_URL` → ALB (`apps/api-gateway/src/config/env.ts:11` default `:5803`). Ficaram **desatualizados no 5802**: a task def (containerPort) e o target group (porta de tráfego + health check). O ALB encaminha na 5802 → mesmo que o health passasse, o tráfego não chegaria na app.
**Fix correto (alinhar infra ao código, não o contrário):** na `AiraPlatformDevStack` — `containerPort` da task def `AiraSquad` **5802→5803**, `loadBalancer.containerPort` do serviço **→5803**, e o target group `AiraPl-Squad-FWYTL1OUEUZY` (porta de tráfego + `HealthCheckPort`) **→5803**. Depois `ecs:UpdateService`/novo deployment.
**Não executável com o acesso atual:** exige `ecs:RegisterTaskDefinition`+`UpdateService` e `elbv2:Modify*` — o papel SSO `AWSReservedSSO_AIRA-DEV` é read-only (ver [[project_inspector_ecr_cve_remediation]], I-GW-01). O stack é CDK-managed mas o CDK **não descreve esta conta** (ver [[project_ecs_runtime_real]]) ⇒ correção manual no console por quem tiver escrita, ou ajuste do CDK real (fora deste repo). **Descartado o atalho de forçar a app p/ 5802 via secret:** `config.py` lê `os.getenv("API_PORT")`, e não há garantia de que uma chave `API_PORT` no `dev/aira/app` chegue ao `os.environ` do processo Python — além de contrariar a intenção declarada no Dockerfile.
**Observação:** a task antiga `:2` que hoje segura o target group `healthy` é um **Apache httpd** servindo `/health`→200 na 5802 (stub, não a app Python) — bate com [[project_api_ai_squad_dev_deploy_gap]] ("dev roda a imagem ANTIGA na 5802").
**Status:** 🔴 Aberto — bloqueado por permissão de infra

### I-FRONT-01 — Frontend em dev serve build de 13/07: serviço saudável, conteúdo obsoleto (2026-07-24)
**Serviço:** front (ECS `AIRA-FRONT-SERVICE`, `Aira-Cluster`)
**Sintoma relatado:** "inúmeras alterações no frontend" não aparecem em dev.
**O que a saúde do serviço mostra:** tudo verde — `status=ACTIVE`, `desired=1 / running=1 / pending=0`, `rolloutState=COMPLETED`, `failedTasks=0`, task `HEALTHY`, alvo do target group `AiraPl-Front-KXILMWA6XIDZ` `healthy`, eventos = só `has reached a steady state` a cada ~6h. **Não há falha de saúde a diagnosticar.**
**Causa raiz:** a imagem nunca foi republicada. Evidência por digest:
- Task rodando desde `2026-07-17T14:06:40-03:00`, container com digest `sha256:d0e545d7…ccdb37`.
- A tag `repo:frontend` no ECR aponta para **o mesmo digest**, com `imagePushedAt = 2026-07-13T19:09:04-03:00`.
- Logo: **não existe imagem mais nova no ECR.** Forçar `force-new-deployment` puxaria o mesmo digest e não mudaria nada.
**Confirmação no bundle servido:** `https://aira-plataform.mjvmobile.com.br/assets/index-BZrcpnmY.js` (1,9 MB) não contém nenhuma das strings introduzidas depois do build: `squad/catalog` (0), `squad/teams` (0), `sessions/analyze` (0), `CREW_ENGINE` (0).
**Por que a subida de 24/07 não pegou o front:** o pipeline `FRONTEND` simplesmente não foi disparado pelo push em `homolog` — ver B-FRONT-01. **Não é falta de caminho de build.**

**O caminho de publicação do front (mapeado em 2026-07-24 — corrige suposições anteriores):**

O CI real **não é o `.gitlab-ci.yml`** (que declara só 5 serviços de backend, só roda em `main`, mira EKS `aira-staging` na conta `465004565677` e tem 1 único pipeline no histórico, falho, de ~3 meses atrás — está morto). O CI real é **AWS CodePipeline** na conta `546494700342`, com 6 pipelines: `API-APP`, `API-AUTH`, `API-GATEWAY`, `API-PERSONAS`, `API-SQUAD`, `FRONTEND`.

Pipeline `FRONTEND`, três estágios:
1. **Source — duas fontes:**
   - `Source`: CodeStarSourceConnection → **`mjv-aira/aira-plataform`, branch `homolog`** (connection `Gitlab`, provider `GitLabSelfManaged`, host `gitlabmjvc-82de7979`). **É este monorepo.**
   - `devops`: **S3 `s3://devops-aira/devops.zip`** (`PollForSourceChanges=true`), 967 bytes, versionado, última alteração **2026-06-14**. **O zip contém exatamente dois arquivos: `Dockerfile` e `vhost.conf`.** É aqui que vive o Dockerfile do front — não em outro repositório git.
2. **Build** — CodeBuild `FRONTEND` (`amazonlinux-x86_64-standard:6.0`, privileged), env `REPO=repo`, `IMAGE=frontend`, `CONTAINER_SERVICE=ApplicationServiceContainerFront`. Buildspec: `corepack prepare pnpm@9.12.0` → `pnpm install --frozen-lockfile=false` na raiz → `cd apps/web` → **gera `.env.production` no próprio buildspec** (`VITE_API_URL=https://aira-plataform-gateway.mjvmobile.com.br/api`, `VITE_GOOGLE_CLIENT_ID=485694262172-…`) → `pnpm run build` → `cp -a dist $CODEBUILD_SRC_DIR_devops` → `docker build` no diretório do zip → push `repo:frontend`.
3. **deploy** — ECS, `Aira-Cluster` / `AIRA-FRONT-SERVICE`.

Conteúdo do `devops.zip` (bate exatamente com o `docker history` da imagem no ECR):
- `Dockerfile`: `FROM httpd:2.4-alpine`, `sed` habilitando `mod_rewrite`, `COPY ./vhost.conf`, `COPY ./dist/ /usr/local/apache2/htdocs/`, `EXPOSE 80`.
- `vhost.conf`: `ServerName aira-plataform.mjvmobile.com.br/`, `DocumentRoot /usr/local/apache2/htdocs`, RewriteRule de SPA (fallback para `/index.html`).

**Correções ao que se supunha antes:** (a) o Dockerfile **não** está em outro repositório GitLab — está no zip do S3; (b) o front **é** buildado a partir deste monorepo (`apps/web`, branch `homolog`) — só o empacotamento httpd vem de fora; (c) `apps/web/Dockerfile` (Vite dev server) segue irrelevante para produção, e o aviso nas suas linhas 4-9 está certo no efeito mas errado na localização da fonte; (d) `infra/cdk/lib/pipeline-construct.ts` continua sem descrever nada disto.

**Achado colateral:** `api-auth` teve imagem nova no ECR em 24/07 12:48, mas o `AIRA-AUTH-SERVICE` roda deployment de **02/07** — o pipeline `API-AUTH` ficou `InProgress` por mais de 25 min. Investigar separadamente.
**Status:** 🔴 Não resolvido — ver B-FRONT-01

### I-GW-01 — api-gateway crash-loop em produção: `Error: missing public key` (2026-06-16)
**Serviço:** api-gateway (ECS `AIRA-GATEWAY-SERVICE`)
**Sintoma:** `{"level":"fatal","service":"api-gateway","err":"Error: missing public key"}` — serviço em crash-loop.
**Causa raiz:** O secret `dev/aira/app` não continha `AUTH_JWT_PUBLIC_KEY`, `JWT_PRIVATE_KEY`, `JWT_PUBLIC_KEY`, `JWT_ISSUER` nem `AUTH_ISSUER`. A api-gateway registra `@fastify/jwt` com `secret: { public: '' }` (default) → lança no startup.
**Fix aplicado (sem CDK):**
1. Gerado par RSA-2048 com `openssl genrsa`
2. Adicionado ao secret `dev/aira/app` (versão `18d0ca7f-3ede-4858-9720-6ec8fa647d82`): `JWT_PRIVATE_KEY`, `JWT_PUBLIC_KEY`, `AUTH_JWT_PUBLIC_KEY`, `JWT_ISSUER=https://aira-plataform.mjvmobile.com.br/api/auth`, `AUTH_ISSUER=https://aira-plataform.mjvmobile.com.br/api/auth`, `JWT_AUDIENCE=aira-app`, `AUTH_AUDIENCE=aira-app`.
3. ECS reiniciou a task automaticamente (crash-loop → nova task `b95756cd` leu o secret atualizado → RUNNING+HEALTHY, health check 200).
**Melhoria defensiva:** `AUTH_JWT_PUBLIC_KEY` agora é `.refine()` obrigatória em produção em `apps/api-gateway/src/config/env.ts` — falha com mensagem clara no próximo boot se ausente.
**Gap IAM identificado:** role `AWSReservedSSO_AIRA-DEV` não tem `ecs:UpdateService` nem `ecs:StopTask` — o restart manual não foi possível via CLI (dependeu do crash-loop automático do ECS).
**Status:** ✅ Resolvido

## Lessons Learned

### L-PLANOZERO — Inverter o default de uma leitura ("ausente = tudo" → "ausente = nada") é mudança de DADO, não só de regra
**Data:** 2026-09-28 (quick 028 — seed sem plano padrão)
**Regra:** quando uma leitura passa a tratar *ausência* como **negação**, todo dado que já
existia sem aquela chave vira um usuário sem acesso — silenciosamente e de uma vez. A mudança
não é completa enquanto não se responde **quem no banco está sem a chave hoje**, incluindo as
linhas que nenhum seed cria.

**Como isso mordeu:** a D-1 de `sidebar-menus-pelo-plano` (24/09/2026) trocou "cliente sem plano
é cliente sem teto" por `TETO_ZERO` — sem plano, nenhuma tool. A regra está certa e é
defensável. Só que **nenhum tenant tinha plano e `plans` estava vazia**: o `seed.ts` nunca
semeou plano, e o tenant que o time de fato usa (`mjv.com.br`) nem passa pelo seed — nasce no
primeiro login SSO (`user.repository.ts:56`), num `create: { name, slug }` sem `planId`. Efeito:
**todo ambiente nascia morto** no instante em que alguém selecionava um cliente, com as três
tools sumindo da sidebar e `/canvas/studio` respondendo "AI Squads desativados pelo admin".

**O que fez o diagnóstico custar caro:** o painel do admin mostrava a tool **ligada**. Ele lê o
`tools_enabled` do cliente (`NULL` → `DEFAULT_TOOLS_ENABLED`, todas `true`) — o nível 1, que
**deixou de decidir** a leitura para `mjv-*` na mesma D-9. Painel e produto passaram a olhar
níveis diferentes e a tela não conta isso. Uma tela que exibe um nível que não decide mais nada
não é neutra: ela **desmente** o sintoma e manda o investigador para o lado errado.

**Como fazer:** ao inverter um default de leitura, feche três frentes na mesma entrega — (1) o
`SELECT` que conta quem fica sem a chave (aqui bastava `SELECT count(*) FROM plans` = 0);
(2) o seed, incluindo as linhas criadas em RUNTIME, não só as que o seed cria; (3) a tela que
exibia o nível antigo, que precisa passar a mostrar o que decide — ou dizer que não decide mais.

### L-CONC — Especificação NÃO é o mesmo que asserção correta: derive a aritmética antes de fixar a expectativa
**Data:** 2026-09-11 (T8 de `convite-por-link-de-aceite`)
**Regra:** num teste de concorrência, o que a task **manda** proteger e o que o código **precisa**
proteger são duas afirmações diferentes. Escrever o teste a partir da primeira produz um teste que
passa contra código errado e **falha contra código certo** — e o instinto, quando ele fica vermelho, é
consertar o código.

**Como isso mordeu:** a task mandava contar assentos dentro da transação do aceite "senão fica janela
para dois aceites no mesmo assento". Escrevi um `pg_advisory_xact_lock` por tenant para fechá-la, e o
primeiro teste afirmava que sem o lock o teto seria furado. **A janela não existe.** O aceite converte
um convite pendente — que **já reserva** assento — num usuário ativo, 1 para 1, então o consumo nunca
sobe: o aceite é **neutro em assento**. Cada transação exclui o próprio convite da contagem (o CAS vem
antes) e inclui o do outro, e a soma do par é a mesma dos dois pendentes iniciais. O lock foi removido
— e não era só supérfluo: serializaria uma rota **pública e sem sessão**, oferecendo de graça uma fila
para qualquer um encher.

**Como fazer:** antes de escrever o `Promise.all`, escreva a conta — quem entra e quem sai de cada
conjunto, em cada passo da transação. Se a conta fecha sozinha, o teste que sobra é o que **fixa a
invariante** ("o par de aceites concorrentes não altera o total"), não o que prova a proteção. E se a
proteção some, o comentário precisa explicar **por que ela não é necessária**, senão o próximo leitor
a recoloca.

### L-UNIAO — "varrer as DUAS coleções" não é concatenar as duas
**Data:** 2026-08-25 (quick 018 — chips "Usado por" repetidos)
**Regra:** quando seed e corpus modelam as MESMAS entidades, uma união derivada precisa unificar
por **id** antes de projetar o rótulo. Concatenar rende uma entrada por coleção para a mesma
entidade — e o duplo NÃO é óbvio na tela, porque as duas coleções costumam batizar a entidade
diferente (aqui: `squad-opportunity-committee` é "Ranking de oportunidades" no seed e "Comitê de
Oportunidades" no corpus), então o defeito lê como "dois times distintos", não como repetição.

**Como isso mordeu:** `knowledgeUsedBy` (`LibraryView.tsx`) fazia `[...squads, ...librarySquads]`.
O lado dos perfis já estava certo — `squadExpertPool` unifica num `Map` — e o comentário ao lado
até explicava POR QUE varrer as duas; o que faltava era a disciplina de unificar. Um comentário
que justifica a fonte não garante que a combinação esteja correta.

**Regra de projeção:** o nome vem do **corpus** (fonte de verdade, e é o que a aba Squads exibe),
inserido por último no `Map`. E o rótulo final vai deduplicado: ele é a `key` do `.map` no
`KnowledgeDocPanel`, então nomes iguais de entidades distintas dariam duplicate key no React.

### L-ZODBOOL — `z.coerce.boolean()` em variável de ambiente é sempre bug
**Data:** 2026-08-12 (D-CAPTCHA-02)
**Regra:** `z.coerce.boolean()` é `Boolean(string)`. Toda string não-vazia vira `true` — incluindo
`"false"` e `"0"`. Em env var isso inverte a semântica: a flag fica presa ligada e a única forma de
desligar é a string **vazia**, que ninguém escreve. Pior: falha **em silêncio**, e o comentário ao
lado costuma documentar o comportamento pretendido, não o real.

**Como isso mordeu:** o `.env.example` do repo distribui `RECAPTCHA_ENABLED=false` para dev local.
Quem seguia a documentação continuava com o captcha ligado e via `422 CAPTCHA_FAILED` sem pista.

**Prova rápida** (vale para qualquer schema suspeito):
```bash
node -e "const{z}=require('zod');const S=z.object({F:z.coerce.boolean().default(true)});
for(const v of ['false','0','true','']) console.log(JSON.stringify(v),'->',S.parse({F:v}).F)"
# "false" -> true   "0" -> true   "true" -> true   "" -> false
```

**Ocorrências restantes no monorepo** (medidas 2026-08-12, ainda **não** corrigidas):
- `apps/api-auth/src/config/env.ts` — `COOKIE_SECURE` (default `false`): `COOKIE_SECURE=false` vira
  `true` e o cookie ganha `Secure` sobre http local. Hoje não morde porque a chave não está no `.env`.
- `apps/api-app/src/presentation/admin/customers/dto/list-tenant-usage.dto.ts:10` — `onlyIssues`:
  `?onlyIssues=false` vira `true` no filtro de admin.

**Ao testar env schema:** teste pela SOURCE (`loadEnv()` lendo `process.env`), não por um helper
exportado só para o teste — é a coerção do schema real que precisa estar sob asserção.

---

### L-PORTE-FORK — Porte entre repos irmãos: o comentário herdado mente e a rota errada falha calada
**Data:** 2026-08-12 (D-DFEB-01, feature perfil-demo-febraban)
**Contexto:** 5 arquivos portados de `aira-demo-febraban` para `apps/web`. Os repos têm ancestral
comum, então os arquivos "parecem" compatíveis — e é aí que está o risco.

**Duas classes de armadilha, ambas reais nesta entrega:**

1. **Cabeçalho herdado vira afirmação falsa.** 4 dos 5 arquivos traziam comentários verdadeiros lá e
   falsos aqui: `challenge-suggestions.ts` mandava rodar um teste de roteamento contra
   `select-squad.ts` (não existe neste repo — a triagem é do backend); `PillToggleGroup.tsx`
   declarava consolidar 3 call-sites que aqui seguem com markup próprio; `ThemeToggle.tsx` dizia ter
   substituído o submenu "Tema" do `UserMenu`, que aqui continua existindo. **Copiar o cabeçalho
   intacto planta instrução falsa no repo** — o próximo engenheiro segue a instrução e se perde.
2. **Divergência de rota falha em SILÊNCIO.** A origem navega para `/canvas/squads/*`; aqui as rotas
   registradas são `/canvas/library/*`. Não há erro de tipo, exceção nem log: cai no catch-all do
   `App.tsx` e devolve o usuário para `/`. Conserto: derivar o path da fonte única
   (`LIBRARY_TABS`), nunca de literal.

**Regra:** ao portar, tratar todo comentário como afirmação a ser **verificada contra o repo alvo**,
e todo identificador/rota importado como possivelmente inexistente. Um `grep` do símbolo no alvo
antes de copiar custa segundos.

---

### L-WEBGATE — O gate de 5 s do `apps/web` produz falha que parece regressão
**Data:** 2026-08-12
**Sintoma:** `pnpm test` no `apps/web` falha 4–6 testes em `CreateTenantModal`,
`CreateWorkspaceModal` e `CreateScenarioDialog` com `Test timed out in 5000ms`; alguns testes do
mesmo arquivo caem em cascata com falha de **asserção** (estado vazado do que estourou), o que faz
parecer bug de lógica.

**Causa:** `pnpm test` é `vitest run` puro (timeout padrão 5 s) e esses arquivos usam `userEvent`,
que é lento sob carga. O `test:coverage` — o que o CI roda — já traz `--testTimeout=30000` e não vê
essas falhas. Só o gate local vê.

**Gate confiável:** `npx vitest run --testTimeout=30000` → 256 arquivos / 2886 testes, verde.

**Como não perder tempo:** antes de culpar a própria mudança, rode os arquivos suspeitos isolados
(passam) e/ou `git stash` + suíte completa. Se falhar sem as suas mudanças, é ambiente. Foi assim
que se descartou regressão nesta entrega.

---

### L-SONARSQD — `requirements-dev.txt` do `api-ai-squad` era LETRA MORTA (e o venv nunca atualizava)
**Data:** 2026-07-30 (feature sonar-local-api-ai-squad, D-SONARSQD-01)
**Sintoma que apareceria:** `pytest: error: unrecognized arguments: --cov` — mas a lição é maior que
o `pytest-cov`.
**Causas (duas, que se somavam):**
1. `grep -rn "requirements-dev"` sobre todo `.mjs`/`Dockerfile`/`.yml`/`.sh` do repositório dava
   **zero** ocorrências: o arquivo declarava `pytest` e `pytest-asyncio` e **nada o lia**;
2. `scripts/venv-utils.mjs:31` fazia `if (existsSync(python)) return;` — early-return: venv que já
   existe **nunca** recebe dependência nova. E quando criava o venv, instalava só
   `requirements.txt`, que **não contém pytest**.

**Consequência real:** em máquina limpa `pnpm --filter api-ai-squad test` criava um venv sem pytest
e a suíte não rodava. A máquina de desenvolvimento só funcionava porque alguém instalou o pytest à
mão em algum momento. Acrescentar dependência ao `requirements-dev.txt` a instalaria em **zero**
máquinas.

**Regra:** ao declarar dependência de desenvolvimento em serviço Python deste monorepo, **provar
que ela chega** — `rm -rf .venv` e rodar o comando do workspace. Declarar não instala. O
`ensureVenv` agora grava o hash dos requisitos em `.venv/.requirements.sha256` e reinstala quando
divergir.

**Segunda armadilha, achada pelo mesmo gate:** `python3` desta máquina virou **3.14.3** (pyenv
global) e o shim `python3.13` sai **127** quando 3.13 não é a versão ativa — então
`findSystemPython` caía no `python3` e o `pip install` morria compilando `pydantic-core` do zero,
131 linhas de erro de Rust abaixo do comando rodado. Corrigido com `.python-version` = 3.13.12 +
validação que **falha alto**. ⚠️ Atualiza `project_python_version_trap`: o `python3` default desta
máquina **não é mais 3.8**.

**Terceira, do lado do Sonar:** `sonar.exclusions` **não alcança arquivo de teste** — a primeira
análise indexou 185 arquivos quando as fontes reais eram 113, e os 72 extras eram `.pyc` de
`tests/__pycache__/`. Exclusão do lado de teste é a propriedade separada `sonar.test.exclusions`.

### L-LMC — openai 1.58.1: structured output strict quebra (sem Responses API + $ref inlinado)
**Data:** 2026-06-29 (feature personas-llm-model-from-config, D-LMC-01)
**Sintomas:** (1) `'AzureOpenAI' object has no attribute 'responses'`; (2) `400 ... 'additionalProperties' is required to be supplied and to be false` no `PersonaSchemaV3` (`localizacoes`).
**Causas:** `openai==1.58.1` (1) não tem a Responses API (entrou ~1.66) → roteamento de `gpt-5+` quebra; (2) `to_strict_json_schema` inlina `$ref` aninhado **sem** copiar `additionalProperties:false` → Azure strict rejeita. O fallback JSON manual mascarava (200) com 3 retries inúteis por chamada.
**Regra:** com structured outputs strict no Azure + SDK antigo, **validar o `response_format` real** (`type_to_response_format_param`) — não confiar que o SDK gera schema válido; proteger caminhos da Responses API com `hasattr(client,"responses")`. Some ao subir o SDK (≥1.66).
**Bônus (LocalStack):** o secret `local/aira/app` **re-semeia** no restart/`provision` (default `LLM_MODEL=gpt-5.4`) — alterações via `put_secret_value` não persistem; setar no ambiente lido pelo provision.

### L-10 — `prisma migrate dev --create-only` não aplica a migração → 500 em runtime
**Data:** 2026-06-04 (feature listar-internos-mjv, D-IMJV-01)
**Sintoma:** `GET /admin/members/internals` retornava **500** em runtime, apesar de todos os testes (unit + integração) verdes.
**Causa raiz:** a migração que adicionou `users.last_access_at` foi gerada com `--create-only` (só escreve o arquivo) e aplicada **apenas no DB de teste** (`aira_app_test`, via `migrate deploy` durante os testes de integração). No banco de runtime (`aira`) ficou **pendente** → coluna inexistente → o Prisma Client (que já tinha o campo no schema) consultava `last_access_at` e quebrava.
**Fix:** `pnpm prisma migrate deploy` no `aira`. `migrate status` confirma "Database schema is up to date!".
**Regra geral:** ao adicionar coluna, `--create-only` **NÃO** aplica — rodar `migrate deploy`/`migrate dev` no banco de runtime. Testes verdes não garantem que o DB de runtime tem o schema; checar `migrate status` no ambiente alvo. Sintoma clássico: schema/client à frente do banco físico.

### L-09 — StrictMode (dev) duplica o efeito de `/auth/refresh` → fetches em dobro em todos os feeds
**Data:** 2026-06-03
**Sintoma:** ao carregar a tela de monitoramento (tab=usage), a lista de pagamento (e audit/jobs/usage) era requisitada 2× **em dev**.
**Causa raiz:** React 19 `StrictMode` invoca cada `useEffect` 2× no mount. O efeito de refresh no `AuthProvider` (deps `[]`, sem guard) rodava 2× → `setAccessToken` 2× com tokens **diferentes** (o `/auth/refresh` rotaciona o token) → como todo hook de fetch depende de `accessToken`, cada um refazia o GET. **Não** é específico de pagamento e **não** ocorre em produção (StrictMode não duplica no build). Risco latente extra: 2 POSTs de refresh com rotação podem acionar reuse-detection.
**Fix:** guard com `useRef` (`didRefresh`) no efeito de refresh do `AuthProvider` — roda exatamente 1× mesmo sob StrictMode; no-op em produção. Conserta todos os feeds na fonte.
**Regra geral:** efeitos com **side effect não-idempotente** (refresh que rotaciona token, POSTs) devem ser guardados (`useRef`/in-flight guard) p/ sobreviver ao double-invoke do StrictMode; GETs idempotentes podem usar `AbortController` no cleanup (o `apiFetch` já repassa `signal` via `...init`). Os hooks de feed seguem o padrão `alive` (ignoram resposta obsoleta) sem abortar — melhoria opcional pendente.



### L-08 — ministack: healthcheck sem curl + recursos AWS são efêmeros
A imagem `ministackorg/ministack` é Python e **não traz `curl`/`wget`** (mesmo caso do Keycloak, ver docker-compose). O healthcheck original usava `curl` → `/bin/sh: curl: not found` → container marcado `unhealthy` mesmo com o serviço respondendo 200. Corrigido (2026-05-31) para usar `python -c "import urllib.request..."`, que existe na imagem. Além disso, a ministack **não tem volume de persistência**: ao reiniciar o container, S3/SQS/DynamoDB voltam vazios. Sempre rodar `pnpm infra:provision` após recriar/reiniciar a ministack (cria 3 buckets, 3 filas SQS+DLQ, tabela `websocket_connections`).

### L-07 — Prisma JSON em update + build stale no dev server (vitest não type-checa)
Ao gravar `address` (`Json?` no Tenant) via `prisma.tenant.update`, é preciso mapear explicitamente: `undefined` → não tocar, `null` → `Prisma.JsonNull`, objeto → `props.address as Prisma.InputJsonValue`. Passar o objeto direto gera erro de TS (`CustomerAddress not assignable to InputJsonValue`).
**Lição maior (commit c726dd9):** esse erro de TS quebrou o `nest build`, mas o dev server em `--watch` continuou servindo o build antigo em memória — o PATCH então persistia só o campo `name`. O vitest (swc) **não faz type-check**, então os 311 testes passavam. Sempre rodar `tsc --noEmit` no gate; não confiar só nos testes para pegar erros de tipo.

### L-06 — Stub de edit modal (`toast.info`) não visível em code review
O `PlansServicesPanel.tsx` tinha `toast.info("será salvo em breve")` como placeholder no branch `isEditMode` do `handleSubmit`. Passou despercebido porque o build compila e o UI não dá erro — só falha silenciosamente em runtime. Lição: stubs de UI devem usar `throw new Error("not implemented")` durante desenvolvimento para falhar ruidosamente.

### L-03 — Prisma schema: adicionar campos nullable em Tenant não quebra dados existentes
Adicionar `status String @default("trial")`, `planId String?` e `disabledAt DateTime?` ao model Tenant existente é seguro para registros já existentes — o `@default("trial")` preenche automaticamente e os campos nullable ficam `null`.

### L-04 — PersistenceModule como ponto único de injeção de repositórios
Todos os repositórios são registrados e exportados pelo `PersistenceModule`. Módulos de feature (PlansModule, CustomersModule) importam apenas `PersistenceModule` e recebem todos os repositórios necessários, incluindo os de outras features (PLAN_REPOSITORY disponível para AssignPlanUseCase via PersistenceModule).

### L-05 — test:integration script ausente antes de US-007
O script `test:integration` e a infraestrutura de testes de integração (`jest.integration.config.ts`, `test/integration/`) foram criados pela feature `email-template-management`. Features subsequentes reutilizam o mesmo setup.

### L-01 — Import `supertest` com `esModuleInterop`
Usar `import * as request from 'supertest'` com `esModuleInterop: true` retorna o namespace, não o callable. A solução é `const request = require('supertest')` com o lint comment `// eslint-disable-next-line @typescript-eslint/no-require-imports`.

### L-02 — AWS SDK ausente no ambiente de testes
`@aws-sdk/s3-request-presigner` e `@aws-sdk/cloudfront-signer` estão declarados no `package.json` mas não instalados no ambiente local de desenvolvimento. Para testes de integração que carregam o `AppModule` completo, foi necessário criar mocks via `moduleNameMapper` no `jest.integration.config.ts`.

### D-ADM-01 — AdminRoleGuard lê X-App-Role header (não re-valida JWT)
**Data:** 2026-05-28  
**Features:** US-007, US-001 e todas as features admin subsequentes  
**Decisão:** O api-app não revalida o JWT Keycloak. O `api-gateway` valida o JWT e propaga `X-App-Role` como header para o api-app via `tenantContextPlugin` (`apps/api-gateway/src/plugins/tenant-context.ts`). O `AdminRoleGuard` em api-app apenas lê esse header.  
**Motivo:** Evita duplicar lógica de validação JWT. O api-gateway é o único ponto de entrada externo — confia-se que o header `X-App-Role` propagado é autêntico. Em testes de integração, o guard pode ser bypassado injetando o header diretamente no request de teste.

### D-ADM-02 — CustomerAccount mapeia o model Tenant existente
**Data:** 2026-05-28  
**Feature:** US-001  
**Decisão:** O model `Tenant` do Prisma (usado por `User` e `Workspace`) é estendido com campos admin (`status`, `planId`, `disabledAt`) em vez de criar um model `Customer` separado. O domínio usa `CustomerAccount` como nome da entidade para maior expressividade.  
**Motivo:** Evitar duplicação de dados e FK complexa. `Tenant` já é a âncora de multi-tenancy no sistema — expandi-lo é mais coerente do que criar uma entidade paralela.

### D-ADM-03 — Frontend mapeia status backend → frontend (en→pt)
**Data:** 2026-05-28  
**Feature:** US-001  
**Decisão:** O backend usa status em inglês (`active`, `disabled`, `trial`); o frontend usa equivalentes em português (`ativo`, `pausado`, `trial`). O mapper `customerDtoToTenant` em `use-tenants.ts` faz a conversão.  
**Motivo:** O frontend já tinha convenção de status em pt-BR consolidada nos mocks. Mudar o frontend seria mais invasivo.

### D-ADM-04 — Campos opcionais de Tenant não retornados pelo backend (gap — parcialmente fechado)
**Data:** 2026-05-28 · **Atualizado:** 2026-05-29  
**Feature:** US-001  
**Decisão original:** Campos como `member_count`, `workspace_count`, `avatar_url`, `legal_name`, `seats_limit` não existiam no backend; o `use-tenants.ts` retornava defaults (`0`, `null`, `10`).  
**Status atual:** Gap em grande parte fechado pelos commits de 28-29/05:
- `memberCount` e `seatsLimit` agora retornados por `GET /admin/customers` (commit df7f875).
- `legalName`, `tradeName`, `cnpj`, `contactEmail`, `phone`, `website`, `address` (JSONB) e `firstAdminName`/`firstAdminEmail` adicionados ao model `Tenant` (commit a0e014f).
- **Ainda como default no frontend:** `workspace_count` e `avatar_url` (não há backend ainda).

### D-ADM-05 — US-001 expandida com edição cadastral do cliente
**Data:** 2026-05-29  
**Feature:** US-001 (GCC-US-04)  
**Decisão:** Adicionado endpoint `PATCH /admin/customers/:id` (HTTP 200) para edição parcial dos dados cadastrais do cliente, com validação Zod (`UpdateCustomerSchema`). O domínio aplica merge via `CustomerAccount.updateDetails(...)`. O endereço é persistido como **JSONB** no Tenant (shape: `{ cep, street, number, complement, district, city, state }`), evitando uma tabela de endereço separada.  
**Motivo:** A reunião original não previa edição cadastral (estava em Out of Scope no spec), mas o produto passou a exigir o cadastro completo do cliente (identidade, contato, endereço, admin responsável). O spec de US-001 foi atualizado (GCC-US-04, RN-GCC-005, GCC-06). Migration: `20260529005242_extend_tenant_identity_contact_address`.

### D-ARP-01 — RBAC end-to-end no api-app a partir da matriz de permissões
**Data:** 2026-06-01
**Feature:** `permissoes-roles-api-app` (spec criada)
**Decisão:** Criada a spec `.specs/features/permissoes-roles-api-app/spec.md` a partir da matriz preenchida em `docs/seguranca/matriz-permissoes-api-app.md` (45 endpoints). Decisões-chave do time:
- **api-app deixa de revalidar o JWT** — o `JwtAuthGuard` (jose/JWKS, D-KCR/KCF) será substituído por um guard que **deriva roles de `x-app-roles`** (CSV do gateway) e exige `x-tenant-id`. Autenticação fica só no gateway. *(ARP-01)*
- **Remover o fallback `DEFAULT_DEV_TENANT_ID`** — `x-tenant-id` passa a ser obrigatório em toda rota não-`@Public`. *(ARP-02)*
- **Fechar 15 rotas `@Public` de domínio** (uploads/workspaces/members/documents) com as roles da matriz. *(ARP-04)*
- **Customers mutações = `mjv-admin`**; `/internal/*` sem role de usuário + **gateway bloqueia exposição externa**. *(ARP-03/ARP-05)*
**Atenção (regressão):** a matriz **restringe** `GET /admin/plans` e `GET /admin/mjv-members` (removem `mjv-member`) — pode quebrar telas existentes (`visualizacoes-membro-mjv`, criação de tenant). Validar com frontend antes do merge (ver "Divergências da proteção atual" na spec).
**Motivo:** Alinhar o api-app à arquitetura alvo (gateway autentica, app autoriza por role) e fechar a superfície aberta deixada como Out of Scope em `auth-roles-keycloak-fixes`.
**Status:** ✅ **Implementada e verificada** (2026-06-01, branch `feat/rbac-api-app`, 11 commits T1–T10). Verificação: api-app **348 unit + 23 e2e**, gateway **57** — verdes. Typecheck do código-fonte limpo.
- ✅ **[segurança] Isolamento de rede do api-app — VERIFICADO em `infra/k8s` (2026-06-01):** o Ingress ALB *internet-facing* (`10-ingress.yaml`) roteia `/` **somente** para `api-gateway`; `api-app`/`api-personas`/`api-auth` não declaram `type:` → **ClusterIP** (default, sem exposição externa). Nenhum `LoadBalancer`/`NodePort` nos manifestos base; o NodePort local (`patch-gateway-nodeport.yaml`) expõe só o gateway (dev/kind). A fronteira externa está fechada. `/app/internal/*` bloqueado no gateway (ARP-05, case-insensitive).
- ⚠️ **[segurança][residual] Sem `NetworkPolicy`:** ClusterIP barra tráfego **externo**, mas **não** intra-cluster — um pod comprometido poderia chamar `api-app:3001` direto e forjar `x-app-roles`. Recomendado adicionar `NetworkPolicy` permitindo ingress em api-app/api-personas **apenas do pod do gateway** (postura zero-trust). **Todo** abaixo.
- **Divergências aplicadas (validar no frontend):** `GET /admin/plans` e `GET /admin/mjv-members` agora **negam** mjv-member (403); `GET /admin/customers` e `customer-members` (incl. disable/enable) **ampliaram**. Ver "Divergências da proteção atual" na spec.

### D-ARP-02 — Débito pré-existente: `lint` e `typecheck` do api-app vermelhos na main
**Data:** 2026-06-01
**Decisão:** Os scripts `pnpm --filter api-app typecheck` (~60 erros em `*.spec.ts`: `Object is possibly undefined`, `vi` namespace) e `lint` (46 errors em scripts/config: `console`/`require`/`__dirname`/`any`) **já falham na `main`** (confirmado via `git stash`). Os gates efetivos do api-app são **`test` (unit) + `test:e2e`**; o código-fonte (não-spec) passa no typecheck. A feature RBAC **não adicionou** nenhum erro novo (contagem idêntica antes/depois).
**Motivo:** registrar para não bloquear futuras features no gate `typecheck`/`lint` achando que é regressão — é débito de tipagem de testes e de config de ESLint (faltam globals de node/vitest). **Todo:** sanear o tsconfig/eslint de testes (env node + globals vitest) numa task dedicada.

## Todos

- [ ] **api-ai-squad v4: ledger AD-27 desligado com `LLM_PROVIDER=litellm`** (achado 16/10/2026 na feature `api-ai-squad-v4-relatorio-uso-llm`): `container._litellm` devolve o gateway sem `UsageReportingLlmGateway`, então nenhuma chamada via LiteLLM chega a `llm_usage_events` no api-app. O log de chamadas (AD-28) já cobre o LiteLLM; o ledger não.
- [ ] **api-ai-squad v4: relatório de uso da LLM (AD-28) — pendências**: aplicar `v4_0005_llm_call_log` em dev/homolog antes do deploy (a coluna `orch_run.created_by_name` é lida pelo repositório); renomear a sessão quebra o vínculo com a sugestão (o rename reescreve o desafio); sem retenção de `orch_llm_call` (RL-21); P2 `--tenant --since` não feito.

- [ ] **[web][ambiente] `pnpm --filter web test` descarta arquivos em silêncio com o paralelismo padrão** — medido em 09-10/09/2026: `pnpm --filter web test src/features/aira-squad` executou **11 dos 63** arquivos de teste da pasta e reportou `Test Files 6 passed (11)`, como se 11 fosse o total. Com `-- --maxWorkers=2` os 63 rodam. A suíte completa oscilou entre 276, 175 e contagens menores em execuções idênticas, e cada rodada truncada inventava falhas diferentes em `aira-squad` (`DeliverableReadout`, `readout-print`, `SquadSessionsActivity.audit`, `CanvasView`, `TriageView`) que passam quando o arquivo roda de fato. Causa provável: worker morrendo sob pressão de memória, com o vitest reportando só o que sobreviveu — **sem erro, sem aviso, exit code do mesmo jeito**. Consequência: um relatório verde pode significar "passou" ou "nem rodou", e não há como distinguir sem contar os arquivos à mão. Enquanto não houver diagnóstico, validar com `-- --maxWorkers=2` (mais lento) ou por blocos, conferindo a contagem contra `find src -name "*.test.ts*" | wc -l` (276 hoje). As 2 falhas de `SquadSessionCard.test.tsx` ("Ideation workshop" não encontrado) são **reais e pré-existentes** — reproduzem com a árvore limpa.

- [ ] **[convite-por-link-de-aceite][⬜ BLOQUEIA O FECHAMENTO] Passada manual da T29 — os oito caminhos, por pessoa** — código de T1–T28 concluído e **todos os portões automatizados verdes em 11/09/2026** (api-app 174 arq./1688 testes + 29 de integração; gateway 22/202; web 279 arq./3425 testes com 278 arq. verdes — as 2 falhas de `SquadSessionCard` são pré-existentes; `tsc` da api-app em 134 contra base de 142, e 0 no gateway e no web; contagens de arquivo conferidas nos três). O que **não** foi feito é a razão de a T29 existir: exercitar os oito caminhos com um `customer-admin` e um `mjv-admin` de verdade, num ambiente com banco e e-mail reais. Roteiro em `.specs/features/convite-por-link-de-aceite/SUMMARY.md` §6. ⚠️ O **item 1** é o que fecha o risco de maior grau: um link para `localhost` no e-mail, por `APP_PUBLIC_URL` ausente no secret, é falha silenciosa e só um e-mail real a revela. ⚠️ Antes de tudo, `prisma migrate deploy` no ambiente — as duas migrations precisam ser **aplicadas**, não só criadas (lição L-10).

- [ ] **[org-access-management] Passada manual da T13 com um `customer-admin` real** — a metade automatizada da T13 está verde (mapa de critério → teste em `.specs/features/org-access-management/tasks.md`), mas nenhum teste substitui abrir a Visão geral com um `customer-admin` de verdade e confirmar os oito itens da tabela, inclusive a não-regressão de `mjv-admin` e `mjv-member`.
- [ ] **[org-access-management][PO] Quatro decisões assumidas seguem sem confirmação** — D2 (o vazamento cross-tenant já ocorreu com dados reais? se sim, vira hotfix próprio), D3 (Customer Admin não desabilita, só remove), D5 (não convida `@mjv.com.br`) e D8 (consultores MJV fora da lista). Todas já **implementadas** conforme o assumido; reverter qualquer uma é barato e está dimensionado em `context.md`.
- [ ] **[api-app][convite-por-link-de-aceite] O KPI `pendingInvites` do overview MJV é MOCK, não dado** — `get-customer-overview.usecase.ts:92` lê `usage.pending_invites`, e essa origem é `tenant-usage.mock.ts:132` (`pick(buf, 30, 0, 5)` — pseudo-aleatório determinístico de um buffer). O painel MJV mostra hoje um número de convites pendentes que **não corresponde a nada**. Com a tabela `invitations` (D-CLA-01) passa a existir a consulta real; ligar os dois é barato e ficou fora da entrega para não inflar escopo.
- [ ] **[api-app][RLS][⚠️ MEDIDO — é o cenário ruim] Nenhuma policy de RLS do `api-app` está em vigor: a role de conexão é SUPERUSER** — medido em 11/09/2026 ao implementar a tabela `invitations`. `SELECT usesuper FROM pg_user WHERE usename = current_user` devolve **`t`** para a role `aira`, e `SELECT relforcerowsecurity FROM pg_class` devolve **`f`** para `invitations`, `uploads`, `documents` e `llm_usage_events`. Postgres **ignora row security** para superusers e para roles com `BYPASSRLS`; `FORCE ROW LEVEL SECURITY` também não os alcança (ele só afeta o *dono* da tabela). Consequência: **todo** `CREATE POLICY` do schema é decorativo hoje — o isolamento por tenant é sustentado apenas pelo `withTenant` e pelos `WHERE tenant_id` da aplicação. Isto responde a pergunta que ficou aberta no desenho do convite (§2.2(a)): a divergência de chave em `uploads`/`documents` (`app.current_tenant_id` vs. o `app.tenant_id` que `prisma.service.ts:38` seta) é real, mas **inócua enquanto a RLS não roda** — e viraria falha de isolamento no dia em que a role mudar. A `DATABASE_URL` de prod aponta para `airaadmin` no RDS, que tem `rds_superuser` (inclui `BYPASSRLS`): provavelmente o mesmo quadro, **não medido contra prod**. Correção real é de infra — uma role de aplicação sem superuser —, não de migration. Até lá: (a) corrigir a chave de `uploads`/`documents` para `app.tenant_id`, senão a troca de role transformaria isolamento inerte em **negação de serviço** naquelas duas tabelas; (b) não confiar em RLS como camada de defesa em revisão de código. A policy de `invitations` já nasceu com a chave certa.

- [ ] **[api-app][convite-por-link-de-aceite] Convidado de A pode virar usuário de B entre o convite e o aceite** — `acceptAtomically` recusa por `user-exists` olhando **só o tenant do convite**, que é o escopo do `@@unique([tenantId, email])` e onde mora o risco de sobrescrever senha alheia. A regra de plataforma "um usuário, um cliente" é aplicada no **momento do convite** (`findByEmailGlobally` no use case). Entre os dois momentos a janela existe: Ana é convidada para A, vira usuária de B, aceita o convite de A e passa a existir nas duas. Repetir a busca global dentro da transação seria pior — no dia em que a RLS entrar em vigor ela filtraria a consulta ao tenant corrente e a checagem "global" mentiria em silêncio. ✅ **DECIDIDO na T30 (11/09/2026) — ver D-CLA-02:** a regra vale **só no convite**, explicitamente; a janela é consequência aceita, não esquecimento. O que continua aberto, com condição: quando a RLS entrar em vigor, **junto** com ela a checagem global sobe para o caso de uso do aceite, **fora** do `withTenant` (é o único momento em que fazê-lo deixa de ser trocar uma lacuna conhecida por uma mentira silenciosa). Não fazer antes.

- [ ] **[api-app][BUG PRÉ-EXISTENTE] O e-mail de convite a consultor MJV NUNCA é enviado — id de cenário divergente** — medido em 11/09/2026 contra o banco de dev. O catálogo do seed grava `onboarding.invite.mjv-member` (hífen, `prisma/seed.ts:57`), e tanto `SCENARIO_DEFAULTS` (`scenario-defaults.ts:69`) quanto `invite-customer-members.usecase.ts` pedem `onboarding.invite.mjv_member` (sublinhado). `SELECT id FROM email_scenarios WHERE id LIKE 'onboarding.invite%'` devolve só a versão com hífen. Como `GetMessageUseCase` busca a LINHA antes de cair no default (`get-message.usecase.ts:38-41`), ele lança `ScenarioNotFoundError` mesmo com o conteúdo escrito no código — e `sendMjvInviteEmail` embrulha tudo em try/catch, então o sintoma é só uma auditoria `Falha no envio de convite MJV`. Ou seja: desde que o cenário existe, todo convite a consultor MJV é registrado como falha de envio e ninguém recebe nada. **Não corrigido nesta entrega** porque o ramo MJV está declarado intocável (RN-CLA-022) e o conserto muda comportamento; a correção é renomear em um dos dois lados (o seed é o lado barato, mas exige migração das linhas já criadas em cada ambiente). Guardado por `src/application/email-template/__tests__/scenario-catalog.spec.ts`, que cruza os dois lados e falha se aparecer uma SEGUNDA divergência.

- [ ] **[web][PO][convite-por-link-de-aceite] O CTA de "contratar mais assentos" não tem destino** — ponto aberto 6 da spec, decisão de produto não tomada: mailto do comercial? URL de planos? Tela de upgrade? Em 11/09/2026 a Visão geral passou a exibir o aviso de assentos esgotados (`TenantOverviewView.tsx`), mas **sem CTA** — o texto aponta a única saída que o cliente executa sozinho hoje (revogar um convite pendente). Quando o destino existir, ele entra ali como `<Button asChild><a href=…>`. ⚠️ O aviso é renderizado pela TELA, e não dentro do `inviteDisabledReason` do `MembersList`: aquele campo vira `TooltipContent`, e link clicável dentro de tooltip não é alcançável por teclado — o `aria-disabled` do botão existe justamente para o tooltip ser acessível.

- [ ] **[web][teste][LIÇÃO] Mock de `fetch` posicional quebra inteiro quando o hook ganha uma requisição** — medido em 11/09/2026: `use-org-access.test.tsx` e `use-customer-members.test.tsx` encadeavam `mockResolvedValueOnce` na ORDEM das chamadas. Ao acrescentar a busca de convites pendentes nos dois hooks, **12 testes falharam** — a resposta do overview virou a do POST, e os erros (`results.forEach is not a function`, `expected 7 to be 6`) não tinham relação nenhuma com o que os testes afirmavam. Os dois arquivos passaram a usar um helper `fetchRoteado` que responde **por URL**, com uma fila por rota (último item se repete). Outros arquivos do repo ainda usam o padrão posicional; quando um hook ganhar uma leitura, é lá que vai doer.

- [ ] **[api-app][web] `seats.limit = 0` no overview significa DUAS coisas** — "plano sem teto" e "zero assentos" chegam ao front como o mesmo `0`. A coerção é antiga (`kpis.seatsLimit: usage?.seats_limit ?? 0`, `get-customer-overview.usecase.ts:71`) e foi **preservada de propósito** em 11/09/2026, quando o `GetSeatUsageUseCase` passou a expor `limit: number | null`: mudar o DTO ali alteraria o que a Visão geral renderiza, numa fase que não é sobre o front. Quem decide o cap do convite enxerga o `null` correto; só a tela vê o `0`. ✅ **RESOLVIDO no caminho do Customer Admin em 14/09/2026 — e a dívida cobrou antes:** o `0` **bloqueou de verdade** o convite do `customer-admin` do tenant de UAT, que não tem plano. O backend devolvia `limit: null` e aceitaria o convite (`invite-customer-members.usecase.ts:91` só aplica cap com `limit != null`); o `?? 0` do DTO virava "zero assentos"; o `BulkInviteMembersModal` calculava `max(0, 0 − usados) = 0` e abria travado em "Limite de assentos atingido" — **sem** o tooltip da lista acusar, porque `seatsExhausted` tinha guarda contra o `0` e o modal não. Corrigido propagando o `null` até a tela (`OrganizationSeatsDto.limit: number | null` → `use-org-access` → `TenantOverviewView` → `MembersList`), com "sem teto" reusando o `hideSeatsCap` que o modal já tinha. Contador sem teto mostra "N assentos usados", sem denominador. ⬜ **Continua aberto o caminho MJV:** `get-customer-overview.usecase.ts:71` segue com `?? 0`, e o pior é `prisma-tenant-usage.repository.ts:69,112`, que faz `seats_limit: t.plan?.seats ?? 10` — **inventa um teto de 10** para tenant sem plano. Foi essa a origem do "como mjv-admin eu vejo assentos disponíveis": o número era fabricado. Não entrou junto para não misturar assuntos — mexe no DTO do painel MJV, na tabela de uso e na ordenação dela.

- [ ] **[api-app][⚠️ NÚMERO FABRICADO] O painel MJV inventa `seats_limit = 10` para tenant sem plano** — `prisma-tenant-usage.repository.ts:69` e `:112` fazem `seats_limit: t.plan?.seats ?? 10`, e `members_used` é `t._count.users` (todos os usuários, **sem** filtro de status e **sem** contar convites pendentes). Ou seja, o drill-in MJV e a tabela de uso mostram uma conta de assentos que não é a que decide nada: o cap real vem do `GetSeatUsageUseCase` (`users active` + convites pendentes não expirados, contra `plan.seats ?? null`). Medido em 14/09/2026: para o tenant de UAT, sem plano, o MJV exibia "1/10" enquanto a conta real era "1 usado, sem teto". Duas telas discordando sobre o mesmo cliente foi exatamente o sintoma relatado. Conserto pede decidir o que o painel mostra quando não há plano (o `10` não tem origem) e alinhar a contagem ao `GetSeatUsageUseCase` — o que muda a tabela de uso e a ordenação por assentos, logo não cabe num conserto de convite.

- [ ] **[api-app][gate] `pnpm --filter api-app typecheck` está VERMELHO na base — 142 erros, todos em arquivos de teste** — medido em 11/09/2026 por comparação direta: com a árvore limpa (`git stash -u` no HEAD de `feat/invite`) o `tsc --noEmit` devolve **142** erros; com a fase 0+1 do convite aplicada, **142** — os mesmos. A distribuição é `TS2532`/`TS18048` "possibly undefined" (107, indexação de array em spec sob `strict`), `TS2503 Cannot find namespace 'vi'` (16) e resto. Nenhum está em código de produção. Isso significa que **o portão de fase escrito em `tasks.md` (`typecheck && test`) não pode ficar verde** para esta entrega nem para nenhuma outra até alguém limpar a suíte — e, pior, que um erro de tipo NOVO se esconderia no meio dos 142. Enquanto não for limpo, o critério utilizável é **delta zero**: contar os erros antes e depois. `test` sozinho está verde (164 arquivos / 1514 testes em 11/09). ✅ **Atualizado 11/09/2026, fim da fase 4: 134 erros — oito a MENOS que a base.** Os 10 `TS2503 Cannot find namespace 'vi'` de `customer-members.controller.spec.ts` saíram trocando `vi.Mocked<T>` por `Mocked<T>` com `import { type Mocked } from 'vitest'` — o `vi` global existe em runtime mas **não** é um namespace de tipos, e é essa a causa dos 16 da base. O mesmo conserto vale para os demais arquivos.

- [ ] **[api-app][teste][ambiente] A suíte unitária da `api-app` também trunca em silêncio com o paralelismo padrão** — medido em 11/09/2026: `npx vitest run` estourou com `Timeout starting forks runner` / `Failed to start forks worker` e reportou **165 arquivos** em vez de 174, com `Test Files 164 passed (165)` — a contagem MENOR aparece como se fosse o total, igual ao que já estava registrado para `apps/web`. Com `--maxWorkers=4` os 174 rodam (1688 testes). Sempre conferir a contagem de arquivos; um verde sem essa conferência não vale nem aqui.

- [ ] **[api-app][teste] A suíte de integração tem 10 falhas pré-existentes, por dados e por seed — não por código** — medido em 11/09/2026 contra `aira_app_test`. (1) `email-scenarios.spec.ts` (3) e `email-messages.spec.ts` (5) dependem do seed de `SCENARIO_CATALOG`, que o `vitest.integration.config.ts` **deliberadamente não roda** (o comentário nas linhas 15-21 explica por quê, e diz que no CI isso é passo explícito do buildspec); localmente ninguém o executa, então falham sempre. (2) `internal-members.spec.ts` (2) falha com `expected 20 to be 12`: o endpoint conta `mjv-admin` de **todos** os tenants, e o `beforeAll` só limpa o próprio — sobraram **8** `mjv-admin` de outras suítes no banco (medido: `SELECT tenant_id, app_role, count(*) FROM users WHERE app_role LIKE 'mjv%'`), 8 + 12 = 20. Ou a suíte passa a escopar a asserção, ou o banco de teste ganha limpeza global entre arquivos. Os 3 arquivos falham igual com a árvore limpa.
- [ ] **[infra][convite-por-link-de-aceite] `APP_PUBLIC_URL` precisa entrar nos secrets de dev/homolog/prod** — a env nasce com default `http://localhost:5173` (padrão do `config/env.ts`, que dá default a tudo). Se o secret não a carregar, **o boot não falha**: o convite é criado, o e-mail sai, e o link aponta para `localhost` — o convidado clica e nada abre. É o risco de maior grau do design (§13). ✅ **Atualizado 11/09/2026:** a env já existe em `config/env.ts` (com o risco documentado no próprio arquivo) e o literal `'https://app.aira.com.br'` de `invite-customer-members.usecase.ts` **já foi trocado** por ela. O que continua aberto é só a metade que não é código: carregar `APP_PUBLIC_URL` nos secrets dos três ambientes. ⚠️ **REFORÇADO na T30 (11/09/2026):** com T1–T28 concluídas e os portões verdes, este é **o item de maior risco aberto da entrega** — nenhum teste o alcança, porque o default torna o boot bem-sucedido. Virou o **item 1 da passada manual (T29)**: convidar alguém de verdade e **conferir o domínio do link no e-mail** antes de considerar a feature entregue em qualquer ambiente. ✅ **Ambiente LOCAL fechado em 14/09/2026:** as três envs entraram no payload do secret `local/aira/app` em `scripts/dev/provision-aws.mjs` (junto de `FRONTEND_URL`) e no `.env.example` da raiz. Isso não era opcional: aquele bloco reescreve o secret **inteiro** com `UpdateSecret`, então um valor posto à mão no secret seria apagado na execução seguinte de `pnpm infra:provision`. ⬜ **Continua aberto só dev/homolog/prod:** o secret `aira/{env}/app` é criado vazio pelo CDK (`secrets-construct.ts:34-39`, "preencher após o deploy") e seu conteúdo **não** vive em código — logo é tarefa de operação, não de commit.
- [ ] **[api-app][convite-por-link-de-aceite] Housekeeping opcional para materializar convites expirados** — por D3 a expiração é derivada de `expires_at <= now()` e o assento é liberado sem job. Um job que grave `status='expired'` só serve a relatório; se entrar, precisa de lock (múltiplas instâncias do container).
- [ ] **[api-auth][convite-por-link-de-aceite] Reimplementar redefinição de senha reusando o mecanismo de token do convite** — `/auth/forgot-password` e `/auth/reset-password` seguem `NotImplementedException` (`auth.controller.ts:256-264`). A rota pública de aceite (D2) resolve o **primeiro** acesso; quem esquecer a senha depois continua sem caminho. O token de uso único + hash + rate limit do convite é o mesmo desenho que essa lacuna precisa.
- [ ] **[api-gateway][convite-por-link-de-aceite] Confirmar que `/app/invitations/*` é alcançável sem sessão** — o bloqueio explícito cobre `/app/internal/*` (`api-gateway/src/app.ts:72`) e o `authPlugin` decide o resto. A rota de aceite é **pública por desenho**; verificar na entrega, não presumir. ⚠️ **Metade respondida em 11/09/2026:** o `@fastify/rate-limit` está registrado com `global: false` e **o proxy `/app` não tem `config.rateLimit`** — os proxies `/personas` e `/squad` têm (`app.ts:210` e `:224`), o `/app` não. Ou seja, hoje **nenhum** limite do gateway cobre a rota de aceite; o único limite é o `ThrottlerGuard` da `api-app` (ver o todo abaixo sobre o que ele de fato é).

- [ ] **[api-app][api-gateway][⚠️ MEDIDO] O rate limit do aceite é GLOBAL por rota, não por cliente — e não dá para ser diferente hoje** — medido em 11/09/2026 na T17. O `ThrottlerGuard` da `api-app` usa o tracker padrão (`req.ip`); a `api-app` só recebe tráfego pelo proxy e o Express está **sem** `trust proxy`, então `req.ip` é sempre o IP do gateway e todas as requisições caem no **mesmo balde**. Consequência: barra força bruta de token de forma absoluta, mas um único atacante consome a janela e **atrasa o aceite de quem foi convidado de verdade**. O limite por cliente pertence ao gateway, e lá o quadro é o mesmo: o `Fastify()` do gateway também não seta `trustProxy` (`app.ts:35-51`), então atrás do ALB o `request.ip` dele também é constante — os limites de `/personas` e `/squad` já sofrem disso hoje. Fechar de verdade exige `trustProxy` + um `X-Forwarded-For` em que se possa confiar (o `rewriteRequestHeaders` espalha os headers do cliente, então um XFF forjado passaria), o que é decisão de infra, não de código. **Não confundir com o limite por token:** `getTracker` existe na v6.5.0 e foi medido e **descartado** — com tokens distintos a cada tentativa, cada palpite cairia num balde próprio que nunca enche, e ainda daria ao atacante uma alocação de memória por palpite.

- [ ] **[api-gateway][convite-por-link-de-aceite][⚠️ SEGURANÇA] O gateway grava o token de aceite no log — por DOIS caminhos** — o token viaja no path e o gateway loga com `disableRequestLogging: false` e **sem `redact`**. Quem tiver leitura de log tem os convites em aberto por 7 dias, e cada um cria um usuário com senha. Medido em 11/09/2026, na saída do próprio `invitations-public-path.spec.ts`: (1) `req.url`, na linha `incoming request` — `{"method":"GET","url":"/app/customers",...}`, com o prefixo `/app`; (2) o campo `source` do `@fastify/reply-from`, na linha `fetching from remote server` — `"source":"/customers"`, já **sem** o prefixo, porque é o path reescrito. Mascarar só o primeiro deixa o segundo vazando. O conserto é um helper próprio do gateway que aceite as duas formas (com e sem `/app`), aplicado em `serializers.req` **e** num `redact` com censor sobre `source`. ⚠️ Os dois são interceptações globais do logger — o serializer de `req` afeta toda linha de requisição do gateway —, então não é edição de uma linha: pede teste próprio. O lado da `api-app` **já está coberto** (`common/logging/mask-invitation-token.ts`, plugado como serializer de `req` no `AppModule`). Ficou fora da T21, cujo escopo é só `isPublicPath`. ⚠️ **A T30 (11/09/2026) decidiu NÃO absorvê-lo:** mexer nos serializers globais do logger do gateway não cabe numa task de handoff, e uma mudança que afeta toda linha de requisição do serviço sem teste próprio é exatamente o tipo de "conserto rápido" que derruba observabilidade em produção. **Segue aberto como quick mode próprio, e é o item de segurança de maior prioridade da entrega** — enquanto não for feito, todo convite em aberto está legível para quem tiver acesso a log, por 7 dias, e cada um cria um usuário com senha.

- [ ] **[api-app][web][convite-por-link-de-aceite] O Customer Admin lista convites num controller e age em outro** — `GET admin/organization/invitations` (self-scoped, `@TenantId()`) lista; reenviar e revogar só existem em `admin/customers/:customerId/invitations/...` (`@ManagedCustomerId()`). Para um caller de cliente aquele `:customerId` é inerte — o tenant sai do token —, mas o front precisa preencher o segmento com alguma coisa. Segui o plano da T18 em vez de ampliar escopo. Decidir na T26/T27: ou espelhar as duas ações no `OrganizationController`, ou o front manda um placeholder e isso fica documentado. ⚠️ O que **não** pode acontecer é o caminho de cliente passar a ler o `:customerId` da URL — é exatamente o vazamento cross-tenant que o `@ManagedCustomerId()` existe para fechar.
- [ ] **[web][convite-por-link-de-aceite] O catálogo estático de cenários de e-mail é só um fallback — e pode divergir do banco em silêncio** — medido em 11/09/2026 ao acrescentar `onboarding.invite.accept`: `EMAIL_SCENARIOS_BY_SECTION` (`features/settings/lib/email-scenarios.ts`) só é usado enquanto `GET /admin/email-scenarios` não responde; depois a lista vem do banco (`use-email-scenarios.ts:88-95`). Um id divergente entre os dois lados não quebra envio nenhum — produz um cenário que **pisca na tela e some**, que é o tipo de defeito que ninguém reporta. Não há teste cruzando os dois catálogos (o do backend está coberto por `scenario-catalog.spec.ts`, que cruza seed × defaults, mas não alcança o front). Nota relacionada: o front já usa `onboarding.invite.mjv_member` (sublinhado), a mesma grafia do código do api-app — o **seed** é o lado divergente, o que reforça que a correção do bug do e-mail MJV é renomear a linha do seed, não o código.

- [ ] **[web][org-access-management] O `FeatureToggleMatrix` da Visão geral ficou sem `toolsEnabled`** — a matriz por membro continua renderizando no accordion, mas `tools_enabled` vinha do `useTenants()`, que saiu do componente. Já era local-only nesta tela (sem `onFeatureFlagChange` nada persistia), então não houve regressão de persistência; o que muda é que os toggles nascem todos habilitados. Resolver junto com a D4 (flags por membro fora do MVP do Customer Admin): ou some da tela do cliente, ou o contrato do overview passa a carregar as flags.

- [ ] **[api-ai-squad][produção] O fallback para o tenant de dev divergiu do `api-personas`** — `tenant.py:127` devolve `DEFAULT_DEV_TENANT_ID` quando o usuário MJV não tem cliente selecionado nem atribuição; o personas, no MESMO ponto (`auth.py:129`), usa o próprio tenant do usuário. Consequência medida no lab: a sessão inteira do AI Squad é atribuída a um tenant que não existe em `tenants`, e o ledger de custo recusa cada evento com 404. O seed da quick 019 fecha o lab (linha do tenant de dev + atribuições MJV), **não** fecha produção: um `mjv-admin` sem atribuição navegando sem selecionar cliente segue gerando sessão no balde de dev. Decidir se `tenant.py` passa a cair em `tenant_do_usuario(sub)` antes do balde — é mudança de borda de autorização (decisões C-4/C-5), não ajuste.
- [ ] **[api-ai-squad][sink] Um 404 de tenant desconhecido envenena o circuit breaker** — `llm/usage.py:_post_com_retry` trata todo 4xx como contrato quebrado e chama `_registrar_falha`; 5 eventos de UM tenant inválido calam a coleta de TODOS os tenants por 30 s. Um 404 de tenant não é indisponibilidade do `api-app`, e já existe o precedente do tratamento certo no mesmo arquivo: o descarte por tenant vazio em `_despachar` (RN-015) loga e sai sem tocar no breaker.
- [ ] **[web][api-ai-squad] Duas fontes de verdade para "cliente do membro MJV"** — o `TenantSwitcher` filtra a lista por `mjv_scope_tenants`, atributo do JWT (`TenantSwitcher.tsx:65`); o squad valida o `x-customer-id` por `mjv_customer_assignments`, no banco (`tenant.py:118`). Um `mjv-member` pode selecionar na interface um cliente para o qual não tem atribuição e tomar 403 do squad. Decidir qual das duas manda e alinhar.
- [ ] **[api-app][seed] `MJV_USERS` tem ids duplicados e perde usuários em silêncio** — três entradas usam `11111111-0000-0000-0000-000000000001` (`prisma/seed.ts:1105-1107`); com `skipDuplicates`, só Diogo entra, e Lucas Henriques e Fernanda Costa são descartados sem aviso. O seed reporta "Seeded N MJV users" contando o que o Prisma criou, então o número não denuncia a perda.
- [ ] **[api-auth][captcha] Confirmar se o ECS injeta as 3 envs de runtime do reCAPTCHA** — `RECAPTCHA_ENABLED`, `RECAPTCHA_SECRET_KEY` e `RECAPTCHA_SCORE_THRESHOLD` **existem** em `dev/aira/app` (medido 07/08), mas são lidas por `apps/api-auth/src/config/env.ts` em **runtime**, via task definition — nenhum buildspec as entrega. Se a task definition não as injetar, `RECAPTCHA_ENABLED` cai no default `true`, `RECAPTCHA_SECRET_KEY` cai em `''` e o `captcha.guard` reprova **todo login**. Não verificado. ⚠️ **Atualizado 12/08:** até o commit `fbdaab6d`, injetar `RECAPTCHA_ENABLED=false` **não** desligaria nada (`z.coerce.boolean()` — ver D-CAPTCHA-02); se alguém já tentou desligar por lá e "não funcionou", a causa era essa. Depois do fix, `false/0/no/off` valem de verdade.
- [ ] **[web][captcha] `localhost` não está nos domínios permitidos da chave `6Lercnot…`** — é o que produz `errorCodes: ["browser-error"]` no login local (D-CAPTCHA-02). Cadastrar em google.com/recaptcha/admin, **ou** criar um par de chaves só para dev. Enquanto não, dev local depende de `RECAPTCHA_ENABLED=false` — e o captcha nunca é exercitado de verdade fora do ambiente publicado.
- [ ] **[web][demo-febraban] A flag `demo_febraban` não está gravada em NENHUMA conta** — MR !329 é inerte até alguém rodar o SQL de `.specs/features/perfil-demo-febraban/README-operacao.md`. Falta decidir **qual conta** faz o demo (usuário × mjv-assignment) e registrar a escolha no próprio doc. ⚠️ O `api-app` local aponta para o **RDS de dev**, então esse SQL rodado da máquina de desenvolvimento escreve no ambiente compartilhado.
- [ ] **[web][demo-febraban] T10 (P3) — toggle do perfil na UI de features do membro** — esbarra em `FeatureDef.toolKey: keyof TenantToolsEnabled` (obrigatório) no `FeatureToggleMatrix`, e o perfil não é "ferramenta do cliente". Ou o tipo ganha `toolKey?`, ou o perfil vira controle próprio fora da matriz. Decisão pendente; T1–T9 não dependem disso.
- [ ] **[api-auth][api-app] Duas ocorrências restantes de `z.coerce.boolean()`** — `COOKIE_SECURE` (`api-auth/src/config/env.ts`, marcado com TODO no arquivo) e `onlyIssues` (`api-app/.../list-tenant-usage.dto.ts:10`). Ver L-ZODBOOL para a prova e o padrão de correção (`envBoolean`).
- [ ] **[infra][web] Liberar `dev/aira/app` para a `codebuild-FRONTEND-service-role`** — hoje a role lê **só** `secret:sonar/auth-jbeaH7*` (policy inline `Acesso_Secret_Managar_Sonar`; a `CodeBuildBasePolicy-FRONTEND` não menciona `secretsmanager`). Adicionar `arn:aws:secretsmanager:us-east-1:546494700342:secret:dev/aira/app-CyRVet*` destrava mover as 3 `VITE_*` do literal para `env.secrets-manager`, encerrando a dívida que o próprio `apps/web/buildspec.yml` declara nas linhas 125-127. Ver D-CAPTCHA-01. ⚠️ Enquanto não existir, **não** acrescente `dev/aira/app` ao bloco `secrets-manager`: o CodeBuild resolve esse bloco antes da 1ª fase e o `AccessDenied` derruba o build inteiro.
- [ ] **[secret] `VITE_RECAPTCHA_ENABLED` e `VITE_RECAPTCHA_SCORE_THRESHOLD` estão em `dev/aira/app` sem consumidor** — `grep` no repo inteiro devolve **0 ocorrências** das duas. Ou o front passa a lê-las (mudança de produto: flag para não montar o `GoogleReCaptchaProvider`), ou saem do secret. O *score threshold* é decisão de servidor (`api-auth/src/config/env.ts:38`); replicá-lo no cliente não decide nada e sugere um comportamento que não existe.
- [ ] **[monorepo][lockfile] `pnpm-lock.yaml` estava fora de sincronia com `apps/web/package.json`** — `react-google-recaptcha-v3@^1.11.0` está no `package.json:52` desde `feat/captcha` e **não** entrou no lock. `pnpm --filter web run build` falha com `TS2307: Cannot find module` em `main.tsx:4` e `LoginForm.tsx:11`. O CI do front escapa por usar `--frozen-lockfile=false`, mas isso significa que ele **resolve `^1.11.0` na hora**, sem determinismo. Corrigido em commit separado (07/08); conferir se os Dockerfiles de `api-app`/`api-gateway`, que instalam com lock congelado, estavam quebrados por isso.
- [x] **[api-ai-squad][sonar] Onda 2 — os 13 HIGH** — ✅ **FECHOU.** A análise `71c713b6` de **2026-08-04T01:47 UTC** traz o evento **`Passed`**: o gate deste serviço já esteve verde, com `high_issues` 0, `medium_issues` 0 e cobertura 86,2%. O hotspot `S5247`, que a D1 deixou fora, também não aparece mais no inventário de 14/08 (que traz 22 hotspots, **todos `S5852`**) — confirmar se foi resolvido ou deslocado.
- [ ] **[api-ai-squad][sonar] Onda 3 — o motor v2 derrubou o gate** (spec + tasks escritos 2026-08-15, **aguardando aprovação** — 48 tarefas em 6 fases) — `.specs/features/sonar-api-squad-onda-3/`. Retrato da análise `14cc41e7` de 14/08: **10 das 16 condições em ERROR**. Entre 04/08 (verde) e 14/08 o `ncloc` foi de 6.143 a **12.729**, a cobertura de 86,2% a **57,2%** (new: 35,0%), HIGH de 0 a **35**, MEDIUM de 0 a **11**, hotspots de 1 a **22**, e apareceu **1 bug** (reliability D). Causa única: o **motor v2** (`src/v2/**`, MR !334) entrou sem suíte — 33 dos 35 HIGH, 19 dos 22 hotspots e 2.882 das 3.388 linhas descobertas estão lá dentro. ⚠️ O bug é `S1143` em `llm/provider.py:360`: um `return` dentro do `finally` de `medindo()` faz o `with` **engolir exceção** quando `rodadas == 0` — e `medindo()` embrulha os 4 pontos onde a v2 fala com o LLM. As ondas 1 e 2 **não** regrediram: `src/engine/` segue em 90%+ e sem `S3776`.
- [ ] **[api-ai-squad][sonar] Hotspot `S5247` (C4) sem dono** — ⚠️ **atualização de 2026-08-15: ele NÃO aparece mais no inventário do `api-ai-squad`.** `GET /api/hotspots/search` devolve 22 hotspots e **todos** são `python:S5852` (regex/ReDoS). Resolvido ou deslocado — confirmar. O parágrafo abaixo segue valendo para os demais projetos da instância. `autoescape=False` no Jinja que renderiza todo entregável. **Medido 2026-08-03:** `canChangeStatus: false` mesmo com User Token do usuário (permissões globais só `provisioning`/`scan`) — marcar como revisado exige *Administer Security Hotspots*, ou seja, a infra. Os outros dois caminhos (corrigir · suprimir por propriedade, que **alcança** hotspot) foram medidos na onda 1 e seguem abertos. Vale para os **14 projetos** da instância, todos em 0,0%.
- [ ] **[web][UAT visual] `Button` com `aria-disabled` — conferir hover** — o `aria-disabled:` NÃO espelha `pointer-events-none` (de propósito: é ele que mantém o botão hoverável para o tooltip). Consequência: o `hover:` do estado normal e o `aria-disabled:bg-muted` disputam. A ordem de variants do Tailwind deve dar a vitória ao `aria-disabled`, mas isso é CSS real e o vitest roda com `css: false` — nenhum teste cobre.
- [ ] **[web][sonar] Replicar no `sonarlab` as 26 issues aceitas e os 20 hotspots** — a marcação vale só no Sonar local; no remoto dá **403**. As justificativas item a item estão no Sonar local, em `.specs/features/sonar-overall-conditions/tasks.md` e em `hotspots-inventario.md`.
- [ ] **[web][bug] `GroupQuestionsPanel` dessincroniza o `editingIndex`** — `handleDelete` só zera o índice quando o item apagado É o que está em edição. Apagar a pergunta 1 enquanto edita a 3 deixa `editingIndex=3` apontando para outra pergunta. Causa-raiz: `questions` é `string[]` e todo o estado é do pai indexado por posição. O conserto é dar **id estável** às perguntas — mudança de contrato do prop, propagada aos pais em audience/forms.
- [ ] **[web][ui] `FeedCard` anula as keys dos filhos** — `apps/web/packages/aira-ui/src/components/feed-card.tsx:89-91` envolve cada item em `<li key={i}>`, então as keys estáveis adicionadas nos 5 feeds (2026-07-30) ficam **inertes em runtime**: a reconciliação é do `<li>`, indexada. Conserto: `FeedCard` reaproveitar a key do nó (`isValidElement(node) ? node.key ?? i : i`), o que também mata um `S6479` lá.
- [ ] **[web][perf] `LibraryView:603` passa handler inline para `onCollapsedChange`** — declarado sem `useCallback` em `LibraryView.tsx:168`, faz o contexto do `PageSidebarLayout` mudar a cada render, anulando ali o `useMemo` do Provider (o outro caller, `SettingsView:308`, passa setter estável e tem ganho pleno).
- [ ] **[web][design-system] `Button` precisa da variant `aria-disabled:`** — `packages/aira-ui/src/components/button.tsx` codifica o estado inativo em ~10 regras `disabled:` nas 8 variants. Espelhá-las com `aria-disabled:` (Tailwind v4 suporta nativamente) + guard de `onClick` **fecha as 3 últimas issues de reliability** (`typescript:S6845`) e leva o rating de C para A. Hoje os call sites usam `<span tabIndex={0}>` envolvendo `<Button disabled>` — remover esse span seria regressão de a11y, porque é a única via de teclado até o tooltip com o motivo.
- [ ] **[web][bug] `document-sse.service.ts` perde o último frame** quando o stream não termina com `\n` — o `personas-sse.ts` faz flush da cauda, ele **descarta**. Divergência real entre os dois parsers, fixada em teste e JSDoc em 2026-07-30, não corrigida.
- [ ] **[web][bug] `document-sse.service.ts:30`: o `fetch` está fora do `try`** — um `AbortError` na própria requisição **rejeita a promise** em vez de virar `onError`. Coberto por teste explícito.
- [ ] **[web][limpeza] Código morto em `LibraryView.tsx`** — `setEditingSquad` e `setSquadDialogOpen(true)` nunca são chamados, então `handleSaveSquad`/`handleDeleteSquad` são inalcançáveis e o `SquadFormDialog` nunca abre; o ramo de criação em `handleSaveExpert` também é inalcançável.
- [ ] **[web][a11y] O textarea de Contexto não tem label acessível** em `CreateWorkspaceModal.tsx:434-441` — o `<button>` "Contexto" não está associado ao campo.
- [ ] **[web][limpeza] `serializePersonaFull` e `serializeInterviewFull` são CÓDIGO MORTO** em `apps/web/src/features/workspaces/services/artifact-service.ts` — verificado no monorepo inteiro: nenhuma referência, e o `retrievalService` que o comentário de `:90-93` cita **não existe no repo**. Foram exportadas em 2026-07-30 só para poder testá-las. Apagá-las removeria 2 issues HIGH, ~250 linhas, o teste novo e a exportação. Decisão do usuário pendente.
- [ ] **[web][sonar] 8 MEDIUM novas** introduzidas pelas refatorações de complexidade da fase 1d (`new_software_quality_medium_issues` = 8). O total caiu 292 → 271, mas essas 8 são dívida nova — tratar na fase 2.
- [ ] **[web][bug] Corrigir `I-WEB-01`** — upload conclui e não emite toast, não registra fonte, não some da lista, e o retry não reenvia. Diagnóstico completo no incidente; há teste que fixa o comportamento errado e diz o que inverter.
- [ ] **[web][sonar] `SyntheticUsersGridProps.onDeleteRun` tem o mesmo tipo frouxo** (`() => void`) que o `onDelete` corrigido em 2026-07-30, e recebe `async () => {}` em `HomeQualiView.tsx:238` e `PersonasStep.tsx:87`. É a próxima ficha a cair: se `PersonaCard`/`PersonaListItem` awaitarem esse handler, aparece o mesmo `typescript:S4123`.
- [ ] **[web][limpeza] `RunGroupHeader` em `SyntheticUsersGrid.tsx` é código morto** — definido, não exportado, não renderizado em lugar nenhum (`groupByRun`/`RunGroup` só alimentam `allClusters`). Candidato a remoção num passe próprio.
- [ ] **[web][sonar] Regex ambíguo em `squad-zip-parser.ts:59,70`** — melhoria defensiva sugerida no inventário de hotspots: trocar `\s*\n\s+` por `[^\S\n]*\n[^\S\n]+` remove a ambiguidade sem mudar o que casa. Classificado como `ACKNOWLEDGED`, não é vulnerabilidade (browser do próprio usuário).

- [x] **[segurança][RBAC api-app] `NetworkPolicy` criada** — `infra/k8s/15-network-policy.yaml`: ingress de api-app liberado só p/ `api-gateway`+`api-auth` (porta 3001), api-personas só p/ `api-gateway` (8000). Validado com `kubectl apply --dry-run=client`. **Pendente operacional:** habilitar enforcement de Network Policy no AWS VPC CNI (EKS) — sem isso o manifesto é inócuo. Não incluído no overlay local (kindnet não enforce).

- [x] Executar `pnpm --filter api-app prisma migrate dev --name add-plans-and-extend-tenant` — ✓ aplicada (validado 2026-05-28)
- [x] Executar `pnpm --filter api-app prisma migrate dev --name extend-tenant-customer-fields` — ✓ aplicada (validado 2026-05-28, "Database schema is up to date!", 10 migrations)
- [x] Testes unitários Onda 1 — ✓ todos passam (plan + customer use cases, validado 2026-05-28)
- [x] Corrigir falhas pré-existentes em controller specs — ✓ migrado para vi.fn()/vi.Mocked e delete-document spec corrigido (validado 2026-05-28, 45 arquivos 265 testes passando)
- [ ] Testes de integração `test:integration` para admin — **parcial:** os guards admin têm e2e em **vitest** (`test:e2e`, ver D-KCR-02). O harness `test/integration` (jest+ts-jest) **continua não instalado/morto** — os specs de email-templates lá dentro nunca rodaram. Decidir: portar para vitest ou instalar jest.
- [x] Implementar US-002 (Gerenciar Membros do Cliente) — Done ✓ (2026-05-28, 311 testes)
- [x] Implementar US-004 (Gerenciar Membros MJV) — Done ✓ (2026-05-28, 311 testes)
- [x] Implementar edição cadastral do cliente — GCC-US-04 (`PATCH /admin/customers/:id`) + EditTenantInfoModal — Done ✓ (2026-05-29, ver D-ADM-05)
- [ ] Executar migration `extend-user-invite-status-add-mjv-assignments` em staging/prod (requer Docker)
- [ ] Executar migration `20260529005242_extend_tenant_identity_contact_address` em staging/prod
- [ ] **Dívida (D-GCC-09 — parcial):** unificar criação + cadastro completo. `firstAdminName`/`firstAdminEmail`/`sendWelcomeEmail` agora são enviados e persistidos (D-CWE-01). **Ainda pendente:** identidade (`legalName`, `cnpj`…), contato e endereço do `CreateTenantModal` não são enviados no POST — cliente nasce incompleto nesses campos até a 1ª edição (`PATCH`).
- [ ] Implementar Onda 3: US-003 (Gerenciar Feature Flags)
- [x] **[CRÍTICO][segurança] Higienizar headers de entrada no api-gateway** — ✓ **RESOLVIDO** 2026-06-01 pela feature `auth-roles-keycloak-nativas` (ver D-KCR-01). Gateway deleta `x-app-role`/`x-app-roles`/`x-tenant-id`/`x-internal-token` antes de derivá-los das claims (KCR-03), endurece o JWT (RS256+iss+azp/aud, KCR-04/05/06) e o `api-app` valida o JWT por conta própria (`JwtAuthGuard` jose/JWKS, 401 vs 403, KCR-07/08/09). Header forjado não concede mais acesso.
- [ ] **Provisionar client roles do `nest-app` no Keycloak MJV real (staging/prod):** o client `nest-app` + as 4 client roles foram adicionados só ao realm **dev** (`realm-aira.json`). `ensureUserRole` atribui a client role em runtime (aditivo), mas a **existência** das roles no client `nest-app` precisa estar garantida no Keycloak compartilhado. Ação: introspeccionar um token pós-login e confirmar `resource_access.nest-app.roles` (nota de incerteza #2 do design `auth-roles-keycloak-nativas`).
- [x] **[QT] Empty-state da busca de internos MJV** (2026-06-05) — substituído `div` border-dashed por linha `<tr><td>` dentro do `<tbody>` (desktop) e `<li>` na lista mobile, com `px-3 py-6 text-center text-muted-foreground` (mesmo layout do accordion de Consumo). Cobre busca client-side e server-side (when `members=[]`). Arquivo: `apps/web/src/features/settings/components/MembersList.tsx`.
- [x] **[QT-001] Recarregar auditoria ao alterar role de interno** (2026-06-05) — `.specs/quick/001-audit-refresh-on-role-change/`. Após role change em `/settings/internals`, incrementar `auditRefreshKey` no `InternalMembersDrillIn` e passá-la como `key` para `AuditSectionInternal` via nova prop `auditRefreshKey` no `OperationsPanel`. Arquivos: `OperationsPanel.tsx`, `InternalMembersDrillIn.tsx`.
- [ ] **[internos-ativar-desativar] Ativar/Desativar membro interno** (2026-06-05) — `.specs/features/internos-ativar-desativar/spec.md`. Gap full-stack: 2 endpoints PATCH (disable/enable), 2 use cases, repo disable/enable, hook frontend, wiring no InternalMembersDrillIn. Schema já tem `User.status`+`User.disabledAt` — zero migração. 11 arquivos (T1–T10).
- [ ] **[personas-llm-model-from-config] T6** — default `--model` dos scripts CLI legados → `config.LLM_MODEL` (import protegido). Só o guard da Responses API foi aplicado. Ver D-LMC-01.
- [ ] **[personas-llm-model-from-config] T7** — gravar `LLM_MODEL=gpt-5.4` no secret prod `dev/aira/app` (merge; confirmar antes de sobrescrever). Operacional/VPN.
- [ ] **[personas] Remover `print(provider.model)` de debug** em `services/persona.py` (commit `9b39e19`, chore) antes do merge.
- [ ] **[personas] Avaliar upgrade `openai` ≥1.66** — corrige bug de schema strict + habilita Responses API (ver L-LMC); hoje contornado por `_strict_response_format`.

- [x] **[ai-squad-sessoes-persistencia] ✅ EXECUTADA (T1–T14) — sessões do AI Squad em Postgres** (2026-07-19) — `.specs/features/ai-squad-sessoes-persistencia/spec.md`. Nasceu do recorte dos itens fora de escopo de `ai-squad-triagem-dados-reais`; cobre os itens 2 (listagem/histórico), 3 (conteúdo do entregável) e 4 (versionamento → só remover o seletor fake). **Decisões do usuário (2026-07-19):** fatiar em 3 specs; store = **Postgres**; remover `MOCK_VERSIONS` do `CanvasHeader`. Achados que corrigem o enunciado original: (a) o item 3 **não** é backend inexistente — os artefatos já são markdown real em disco (`filesystem_artifact_repository.py:25-30`) e o `deliverable` só descarta o texto (`deliverable.py:24-27`); (b) o motivo real da mudança de store é que o checkpoint do LangGraph é **SQLite por sessão**, logo o `resume` do gate HITL **já quebra hoje** entre containers; (c) a identidade já chega no serviço via gateway (`x-user-sub`/`x-tenant-id`, `plugins/tenant-context.ts:33-46`) — o `api-ai-squad` só não lê. **Decisão do driver RESOLVIDA (2026-07-19): `AsyncPostgresSaver` com psycopg v3.** O serviço passa a ter **3 drivers** (asyncpg no app, psycopg3 no checkpoint, psycopg2 no Alembic) e **2 pools** sobre o mesmo `DATABASE_URL` — consequência do acoplamento do LangGraph a psycopg3, não preferência; LGPL do psycopg3 aceita. `design.md` (§2 ciclo de vida do pool no lifespan, §3 schema `ai_squad`, §4 mudança de contrato do `ArtifactRepository`) e `tasks.md` (T1–T14, 5 fases) escritos. **EXECUÇÃO CONCLUÍDA 2026-07-19 (T1–T14, branch `feat/api-ai-squad`, NÃO pushada).** Gates finais: `api-ai-squad` **161 passed** (`pnpm test` = unit + integração sem banco; o `scripts/test.mjs` foi ampliado na T14/T13 — antes rodava só `tests/unit` e deixava 12 testes fora de gate NENHUM) + **13 passed** (`pnpm test:pg`, exige `AI_SQUAD_TEST_DB` e Docker) + `alembic check` limpo; `apps/web` **631 passed / 8 falhas pré-existentes** (não são regressão). **Critério de aceite 8 PROVADO:** `plan` num processo e `resume` em outro (`subprocess`), sem objeto Python em comum, só a tabela `ai_squad.checkpoints` — com o limite declarado de que a topologia é reduzida ao par `budget_gate → hitl_gate` porque os nós de fase chamam o LLM Azure (R5). **A UAT NÃO rodou:** nenhuma sessão foi executada ponta-a-ponta com agentes reais, e o boot completo (`/health/ready` 200) exige corpus `CREW_CONTENT` + VPN. Achados de execução que o design não previa: (a) o serde msgpack com a allowlist de tipos de domínio estava embutido no adapter SQLite — extraído p/ módulo compartilhado, senão um checkpoint escrito por um checkpointer não seria legível pelo outro, que é **exatamente o critério de aceite 8**; (b) `sse_drive`/`sse_resume` **engolem** a exceção do motor e a devolvem como `event: error` no fio, então o `except` da rota nunca a vê — o status é derivado por frame e **parte de `error`**, de modo que fio sem evento terminal não deixa a sessão presa em `running` (é o bug "fim de stream ≠ sucesso" desta plataforma); (c) `create_session_dir` **mudou de port, não de existência** (port novo `SessionWorkspace`) — a pasta segue necessária p/ os visuais E p/ o `checkpoint.db` do caminho sqlite; (d) `x-tenant-id` é canonizado via `str(UUID(raw))` porque duas grafias do mesmo UUID escopariam listagens diferentes. Incerteza remanescente: em que schema o `AsyncPostgresSaver.setup()` cria as tabelas de checkpoint — **confirmado que o pacote Python NÃO tem opção de schema** (só o JS tem `{schema}`; há feature request de paridade aberta), então o único lever é `options=-csearch_path=ai_squad` nos kwargs do pool, a verificar empiricamente na T3.

- [x] **[ai-squad-sessoes-persistencia] 🔒 SQSP-09 valia em 1 de 4 rotas — CORRIGIDO (2026-07-20)** — achado por verificação em duas passadas de uma spec já marcada como executada e verde. `require_owner` (`adapters/http/auth.py`) só **autentica**; quem autoriza é a rota, e só `deliverable.py` comparava o dono. `plan`/`resume` (`work.py`) e `select-squad` (`squad.py`) usavam o `owner` apenas para montar o `SessionTracker`. Como o `id` é adivinhável (`dispatch-{slug}-{timestamp}`) e o checkpoint é escopado só pelo `thread_id`, um `resume` sobre id alheio **recompilava o grafo de outro tenant e o streamava de volta a quem chamou**, além de escrever `status`/`team_slug` na linha do outro. **Fix:** `adapters/http/session_access.py` (`ensure_session_owner`) nas três rotas, **antes do primeiro `yield`** (depois dele a resposta já é 200 e a recusa viraria `event: error` num SSE); `must_exist=True` só no `resume`. **Lição que vale para toda spec desta plataforma:** o gate ficou verde porque **nenhuma das três rotas tinha teste HTTP** — o único teste de propriedade cobria a rota que já estava certa, e um critério de aceite marcado ✅ pode estar provado contra uma amostra de 1. Testes novos verificados **por mutação** (com a guarda desligada, 4 ficam vermelhos), o que a ausência de teste original não teria revelado. **Em aberto (defesa em profundidade):** `session_repository._update` segue com `where(id == session_id)` sem `tenant_id`/`user_sub` — escopar exigiria mudar o port `SessionRepository`, que hoje documenta "quem escopa é a rota". A borda está fechada; um chamador futuro que esqueça não tem rede.

- [x] **[api-ai-squad] 🔧 Boot local quebrado (`relation "ai_squad.catalog_teams" does not exist`) — DIAGNOSTICADO E DESTRAVADO (2026-07-20)** — o boot morria no `seed_catalog_on_boot` (`main.py:101`). **Não era bug de código; eram três coisas empilhadas:** (1) quem roda `alembic upgrade head` é o `entrypoint.sh:7`, e subir por `uvicorn` direto **pula a migração**; (2) o `DATABASE_URL` efetivo resolve para **`localhost:5432/aira_app`**, não para o `aira_ai_squad` da convenção do serviço — ele vem do secret LocalStack `local/aira/app`, que é o `DATABASE_URL` **genérico do app**; é a materialização do bloqueio R2 ("`DATABASE_URL` não existe em secret nenhum do `api-ai-squad`" ⇒ o serviço herda a chave do app); (3) `aira_ai_squad` estava uma revisão atrás (`b7e2c41f8a30`, sem o catálogo) e `aira_app` não tinha o schema `ai_squad` de todo. **A armadilha que fecha o cerco:** o MESMO secret entrega `DATABASE_URL` **e** as credenciais Azure, e a precedência é `init > secret > env > .env` — zerar `AWS_SECRET_ARN` para forçar o banco derruba o LLM (`ConfigError: OpenAI API key não configurada`), então **não existe combinação de env que dê banco certo E LLM**. Trocar o `DATABASE_URL` dentro do secret resolveria e **quebraria os outros serviços que o leem**. **Saída aplicada:** migrar os DOIS bancos (`alembic upgrade head` em cada) — `aira_app` passou a hospedar o schema `ai_squad`, que é exatamente para isso que o schema é dedicado, e `aira_ai_squad` ficou intacto com as sessões antigas. Resultado verificado: **`>>> BOOT OK`** com o secret ativo e sem env especial — `[Seed] catálogo semeado do corpus (times=7, experts=20)`, `[Boot] motor pronto (teams=7, catálogo=7, versão=27)`. **Isto é evidência nova para o critério 1 de `ai-squad-sessoes-persistencia`**, que estava "não verificado por exigir corpus + VPN": o boot COMPLETO sobe (o `CREW_CONTENT` resolve para `src/content`); o que segue sem prova é a chamada real ao LLM. **Decisão em aberto para dev:** se a intenção for banco separado, o `api-ai-squad` precisa de chave própria em `dev/aira/app`; se schema dedicado dentro do banco do app bastar, R2 está resolvido e deve ser fechado como tal.

- [ ] **[dev-tooling] `provision-aws.mjs` não sincroniza o ARN do `api-ai-squad` + `replace` sem `/g`** (2026-07-20, achado ao destravar o boot acima) — `writeApiEnvArn` (`scripts/dev/provision-aws.mjs:543-566`) escreve o `AWS_SECRET_ARN` em **5** `.env` (`api-app`, `api-auth`, `api-gateway`, `…-quali-legacy`, `…-quali`) e **não inclui `apps/api-ai-squad`** — mesma classe de gap que já mordeu o `api-personas-quali` (ver [[feedback_secret_manager_full_arn]]). Consequência observada: o `.env` do `api-ai-squad` tem **DUAS** linhas `AWS_SECRET_ARN` (sufixos `-8dd172` e `-38f26c`), editadas à mão em momentos diferentes; **a última vence**. Agrava: o `regex.replace` de `:556` **não tem flag `g`**, então atualiza só a PRIMEIRA ocorrência — mesmo incluindo o app na lista, um `.env` com linha duplicada continuaria com a linha efetiva desatualizada, e o sintoma seria `ResourceNotFoundException` depois de um re-provision (o sufixo do ARN muda a cada recriação no LocalStack). Fix: adicionar o `api-ai-squad` à lista **e** trocar o replace por remoção de todas as ocorrências antes de reescrever uma só. Limpar a linha duplicada do `.env` é higiene imediata.

- [ ] **[api-ai-squad] ⚠ Janela de perda de checkpoint no shutdown — investigar drain antes de fechar o pool** (2026-07-19, achado da T13 de `ai-squad-sessoes-persistencia`; **NÃO é bug daquela spec e não foi corrigido lá**) — o `_drive_loop` faz `aclose()` no gerador ao ver o interrupt, e o `aclose` **cancela as tasks de background** em que o LangGraph roda o `aput` do checkpoint (`AsyncPregelLoop._checkpointer_put_after_previous`). A T13 mediu que fechar o pool logo depois mata o `aput` com `PoolClosed`. Em regime normal isso não morde (o pool vive no `AppState` e não fecha ao fim de um `plan`), **mas o `close()` do pool no shutdown do lifespan tem exatamente a mesma janela**: derrubar o serviço durante um `plan` pode perder o último checkpoint — justo o cenário de deploy/scale-in em Fargate, que é o que motivou tirar o checkpoint do SQLite. Merece investigação própria: dar *drain* nas tasks pendentes antes de fechar o pool? Aguardar o `aput` de forma explícita em vez de depender do background do LangGraph? Reproduzível pelo caminho já montado em `tests/integration/test_pg_checkpoint_cross_process.py`.

- [ ] **[api-ai-squad] ⛔ Bloqueios operacionais de `ai-squad-sessoes-persistencia` — nenhum é código** (2026-07-19) — a spec está executada e verde no gate, e **nada dela funciona em dev** até estes três caírem: (i) **`DATABASE_URL` não existe em secret nenhum** do `api-ai-squad` — precisa da chave em `dev/aira/app` **e** do schema `ai_squad` criado no RDS (R2). Sem ela o serviço não tem banco, e as rotas de sessão respondem **503** de propósito (o fallback de disco foi REMOVIDO na T8: servir por disco devolveria o entregável de qualquer sessão a qualquer usuário autenticado); (ii) **dev roda a imagem antiga do `api-squad`** (CRUD, porta 5802) — nada desta spec existe lá até rebuild+redeploy da branch `feat/api-ai-squad` (ver `project_api_ai_squad_dev_deploy_gap`); (iii) **UAT de execução ponta-a-ponta exige LLM Azure via VPN** (R5) — **listagem** e **entregável** são testáveis com sessão semeada direto no banco, sem LLM; a **execução** não é.

- [ ] **[ai-squad] ⚠ Resíduo do CRUD morto no banco local + convenções recuperáveis do histórico** (2026-07-19, descoberto ao executar a T1 de `ai-squad-sessoes-persistencia`) — o `apps/api-ai-squad` **já teve Postgres** (CRUD Squad/Agent com SQLAlchemy+Alembic), removido pelo commit `7f4d846e`. Consequências vivas: (a) a convenção deste serviço é schema **`ai_squad`** (não `squad`), databases `aira_ai_squad`/`aira_ai_squad_test` provisionados por `docker/postgres/init/01-create-databases.sh:11-12`, env de teste `AI_SQUAD_TEST_DB` — tudo pré-existente, **não inventar nome novo**; (b) o scaffold Alembic (`alembic.ini`, `env.py`, `script.py.mako`, `versions/0001_initial_schema.py`) é **recuperável** via `git show 7f4d846e^:apps/api-ai-squad/alembic/env.py` — reusar em vez de reescrever a partir do quali; (c) **HAZARD**: o database local `aira_ai_squad` ainda tem `ai_squad.alembic_version = '0001_initial'` (+ tabelas `squads`/`agents` vazias) apontando para uma cadeia que não existe mais no repo → cadeia Alembic nova falha com "Can't locate revision identified by '0001_initial'", mesma classe do crash loop do `api-personas`. Limpar com `DROP SCHEMA ai_squad CASCADE` nos dois databases e documentar no README: **toda máquina que rodou o app antigo tem a mesma pedra**.

- [ ] **[ai-squad-chat-followup] PLANEJADA (spec+design+tasks escritos 2026-07-20, T1–T9) — aguardando aprovação para executar** — `.specs/features/ai-squad-chat-followup/`. **Decisões do usuário (discuss 2026-07-20):** (1) chat de **leitura** — responde sobre o entregável, **não** altera artefato (alterar esbarraria em DR-3 da spec de sessões: `write_phase_artifact` sobrescreve); (2) histórico **persistido** em `ai_squad.session_messages` nova; (3) transporte **SSE**, e o contrato JSON do protótipo (`{question}→{answer}`) foi **descartado**. Achados da investigação que baratearam a feature: (a) **o backend do protótipo `/api/sessions/{id}/chat` NÃO EXISTE neste repo** — `grep "/chat"` em todo `.py` do monorepo dá zero; o contrato é conhecido só pelo cliente TS contra `localhost:5810`, então não há nada a portar; (b) **o grafo LangGraph não precisa ser tocado** — `LLMPort.invoke_text` (`ports/llm.py:85-89`) é chamada de texto livre sem `response_format`/tools, e `routes/analyze.py` já é precedente de rota que chama LLM sem grafo; (c) o contexto da resposta já está pronto e escopado em `session_artifacts.content`; ler o checkpoint seria caro (serde msgpack + VOs não-serializáveis) e desnecessário. **DD-16 — custo do chat é INVISÍVEL e fica como dívida:** `invoke_text` devolve só `str`, ao contrário de `invoke_orchestrator`/`invoke_verdict` que devolvem tokens, então gravar `tokens_spent` exigiria mudar o `LLMPort` (5 consumidores) por uma coluna; se a medição virar requisito, o caminho é `invoke_text` devolver uma `TextInvocation`. **R2 é o risco alto:** esta feature *é* qualidade de resposta de LLM — o gate prova contrato/escopo/persistência/corte de contexto e **não diz nada sobre a resposta ser boa**; a UAT com Azure via VPN não é substituível por teste. A spec puxou para o escopo um bug adjacente: `CanvasView.tsx:574-576` faz um 503 do entregável renderizar como "sessão concluída sem artefatos".
  - *(enunciado original preservado:)* item 6 do recorte. `CanvasView.tsx:708-723` responde com texto fabricado no modo AI_SQUAD (`streamMockText`), porque só o protótipo `crew-engine` tem `POST /api/sessions/{id}/chat` (`squad-engine.ts:427`); o `api-ai-squad` só tem `resume`, que é resposta a gate HITL, não chat livre. **Independente do store** — não espera a spec de sessões.

- [x] **[ai-squad-catalogo-persistencia] EXECUTADA (T01–T20, T22, T23; 23 commits em `feat/api-ai-squad`, NÃO pushados) — CRUD real do catálogo de times/experts** (2026-07-19) — gates: api-ai-squad **261 unit + 93 pg**, web **700 passed** (8 falhas pré-existentes, 1 erro tsc pré-existente), api-gateway **119 sem alteração** (prova que o proxy por identidade não precisou mudar). **T21 (UAT) PENDENTE** — exige VPN + LLM real. Achados da execução: (a) **T22 e T23 acrescentadas** porque o plano tratava "o motor" como um consumidor só — execução (`select-squad`/`plan`) e **triagem/dispatcher** leem o catálogo por portas diferentes, e sem a T23 um time criado na tela rodaria mas **nunca seria sugerido** na triagem (violação da SQCP-05); (b) design corrigido na T01 — `slug` como PK contradizia o soft delete, virou PK substituta + índice único parcial `WHERE deleted_at IS NULL`; (c) `build_registry_from`/`build_team_catalog_from` são **código morto** (0 chamadores, superados pelo holder); (d) o `lifespan` do `main.py` **não tem cobertura de teste** — todo o wiring de boot é verificável só por leitura, o que eleva a importância da UAT; (e) `onEditSquad` nunca era ligado no `SquadsExplorer`: editar e excluir squad eram **inalcançáveis pela UI** antes desta spec. Decisões por omissão que merecem revisão do usuário: `quality_gate.enabled=false` e `deliverables.dual_track=false` como default de time criado pela tela. Ver `project_ai_squad_catalogo_persistencia.md`.
  - *(entrada original do planejamento, preservada:)* **PLANEJADA (spec+design+tasks aprovados)** (2026-07-19) — `.specs/features/ai-squad-catalogo-persistencia/` (spec.md SQCP-01..23, design.md DD-1..6, tasks.md T01–T21 em 6 fases). Desenho: `CompositeContentSource` (banco p/ times+experts, disco p/ receitas/primitivas/knowledge) mantém `build_registry` intacto; frescor entre tasks por contador `catalog_version` (1 SELECT/request, rebuild só quando muda); seed no boot com advisory lock, abortando se o corpus vier vazio. **Achado A1/A2 durante o design** (`domain/content/bindings.py:16-31`): `validate_bindings` exige `member.role` ∈ roles da **receita**, então (A1) `recipe` teve de subir para a tela — emendou SQCP-11/12 — e (A2) o fail-fast do `BindingError` derrubaria o `Registry` inteiro por 1 linha ruim escrita por usuário → SQCP-23 (validar no write com 422, isolar no build com log) = T06, o risco RD-1. Tasks críticas: T06 (tolerância), T17 (`SquadFormDialog` com receita+papel por membro, RD-3), T20 (integração provando que time criado pela API **executa** sem restart — fecha a colisão C3). O bloqueio do store foi resolvido no Discuss: **D1** Postgres schema `ai_squad` (reusa pool/Alembic/port-adapter da spec de sessões; descartados corpus-via-git e overlay), **D2** CRUD completo de times **e** experts, **D3** catálogo **global** (sem tenant), **D4** **seed único** do corpus → banco vira fonte da verdade, corpus deixa de ser lido em runtime p/ times/experts. A leitura do código achou 3 colisões que o enunciado não mostrava: **C1** o catálogo é cache de boot em `AppState` frozen por design declarado (`teams.py:3-5`, `main.py:90-93`, sem TTL/reload) — escrever obriga a inverter isso, e em 2+ tasks Fargate a escrita seria invisível; **C2** o formulário do web não coleta o que o domínio exige — o **corpo markdown do agente é o prompt dele** (`domain/content/agent.py:3-5`) e o `ExpertFormDialog` só coleta name/role/description/traits, e `SquadFormValues` não tem `recipe` (define o grafo executado) nem `role` do membro; **C3** o corpus alimenta 2 consumidores (rotas **e** `build_registry` do motor) — migrar só as rotas faria um time criado na tela listar e **não existir** para o motor. Brinde: `leadId` deixa de ser `null` fixo (`projection.py:129`). Fora de escopo: tenant, editar receitas/primitivas/knowledge, versionamento, escrever de volta no git.

- [ ] **[web] Avaliar ligar `strictNullChecks` no `apps/web`** (2026-07-19, descoberto na T5 de `ai-squad-triagem-dados-reais`) — `apps/web/tsconfig.json` não tem `strict` nem `strictNullChecks`. Efeito prático: afrouxar um tipo para `| null`/opcional é **documentação apenas**, e `tsc --noEmit` não aponta os call-sites que assumiam não-nulo. Na T5 isso escondeu uma quebra real (`item.expert.id` em `DeliveryCanvas.tsx` com entregável de fase, que não tem expert dono) — `TypeError` em produção passando verde no gate. **Nenhuma spec deste repo deve usar "o tsc vai apontar" como estratégia de verificação no web.** Ligar a flag é grande (cascata em todo o app), então merece spec própria com corte por diretório.

- [x] **[ai-squad-catalogo-seed-migration] ✅ EXECUTADA (T1–T6) — catálogo semeado por migration, não mais no boot** (2026-07-20) — `.specs/features/ai-squad-catalogo-seed-migration/`. **Pedido do usuário:** "inserir os dados de cada team no banco e buscar direto do banco" — evolução do **D4** de `ai-squad-catalogo-persistencia`. **Achado que reenquadrou o pedido:** a leitura em runtime JÁ vinha do banco desde SQCP-05 (`composite_content_source.py:61-77`); o corpus `content/teams` só alimentava o **seed de boot** (`main.py:101`). O usuário viu "content/teams" no erro de boot e concluiu "usa o banco" — mas o único uso era o bootstrap. **Decisão (discuss):** trocar o seed-de-boot por uma **migration Alembic com dados embutidos** (não popular via seed no lifespan). **Isto DERRUBA a objeção original ao migration-approach** (o docstring do antigo `seed_catalog.py:4-8` dizia que migration "teria de ler o disco/CREW_CONTENT"): o snapshot JSON é gerado OFFLINE por `scripts/gen_catalog_snapshot.py` (reusa as funções PURAS de `catalog_mapping.py` → fidelidade sem transcrição) e empacotado na imagem (`COPY . /app/`), sempre presente — a migration NUNCA lê o corpus. **Entrega:** (1) gerador + snapshot `alembic/versions/data/d4e5f6a7b8c9__catalog_seed.json` (20 experts, 7 times); (2) migration `d4e5f6a7b8c9` (down=`c4a91d7b2e58`) com **guard idempotente** (conta `catalog_teams`, no-op se ≥1 — cobre instalação já semeada pelo boot antigo, senão o índice único parcial explodiria) + `bulk_insert` experts→teams + bump de `catalog_version`; downgrade remove só linhas do seed (`created_by_sub IS NULL AND slug=ANY`), preservando time da tela; (3) removidos `application/seed_catalog.py`, `adapters/persistence/catalog_seed_guard.py`, `tests/integration/test_pg_seed_catalog.py` (10 testes) + wiring em `main.py`/`dependencies.py`. **Gates:** `pnpm test` **280 passed**, `pnpm test:pg` **86 passed** (93−10+3), `alembic check` limpo. **UAT REAL (T6):** `alembic upgrade head` no `aira_app` (banco de boot via secret LocalStack) semeou 7/20/version=27; boot uvicorn → `/health/ready` **200** + `[Boot] motor pronto (teams=7, catálogo=7, versão=27)` com **zero `[Seed]`**. **CONSTRAINT explícita (CSM-07/não-objetivo):** isto NÃO elimina `CREW_CONTENT` do boot — receitas/knowledge/visuais/lint seguem lidos do disco (`composite_content_source.py:73-76`); só o catálogo de times/experts saiu do disco. **Desvios conscientes:** (a) `agent_personas.py`/`load_agent_personas` MANTIDOS (o gerador os reusa; não são mais runtime mas não são órfãos); (b) `test_pg_catalog_migration.py` fixado na revisão `c4a91d7b2e58` em vez de `head` — a nova revisão de seed bumpa `catalog_version` e quebrava a asserção `version == 0` daquele teste. **Corrige o gap do boot local desta sessão:** o `.env` ganhou `CREW_CONTENT=src/content` (ainda necessário p/ receitas) e o boot deixa de depender do seed achar o corpus. Branch `feat/api-ai-squad`, **NÃO commitada**.

- [ ] **[inspector-cve-critical-2026-07] SPEC ESCRITA — aguardando aprovação para Design/Tasks** (2026-07-24) — `.specs/features/inspector-cve-critical-2026-07/spec.md` (ICV-01..12). Coleta real do Inspector em 2026-07-24: **48 CRITICAL ativos** (eram 98 em jun) / 562 no total. **Decisões do usuário:** análise **+** remediação · sem-fix → **supressão justificada** · higiene ECR **dentro** do escopo · `frontend` → **só o curl**. Os 48 se dividem em 4 grupos: (1) `pnpm 9.12.0` CVE-2024-53866 em api-app/auth/gateway → fix 9.15.0 — **autoinfligido pela spec anterior**, que trocou `corepack` por `RUN npm install -g pnpm@9.12.0` e o fez **também nos estágios `runner`**; (2) 8 CVEs de `curl 8.20.0` no `frontend` (alpine) → fix `8.21.0-r0`; (3) `glibc 2.41` + `perl 5.40.1` no `python:3.13-slim` (api-personas **e** api-squad), `fixedInVersion=NotAvailable`, `vendorSeverity` do Debian = "not yet assigned" (o 9.8 vem do NVD); (4) **29 findings em 9 imagens untagged**. **Causa mecânica do grupo 4 identificada** (`pipeline-construct.ts:201-203`): cada build empurra `:$COMMIT` **e** `:latest`, o `:latest` anterior vira órfão, e **não existe lifecycle policy** (`LifecyclePolicyNotFoundException`) → `repo` tem **121 imagens, 115 untagged**. O `D-1` da spec de junho (limpeza ECR) foi deferido e o passivo **dobrou**; o `NFR-4` (supressões) também ficou aberto — `inspector2 list-filters` = **zero filtros**. **Achados adjacentes que restringem a verificação:** **A-1** o pipeline de `api-personas` aponta para `apps/api-personas-sinteticas-quali-legacy`, que **não existe no repo** (build falharia); **A-2** `api-squad` **não está no CDK** (a imagem tagueada de 2026-07-17 chegou por push manual) — o escopo só fecha porque o grupo 3 é supressão e não exige rebuild dessas duas; **A-3** a imagem `frontend` é buildada de `apps/web/Dockerfile`, que é o **servidor de dev do Vite** (`NODE_ENV=development`, `vite --host`) — deferido por decisão do usuário, merece spec própria; **A-4** `apps/web/Dockerfile` ficou fora da remediação de junho (segue em `node:24.16-alpine`). **R-6 a confirmar antes de executar:** o papel SSO atual pode não ter escrita no Inspector/ECR.

- [ ] **[inspector-cve-critical-2026-07] DESIGN ESCRITO — aguardando aprovação para Tasks** (2026-07-24) — `design.md` (F0–F4, DD-1..13, R-6..R-10) + baseline congelada em `baseline-critical-2026-07-24.json` (os 48 findings). **Cinco verificações empíricas contradisseram a spec; duas invalidaram requisitos, e a spec foi corrigida:** (**V-1**) o `A-3` estava errado — a imagem `frontend` do ECR **não** é o dev server do Vite, é **`httpd:2.4.68-alpine`** servindo `COPY ./dist/` estático com `vhost.conf`+`mod_rewrite`; `apps/web/Dockerfile` **nunca** foi httpd-based (git: 2 commits, ambos Vite) e `vhost.conf` não existe em nenhum projeto local ⇒ **o Dockerfile do front está FORA deste monorepo** (provável GitLab interno) e a frente F2 (8 dos 11 findings acionáveis) fica **BLOQUEADA** — é o R-7, risco alto; (**V-2**) rebuild puro **não** corrige o curl: `httpd:2.4-alpine` upstream ainda traz `libcurl-8.20.0-r1` embora Alpine v3.24/main já publique `8.21.0-r0` ⇒ exige `RUN apk upgrade --no-cache libcurl` explícito; (**V-3**) a causa dos untagged **não** é o `docker tag :latest` do pipeline CDK — **não existe uma única tag `:$COMMIT` no `repo`**, logo aquele pipeline nunca empurrou para lá; o mecanismo real é push reusando a mesma tag por serviço, que move a tag e órfãoza o digest anterior; (**V-4**) **novo achado A-5: o CDK não descreve esta conta** — `ecr-construct.ts:31` cria repos `aira/*` **inexistentes** e já declara neles a lifecycle policy que falta no `repo` real (untagged>7d + keep-10) ⇒ o AC3 do ICV-07 ("declarar no CDK") é **inaplicável**, `cdk deploy` criaria repos vazios; o mesmo CDK se contradiz (`ecr-construct.ts:26` comenta que o front é Apache, `pipeline-construct.ts:75` builda o Vite); (**V-5**) `pnpm 9.12.0` **confirmado rodando** nas 3 imagens do ECR. **Decisões:** DD-1 pnpm **9.15.9** (não 10/11 — pnpm 10 desabilita lifecycle scripts por padrão e morderia o `postinstall` do Prisma no api-app); DD-2 instalar+usar+`npm rm -g pnpm` no **mesmo RUN** do runner (o CMD é `node dist/…`, não depende dele) ⇒ imagem imune a CVE futura de pnpm, e o AC2 do ICV-02 foi **emendado** (o requisito real é ausência no runtime, não no estágio); DD-6 suppression rule por **`vulnerabilityId` dos 4 CVEs** + `ecrImageRepositoryName=repo` (qualquer escopo mais largo mascararia CVE futura **com** fix); DD-8 janela de **14 dias** para untagged — sem tags por commit, **os órfãos SÃO o único material de rollback**; DD-9 **não** replicar a regra `maxImageCount tagStatus:ANY` do CDK (6 serviços dividem o mesmo `repo`, poderia alcançar imagem em uso); DD-10 aplicar a policy por CLI no `repo` real + registrar a divergência; DD-11 **`get-lifecycle-policy-preview` × task definitions ECS ativas** como guarda do expurgo (lista o que seria removido sem remover); DD-12 se a fonte do front não aparecer, os 8 do curl ficam **ATIVOS, não suprimidos** (existe fix) e a meta cai de ≤8 para **≤16**, honestamente declarada. **Justificativa da supressão verificada em `python:3.13-slim`:** Debian 13.6, `perl-base 5.40.1-6` com **`Essential=yes`/`Priority=required`** (não removível), `libc6 2.41-12+deb13u3`, e `vendorSeverity` do Debian = "not yet assigned" nos 4 (o CRITICAL vem do CVSS do NVD). **F0 antes de tudo:** o papel SSO só foi exercitado em leitura; 3 das 4 frentes exigem escrita (R-6).

- [ ] **[inspector-cve-critical-2026-07] ⛔ F0 RESOLVIDA — o papel SSO é READ-ONLY; 3 das 4 frentes NÃO são executáveis** (2026-07-24) — o R-6 deixou de ser risco e virou **restrição de projeto**, confirmado por duas vias independentes. (1) Sondagens reais contra recursos inexistentes: `ecr:StartLifecyclePolicyPreview`, `ecr:PutLifecyclePolicy`, `ecr:BatchDeleteImage`, `ecr:PutImage` e `inspector2:UpdateFilter` → todos **`AccessDeniedException`** (controle de leitura `ecr:GetLifecyclePolicy` → `LifecyclePolicyNotFoundException` ✓). (2) Política do papel lida direto: `AWSReservedSSO_AIRA-DEV_4bfe24fde1476427` = **`ReadOnlyAccess` + `CloudWatchReadOnlyAccess` + `AmazonInspectorReadOnlyAccess` + `AmazonInspector2ReadOnlyAccess` + `AwsSSOInlinePolicy`**, e `iam:simulate-principal-policy` dá **`implicitDeny`** nas 8 ações necessárias (`inspector2:CreateFilter`, `inspector2:DeleteFilter`, `ecr:PutLifecyclePolicy`, `ecr:BatchDeleteImage`, `ecr:StartLifecyclePolicyPreview`, `ecr:PutImage`, `ecr:InitiateLayerUpload`, `ecs:UpdateService`). **A spec se parte em 3 trilhas:** **A (repositório, executável agora)** = F1 pnpm nos 3 Dockerfiles + `package.json` + higiene do `apps/web/Dockerfile`, provada por `docker build` local + ausência de `pnpm` na imagem + vitest — **sem rescan**; **B (infra, NÃO executável)** = F3 supressão inteira, F4 lifecycle+expurgo inteira, e o **push+rescan** de F1/F2 → vira `dev-request`, e precisa pedir explicitamente ou (i) a execução das ações ou (ii) a concessão das permissões, que são pedidos diferentes; **C (bloqueada)** = F2 curl, barrada **duas** vezes (fonte fora do repo + push negado). **Consequência que precisa estar clara antes de executar:** rodar a trilha A sozinha deixa o código certo e move **ZERO** findings no painel — a imagem vulnerável continua no ECR. A meta `48 → ≤8` depende inteiramente da trilha B. **Isto explica retroativamente a `T10` pendente da spec de junho** ("push+rescan; sem push no dev"): não era falta de pipeline, era `ecr:PutImage` negado — e seguirá bloqueando toda remediação de CVE de imagem até ser resolvido. **R-7 reforçado:** busca por `vhost.conf` e por Dockerfile com `httpd`/`apache2` em todo `/Users/user/Projetos` e `/Users/user/Documents` deu **zero**; os 5 repos GitLab clonados (`aira-plataform`, `paridade-quali-check`, `aira-demo-febraban-squad`, `aira-squad-langgraph`, `aira-squad-mock`) não incluem repo de front — a fonte da imagem `frontend` não está nesta máquina.

- [ ] **[inspector-cve-critical-2026-07] ⚠ ESCOPO REDUZIDO POR DECISÃO ORGANIZACIONAL — só código-fonte** (2026-07-24) — o usuário determinou: *"Essas alterações NÃO PODEM SER EXECUTADAS, pois não temos permissão do time de segurança. RESOLVA apenas os problemas do código fonte."* **A trilha B (infra) sai de vez — não é bloqueio técnico a contornar, é decisão organizacional; não abrir `dev-request`.** Executado (T1–T5): pnpm **9.12.0 → 9.15.9** em `package.json:5` + `apps/{api-gateway,api-auth,api-app}/Dockerfile`, e nos 3 serviços o pnpm passou a ser **instalado, usado e removido no mesmo `RUN`** do estágio runner (`npm install -g pnpm@9.15.9 && pnpm install --prod && npm rm -g pnpm`) — a CVE-2024-53866 some **por ausência do pacote**, não por versão, o que também imuniza contra CVE futura de pnpm. **A única mudança estrutural foi no `api-app`:** os `COPY` de `dist/`, `prisma/` e `prisma.config.ts` **subiram**, porque o `pnpm dlx prisma@7.8.0 generate` precisa rodar antes de o pnpm ser removido (risco R-8 — se o client não gerar, quebra em runtime, não no build). Higiene junto (DD-13): `apps/web` e `apps/web-demo` de `node:24.16-alpine` → `24.18` e corepack `pnpm@9.15.9`, mais um **comentário no `apps/web/Dockerfile` avisando que ele NÃO é a imagem `frontend` do ECR** (a que roda é `httpd:2.4-alpine` e o Dockerfile dela está fora deste repo) — foi exatamente o mapeamento errado de `pipeline-construct.ts:75` que induziu o achado A-3 furado. **NÚMERO HONESTO:** isto endereça **3 dos 48 findings CRITICAL**, e mesmo esses 3 **só saem do painel quando alguém com `ecr:PutImage` publicar a imagem** — o que este papel não tem. A meta `48 → ≤8` da spec **não é alcançável** neste recorte; ICV-03..09 ficam **descopados, não atendidos** (ver `tasks.md` §"Requisitos NÃO atendidos"). **Pergunta em aberto que a redução de escopo criou:** os 8 findings de `glibc`/`perl` seriam tratados por supressão (escolha do usuário no discuss) — sem acesso ao Inspector, o único lever restante para eles seria **trocar a base `python:3.13-slim`**, opção que o usuário havia descartado *quando a supressão ainda era possível*. Merece nova decisão, não foi executada.

- [ ] **[org-access-management] SPEC+CONTEXT+DESIGN+TASKS ESCRITOS (T1–T13) — aguardando aprovação para executar** (2026-09-04) — `.specs/features/org-access-management/`. Branch `feat/org_access_management` (sem commits vs `develop` até aqui). Origem: verificação pedida pelo usuário da US "Como Customer Admin, quero gerenciar os acessos dos usuários da minha organização", com 3 critérios de aceite. **Resultado da verificação: nenhum dos 3 chega ao Customer Admin hoje.** (1) *Visualizar usuários* — o backend tem `GET /admin/customers/:id/members` liberado para `customer-admin`, mas a tela nunca renderiza: `TenantOverviewView.tsx:117-121` depende de `tenants.find(...)`, `TenantsProvider.tsx:94` só busca clientes se `isMjv`, e `GET /admin/customers` é `@Roles('mjv-admin','mjv-member')` (`customers.controller.ts:43`) ⇒ `tenants` é sempre `[]` e a aba fica em **"Carregando…" permanente**; mesmo destravada, `MembersList` é renderizado sem a prop `members` e cairia em `MOCK_MEMBERS` (`MembersList.tsx:209`), com as ações em modo mock por falta de `onInvite`/`onChangeRole`/`onRemove`. A ligação real (`useCustomerMembers`) só é montada em `ClienteMembersDrillIn`, sob `isMjvAdmin || isMjvMember` (`SettingsView.tsx:157`). (2) *Adicionar/remover dentro dos slots* — regra **existe e está correta no backend**: `invite-customer-members.usecase.ts:69-73` valida contra `plan.seats` e lança `SeatLimitExceededError`; remoção é soft delete idempotente; `countActiveByTenant` conta `active`+`pending`, então remover/desabilitar libera assento. Falta só a UI. (3) *Atribuir licença de Admin* — **ativamente bloqueado**: `update-customer-member-role.usecase.ts:24` recusa qualquer role ≠ `mjv-member` para caller `customer-admin`, com teste fixando o comportamento (`customer-members.controller.spec.ts:226`). Efeito duplamente invertido — o Customer Admin não gerencia o próprio time e **consegue conceder role interna MJV**. **Achado adicional não pedido (segurança):** `CustomerMembersController` escopa pelo `:customerId` da URL e valida só role; o `CustomerScopeGuard` existe mas está aplicado apenas a chat/workspaces, e o único guard global (`GatewayContextGuard`) não confere o parâmetro ⇒ **um `customer-admin` da organização A lista/convida/remove/desabilita membros da organização B trocando o id**. Também: `mjv-member` tem escrita completa pela API embora a UI o marque read-only (`members-permissions.ts`), e `customer-admin` alcança `disable`/`enable`, que as RN-GMC-008/011 dizem ser exclusivas do `mjv-admin` — ambos porque o `@Roles` é declarado no nível da classe. **Decisão do usuário (04/09/2026): o `customer-admin` PODE promover `customer-member` a `customer-admin`** — a RN-GMC-010 de `gerenciar-membros-cliente` fica **substituída** pelo par RN-OAM-006 (permite `customer-*`) + RN-OAM-008 (fecha `mjv-*`). O teste "bloqueando escalonamento" não some: inverte para cobrir alvo `mjv-*`. **Desenho (design.md):** cada uma das 3 regras desce para a camada onde é indiscutível — organização efetiva vira função pura `resolveManagedCustomerId` + `@ManagedCustomerId()` (espelha `tenant-scope.ts`/`tenant-id.decorator.ts`), que **ignora** o parâmetro da rota para perfis de cliente em vez de compará-lo com o token (D2 — comparar deixa o id na superfície e transfere a checagem para o autor da próxima rota); role e "último admin ativo" ficam no use case, com `countActiveAdminsByTenant` novo (só `status: 'active'`, sem `pending`) e `LastActiveAdminError` **409** (não 403 — a mesma ação passa a ser permitida assim que houver outro admin). Leitura self-scoped por `GET /admin/organization/overview` reusando `GetCustomerOverviewUseCase` **sem alteração** (D7: `CustomerOverviewDto` já traz `members` com `lastAccessAt` + `kpis.membersUsed`/`seatsLimit` + `plan` num payload só; endpoint novo de membros exigiria 2 chamadas e ficaria sem último acesso), com DTO reduzido cortando os KPIs financeiros (`mrrBrl`/`marginBrl`/`aiCostBrl`) na apresentação. **`MembersList` NÃO é alterado** — já aceita tudo por prop; o que faltava era alguém passar. **Decisões assumidas que precisam de confirmação do PO** (context.md): D3 `disable`/`enable` seguem exclusivos do `mjv-admin` (preserva decisão de 2026-05-29), D4 feature flags por membro fora do MVP, D5 Customer Admin não convida `@mjv.com.br` (a bifurcação por domínio do e-mail é operação interna e tira do caller a escolha do que conta como assento), D6 auto-rebaixamento permitido havendo outro admin. **Pendência #1 para o PO, a mais urgente:** se o vazamento cross-tenant já ocorreu em ambiente com dados reais de cliente, vira **incidente** e a correção sai desta feature para hotfix próprio. **Ondas:** `T1‖T3‖T7‖T8` → `T2‖T4‖T5‖T10` → T6 → T9 → T11 → T12 → T13. Gates: `cd apps/api-app && pnpm test`, `cd apps/web && pnpm test`, `pnpm typecheck && pnpm lint`; tasks de `apps/web` passam pelo portão manual da skill `aira-front`.

- [ ] **[api-app][⚠️ A CAUSA SEGUE VIVA FORA DO LAB] Cliente sem plano fica sem NENHUMA tool, e nada no produto atribui plano na criação** — descoberto em 28/09/2026 (quick 028). A D-1 de `sidebar-menus-pelo-plano` tornou `plan: null` → `TETO_ZERO` na leitura (`resolve-user-feature-flags.ts:161`), e para `mjv-*` com cliente selecionado o plano não é teto, é o **valor** (`fixarNoPlano`, D-9): o `mjv-admin` que seleciona um cliente sem plano perde Espaços, Personas e AI Squads de uma vez. O quick 028 semeou um `Padrão (dev)` e vinculou os tenants sem plano, **mas isso é o seed** — cobre o ambiente local e nada além. Continuam sem plano: (a) todo tenant criado no primeiro login SSO, cujo `create: { name, slug }` em `user.repository.ts:56` e `:121` não tem `planId`; (b) qualquer cliente criado pelo produto sem escolher plano — `Tenant.planId` é opcional no schema e nenhum caminho de criação o exige. Decidir qual é: plano obrigatório na criação do cliente, plano default no schema, ou `TETO_ZERO` deixar de valer para cliente sem plano (reverter a D-1, que existe por um motivo). As três são decisão de produto, não conserto.

- [ ] **[web][⚠️ A TELA DESMENTE O PRODUTO] O `TenantToolsPanel` mostra `tools_enabled`, que não decide mais nada para `mjv-*`** — o drill-in do cliente exibe as três tools como **ligadas** (`tools_enabled` `NULL` → `DEFAULT_TOOLS_ENABLED`, `tools-meta.tsx:62`) enquanto o produto as trata como desligadas pelo plano. Foi exatamente esse desencontro que fez o diagnóstico do quick 028 custar caro: o relato chegou como "o admin diz que está liberado e a tela diz que não", e o painel estava dando uma resposta sobre um nível que a D-9 (24/09/2026) aposentou para `mjv-*`. O painel precisa ou passar a mostrar o que decide (as tools do PLANO, com o `tools_enabled` como refinamento) ou dizer explicitamente que o plano do cliente é quem manda — hoje ele não faz nem um nem outro. Relacionado à regra 5 de `feature-flags-tools.md` e ao limite conhecido já registrado lá (as homes de Personas e Quali leem o nível do cliente, não a flag do usuário).
