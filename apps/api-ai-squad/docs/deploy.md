# Deploy da v4 (api-ai-squad) num ambiente AWS

Checklist do que a v4 exige de um ambiente novo, montado a partir da primeira subida em
homolog (14/10/2026). Cada item abaixo já derrubou um deploy; os sintomas estão na tabela
do fim.

## Mapa de ambientes

| Ambiente | Conta AWS | Branch do pipeline | RDS | Secret compartilhado | Migração `orch_*` |
|---|---|---|---|---|---|
| homolog | 546494700342 (AIRA-DEV) | `homolog` | `aira-postgres-dev` / `airadb` | `dev/aira/app` | ✅ `v4_0004_squad_audience` (16/10/2026) |
| main (poc) | 023413059074 | `main` | `aira-postgres-poc` | `poc/aira/app` | ❌ pendente |

Os dois rodam o serviço `AIRA-SQUAD-SERVICE` no cluster `Aira-Cluster` (us-east-1). O
CodeBuild `API-SQUAD` builda `apps/api-ai-squad` e publica `repo:api-squad` no ECR.

## Contrato com a infra (não mude sem mudar a infra junto)

- **A task definition só injeta o ponteiro do secret** (`AWS_SECRET_NAME`/`AWS_SECRET_ARN`).
  Toda a configuração vem do secret compartilhado, que `load_shared_secret_into_env`
  (`app/bootstrap/env_secret.py`) copia para o ambiente no boot de `app.main` e
  `app.worker`. Env já definida vence o secret.
- **Porta 5802.** `containerPort` e o target group usam 5802; o default da app é 5804,
  então o secret precisa de `API_PORT=5802`.
- **Health check do ALB = `GET /health`** na 5802, esperando 200. A v4 responde em
  `/health` (alias de `/health/live`) desde a MR !563. Não remova a rota.

## Chaves exigidas no secret do ambiente

Além das que o Crew Engine já usava (Azure OpenAI, `DATABASE_URL` etc.), a v4 precisa de:

| Chave | Valor em homolog | Por quê |
|---|---|---|
| `ENV` | `dev` | obrigatório (`env: Field required`) |
| `API_PORT` | `5802` | contrato da task definition/ALB |
| `EMBEDDING_DIMENSIONS` | `1024` | obrigatório; precisa casar com a coluna `vector(1024)` |
| `REDIS_TLS` | `false` | o default `true` não bate com o Redis do ambiente |
| `REDIS_CLUSTER_MODE` | `false` | idem |
| `COHERE_API_KEY` | (secreto) | busca: `SEARCH_PROVIDER` tem default `cohere` |
| `COHERE_EMBED_MODEL` | `embed-v4.0` | idem; o código pede `output_dimension=EMBEDDING_DIMENSIONS` |
| `COHERE_RERANK_MODEL` | `rerank-v3.5` | idem (modelo não validado com o usuário) |
| `API_APP_URL` (ou `API_APP_INTERNAL_URL`) | URL interna do api-app | ledger de consumo de LLM (`POST /internal/llm-usage`, AD-27). **Sem default**: com `LLM_PROVIDER=azure_openai` ou `litellm` e sem nenhuma das duas o serviço não sobe. O boot loga `llm_usage_on` com a URL efetiva |

`LLM_PROVIDER=azure` no secret é aceito (é normalizado para `azure_openai`). Edite o
secret só de forma aditiva: as outras apps leem o mesmo JSON.

## Migração do banco (antes do deploy)

A v4 **não migra no boot**. Sem as tabelas `ai_crew.orch_*`, o serviço sobe, mas o
scheduler loga `run_claim_failed` a cada 5 s. A migração só cria as tabelas próprias
(`orch_*` + `ai_crew.alembic_version_v4`) e a extensão `vector`; não toca no resto do
`ai_crew`.

Com a VPN ligada e o profile da conta certa, de `apps/api-ai-squad`:

```sh
env -u DATABASE_URL AWS_PROFILE=<profile> AWS_REGION=us-east-1 \
  DB_SECRET_ARN=<ARN completa do secret do ambiente> \
  ~/.local/bin/uv run --no-env-file alembic upgrade head
```

- `DB_SECRET_ARN` funciona desde a MR !566. Antes dela, o `env.py` quebrava com
  `asyncio.run() cannot be called from a running event loop`.
- Confira o host antes: no `dev/aira/app`, `PG_HOST` vale `localhost`; quem vale é
  `DATABASE_URL`.
- `alembic current` depois deve mostrar `v4_0003_deliverable_chat (head)`, ou a head
  vigente.

## Ordem para o próximo ambiente

