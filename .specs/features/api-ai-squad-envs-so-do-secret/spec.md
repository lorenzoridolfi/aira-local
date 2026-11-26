# api-ai-squad: toda env vem do Secret Manager (e de nenhum outro lugar)

**Status:** implementada 2026-07-25 (branch `fix/api-ai-squad-envs-so-do-secret`, 4 commits) —
falta o MR, o merge `develop`→`homolog` e a UAT R5.3. Ver §7.
**Escopo:** `apps/api-ai-squad` (código do serviço). Nenhuma escrita no secret, nenhuma mudança de infra.
**Origem:** deploy da task definition rev 7 em dev (2026-07-25) entrou em crash loop.

---

## 1. Problema (medido, não inferido)

A task `ce0ca64c521e42c096ed04e99e6824fa` (td `AiraPlatformDevStackTaskDefPRDAiraSquadC098CE8E:7`)
subiu 14:41:50 e morreu com **exit 2**. Log completo do container, uma linha:

```
/app/entrypoint.sh: 27: CREW_API_HOST: parameter not set
```

O serviço segue no ar pela rev **6** (imagem anterior, que ainda tinha defaults):
`a73752ee` `RUNNING/HEALTHY` desde 24/07 22:09, com uma task rev 7 em `ACTIVATING` — crash
loop lento (o health check do container é `echo`, o do target group tem `interval=120s` e
`unhealthyThreshold=10`).

### 1.1 O secret NÃO está incompleto

O `dev/aira/app` (128 chaves) já tem as **29 chaves `CREW_*`**, incluindo
`CREW_API_HOST=0.0.0.0` e `CREW_API_PORT=5802`, além de `REDIS_URL`, `DATABASE_URL` e o bloco
Azure. Simulei o boot de `src/config.py` num processo limpo com o ambiente **exato** da task
def rev 7 (`AWS_DEFAULT_REGION`, `AWS_SECRET_NAME`, `SMTP_PORT`) mais o payload **real** do
secret aplicado como `_apply_secret_to_env` faria. Resultado:

```
BOOT DA CONFIG: FALHOU -> ConfigError
  - AWS_REGION: obrigatória (ausente ou vazia)
```

Uma única falta. Todas as outras ~30 envs obrigatórias são satisfeitas pelo secret.

### 1.2 Por que o secret não resolve — as duas causas reais

| # | Causa | Evidência |
|---|---|---|
| C1 | `entrypoint.sh:29-30` expande `${CREW_API_HOST}`/`${CREW_API_PORT}` **no shell**, e o secret só é lido **dentro do Python** (`config._inject_secret_env`). Com `set -eu`, o shell aborta antes de o Python existir. | log acima, exit 2 |
| C2 | `AWS_REGION` está em `config._SECRET_ENV_SKIP` **por design** — é parte do ponteiro usado para buscar o próprio secret (ovo/galinha). A task def define só `AWS_DEFAULT_REGION`, e `config.py:217/437` exige o nome `AWS_REGION`. | `config.py:183`, simulação 1.1 |

Consequência direta: **acrescentar chaves ao Secret Manager não conserta nada**. C1 é ordem de
leitura, C2 é uma env que o secret não pode entregar sobre si mesmo.

## 2. Premissa do usuário (decisão D-1)

> **Todas as variáveis de ambiente devem estar no AWS Secret Manager e em mais nenhum lugar.**

Isso descarta a alternativa "pedir à infra para declarar `CREW_API_HOST`/`CREW_API_PORT`/
`AWS_REGION` na task definition": seria mover config para fora do secret, o oposto da premissa
(e o papel SSO é read-only — sem `RegisterTaskDefinition`/`UpdateService`).

A premissa tem **uma exceção irredutível**: o *ponteiro* para o secret
(`AWS_SECRET_ARN`|`AWS_SECRET_NAME`) não pode morar dentro dele. Tudo o mais, inclusive a
região, passa a derivar desse ponteiro — a ARN completa carrega a região no 4º campo
(`arn:aws:secretsmanager:`**`us-east-1`**`:546494700342:secret:dev/aira/app-CyRVet`), o que
casa com a regra "sempre ARN completa, nunca nome amigável" já vigente no projeto.

## 3. Requisitos

### R1 — O container sobe sem nenhuma env de aplicação fora do secret
- **R1.1** `entrypoint.sh` não expande nenhuma env de aplicação. Sobe o servidor por um
  processo Python que já importou `config` (portanto já carregou o secret).
- **R1.2** Host e porta vêm de `config.CREW_API_HOST`/`CREW_API_PORT` (secret), e as opções de
  proxy do uvicorn hoje passadas na CLI (`--proxy-headers`, `--forwarded-allow-ips='*'`) são
  preservadas — o serviço está atrás de ALB + gateway.
