# Rollout da Orquestração Assíncrona de Personas — Tasks

**Spec**: `.specs/features/personas-orquestracao-rollout/spec.md`
**Design**: `.specs/features/personas-orquestracao-rollout/design.md`
**Status**: T1–T14 implementadas e commitadas. **T15 segue bloqueada por infra** (nada
provisionado na AWS) — mas a cadeia inteira, callback e persistência incluídos, já foi
exercitada de verdade em Lambda local: ver `.specs/features/personas-orquestracao-ministack/`
(T6, 27/08). O que resta em T15 é o que só a AWS tem: IAM, VPC, cold start, CloudWatch.

## Relatório de execução

| Task | Status | Gate |
| --- | --- | --- |
| T1 samconfig ×5 | ⚠️ **corrigida em 27/08** | cfn-lint 5 de 5 OK, mas o gate não checou o essencial: **nenhum dos 5 arquivos estava versionado** — ver abaixo |
| T2 buildspec | ✅ | YAML parseia; ordem dos 5 `sam deploy` conferida por assert |
| T3 PEDIDO-INFRA | ✅ | todos os `<<PEDIR-INFRA>>` de T1 enumerados |
| T4 fail-loud no disparo | ✅ | api-personas 0 failed (+4 testes) |
| T5 JobTicketService | ✅ | api-personas 0 failed (+6) |
| T6 OrquestracaoStreamService | ✅ | api-personas 0 failed (+8) |
| T7 rotas POST/stream | ✅ | api-personas **425 passed / 83 skipped / 0 failed** (+10) |
| T8 serviço do front | ✅ | vitest 9 passed |
| T9 `on_etapa` no layer | ✅ | layer 51 passed |
| T10 `sub_etapa` na lambda | ✅ | aira-persona-generate 12 passed |
| T11 `instrucoes` → `tema` | ✅ | layer 51 passed |
| T12 fan-out + nome de grupo | ✅ | aira-persona-orchestration 11 passed |
| T13 view sob a flag | ✅ | vitest 23 passed no arquivo; `tsc -b` com **0 erros** |
| T14 observabilidade do fan-out | ✅ | coberto em T10 e T6 |
| T15 verificação e2e | 🔴 **Bloqueada** | nenhuma stack provisionada; depende do PEDIDO-INFRA. Substituto parcial em ministack: T6 da spec da ministack |

**Desvio de escopo em T1 (bloqueante, corrigido):** os dois `template.yaml` de LAYER eram **YAML
inválido** — `Description: ARN ... (use em Layers: das funções)` sem aspas quebra o parser. A task
dizia "nenhum template é alterado"; alterar foi inevitável: `sam deploy` dos layers falharia de
imediato e, como as funções importam os exports deles por `!ImportValue`, **nenhuma das 5 stacks
subiria**. O relatório T19 da spec anterior validou apenas os 3 templates que aquela spec alterou —
os 2 de layer nunca passaram por cfn-lint.

**Defeito de T1 encontrado em 27/08, na hora de abrir a MR:** a task dizia "samconfig.toml
versionado por stack" e o commit `44255f70` repete isso na mensagem, mas **nenhum dos 5 arquivos
estava no repositório**. Cada stack tem o seu `.gitignore`, herdado do scaffold do SAM, com a linha
`samconfig.toml`. Os arquivos existiam só no disco de quem escreveu.

Duas consequências, ambas invisíveis para o gate original:

1. `sam deploy --config-env dev` no CodeBuild não teria parâmetro nenhum para ler.
2. Pior: a **guarda de placeholder do buildspec virava no-op**. `grep -rq "<<PEDIR-INFRA>>"` sobre
   caminhos inexistentes sai com **2**, o `if` dá falso, e o build **segue** — exatamente a rede de
   segurança contra "subir stack pela metade" deixando de existir em silêncio.

Medido com `git archive HEAD` num diretório limpo, que é o que o CodeBuild enxerga. Na working
tree de quem escreveu a guarda dispara normalmente: os arquivos estão lá, ignorados mas presentes.
**É por isso que o gate de T1 não pegou** — ele rodou no único lugar onde o defeito não aparece.