1. Completar o secret com as chaves da tabela acima.
2. Rodar a migração no RDS do ambiente.
3. Mergear e deixar o pipeline buildar (a imagem precisa conter as MRs !561 e !563).
4. Acompanhar o rollout até `COMPLETED`, com o target `healthy` no ALB e sem
   `run_claim_failed` nos logs.

## Fila por tenant (`v4_0016`, AD-33)

A `v4_0016_fila_por_tenant` cria o índice único parcial `uq_orch_run_tenant_em_andamento`
(no máximo uma run `RUNNING`/`WAITING_HUMAN` por tenant). Ele não nasce sobre o legado do
paralelismo, então a ordem é fixa:

1. **Web primeiro.** O front que entende `queued`/`queue_position` e o frame SSE `queue`
   funciona com um backend que nunca os manda. O inverso quebra: um front antigo que recebe
   `status: "queued"` no detalhe acha que a sessão parou e não reata o SSE.
2. **Squad** (claim por tenant, notificação, posição, SSE): develop → homolog → deploy. O
   claim novo funciona **sem** o índice e já não toma run nova de tenant que tenha alguma em
   andamento; as duplicatas antigas terminam sozinhas.
3. **Consulta de duplicatas** no RDS do ambiente, até vir vazia:

   ```sql
   SELECT tenant_id, count(*) FROM ai_crew.orch_run
   WHERE status IN ('RUNNING', 'WAITING_HUMAN')
   GROUP BY tenant_id HAVING count(*) > 1;
   ```

   Uma `WAITING_HUMAN` esquecida não termina sozinha: aprove ou cancele a sessão.
4. **Aplicar a `v4_0016`** com o `alembic upgrade head` da seção "Migração do banco". Ela roda
   a mesma consulta e **aborta** (sem criar nada) com `v4_0016: tenants com mais de uma run em
   andamento: <tenant> (<n>), …` se ainda houver duplicata; espere e reaplique.
   `alembic current` deve mostrar `v4_0016_fila_por_tenant (head)`.

Conferência depois: a consulta do passo 3 continua vazia, e um segundo desafio do mesmo cliente
aparece `queued` com `queue_position` até o primeiro terminar.

## Pausar / cancelar sessão (`v4_0019`, spec `api-ai-squad-v4-pausar-sessao`)

A `v4_0019_run_paused` aceita o status `PAUSED` no `ck_orch_run_status` e o inclui no índice
da vaga do cliente (`uq_orch_run_tenant_em_andamento`): a sessão pausada **segura a vaga**. Junto
dela muda a regra do `/rerun`: **sessão cancelada (`interrupted`) não pode mais ser retomada**,
só a com erro. Isso também vale para as sessões interrompidas antes do deploy.

Ordem:

1. **Aplicar a `v4_0019`** (`alembic upgrade head`, seção "Migração do banco") **antes** do
   deploy do squad: o código novo grava `PAUSED`, e o CHECK antigo recusaria. `alembic current`
   deve mostrar `v4_0019_run_paused (head)`.
2. Deploy do **squad** (rotas `POST`/`DELETE /squad/v1/session/{id}/pause`, frame `pause` no
   stream, `pausing` no detalhe). O gateway repassa `/squad/v1/session/*` com JWT: não muda.
3. Deploy do **front** (botões Pausar/Retomar/Cancelar na sala).

`downgrade` da `v4_0019` aborta enquanto houver run `PAUSED` (retome ou cancele e reaplique).

## Contexto novo com card (`v4_0020`, CTX-01..16, mesma spec)

A `v4_0020_run_context` acrescenta o status `REWINDING` ("parando para refazer") no CHECK e no
índice da vaga do cliente, a coluna `orch_run.rewind_from_phase`, a tabela `orch_run_context`
(cards de contexto novo e contextos aceitos) e as colunas `orch_chat.intent`/`effect`. O chat
passa a classificar cada mensagem (`chat_intent`, uma chamada à LLM a mais por mensagem com a
sessão em curso, ledger `squad_chat`), e o `POST /chat` devolve `{answer, destino, momento,
efeito}`.

Ordem:

1. **Aplicar a `v4_0020`** depois da `v4_0019` e **antes** do deploy do squad. `alembic current`
   deve mostrar `v4_0020_run_context (head)`. ⚠ A nota 43 (`docs/handoff-backend/43-…`) reservou
   `v4_0020`–`v4_0022` para a cadeia da Flint: conferir a cadeia no merge e renumerar quem
   chegar depois.
2. Deploy do **squad** (rota `POST /squad/v1/session/{id}/context/{context_id}/choice`, frame
   `rewind` no stream). O gateway repassa `/squad/v1/session/*`: não muda.
