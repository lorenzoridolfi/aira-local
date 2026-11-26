# Replicar o RDS dev (`airadb`) para o Postgres local (`aira_app`)

**Tamanho:** Medium — um script + entrada no `package.json` + README. Design e tasks inline.
**Data:** 30/09/2026

## Contexto

Desde 30/09 (18:13) os `.env` das APIs apontam `DATABASE_URL` para o Postgres local
(`postgresql://aira:aira@localhost:5432/aira_app`, ver `.env.example`), e não mais para o RDS dev.
O RDS `airadb` da conta AIRA-DEV (546494700342) está atualizado; o `aira_app` local está
defasado. É preciso replicar o RDS para o banco local.

## Decisões (usuário, 30/09)

- **D1 — Destino:** sobrescrever o `aira_app` do container `aira-postgres`, com backup
  prévio do banco atual.
- **D2 — Escopo:** tudo, estrutura e dados de todos os schemas. Donos e grants passam a ser do
  usuário local `aira` (`--no-owner --no-privileges`).

## Descoberta que molda o design

O container **não alcança o RDS**, mesmo com a VPN ligada. O RDS resolve para `172.18.32.42`, e
a rede do compose `plataform_aira` é `172.18.0.0/16`. Na VM do Docker, esse IP é roteado para a
bridge, e isso vale para qualquer container, não só os da rede `aira`. O host alcança o RDS.
`psql`/`pg_dump` não existem no host.

→ O script abre um **relay TCP em Node no host** (`127.0.0.1:<porta efêmera>` → RDS:5432), e o
`pg_dump` do próprio `aira-postgres` conecta via `host.docker.internal:<porta>`
(`sslmode=require`). Isso foi verificado com `pg_isready` pelo relay, que respondeu
`accepting connections`.

## D3 — Local sobe para pg18 (30/09, na execução)

A 1ª execução real abortou no R3: o RDS dev roda **Postgres 18** (o CDK declara `VER_16_12` em
`infra/cdk/lib/rds-construct.ts:37`, então há drift), e o local era `pgvector:pg16`. Por decisão
do usuário, o local subiu para `pgvector/pgvector:pg18`, num volume novo `postgres18-data`
montado em `/var/lib/postgresql` (exigência da imagem pg18). O volume antigo `postgres-data`
ficou intacto. Os 8 bancos locais foram salvos com `pg_dump` em `.db-dumps/pg16-pre-upgrade/`, e
os 7 que não são o `aira_app` foram restaurados no pg18 sem erros.

## Resultado (30/09)

`AWS_PROFILE=aws_aira_plataform pnpm db:replicate-rds -- --yes`: dump de 22,4 MB em 77 s,
restore sem erros, **86 tabelas e 24.494 linhas, iguais às do RDS** (schemas `ai_crew`,
`ai_squad`, `crew`, `personas`, `public`). Exit 0.

## D4 — `DATABASE_URL` da raiz é a fonte ÚNICA do banco (30/09, decisão do usuário)

"Sempre utilizar a variável DATABASE_URL para definir o caminho do banco de dados."

- `pnpm infra:bootstrap`: `DATABASE_URL` do `.env` da raiz é obrigatória e vai para os `.env`
  das APIs (`buildApiEnv`). Para o banco local, o valor é
  `postgresql://aira:aira@localhost:5432/aira_app` (`.env.example`). Nenhum valor fixo no código.
- `provision-aws.mjs`: o secret `local/aira/app` lê `DATABASE_URL` do `.env` da RAIZ, e não do
  merge `raiz < apps`. Bug corrigido: nesse merge, o `apps/api-ai-squad/.env` (que o bootstrap
  não reescreve e ainda trazia o RDS) vencia, e o secret apontava para o RDS.
- `replicate-rds-to-local.mjs`: o banco e o usuário de DESTINO saem do mesmo `DATABASE_URL`. O
  script recusa host que não seja o `aira-postgres` local (localhost/127.0.0.1/aira-postgres/
  postgres/host.docker.internal), porque faz `DROP DATABASE`, e recusa nome de banco fora de
  `[A-Za-z_][A-Za-z0-9_]*`. A origem continua sendo `RDS_DATABASE_URL` ou o secret `dev/aira/app`.
- `.env.example`: um único `DATABASE_URL`. Antes havia duas chaves; a do bloco api-app
  apontava para `postgres:5432/aira`, hostname de dentro do Docker e banco errado.
- Passo não-fatal `checkLocalDatabase()` no bootstrap: confere o banco do `DATABASE_URL` (pg18,
  com tabelas) e pula a checagem se o host for remoto.
- Verificado: o bootstrap gravou `localhost/aira_app` nos 4 `.env` restritos e no secret, e
  mostrou `✓ banco local: aira_app (pg18, 86 tabelas)`. O dry-run da réplica mostrou o destino
  `aira-postgres/aira_app`. A trava recusou host remoto, nome com `;` e `DATABASE_URL` ausente.

## Requisitos

| ID | Requisito |
|----|-----------|
| R1 | Origem: `RDS_DATABASE_URL` (env) ou, na falta dela, a chave `DATABASE_URL` do secret `dev/aira/app` (aws CLI, `AWS_PROFILE` opcional). A URL nunca é impressa, só `host/db` mascarados. A credencial entra no container por env (`docker exec -e`), nunca por argv. |
| R2 | Sem `--yes`, o script só mostra o plano e sai sem tocar em nada. |
| R3 | Aborta se o RDS tiver major > o do local (um dump de versão maior não restaura). |
| R4 | Avisa sobre extensões do RDS que o local não oferece (`pg_available_extensions`). |
| R5 | Backup do `aira_app` local em `.db-dumps/aira_app-local-<ts>.dump` ANTES do drop. Se o backup falhar, aborta. |
| R6 | O dump do RDS (`-Fc --no-owner --no-privileges`) vai para `.db-dumps/airadb-rds-<ts>.dump`, e só depois o `aira_app` é derrubado (`DROP DATABASE … WITH (FORCE)`) e recriado. Um dump falho não apaga o banco local. |
| R7 | `pg_restore` no `aira_app`. Os erros são listados; exit ≠ 0 se houver algum. |
| R8 | Verificação: contagem EXATA de linhas por tabela no RDS e no local, imprimindo só as divergências e o total de tabelas. |
| R9 | `.db-dumps/` no `.gitignore` (os dumps têm dados reais). |

## Critérios de aceite

1. `pnpm db:replicate-rds` sem `--yes` → mostra o plano, exit 0, e o `aira_app` segue intacto.
2. `pnpm db:replicate-rds -- --yes` com VPN → backup + dump gravados; tabelas e contagens de
   linhas do local iguais às do RDS (divergência só em tabela que o RDS alterou durante a cópia).
3. Com a VPN desligada → falha na etapa de conexão, antes de qualquer drop.

## Fora de escopo

- Roles do RDS (`airaadmin`, roles de RLS): não são recriados localmente.
- Mudar a subnet da rede do compose (a colisão fica documentada; o relay contorna).
- Sincronização contínua/incremental.