Correção: os 5 `.gitignore` deixaram de ignorar `samconfig.toml` (com o porquê no próprio arquivo),
os 5 arquivos foram versionados, e o buildspec ganhou uma guarda de **existência** antes da de
conteúdo.

**Correção de fato no design (ROLL-02):** o design afirmava que a ordem de deploy não era imposta
pelo CloudFormation. Metade era falsa: as funções de persona usam `!ImportValue` dos exports dos
layers, e a stack é recusada se o export não existir. Só a ordem entre as três FUNÇÕES é invisível
para o CloudFormation. Corrigido em `design.md::Components §1`.

**Ambientes:** os templates declaram `AllowedValues: [dev, staging, prod]` — **não existe ambiente
`homolog`**, embora `homolog` seja a branch que dispara os builds. A branch `homolog` constrói
`staging`. Registrado no buildspec e no PEDIDO-INFRA.

**Baseline do web:** `vitest run` fecha em 2 falhas, ambas em
`src/features/aira-squad/library/SquadSessionCard.test.tsx` — arquivo **untracked** de outra frente
(porte do aira-squad), sem relação com esta mudança: não importa `@/lib/env` nem nenhum serviço de
personas, e falha isolado do mesmo jeito. 269 de 270 arquivos passam.

**Baseline dos gates (medir de novo antes de culpar uma task)**
- `api-personas`: gate default **verde** — 412 coletados, 330 passed / 82 skipped / 0 failed
  (TESTING.md, medido 2026-08-20). Os 82 skips são `tests/integration/` sem `PERSONAS_QUALI_TEST_DB`.
- Layer/lambdas: `aira-persona-domain-layer` 44 passed, `aira-persona-orchestration` 6,
  `aira-persona-generate` 7, `aira-orchestration` 8 (relatório T19 da spec anterior).
- `web`: `pnpm test` oscila com 4–6 falhas por timeout de 5s **sem relação com a mudança** —
  isolar o arquivo tocado antes de concluir que é regressão.

---

## Execution Plan

### Fase 1 — Fundações independentes (7 trilhas em paralelo)
T1, T2, T4, T5, T6, T9, T11

### Fase 2 — Composição
T3 (após T1+T2) · T7 (após T4+T5+T6) · T10 (após T9) · T12 (após T11) · T14 (após T10)

### Fase 3 — Front
T8 (após T7) · T13 (após T8)

### Fase 4 — Verificação real
T15 (após todas)

```mermaid
flowchart LR
  T1 --> T3
  T2 --> T3
  T4 --> T7
  T5 --> T7
  T6 --> T7
  T7 --> T8 --> T13
  T9 --> T10 --> T14
  T11 --> T12
  T3 --> T15
  T13 --> T15
  T12 --> T15
  T14 --> T15
```

---

## Task Breakdown

### T1: `samconfig.toml` dos 5 stacks SAM [P]

**Requisitos**: ROLL-01, ROLL-03
**What**: Um `samconfig.toml` por projeto SAM, com perfis `dev`/`homolog`/`prod`.
**Where**: `apps/microservices/aira-orchestration/`, `apps/microservices/persona/aira-persona-orchestration/`,
`apps/microservices/persona/aira-persona-generate/`, `apps/microservices/layers/aira-deps-layer/`,
`apps/microservices/layers/aira-persona-domain-layer/`
**Depends on**: —
**Reuses**: A tabela de parâmetros do `design.md::Components §1`, extraída dos `Parameters:` dos
templates existentes.
**Done when**:
- [ ] Os 5 arquivos existem, cada um com os 3 perfis de ambiente e `capabilities = "CAPABILITY_IAM"`.
- [ ] Todo parâmetro declarado no respectivo `template.yaml` aparece em `parameter_overrides` de
      cada perfil — nenhum omitido, nenhum inventado.
