# Runbook — backfill das sessões legadas (SQTR-07)

**Status**: ⏸ **NÃO EXECUTADO.** Roda depois do deploy da imagem corrigida, com confirmação
explícita do usuário (é escrita no RDS).

## O que este runbook faz, e por que não é migration

Move as sessões carimbadas com o tenant de bypass para o tenant real que, na prática, as
criou:

```
00000000-0000-0000-0000-000000000000  →  9fbac780-67a9-407d-99c8-9796b77a3578  ("mjv.com.br")
```

Não é migration porque o destino é o **UUID de um tenant específico deste banco**. Numa
migration, ele seria aplicado a qualquer ambiente que rodasse o Alembic — inclusive onde esse
tenant não existe. A `api-personas` pôde usar migration (`n4g5b6c7d8e9`) porque lá o destino
era DERIVÁVEL: `JOIN public.users ON u.id = t.user_id`. Aqui `crew.sessions` **não tem coluna
de dono** (decisão C-1), então o valor é decisão operacional por ambiente — ver `context.md`
D-1 e D-4.

⚠ **É atribuição por inferência, não por dado.** As 36 sessões são `done`, de 19/08 a 02/09,
dos squads `opportunity-committee` (27) e `simulacao-de-impactos` (9) — teste interno da
equipe MJV, dona de 8 das 13 contas. `9fbac780…` é o tenant onde os usuários MJV caem por
padrão depois do fix (sem cliente selecionado e com `mjv_customer_assignments` vazia).

## Ordem no tempo

**Deploy da imagem corrigida → `UPDATE`.** Não é indiferente por acaso: as duas ordens abrem
a MESMA janela de tela vazia (com o código velho, todo mundo lê `0000…`; com o novo, ninguém
lê). O que importa é o INTERVALO entre os dois, não qual vem antes — mesma lição registrada
em `personas-identidade-via-jwt`. Rodar logo após o deploy encurta a janela e permite
verificar o efeito na tela em seguida.

O deploy é o merge da MR `develop → homolog`: os 6 pipelines disparam de `homolog`.

## Ambiente

- Conta **AIRA-DEV** `546494700342`, região `us-east-1`, perfil `aws_aira_plataform`.
- RDS `aira-postgres-dev.cgnsa0gmggdj.us-east-1.rds.amazonaws.com:5432`, database `airadb`.
- **Exige VPN** (`nc -z <host> 5432` confirma em 1s).
- Credencial: chave `DATABASE_URL` do secret
  `arn:aws:secretsmanager:us-east-1:546494700342:secret:dev/aira/app-CyRVet`.
  ⚠ **Não** use as chaves `PG_*` do mesmo secret: `PG_HOST` lá vale `localhost` (valores do
  compose local). Ver a memória `reference_acesso_rds_dev_airadb`.

## Passo 1 — Verificação ANTES

```sql
SELECT tenant_id, count(*) FROM crew.sessions GROUP BY 1 ORDER BY 2 DESC;
```

Esperado (medido em 02/09/2026):

| tenant_id | count |
|---|---|
| `00000000-0000-0000-0000-000000000000` | 36 |

Se aparecer mais de uma linha, **PARE**: sessões novas já nasceram com tenant real (o deploy
já rodou e alguém usou a tela). O `UPDATE` do passo 2 continua correto — ele só toca o balde
de bypass —, mas o rollback do passo 4 deixa de ser exato, e o número esperado no passo 3
muda. Anote a contagem real antes de seguir.

Confirme também que o tenant de destino existe:

```sql
SELECT id, name FROM public.tenants WHERE id = '9fbac780-67a9-407d-99c8-9796b77a3578';
-- esperado: 1 linha, name = 'mjv.com.br'
```

## Passo 2 — O `UPDATE`

```sql
BEGIN;

UPDATE crew.sessions
   SET tenant_id = '9fbac780-67a9-407d-99c8-9796b77a3578'
 WHERE tenant_id = '00000000-0000-0000-0000-000000000000';
-- esperado: UPDATE 36

COMMIT;
```

Rode dentro de transação e **confira o número de linhas antes do `COMMIT`**. Divergiu do
esperado do passo 1 → `ROLLBACK` e reinvestigue.

`artifacts` e `chat` NÃO são tocadas: não têm a coluna, e todo acesso a elas passa por uma
leitura de sessão já escopada (decisão de desenho da feature anterior, afirmada em
`test_corpus_models.py::test_artifacts_e_chat_nao_ganharam_tenant_id`).

## Passo 3 — Verificação DEPOIS

```sql
SELECT tenant_id, count(*) FROM crew.sessions GROUP BY 1 ORDER BY 2 DESC;
-- esperado: 9fbac780-67a9-407d-99c8-9796b77a3578 | 36
--           e NENHUMA linha em 00000000-…
```

Na tela: entrar como um usuário `@mjv.com.br` **sem cliente selecionado** no switcher e abrir
`/canvas/library/sessions` — as 36 aparecem. Entrar como o usuário de `Febraban2026` ou de
`UAT Cliente Teste` — a lista vem **vazia**, e é o desfecho correto: nenhuma dessas sessões é
deles.

⚠ Um usuário MJV **com** cliente selecionado resolve para o tenant do cliente e **não** verá
as 36. É o limite conhecido e aceito em D-1, não um sintoma de backfill malfeito.

## Passo 4 — Rollback

```sql
UPDATE crew.sessions
   SET tenant_id = '00000000-0000-0000-0000-000000000000'
 WHERE tenant_id = '9fbac780-67a9-407d-99c8-9796b77a3578';
```

⚠ **Válido apenas enquanto nenhuma sessão NOVA tiver nascido no tenant de destino.** Depois
disso, este `UPDATE` mandaria para o balde de bypass sessões legítimas de `mjv.com.br` — e
elas ficariam invisíveis para todo mundo (o código novo recusa esse tenant). Passado esse
ponto, o rollback exige a lista de ids das 36, que deve ser salva ANTES do passo 2:

```sql
SELECT id FROM crew.sessions WHERE tenant_id = '00000000-0000-0000-0000-000000000000';
```

## Como executar

`psql` não existe na máquina de desenvolvimento (Homebrew quebrado). O caminho pronto é o
venv da api-personas, que já tem `boto3`, `psycopg2` e `sqlalchemy`:

```
apps/api-personas-sinteticas-quali/.venv/bin/python <script>
```

Com `AWS_PROFILE=aws_aira_plataform` e `AWS_REGION=us-east-1` explícitos. Ler o secret via
**boto3 dentro do script** e consumir a URL direto — imprimir o `SecretString` no terminal é
bloqueado pelo classificador do modo automático.

⚠ Se o relógio da máquina estiver atrasado, toda assinatura SigV4 nasce expirada
(`InvalidSignatureException: Signature expired`). Foi o caso em 02/09 (5min30s de atraso).
Conferir com `curl -sI https://secretsmanager.us-east-1.amazonaws.com | grep -i ^date` contra
`date -u`, e corrigir o relógio (`sudo sntp -sS time.apple.com`) antes de rodar.
