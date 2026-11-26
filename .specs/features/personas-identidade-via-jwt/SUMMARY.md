# SUMMARY — Identidade via JWT no api-personas

**Branch**: `feat/personas-identidade-via-jwt` (de `origin/develop` `76113769`)
**Status**: T0–T7 + T2b **concluídos**; diagnóstico do banco dev **confirmado**.
T8 (aplicar o backfill) e T9 (UAT) **pendentes de decisão sobre a janela** (ver § Ordem).
**MR**: a abrir para `develop`.

## O que mudou

| Task | Entrega | Commit |
|---|---|---|
| T0 | branch + baseline + destino do WIP encontrado na árvore | — (ver `BASELINE.md`) |
| T1 | `user_id` = `x-user-sub`, sem lookup por e-mail nem cache | `6d1d0efb` |
| T2 | tenant híbrido: `x-tenant-id` para não-MJV, `x-customer-id` para MJV; 401 sem identidade | `45809233` |
| T3 | SQL de MJV casa por `public.users.id` (o JOIN por `keycloak_id` nunca casava) | `c4fbc50c` |
| T4 | remoção de `user_id_por_email` e `tenant_do_usuario` (sem chamador) | `c474dfc5` |
| T5 | tenant obrigatório no ticket e no stream SSE; fim dos `print` e do `raise "str"` | `2883ae4f` |
| T6 | remoção da instrumentação temporária de perf | `48ec9f95` |
| T7 | migration `n4g5b6c7d8e9` de backfill de `tenant_id` | `da604e66` |
| T2b | MJV sem cliente resolvido opera no próprio tenant (revisão de D2 — ver abaixo) | `f6e45c1f` |

**11 arquivos, +460/−223.** `api-auth`, `api-gateway`, `api-app` e `web` **não foram tocados** —
o JWT já trazia tudo (decisão D1 em `context.md`).

## Gate

| Momento | Comando | Resultado |
|---|---|---|
| Baseline (T0) | `pytest -q` **com** Postgres | 396 passed, 0 failed |
| Final (T2b) | idem | **412 passed, 0 failed** |

O gate real exige banco — sem `PERSONAS_QUALI_TEST_DB` os 76 testes de integração são *skipped*:

```bash
docker exec aira-postgres psql -U aira -d aira -c "CREATE DATABASE personas_quali_test"  # 1x
cd apps/api-personas-sinteticas-quali && \
  PERSONAS_QUALI_TEST_DB="postgresql://aira:aira@localhost:5432/personas_quali_test" .venv/bin/pytest -q
```

**Dois testes foram verificados por mutação** (não bastou vê-los verdes):
- com o SQL antigo por `keycloak_id`, 3 dos 6 testes novos de MJV reprovam;
- sem o filtro de alvo na migration, o teste do backfill reprova (o UPDATE sobrescreveria tenant real).

## Diagnóstico confirmado no RDS dev (read-only, 19/08)

| Medida | Valor |
|---|---|
| `public.users` com `keycloak_id = id` (o que o JOIN antigo exigia) | **0 de 11** — o JOIN nunca casava |
| `grupos_persona` / `personas` / `entrevistas` no tenant `0000…` | **14/14, 219/219, 60/60** (100%) |
| Linhas órfãs (dono ausente de `public.users`) | **0** — o backfill remapeia 100% |
| `public.mjv_customer_assignments` | **0 linhas** |
| Usuários MJV | **8 de 11** (6 member + 2 admin) |
| Donos dos grupos e entrevistas | **100% MJV** (`mjv.com.br` e `MJV T&I`) |

As duas últimas linhas produziram **T2b**: com o 401 do desenho original, a tela de grupos
responderia 401 para *todo* usuário que tem dado, porque não há atribuição de cliente e o front não
manda `x-customer-id` nas rotas de personas. O MJV sem cliente resolvido passa a operar no próprio
tenant — que é para onde o backfill manda as linhas dele. Os dois lados casam.

## Ordem de aplicação — correção do que este documento dizia antes

A versão anterior afirmava "backfill ANTES do deploy do código". **Está errado, e a diferença é
nenhuma:** hoje o dado está 100% em `0000…` e o código em dev ainda tem o fallback, então

- backfill primeiro → o código velho filtra por `0000…` e **não acha mais nada**;
- código primeiro → o código novo filtra pelo tenant real e **não acha nada** (dado em `0000…`).