- [ ] Nenhum valor de segredo em texto claro: só ARNs, ids de subnet/SG e endpoints. Valores que a
      infra ainda não forneceu ficam como placeholder explícito `<<PEDIR-INFRA>>`, que falha o deploy
      em vez de passar silenciosamente.
- [ ] `cfn-lint` (via `cdk-mcp`) passa nos 5 `template.yaml` (nenhum deles é alterado nesta task).
**Tests**: none (arquivo de configuração; a validação é o cfn-lint + revisão da tabela de parâmetros)
**Gate**: `cfn-lint` sem erro nos 5 templates.

---

### T2: `buildspec.yml` de deploy das lambdas [P]

**Requisitos**: ROLL-04
**What**: Buildspec versionado que constrói e publica os 5 stacks na ordem do `design.md::Components §1`.
**Where**: `apps/microservices/buildspec.yml` (novo)
**Depends on**: —
**Reuses**: Estrutura e comentários de `apps/api-personas-sinteticas-quali/buildspec.yml`
(runtime pinado entre aspas, caminhos relativos à raiz do monorepo, bloco `secrets-manager`).
**Done when**:
- [ ] `version: '0.2'` e `python: '3.13'` **entre aspas** (sem elas o YAML lê como float — armadilha
      já registrada no buildspec da api-personas).
- [ ] Um `sam build` + `sam deploy --no-confirm-changeset --config-env $ENVIRONMENT` por stack, na
      ordem layers → generate → orchestration → aira-orchestration.
- [ ] Cabeçalho documenta que o projeto CodeBuild ainda **não existe**, que a role SSO não o cria, o
      nome esperado do projeto e a branch de disparo (`homolog`).
- [ ] `cd` explícito para cada projeto (o buildspec é resolvido contra `CODEBUILD_SRC_DIR`, não
      contra a pasta do arquivo).
**Tests**: none (não é código de aplicação)
**Gate**: YAML parseia (`python -c "import yaml,sys;yaml.safe_load(open(...))"`) e a ordem dos 5
`sam deploy` confere com o design.

---

### T3: `PEDIDO-INFRA.md` — solicitação consolidada

**Requisitos**: ROLL-05
**What**: Documento único com tudo que exige a infra: projeto CodeBuild, permissões do build,
secrets a criar e valores de parâmetro por ambiente.
**Where**: `.specs/features/personas-orquestracao-rollout/PEDIDO-INFRA.md`
**Depends on**: T1, T2
**Reuses**: A tabela de secrets do `design.md::Components §3`; o fluxo de solicitação por e-mail que
o time já usa (skill `dev-request`).
**Done when**:
- [ ] Lista os 5 stacks, o projeto CodeBuild a criar e a branch de disparo.
- [ ] Lista as permissões IAM do build: CloudFormation, Lambda, `iam:PassRole`, S3 de artefato, SQS.
- [ ] Lista os 3 secrets (`orchestration-config`, `orchestration-internal-token`, e as 2 chaves novas
      em `aira/{env}/app`) com as chaves exatas de cada um.
- [ ] Marca explicitamente que `INTERNAL_ORCHESTRATION_TOKEN` precisa ser **o mesmo valor** no secret
      da lambda e no da api-personas — se divergirem, o callback de conclusão morre em 401 e o job
      fica eternamente sem persistir.
- [ ] Enumera todo placeholder `<<PEDIR-INFRA>>` deixado por T1, por ambiente.
**Tests**: none
**Gate**: nenhum placeholder de T1 fica de fora do documento (conferência item a item).

---

### T4: Fail-loud no disparo da orquestração [P]

**Requisitos**: ROLL-06
**What**: `POST /personas/orquestracao` deixa de responder 202 quando não há para onde publicar.
**Where**: `apps/api-personas-sinteticas-quali/src/personas_sinteticas_quali/application/orquestracao_service.py`,
`.../adapters/http/routes/orquestracao.py`, `.../domain/errors.py`, `apps/api-personas-sinteticas-quali/.env.example`
**Depends on**: —
**Reuses**: `domain/errors.py` (padrão de exceção de domínio traduzida no router); `config.get_settings`.
**Done when**:
- [ ] `OrquestracaoService.solicitar` levanta erro de domínio quando `sqs_orchestration_queue_url`
      está vazio; o router traduz para **503** e loga em ERROR.