- **R1.3** O único valor que o container precisa receber fora do secret é o ponteiro do secret.

### R2 — Região resolvida sem env fora do secret
- **R2.1** Ordem de resolução: `AWS_REGION` → `AWS_DEFAULT_REGION` → região extraída da ARN do
  secret. (As duas primeiras continuam valendo para dev local/LocalStack e para a task def atual,
  que já define `AWS_DEFAULT_REGION`.)
- **R2.2** Se nenhuma das três resolver (ex.: `AWS_SECRET_NAME` com nome amigável e sem env de
  região), o boot falha alto com mensagem nomeada, instruindo a usar a ARN completa. Sem
  default silencioso.
- **R2.3** A região resolvida vira canônica no processo, de modo que `boto3`, `Settings.aws_region`
  e `adapters/config/aws_secret_source.py` usem o mesmo valor — eliminando o default
  `or "us-east-1"` hardcoded em `aws_secret_source.py:95`, que é exatamente o tipo de queda
  silenciosa que a spec "nada default" removeu do resto do serviço.

### R3 — Nenhuma escrita no Secret Manager
Nada a adicionar: a simulação do §1.1 prova que o secret já satisfaz tudo o que o serviço
exige. O `test_provision_parity.py` continua travando o drift `config.py` ↔ `provision-aws.mjs`.
Se após a mudança a simulação apontar qualquer chave faltando, ela entra no secret **antes** do
merge (e no `provision-aws.mjs`, para o ambiente local).

### R4 — A regressão fica travada por teste
- **R4.1** Teste que falha se `entrypoint.sh` voltar a expandir env de aplicação (o caso exato
  do exit 2 — hoje nada no repositório impede isso).
- **R4.2** Testes da resolução de região: pela ARN, por `AWS_DEFAULT_REGION`, por `AWS_REGION`, e
  a falha nomeada quando não há como resolver.
- **R4.3** Teste de boot ponta a ponta no harness `_boot(env)` existente com **só o ponteiro do
  secret** no ambiente (mais as envs que o secret entregaria) — o cenário do Fargate.

### R5 — Verificação
- **R5.1** Simulação de boot contra o payload **real** do secret com ambiente = `{AWS_SECRET_NAME}`
  apenas: config carrega, host/port `0.0.0.0:5802`, provider `azure/gpt-5.4`, schema `crew`.
- **R5.2** Suíte comparada à **baseline** medida antes de mexer (referência da spec anterior:
  199 passam / 22 falham, pré-existentes em opportunity/crisis/concept).
- **R5.3** UAT em dev depois do deploy: task da rev 7 em `RUNNING`, target `healthy`,
  `GET /squad/health` → 200 `{"provider":"azure","model":"gpt-5.4"}`.

## 4. Fora de escopo (decisões explícitas)

- **Retunar os valores `CREW_*`** (`CREW_MAX_WORKERS=1` serializa 16 spawns ≈ 11min;
  `CREW_ORCH_CONTEXT_MAX_CHARS=12000` e `CREW_SYNTH_PRIOR_MAX_CHARS=24000` são da janela do
  qwen local) — **decisão D-2 do usuário: só destravar o boot.** Fica como pendência.
- **Mudar a task definition.** Sob a premissa D-1 ela deveria conter *menos* env, não mais
  (`SMTP_PORT` e `AWS_DEFAULT_REGION` são sobras de outro app); vira recomendação à infra, não
  trabalho desta entrega.
- **Porta fixa nos scripts locais** (`scripts/dev.mjs`/`start.mjs` passam `--port 5803` na CLI do
  uvicorn): tooling de dev, não lê env — segue como está.

## 5. Riscos

| ID | Risco | Mitigação |
|---|---|---|
| RK-1 | O contrato de porta passa a viver no secret: `CREW_API_PORT` ≠ `containerPort` (5802) faz o health check nunca passar e o deploy travar em `IN_PROGRESS` sem dizer o motivo. | Valor atual já é 5802; o `⚠` do `entrypoint.sh` é reescrito apontando o secret como o lugar do contrato. |
| RK-2 | O deploy só chega em dev pelo pipeline (build de `homolog`) e o papel SSO é read-only — não consigo forçar rollout nem parar a task da rev 6. | Após aprovação: MR para `develop` e merge `develop`→`homolog`; UAT R5.3 depois do pipeline. |
| RK-3 | Trocar a CLI do uvicorn por `uvicorn.run(...)` perde flags de CLI. | Só 4 flags estão em uso e todas são parâmetros de `uvicorn.run`; `--reload` é exclusivo do dev local, que não passa pelo entrypoint. |
| RK-4 | 22 testes já falham na baseline; atribuí-los a esta mudança levaria a diagnóstico errado. | R5.2 compara com a baseline registrada. |