Os dois lados abrem a MESMA janela de tela vazia. O que importa é aplicá-los **próximos no tempo**,
não a ordem. Enquanto a janela durar, a tela de grupos de dev fica vazia para todos.

**Reversão do backfill é exata neste banco**: como 100% das linhas estão em `0000…` hoje, não há
mistura a preservar — `UPDATE personas.<t> SET tenant_id = '00000000-0000-0000-0000-000000000000'`
devolve o estado anterior linha a linha.

## Runbook do T8 — aplicar JUNTO do deploy (decisão do usuário, 19/08)

O backfill **não** foi aplicado. Rodar imediatamente antes/depois de o código novo subir em cada
ambiente, para a janela de tela vazia durar minutos e não dias.

**Pré-requisitos:** VPN + SSO ativo (`AWS_PROFILE=aws_aira_plataform`; este perfil exige
`AWS_REGION=us-east-1` explícito). O `alembic/env.py` resolve a URL por `get_settings()`, que lê o
secret — **atenção ao `.env` do checkout, que tem precedência e pode apontar para outro banco**
(confira antes de rodar; ver memória `feedback_dotenv_vaza_no_harness_subprocess`).

```bash
cd apps/api-personas-sinteticas-quali
.venv/bin/alembic current            # deve mostrar m3f4a5b6c7d8 (dev, em 19/08)
.venv/bin/alembic upgrade head       # aplica n4g5b6c7d8e9
.venv/bin/alembic current            # deve mostrar n4g5b6c7d8e9
```

O log da migration diz, por tabela, quantas linhas foram remapeadas e quantas ficaram no tenant
constante. **Esperado em dev (medido 19/08): 14 grupos, 219 personas, 60 entrevistas remapeadas e
0 órfãs.** Qualquer órfã que apareça é dado novo criado depois da medição — investigar, não ignorar.

**Rollback (exato, enquanto 100% das linhas tiverem vindo de `0000…`):**

```sql
UPDATE personas.grupos_persona  SET tenant_id = '00000000-0000-0000-0000-000000000000';
UPDATE personas.personas        SET tenant_id = '00000000-0000-0000-0000-000000000000';
UPDATE personas.entrevistas     SET tenant_id = '00000000-0000-0000-0000-000000000000';
UPDATE personas.preview_personas SET tenant_id = '00000000-0000-0000-0000-000000000000';
DELETE FROM personas.alembic_version;  -- e reinserir 'm3f4a5b6c7d8'
```

⚠️ Este rollback só é exato **antes** de qualquer escrita com tenant real. Depois do primeiro grupo
criado pelo código novo, ele passa a destruir informação — a partir daí, reverter é caso a caso.

## O que ainda NÃO está feito

1. **T8 — aplicar o backfill**, conforme o runbook acima, junto do deploy.
2. **T9 — UAT** da tela de grupos (REST + SSE) contra dev, depois de T8.

## Achados que a entrega NÃO fecha (registrados de propósito)

1. **Personas e previews continuam nascendo no tenant `0000…`.** Nenhum caminho de escrita
   informa `tenant_id` para essas duas entidades: sobra o `or DEV_TENANT_ID`
   (`mappers.py:71`, `repositories.py:398`) e o `server_default` do ORM. Hoje é inofensivo —
   ambas são filtradas **por `user_id`**, nunca por tenant — mas o dia em que alguém escopar
   personas por tenant, elas somem. Fechar isso é trabalho próprio (domínio + 3 caminhos de escrita).
2. **Backfill de linha criada por usuário MJV** recebe o tenant de ORIGEM dele, não o cliente
   para quem ele operava. É o melhor que o dado permite; o log da migration diz quantas foram.
3. **O front não envia `x-customer-id` nas rotas de personas** (só em entrevistas e squad). Um
   `mjv-admin` com cliente C selecionado vê, em grupos, o *customer default*. Comportamento de
   hoje, inalterado pela entrega.
4. **`/personas/*` continua publicado direto pelo ALB**, fora do gateway: quem entra por ali forja
   `x-user-sub`/`x-tenant-id`. Já era verdade com `x-user-email`; fechar a regra é trabalho de infra.
5. **Branch `wip/squad-tenant-sem-fallback`** (`60bef359`) guarda as alterações do `api-ai-squad`
   que estavam soltas na working tree. O mesmo defeito de classe vive lá — é outra entrega.