- [ ] Falha do `send_message` vira **502** e a resposta **não** contém `job_id`.
- [ ] `.env.example` documenta `SQS_ORCHESTRATION_QUEUE_URL` e `INTERNAL_ORCHESTRATION_TOKEN`,
      registrando que ambos vêm do Secret Manager (não são campos de bootstrap).
- [ ] Nenhuma mudança em `config.py` — os dois campos já existem e já ficam fora de
      `_BOOTSTRAP_FIELDS`; confirmar por teste em vez de reescrever.
**Tests**: unit (pytest) em `tests/integration/test_routes_orquestracao.py`
- `test_disparo_sem_fila_configurada_responde_503`
- `test_falha_ao_publicar_responde_502_sem_job_id`
- `test_settings_le_queue_url_do_secret_nao_do_bootstrap`
**Gate**: `pnpm test` em `apps/api-personas-sinteticas-quali` — 0 failed, 3 testes novos passando.

---

### T5: `JobTicketService` — ticket reutilizável escopado ao job [P]

**Requisitos**: ROLL-07, ROLL-09
**What**: Emissão/validação de ticket JWT para o SSE do job, **sem** uso único e com claim `job_id`.
**Where**: `.../application/job_ticket_service.py` (novo), `.../dependencies.py`
**Depends on**: —
**Reuses**: `application/gerar_direto_stream_service.py` (mesmo algoritmo HS256, mesmo secret/TTL),
`domain/errors.py::TicketInvalido`.
**Done when**:
- [ ] `emitir(user_id, job_id)` devolve `{ticket, expires_in}` com claims `sub`, `job_id`, `jti`, `iat`, `exp`.
- [ ] `validar(ticket, job_id)` devolve o `user_id` e levanta `TicketInvalido` para assinatura
      inválida, expiração, ou `job_id` divergente do claim.
- [ ] **Não** existe chave `sse_ticket_used:*` neste fluxo — validar o mesmo ticket duas vezes seguidas
      passa nas duas (é o requisito de reconexão, não um descuido).
**Tests**: unit (pytest) em `tests/unit/test_job_ticket_service.py`
- `test_ticket_valido_devolve_user_id`
- `test_ticket_de_outro_job_e_rejeitado`
- `test_ticket_expirado_e_rejeitado`
- `test_mesmo_ticket_valida_duas_vezes` ← trava a diferença deliberada para o `gerar-direto`
**Gate**: `pnpm test` em `apps/api-personas-sinteticas-quali` — 0 failed.

---

### T6: `OrquestracaoStreamService` — Redis → eventos do contrato atual [P]

**Requisitos**: ROLL-08
**What**: Async generator que faz polling do job no Redis e emite os eventos SSE no shape que o front
já entende.
**Where**: `.../application/orquestracao_stream_service.py` (novo), `.../config.py` (poll interval)
**Depends on**: —
**Reuses**: `adapters/messaging/redis_job_store.py::RedisJobStore.buscar_status` (só leitura),
`application/geracao/progress.py` (`ETAPAS_PADRAO`, `evento_concluido`) — a fórmula de progresso não
é reimplementada.
**Done when**:
- [ ] Emite evento só quando o estado muda; entre mudanças, cede o controle (o heartbeat é do
      `sse_response`, não daqui).
- [ ] `total_etapas = total_personas × len(ETAPAS_PADRAO)`; `etapa_global_atual` conta a fase `perfis`
      como concluída para todas as personas quando o plano existe.
- [ ] Terminal `concluido` quando `meta.status ∈ {concluido, persistido}` **ou** `pendentes <= 0`
      (`<=`, não `==` — `decrementar_pendentes` não tem clamp em 0).