3. Deploy do **front** (card de três opções no chat da sala).

`downgrade` da `v4_0020` aborta enquanto houver run `REWINDING` (espere o worker aplicar ou
cancele e reaplique).

## Anexos da home (`v4_0017`, AD-35)

Upload do anexo em stream até o S3, etapas e resumo no job, SSE de progresso e contexto dos
anexos no desafio. Guia: `docs/rag-do-cliente.md`. Spec e design:
`.specs/features/home-anexos-resumo-no-desafio/`.

### Pré-requisitos (pendentes desde a !605)

O RAG do cliente (AD-31) já pedia o bucket e o IAM, e eles ainda não foram feitos em nenhum
ambiente. Sem `KNOWLEDGE_BUCKET`, o serviço sobe, mas o upload responde 503 e a home desliga o
clipe com a dica "anexos indisponíveis no momento".

1. **Migration `v4_0010_knowledge_corpus`** aplicada (vem junto no `alembic upgrade head`).
2. **Secret do serviço**, de forma aditiva:
   - `KNOWLEDGE_BUCKET`: a sugestão é o bucket de documentos que já existe (`aira-documents-<env>`);
   - `KNOWLEDGE_BUCKET_REGION`: obrigatória quando há bucket (`us-east-1`); sem ela o boot
     falha com `KNOWLEDGE_BUCKET requires KNOWLEDGE_BUCKET_REGION`.

### IAM da task

A task role do `AIRA-SQUAD-SERVICE` precisa de, em `arn:aws:s3:::<bucket>/tenants/*/squad/*`:

| Ação | Para quê |
|---|---|
| `s3:PutObject` | partes e conclusão do multipart (`CreateMultipartUpload`, `UploadPart` e `CompleteMultipartUpload` são autorizados por ela), `extracted.md` e `summary.md` |
| `s3:AbortMultipartUpload` | abortar o upload que estoura o limite, cai ou falha |
| `s3:ListMultipartUploadParts` | o código não lista partes hoje; fica para diagnóstico de upload incompleto com a própria role |
| `s3:GetObject` | download do original pelo job e o `download_url` assinado |
| `s3:DeleteObject` | `DELETE /documents/{id}` (os três objetos) e limpeza de órfão |

```json
{
  "Effect": "Allow",
  "Action": [
    "s3:PutObject",
    "s3:AbortMultipartUpload",
    "s3:ListMultipartUploadParts",
    "s3:GetObject",
    "s3:DeleteObject"
  ],
  "Resource": "arn:aws:s3:::<bucket>/tenants/*/squad/*"
}
```

Se o bucket usa SSE-KMS como padrão, a role também precisa de `kms:GenerateDataKey` e
`kms:Decrypt` na chave. A aplicação pede SSE-S3 (`AES256`) em todo objeto.

### Lifecycle do bucket

Um processo que morre no meio do upload deixa partes no S3, que são cobradas e não aparecem na
listagem normal. A aplicação não as limpa. Regra no bucket:

```json
{
  "Rules": [
    {
      "ID": "squad-abort-incomplete-multipart",
      "Filter": { "Prefix": "tenants/" },
      "Status": "Enabled",
      "AbortIncompleteMultipartUpload": { "DaysAfterInitiation": 1 }
    }
  ]
}
```

- Se o bucket é do CDK, a regra vai no construct dele. Senão, aplique com
  `aws s3api put-bucket-lifecycle-configuration`.
- **Cuidado:** esse comando **substitui** todas as regras do bucket. Leia antes com
  `aws s3api get-bucket-lifecycle-configuration` e envie a lista completa, com a regra nova
  junto das existentes.
- Conferência: `aws s3api list-multipart-uploads --bucket <bucket> --prefix tenants/` não deve
  acumular uploads com mais de 1 dia.

### Envs novas (todas opcionais)

Nenhuma é obrigatória para o boot; os defaults valem para homolog. Só entram no secret se for
preciso mudar.

| Env | Default | Observação |
|---|---|---|
| `ATTACHMENT_MAX_BYTES` | 50 MiB | **default alterado** (era 5 MiB); não precisa mais ser menor que `MAX_REQUEST_BODY_BYTES`. Se o secret tiver um valor antigo, remova ou suba |
| `ATTACHMENT_PART_BYTES` | 8 MiB | mínimo 5 MiB (regra do S3); é a memória por upload |
| `INGESTION_CONCURRENCY` | 2 | por processo; pico de disco ≈ concorrência × `ATTACHMENT_MAX_BYTES` |
| `ATTACHMENT_SUMMARY_WINDOW_CHARS` | 24 000 | |
| `ATTACHMENT_SUMMARY_FANIN` | 8 | mínimo 2 |
| `ATTACHMENT_SUMMARY_MAX_CHARS` | 2 000 | |
| `ATTACHMENT_CONTEXT_MAX_CHARS` | 16 000 | máximo 20 000 (cabe no `max_run_input_bytes`) |
| `ATTACHMENT_EVENTS_POLL_SECONDS` | 1 | 1 SELECT por segundo por SSE aberto |
| `ATTACHMENT_EVENTS_MAX_SECONDS` | 600 | |