## 6. Resultado da execução

### 6.1 O que foi feito

| Commit | Conteúdo |
|---|---|
| `31a7cbc4` | `_resolve_aws_region` (env > `AWS_DEFAULT_REGION` > ARN) + região canônica no processo; fim do `or "us-east-1"` do adapter |
| `8b341fc1` | `entrypoint.sh` sem env (`exec python /app/src/main.py`); bloco `__main__` sobe o uvicorn com host/porta do secret e as opções de proxy; comentários do Dockerfile/config corrigidos |
| `77a5561f` | `tests/test_entrypoint_env.py` (novo, 5 casos) + 11 casos de região; harness `_boot` hermético |
| (este) | spec + tasks |

### 6.2 Verificações

- **R5.1 — boot real com o secret de verdade, ambiente = só o ponteiro** (`AWS_SECRET_NAME`
  = ARN completa, credencial pelo perfil SSO): `AWS_REGION` resolvida `us-east-1`,
  `0.0.0.0:5802`, fases e síntese `azure/gpt-5.4`, schema `crew`, `DATABASE_URL` resolvida pelo
  `AwsSecretSource` (`aira-postgres-dev…:5432/airadb`). **Nenhuma chave faltando ⇒ R3 confirmado:
  nada foi escrito no Secret Manager.**
- **R1 pelo caminho do container** — o comando real do entrypoint, mesmo ambiente reduzido:
  `Application startup complete` + `Uvicorn running on http://0.0.0.0:5802`.
- **R4.1 validado por mutação**: contra o `entrypoint.sh` anterior, 2 dos 5 testes novos falham
  (`test_entrypoint_nao_expande_env`, `test_entrypoint_sobe_o_servidor_pelo_python`); com o novo,
  os 5 passam. Um teste que só passa no código novo não prova que pegaria o bug.
- **R5.2 — suíte**: 231 passam / 22 falham / 46 skipped. As 22 são exatamente a baseline
  (opportunity/crisis/concept), e os 16 novos casos explicam a diferença de passantes
  (215 + 16 = 231).

### 6.3 Achado colateral (consertado aqui)

O harness `_boot` de `test_config_required.py` **não era hermético**: `config.py` chama
`load_dotenv` com caminho derivado de `__file__`, então nem `cwd` nem o `env` do subprocess
evitavam o `.env` do checkout — que tem `AWS_REGION`, `AWS_SECRET_ARN` e `DATABASE_URL` de dev.
O primeiro teste negativo de região que escrevi passou "verde" pelo motivo errado: o boot dava
certo porque o `.env` supria a env que o teste acabara de remover. Todos os testes de boot da
suíte dividiam essa fragilidade (só não a exerciam porque o `.env` não tem chaves `CREW_*`).
Corrigido com um stub de `dotenv` no snippet do subprocess.

## 7. Pendências

| # | O quê | De quem |
|---|---|---|
| P-1 | MR da branch `fix/api-ai-squad-envs-so-do-secret` mirando `develop` (GitLab interno, exige VPN) | a combinar |
| P-2 | Merge `develop`→`homolog` para o pipeline `API-SQUAD` buildar — é o único caminho até dev; o papel SSO é read-only | usuário |
| P-3 | UAT R5.3 depois do pipeline (task da rev 7 `RUNNING`, target `healthy`, `/squad/health` 200) | eu, após P-2 |
| P-4 | Recomendação à infra: a task definition pode ficar só com o ponteiro do secret — `SMTP_PORT` e `AWS_DEFAULT_REGION` são sobras de outro app (não bloqueiam nada) | infra |
| P-5 | Retuning dos valores de laboratório no secret (`CREW_MAX_WORKERS=1` ≈ 11 min/sessão; caps de contexto do qwen local) — fora de escopo por decisão D-2 | a agendar |

## 8. Rastreabilidade

| Req | Onde | Verificação |
|---|---|---|
| R1.1, R1.2 | `entrypoint.sh`, `src/main.py` | R4.1 + R5.1 |
| R1.3, R2.* | `src/config.py`, `src/adapters/config/aws_secret_source.py` | R4.2, R4.3 |
| R3 | — (nenhuma escrita) | R5.1 |
| R4.* | `tests/test_config_required.py`, `tests/test_entrypoint_env.py` (novo) | `pytest` |
| R5.* | scratchpad `simula_boot.py`, dev | manual |