- [ ] Terminal `erro` com `meta.mensagem_erro` quando `meta.status == "erro"`.
- [ ] Terminal `erro` de expiração quando a chave `meta` some no meio do stream (TTL de 24h).
- [ ] Sem `sub_etapa` gravada, o progresso degrada para granularidade por persona sem quebrar.
**Tests**: unit (pytest) em `tests/unit/test_orquestracao_stream.py`, com Redis fake
- `test_sequencia_planejado_ate_concluido_emite_terminal`
- `test_job_em_erro_emite_evento_erro_com_mensagem`
- `test_pendentes_negativo_e_tratado_como_terminal`
- `test_chave_expirada_no_meio_encerra_com_erro`
- `test_sem_sub_etapa_progresso_e_por_persona`
**Gate**: `pnpm test` em `apps/api-personas-sinteticas-quali` — 0 failed.

---

### T7: Rotas — POST devolve ticket, GET stream novo

**Requisitos**: ROLL-07, ROLL-08, ROLL-10
**What**: `POST ""` passa a responder `{job_id, ticket, expires_in}`; nova
`GET "/{job_id}/stream"` autenticada por ticket na query.
**Where**: `.../adapters/http/routes/orquestracao.py`, `.../dependencies.py`
**Depends on**: T4, T5, T6
**Reuses**: `adapters/http/sse.py::sse_response` (heartbeat, desconexão, exceção→evento);
o padrão de rota-sem-guard de `routes/personas_gerar_stream.py`.
**Done when**:
- [ ] `POST` responde 202 com `job_id` **no mesmo lugar de hoje** (adição retrocompatível) mais
      `ticket` e `expires_in`.
- [ ] `GET /{job_id}/stream?ticket=…` responde 401 (ticket inválido/expirado), 403 (`job_id` ≠ claim),
      404 (job inexistente no Redis) — os três **antes** de abrir o stream.
- [ ] O stream usa `sse_response(..., heartbeat=get_settings().sse_heartbeat_interval_seconds)`.
- [ ] `GET /{job_id}/status` permanece inalterado.
**Tests**: integration (pytest, `TestClient`) em `tests/integration/test_routes_orquestracao.py`
- `test_post_devolve_job_id_e_ticket`
- `test_stream_sem_ticket_responde_401`
- `test_stream_com_ticket_de_outro_job_responde_403`
- `test_stream_de_job_inexistente_responde_404`
- `test_stream_emite_terminal_concluido`
**Gate**: `pnpm test` em `apps/api-personas-sinteticas-quali` — 0 failed.

---

### T8: Serviço do front para o fluxo assíncrono

**Requisitos**: ROLL-11, ROLL-12
**What**: `solicitarOrquestracao` + `orquestracaoEventSource` com reconexão.
**Where**: `apps/web/src/features/synthetic-users/services/personas-orquestracao.ts` (novo)
**Depends on**: T7
**Reuses**: `services/personas-sse.ts` (`apiFetch`, shape `SSEChunk`, `GerarDiretoOutcome`) — o tipo
de evento é o mesmo, então nada de shape novo no front.
**Done when**:
- [ ] `solicitarOrquestracao(payload, token)` faz `POST /personas/orquestracao` e devolve
      `{job_id, ticket, expires_in}`.
- [ ] `orquestracaoEventSource(jobId, ticket, opts)` **não** resolve `interrompido` no primeiro
      `onerror`: deixa o `EventSource` reconectar e só desiste após o limite de tentativas ou
      expiração do ticket — diferença deliberada em relação a `gerarDiretoEventSource`, documentada
      no topo do arquivo.
- [ ] Terminais `concluido` e `erro` resolvem como no serviço atual.
**Tests**: unit (vitest) em `personas-orquestracao.test.ts`
- `test: POST envia payload e devolve ticket`
- `test: onerror reconecta em vez de encerrar como interrompido`
- `test: evento concluido encerra o EventSource`
**Gate**: `pnpm test` no arquivo isolado antes de rodar a suíte inteira (a suíte do web oscila por
timeout de 5s sem relação com a mudança).

---