O resumo usa o LLM e o ledger que o serviço já tem (`squad_attachment_summary`, AD-27); o SSE
usa o Redis dos tickets da sessão. Nada novo no secret para isso.

### Ordem

1. **Migration `v4_0017_attachment_summary`** (`alembic upgrade head`, seção "Migração do
   banco"). É só aditiva (`stage`, `summary`, `summary_status`, `failure_code` em
   `orch_document`), então vai **antes** do squad e não quebra a imagem anterior.
   `alembic current` deve mostrar `v4_0017_attachment_summary (head)`.
2. **Squad** (develop → homolog → deploy), depois do bucket, do IAM e da regra de lifecycle.
3. **Gateway**, pela isenção de JWT do SSE (`^/squad/v1/rag/attachments/[^/]+/events$`). O
   pipeline do gateway só roda por trigger manual: o merge não deploya. Sem ele, o
   `EventSource` toma 401 do gateway e o front cai no `GET` depois de 3 tentativas. O upload
   não precisa de mudança no gateway.
4. **Web.** O front antigo continua funcionando com o squad novo, porque não chamava o upload
   nem mandava `anexos` à v4.

### Breaking changes

- **Upload sem multipart:** `POST /squad/v1/rag/attachments` não aceita mais
  multipart/form-data (campo `file`). O corpo é o arquivo cru, com o nome em `?filename=`.
  O front nunca chamou a rota antiga.
- **`POST /squad/v1/rag/search` exige `space`** (`attachments` com `attachment_ids`, ou
  `deliverable` com `session_id`); o corpo antigo `{query, top_k}` dá 422. Sem consumidor fora
  dos testes do squad.
- **Sessão e triagem com anexo não pronto** respondem 409 `ATTACHMENT_NOT_READY`.
- **Alcance da lente:** a lente deixa de ver anexos de outras sessões e entregáveis (D-11).
  Não quebra contrato, mas muda o conteúdo das sessões novas.

### Conferência

1. Anexar um PDF pela home: o chip mostra o percentual, as etapas e "pronto".
2. No bucket, `tenants/<t>/squad/attachments/<doc>/` tem o original, `extracted.md` e
   `summary.md`.
3. No `orch_llm_call`, há chamadas `squad_attachment_summary` do tenant, e o prompt da 1ª fase
   da sessão contém "Contexto dos documentos anexados".
4. Apagar o anexo remove os três objetos.

## Sintoma → causa

| Sintoma no ECS/CloudWatch | Causa | Correção |
|---|---|---|
| Container sai com `InvalidSettingsError: env: Field required; embedding_dimensions: Field required` | a imagem não lê o secret no boot, ou faltam chaves no secret | imagem com a MR !561 + chaves `ENV`/`EMBEDDING_DIMENSIONS` |
| Task `HEALTHY` no ECS, mas parada com `Task failed ELB health checks`; logs com `GET /health 404` | imagem sem a rota `/health` | imagem com a MR !563 |
| `run_claim_failed` / `lease_recovery_failed` com `relation "ai_crew.orch_run" does not exist` | migração não aplicada | `alembic upgrade head` (seção acima) |
| Task nova de uma revisão anterior ainda falha após o build | a tag `api-squad` é mutável; a task subiu antes do push da imagem | esperar a revisão nova do pipeline |
| `POST /squad/v1/session/suggestions` (e demais leituras de squad) → 500 `unhandled_error` `ProgrammingError` | código com a audiência N:N (MR !577) num banco ainda em `v4_0003` — falta `squad_tenant`/`all_clients` | `alembic upgrade head` (aplica `v4_0004_squad_audience`) — **migrar ANTES do deploy** |
| `alembic upgrade head` aborta com `v4_0016: tenants com mais de uma run em andamento` | legado do paralelismo: um tenant com 2+ runs `RUNNING`/`WAITING_HUMAN` | esperar terminarem (ou cancelar as `WAITING_HUMAN` paradas) e reaplicar; seção "Fila por tenant" |
| Log `run_claim_tenant_busy` (info) | dois workers disputaram a vaga do mesmo tenant; o índice barrou o segundo | nada: o worker tenta no próximo ciclo |
