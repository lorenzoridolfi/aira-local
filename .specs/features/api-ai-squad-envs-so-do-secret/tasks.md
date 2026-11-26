# Tarefas — api-ai-squad: toda env vem do Secret Manager

Sequenciais salvo indicação `[P]`. Nenhuma toca o Secret Manager nem a infra.

**Situação (2026-07-25):** T1–T8 ✅ · T9 ⏳ (depende do merge `develop`→`homolog`).
Resultados das verificações em `spec.md` §6.

---

## T1 — Resolver a região sem depender de env fora do secret (R2.1, R2.2, R2.3)
**Onde:** `src/config.py`
**Reusa:** `_required`, `_config_errors`, `_SECRET_ENV_SKIP`
**O quê:**
- Nova `_resolve_aws_region(secret_pointer: str) -> str`: ordem `AWS_REGION` →
  `AWS_DEFAULT_REGION` → 4º campo da ARN (`arn:aws:secretsmanager:<region>:...`); registra erro
  nomeado quando nada resolve (mensagem cita a regra da ARN completa). Não ecoa valores.
- `_inject_secret_env` usa a função em vez de `_required("AWS_REGION")` e, resolvida, faz
  `os.environ.setdefault("AWS_REGION", region)` — assim `boto3`, `Settings.aws_region` e o
  `aws_secret_source` passam a ver o mesmo valor.
- A constante `AWS_REGION` (hoje `_required("AWS_REGION")`) passa a usar a mesma resolução, para
  o caminho hermético da suíte continuar funcionando.
**Done when:** com ambiente = só `AWS_SECRET_NAME=<ARN completa>`, `config` importa sem erro de
região; com nome amigável e sem env de região, o boot falha citando `AWS_REGION` e a ARN completa.
**Gate:** `.venv/bin/python -m pytest tests/test_config_required.py tests/test_config_secret_env.py -q`

## T2 — Tirar o default de região do `aws_secret_source` (R2.3)
**Onde:** `src/adapters/config/aws_secret_source.py:95`
**Depende de:** T1
**O quê:** `or "us-east-1"` sai; a região vem de `AWS_REGION` (já canônica no processo após T1),
com falha nomeada se ausente. Mantém o comportamento no-op sem ponteiro de secret.
**Done when:** nenhum default de região no arquivo; suíte de secret/settings verde.
**Gate:** `.venv/bin/python -m pytest tests/test_config_secret_env.py -q`

## T3 — `entrypoint.sh` sem expansão de env + runner Python (R1.1, R1.2)
**Onde:** `entrypoint.sh`, `src/main.py`
**Depende de:** T1
**O quê:**
- `src/main.py`, bloco `__main__`: `uvicorn.run(app, host=config.CREW_API_HOST,
  port=config.CREW_API_PORT, proxy_headers=True, forwarded_allow_ips="*")`.
- `entrypoint.sh` vira `exec python /app/src/main.py` (mantém `set -eu`); os comentários são
  reescritos: o contrato de porta agora vive no secret (`CREW_API_PORT` = `containerPort` 5802),
  e o fail-loud é o do `config.py` (lista completa), não mais o `parameter not set` do shell.
- `sys.path[0]` = `/app/src` (equivale a `--app-dir src`); `cwd` segue `/app` (assets).
**Done when:** `grep -c '\${' entrypoint.sh` = 0 e o script referencia apenas o interpretador.
**Gate:** T5 (o teste de regressão) + T7 (simulação de boot).

## T4 — [P] Teste de regressão do entrypoint (R4.1)
**Onde:** `tests/test_entrypoint_env.py` (novo)
**O quê:** lê `entrypoint.sh` e falha se houver expansão `${...}` de env de aplicação (o caso
exato do exit 2); confirma que o `ENTRYPOINT` do `Dockerfile` continua apontando o script.
Mesmo idioma dos testes de fonte já existentes (`test_provision_parity.py`).
**Done when:** o teste falha no `entrypoint.sh` antigo e passa no novo.
**Gate:** `.venv/bin/python -m pytest tests/test_entrypoint_env.py -q`

## T5 — [P] Testes da resolução de região (R4.2, R4.3)
**Onde:** `tests/test_config_required.py`
**Reusa:** harness `_boot(env)` e `_env_azure_completa()`
**O quê:** unidade de `_resolve_aws_region` (ARN, `AWS_DEFAULT_REGION`, `AWS_REGION`, nada) +
boot ponta a ponta com o ambiente do Fargate: `_env_azure_completa()` **sem** `AWS_REGION`,
**com** `AWS_SECRET_NAME` = ARN completa → `returncode == 0`.
**Done when:** os 5 casos passam; nenhum ecoa valor de credencial.
**Gate:** `.venv/bin/python -m pytest tests/test_config_required.py -q`

## T6 — Suíte completa contra a baseline (R5.2)
**Depende de:** T1–T5
**O quê:** rodar a suíte e comparar com a baseline (199 passam / 22 falham pré-existentes em
opportunity/crisis/concept). Qualquer falha nova é minha.
**Gate:** `node scripts/test.mjs` (ou `.venv/bin/python -m pytest -q`) + diff de nomes de teste.

## T7 — Simulação de boot com o secret REAL (R5.1, R3)
**Depende de:** T1–T3
**O quê:** rodar o `simula_boot.py` do scratchpad com ambiente = `{AWS_SECRET_NAME}` só (ARN
completa) e o payload real do `dev/aira/app`. Esperado: config carrega, `0.0.0.0:5802`,
`azure/gpt-5.4`, schema `crew`. Se aparecer qualquer chave faltando, ela entra no secret **e** no
`provision-aws.mjs` antes do merge (R3).
**Done when:** saída `BOOT DA CONFIG: OK` com os valores acima.

## T8 — Commits atômicos + MR
**Depende de:** T6, T7
**O quê:** commits separados (config/região · entrypoint/runner · testes · spec) na branch
`fix/api-ai-squad-envs-so-do-secret`; MR mirando `develop`.
**Nota:** o deploy em dev exige merge `develop`→`homolog` (o pipeline builda `homolog`) — passo
do usuário, não meu: o papel SSO é read-only.

## T9 — UAT em dev pós-pipeline (R5.3)
**Depende de:** T8 + merge/pipeline
**O quê:** task da rev 7 `RUNNING`, target group `healthy`, `GET /squad/health` → 200
`{"provider":"azure","model":"gpt-5.4"}`. Ler o log da task (o health check do container é `echo`
e sempre passa — não serve como prova).