### T9: `on_etapa` opcional em `construir_persona` [P]

**Requisitos**: ROLL-15
**What**: Callback de progresso por etapa no worker do domain layer.
**Where**: `apps/microservices/layers/aira-persona-domain-layer/python/persona_worker.py`
**Depends on**: —
**Reuses**: as chaves de `ETAPAS_PADRAO` (`application/geracao/progress.py`) — as etapas do worker já
mapeiam 1:1 (`voz`, `narrativa`, `personalidade_axiomas`, `conhecimento_ignorancia`, `ancoras_midia`,
`resumo`, `prompt`).
**Done when**:
- [ ] `construir_persona(..., on_etapa=None)` chama `on_etapa(chave)` ao fim de cada uma das 7 etapas.
- [ ] Sem callback, o comportamento é **idêntico** ao de hoje (os 44 testes atuais do layer passam sem
      alteração).
- [ ] As chaves emitidas são exatamente as de `ETAPAS_PADRAO` menos `perfis` — divergência aqui
      quebra o cálculo de progresso de T6 em silêncio.
**Tests**: unit (pytest) em `tests/test_persona_worker.py`
- `test_on_etapa_recebe_as_sete_chaves_na_ordem`
- `test_sem_on_etapa_comportamento_inalterado`
**Gate**: `pytest` no layer — 44 baseline + 2 novos, 0 failed.

---

### T10: `aira-persona-generate` grava `sub_etapa`

**Requisitos**: ROLL-16
**What**: Passar o callback de T9 para gravar o progresso fino de cada persona no Redis.
**Where**: `apps/microservices/persona/aira-persona-generate/src/handler.py`
**Depends on**: T9
**Reuses**: `redis_job_store.atualizar_progresso_persona` — o parâmetro `sub_etapa` **já existe** e
nunca foi preenchido; nenhuma chave nova no Redis.
**Done when**:
- [ ] O handler passa `on_etapa=` para `construir_persona`, gravando `sub_etapa` a cada etapa.
- [ ] Falha na gravação do progresso **não** derruba a construção da persona (o dado principal vale
      mais que a barra de progresso).
- [ ] O `DECR` de `pendentes` continua acontecendo em `finally`, como hoje.
**Tests**: unit (pytest) em `tests/test_handler.py`
- `test_sub_etapa_gravada_a_cada_etapa`
- `test_falha_ao_gravar_progresso_nao_impede_persona`
**Gate**: `pytest` em `aira-persona-generate` — 7 baseline + 2 novos, 0 failed.

---

### T11: `instrucoes` chega ao `tema` do prompt de simulação [P]

**Requisitos**: ROLL-13
**What**: Fechar a divergência de conteúdo entre os dois caminhos.
**Where**: `apps/microservices/layers/aira-persona-domain-layer/python/persona_worker.py`
**Depends on**: —
**Reuses**: `application/persona_generation.py:216` (`tema=instrucoes`) é a referência do
comportamento correto.
**Done when**:
- [ ] `construir_persona(..., instrucoes=None)` usa `instrucoes` como `tema=` quando presente, com
      fallback para `contexto_produto` (comportamento atual preservado para quem não passa o campo).
- [ ] A docstring do módulo, que hoje afirma que `contexto_produto` **substitui** `instrucoes`, é
      corrigida — senão o próximo leitor reintroduz o bug.
**Tests**: unit (pytest) em `tests/test_persona_worker.py`
- `test_instrucoes_viram_tema_do_prompt_de_simulacao`
- `test_sem_instrucoes_cai_no_contexto_produto`
**Gate**: `pytest` no layer — 0 failed.

---

### T12: Fan-out repassa `instrucoes` e deriva o nome do grupo

