# Scripts de desenvolvimento local

Scripts em **Node.js puro** (`.mjs`) para serem cross-platform — rodam em
macOS, Linux e Windows sem depender de `bash`/`make`.

- `bootstrap-local.mjs` — orquestra o setup local: cria o perfil AWS CLI
  `ministack` em `~/.aws/` e chama `provision-aws.mjs`.
  Idempotente.
- `provision-aws.mjs` — provisiona recursos na [ministack](https://ministack.org)
  local (S3, SQS com DLQs, DynamoDB, Lambda, Step Functions) via AWS SDK.
  Pode ser chamado isoladamente via `pnpm infra:provision`.
- `package-lambdas.mjs` — empacota as Lambdas em ZIPs (Node.js e Python)
  para deploy no ministack. Gera artefatos em `.lambdas-dist/`.
  Chamado automaticamente pelo `provision-aws.mjs`, ou via `pnpm infra:package-lambdas`.
  Usa a lib `archiver` (pure JS) para criação dos ZIPs — sem dependência de
  `zip` (macOS/Linux) ou `Compress-Archive` (PowerShell).
- `rag-pipeline-health-check.mjs` — verifica a saúde do pipeline de indexação
  (RAG). Detecta automaticamente o modo ativo (`USE_SERVERLESS_RAG_PIPELINE`):
  no modo local, valida S3 + banco + SSE endpoint; no modo legacy, valida
  também SQS, Lambdas e Step Functions.
- `replicate-rds-to-local.mjs` — replica o RDS dev (`airadb`) para o banco do
  `DATABASE_URL` do `.env` da raiz (só aceita o container `aira-postgres`) (backup do local + dump + drop/recreate + restore + contagem de
  linhas RDS × local). Exige VPN. Sem `--yes`, só mostra o plano. Dumps em `.db-dumps/`
  (gitignored). URL do RDS: `RDS_DATABASE_URL` ou o secret `dev/aira/app` (`AWS_PROFILE`).
  Usa um relay TCP no host porque o IP do RDS (`172.18.32.42`) colide com a rede do compose
  (`172.18.0.0/16`) e nenhum container o alcança direto. No fim aplica as migrations
  SQL do api-app (o RDS não tem a `vector_store`).
- `apply-api-app-sql-migrations.mjs` — aplica `apps/api-app/sql/migrations/*.sql`
  (extensão `vector` + `vector_store`, fora do Prisma) no `aira-postgres`, pulando o que já
  está em `_vector_migrations`. Chamado pelo bootstrap e pela réplica; sem ela a indexação
  de documentos falha.
- `teardown-local.mjs` — derruba a stack local e apaga volumes (dados do
  Postgres são perdidos). Recursos da ministack são efêmeros (sem volume).

Invocados via:
- `pnpm infra:bootstrap` — full setup (provision)
- `pnpm infra:provision` — só recursos AWS
- `pnpm infra:teardown` — derruba tudo
- `pnpm db:replicate-rds -- --yes` — copia o RDS dev para o banco local do `DATABASE_URL`

Para AWS real (staging/prod): `pnpm cdk:deploy`.

## Usando o AWS CLI contra a ministack

O `pnpm infra:bootstrap` cria automaticamente o perfil `ministack` em `~/.aws/`.
Após o bootstrap, use `--profile ministack` em todos os comandos:

```bash
aws --endpoint-url=http://localhost:4566 --profile ministack s3 ls s3://aira-documents-local/
aws --endpoint-url=http://localhost:4566 --profile ministack sqs list-queues
```

**Alias recomendado** (adicione ao `~/.zshrc` ou `~/.bashrc`):

```bash
alias awslocal='aws --endpoint-url=http://localhost:4566 --profile ministack'

# uso:
awslocal s3 ls s3://aira-documents-local/
awslocal sqs list-queues
```

### Listar todos os buckets

```bash
aws --endpoint-url=http://localhost:4566 --profile ministack s3 ls
```

Saída esperada após o bootstrap:

```
aira-documents-local
aira-assets-local
aira-exports-local
```

## Compatibilidade cross-platform (Windows + macOS)

Os scripts foram projetados para rodar sem diferenças em ambas as plataformas:

| Operação | Antes | Agora |
|----------|-------|-------|
| Copiar arquivos/diretórios | `xcopy` (Win) / `cp -r` (Mac) | `cpSync` (Node.js nativo) |
| Criar ZIPs | `Compress-Archive` (Win) / `zip -qr` (Mac) | `archiver` (npm, pure JS) |
| Resolver pip | hardcoded | `resolvePipCommand()` tenta `pip3` → fallback `pip` |

### Problema: antivírus corporativo deletando ZIPs

Em máquinas Windows gerenciadas por TI corporativa (CrowdStrike, SentinelOne, etc.),
os ZIPs das lambdas Python eram detectados como suspeitos e quarentenados/deletados
logo após a criação. Isso acontecia porque:

1. O `Compress-Archive` (PowerShell) spawna um processo separado para compactação
2. As dependências Python (`.pyd`, `.exe`, `.dll`) dentro do ZIP ativam heurísticas do EDR
3. O arquivo ficava exposto no filesystem durante a janela entre criação e leitura

**Solução**: substituímos o shell-based zipping pela lib [`archiver`](https://www.npmjs.com/package/archiver)
(v8+, pure JavaScript). O ZIP é montado como um stream de dados dentro do próprio
processo Node.js e escrito atomicamente — sem processos intermediários que ativem
detecção heurística do antivírus.

Se mesmo assim o antivírus bloquear, alternativas:
- Rodar o script dentro do WSL2 (`wsl node scripts/dev/package-lambdas.mjs`)
- Solicitar exclusão da pasta `.lambdas-dist/` ao time de TI

### Bucket vazio não exibe saída

`s3 ls s3://<bucket>/` num bucket sem objetos retorna sem output e sem erro — isso é comportamento esperado do AWS CLI. Para confirmar que o bucket existe e testar o fluxo completo:

```bash
# Upload de um arquivo de teste
aws --endpoint-url=http://localhost:4566 --profile ministack s3 cp /tmp/teste.txt s3://aira-documents-local/

# Listagem — agora exibe o arquivo
aws --endpoint-url=http://localhost:4566 --profile ministack s3 ls s3://aira-documents-local/
```