**Requisitos**: ROLL-13, ROLL-14
**What**: O payload de fan-out passa a carregar `instrucoes`; `grupo` vazio deixa de virar grupo sem nome.
**Where**: `apps/microservices/persona/aira-persona-orchestration/src/handler.py`
**Depends on**: T11
**Reuses**: A regra de `_gerar_nome_grupo` (`application/persona_generation.py:64`), copiada com a
mesma convenção de duplicação fiel já adotada no layer.
**Done when**:
- [ ] `invoke_payload` inclui `instrucoes`, vindo do evento publicado pela api-personas.
- [ ] `grupo` vazio/ausente → nome derivado das instruções pela mesma regra do caminho síncrono, e é o
      nome derivado que vai para `criar_plano` **e** para o fan-out (não podem divergir).
- [ ] Instruções vazias → mesmo fallback do síncrono, sem exceção.
**Tests**: unit (pytest) em `tests/test_handler.py`
- `test_fan_out_repassa_instrucoes`
- `test_grupo_vazio_deriva_nome_das_instrucoes`
- `test_nome_derivado_e_o_mesmo_no_plano_e_no_fan_out`
**Gate**: `pytest` em `aira-persona-orchestration` — 6 baseline + 3 novos, 0 failed.

---

### T13: `ReviewAttributesView` sob `VITE_PERSONAS_ASYNC`

**Requisitos**: ROLL-11
**What**: A view escolhe o caminho de geração pela flag de build; nada mais muda.
**Where**: `apps/web/src/features/review/ReviewAttributesView.tsx`
**Depends on**: T8
**Reuses**: Padrão de flag por env de `VITE_AI_SQUAD` / `VITE_PREVIEW_SQUADS` (não `useCanUseFeature`,
que é flag de negócio por usuário).
**Done when**:
- [ ] Flag ausente ou falsa → comportamento **byte a byte** o de hoje (`fetchGerarDiretoTicket` +
      `gerarDiretoEventSource`).
- [ ] Flag ligada → `solicitarOrquestracao` + `orquestracaoEventSource`.
- [ ] Barra de progresso e navegação final não mudam (o shape do evento é o mesmo).
- [ ] 503 da API com a flag ligada exibe erro claro — **não** cai silenciosamente no caminho síncrono.
**Tests**: unit (vitest) em `ReviewAttributesView.flow.test.tsx`
- `test: flag ausente usa o fluxo de gerar-direto` ← trava o default OFF
- `test: flag ligada usa o fluxo de orquestracao`
- `test: 503 com a flag ligada exibe erro`
**Gate**: `pnpm test` no arquivo isolado; depois a suíte do web, comparando com o baseline oscilante.

---

### T14: Observabilidade do fan-out sem teto

**Requisitos**: ROLL-17
**What**: Tornar legível o throttling do provider quando N personas disparam de uma vez.
**Where**: `apps/microservices/persona/aira-persona-generate/src/handler.py`,
`.../application/orquestracao_stream_service.py`
**Depends on**: T10
**Reuses**: `redis_job_store.atualizar_progresso_persona(mensagem_erro=…)` e o terminal
`evento_concluido`.
**Done when**:
- [ ] `mensagem_erro` preserva o **tipo** da exceção, não só o texto — sem isso, throttling e erro de
      parse ficam indistinguíveis no Redis.
- [ ] O log de falha por persona sai em ERROR com `job_id` e `indice`.
- [ ] O terminal do stream informa quantas personas falharam, não só quantas foram salvas.
**Tests**: unit (pytest) em `tests/test_handler.py` + `tests/unit/test_orquestracao_stream.py`
- `test_mensagem_erro_preserva_tipo_da_excecao`
- `test_terminal_informa_contagem_de_falhas`
**Gate**: `pytest` nas duas suítes — 0 failed.

---

### T15: Verificação ponta a ponta em ambiente real

**Requisitos**: todos
**What**: Exercitar a cadeia de verdade em `dev`, não por revisão de código.
**Where**: nenhum arquivo novo — relatório ao final deste documento.
**Depends on**: T3, T12, T13, T14
**Reuses**: —
**Done when**:
- [ ] Os 5 stacks deployados em `dev` (ou registro explícito de qual bloqueio de infra impediu, com o
      pedido de T3 já emitido).
- [ ] **Medir de quanto é a janela de 404 do SSE com Lambda FRIA.** Em ministack ela é de ~0,7 s
      (POST devolve 202 antes de a `aira-orchestration` consumir a mensagem e criar a chave no
      Redis). O front tolera ~15 s — `maxReconexoes = 5` × backoff do `EventSource` — e o contador
      NÃO zera nesse intervalo, porque um 404 não dispara `onopen`. Se a janela real passar disso,
      a tela desiste com `interrompido` enquanto o job segue rodando. Medido em 27/08, ver T6 da
      spec da ministack.
- [ ] `POST /personas/orquestracao` com `quantidade: 10` devolve `job_id` + `ticket`.
- [ ] **Evidência de que a `aira-persona-generate` foi invocada 10 vezes** para o mesmo `job_id` —
      contagem em CloudWatch (métrica `Invocations` da função no intervalo do job, ou 10 log streams
      distintos com o `job_id`). É este o critério que prova o requisito central do pedido; "o teste
      unitário do fan-out passa" **não** substitui.
- [ ] O SSE do job percorre `planejado → progresso → concluido` num cliente real.
- [ ] As 10 personas aparecem no Postgres com o `grupo` correto, e o `meta.status` fica `persistido`.
- [ ] Um job com falha induzida numa persona termina mesmo assim (`pendentes` chega a 0) e o terminal
      reporta a contagem de falhas. ⚠️ Em ministack **não se conseguiu produzir esse estado pela
      LLM**: falha transitória é absorvida pelo retry, e falha persistente degrada a persona sem
      derrubá-la (`camada_psicografica.py:530` devolve bloco vazio no `except`). Resultado: 234
      respostas 500 e o SSE ainda dizendo `"4 personas geradas com sucesso!"`, `falhas: 0`, com
      `dados` de 8,4 KB contra os 11,9 KB de uma persona sadia. Em `dev`, o gatilho realista é
      **timeout da Lambda**, não erro de LLM.
**Tests**: none (verificação manual)
**Gate**: relatório preenchido com o que rodou, o que não rodou e por quê — sem "verificado por
revisão" onde o critério pede execução.

---

## Task Granularity Check

| Task | Escopo | Status |
| --- | --- | --- |
| T1 | 5 arquivos de config coesos (1 por stack) | ✅ Granular (coesivo) |
| T2 | 1 arquivo | ✅ Granular |
| T3 | 1 documento | ✅ Granular |
| T4 | 3 arquivos + example, 1 comportamento | ✅ Granular (coesivo) |
| T5 | 1 arquivo novo + wiring | ✅ Granular |
| T6 | 1 arquivo novo | ✅ Granular |
| T7 | 1 arquivo, 2 endpoints coesos | ✅ Granular (coesivo) |
| T8 | 1 arquivo novo | ✅ Granular |
| T9 | 1 arquivo, 1 assinatura | ✅ Granular |
| T10 | 1 arquivo | ✅ Granular |
| T11 | 1 arquivo, 1 parâmetro | ✅ Granular |
| T12 | 1 arquivo | ✅ Granular |
| T13 | 1 componente | ✅ Granular |
| T14 | 2 arquivos, 1 preocupação | ✅ Granular (coesivo) |
| T15 | verificação | ✅ Granular (não é código) |

## Cobertura de Requisitos

| ID | Task |
| --- | --- |
| ROLL-01, ROLL-03 | T1 |
| ROLL-02 | T1 (ordem documentada), T2 (ordem executada) |
| ROLL-04 | T2 |
| ROLL-05 | T3 |
| ROLL-06 | T4 |
| ROLL-07 | T5, T7 |
| ROLL-08 | T6, T7 |
| ROLL-09 | T5 |
| ROLL-10 | T7 |
| ROLL-11 | T8, T13 |
| ROLL-12 | T8 |
| ROLL-13 | T11, T12 |
| ROLL-14 | T12 |
| ROLL-15 | T9 |
| ROLL-16 | T10 |
| ROLL-17 | T14 |

17 de 17 requisitos mapeados; 0 tasks sem requisito.
