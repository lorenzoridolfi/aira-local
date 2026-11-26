# Tasks — CREW_* no AWS Secret Manager

Gate padrão (app Python): `cd apps/api-ai-squad && .venv/bin/python -m pytest -q`
Baseline: 50 testes verdes.

---

## T1 — `AwsSecretSource` prefix-aware
- **O quê:** ler `env_prefix` de `settings_cls.model_config`; se não-vazio, filtrar as
  chaves do secret por esse prefixo (case-insensitive) e devolvê-las **sem** o prefixo.
  Prefixo vazio → comportamento atual intacto (R1.2).
- **Onde:** `apps/api-ai-squad/src/adapters/config/aws_secret_source.py`
- **Reusa:** `_BOOTSTRAP_FIELDS`, `_load_aws_secret` (sem alteração)
- **Depende de:** —
- **Pronto quando:** `CREW_CONTENT` no secret resolve o campo `content` de um
  `BaseSettings` com `env_prefix="CREW_"`; chaves sem o prefixo são descartadas.
- **Testes:** unit — prefixo vazio (não-regressão), prefixo `CREW_`, chave não-prefixada
  ignorada, `_BOOTSTRAP_FIELDS` excluído nos dois modos.

## T2 — Testes da source prefix-aware
- **O quê:** cobrir R1.1–R1.3 com secret fake (sem rede/boto3 real).
- **Onde:** `apps/api-ai-squad/tests/` (seguir o arquivo de teste já existente da source)
- **Depende de:** T1
- **Pronto quando:** falham sem T1, passam com T1.
- **Gate:** suíte verde.

## T3 — Plugar a source no `Settings`
- **O quê:** `settings_customise_sources` em `Settings`, precedência
  `init > AwsSecretSource > env > .env > file_secret` (R2.1); no-op sem ARN (R2.2).
- **Onde:** `apps/api-ai-squad/src/config.py`
- **Reusa:** `AwsSecretSource`, padrão de `llm_env.py`
- **Depende de:** T1
- **Pronto quando:** com ARN setado e secret contendo `CREW_SESSIONS`, `get_settings().sessions`
  vem do secret; sem ARN, vem do `.env`.
- **Atenção:** `config.py` é a borda de infra — não importar nada de `domain`/`application`.

## T4 — Testes do `Settings` com secret
- **O quê:** secret vence `.env`; ausência de ARN não chama boto3; defaults preservados.
- **Onde:** `apps/api-ai-squad/tests/`
- **Depende de:** T3
- **Gate:** suíte verde.

## T5 — Semear `local/aira/app` (LocalStack) [P]
- **O quê:** adicionar as 4 chaves ao payload de `provisionSecrets()` no padrão
  `CREW_CONFIG: e('CREW_CONFIG', 'config.yaml')` etc. (R3.1). **Não** incluir `CREW_API_HOST` (R3.3).
- **Onde:** `scripts/dev/provision-aws.mjs`
- **Depende de:** —
- **Pronto quando:** `pnpm` bootstrap/provision re-executado e as 4 chaves aparecem no
  `get-secret-value` do :4566, com o ARN do `.env` inalterado.
- **Verificação:** `aws --endpoint-url=http://localhost:4566 secretsmanager get-secret-value --secret-id local/aira/app --region us-east-1`

## T6 — Semear `dev/aira/app` (AIRA-DEV) [P]
- **O quê:** merge das 4 chaves nas 99 existentes (R3.2) — ler, mesclar em memória,
  `update-secret` com o JSON completo. **Nunca** enviar só as 4.
- **Onde:** operação AWS (`AWS_PROFILE=aws_aira_plataform`), não versionada
- **Depende de:** —
- **Pronto quando:** o secret tem 103 chaves e as 4 novas com os valores de R3.
- **Atenção:** ação em conta real e irreversível sem backup → **dump do SecretString
  atual no scratchpad antes** do update; conferir a contagem depois.

## T6b — Log de origem dos `CREW_*` no boot (R6.1)
- **O quê:** logar em INFO os 4 valores resolvidos e se vieram do secret ou de env/default.
  Sem segredo no log (os `CREW_*` não são sensíveis, mas não logar o secret inteiro).
- **Onde:** borda de boot da `api-ai-squad` (`src/main.py` ou `config.py`, seguir onde o
  boot já loga)
- **Depende de:** T3
- **Pronto quando:** subindo com e sem `AWS_SECRET_ARN`, a linha de log distingue os casos.
- **Por quê:** é a única defesa contra D7 depois que o `.env` perde as chaves.

## T7 — Documentar `CREW_*` no `.env.example` (R4.2)
- **O quê:** listar os 4 `CREW_*` **comentados**, explicando que o valor real vem do
  Secret Manager, a precedência (secret > env > `.env`) e como restaurar localmente se o
  LocalStack estiver fora (descomentar).
- **Onde:** `apps/api-ai-squad/.env.example`
- **Depende de:** T3

## T8 — Remover os `CREW_*` do `.env` local (R4.1, R4.3)
- **O quê:** apagar as 4 linhas `CREW_*` do `.env`; consolidar o bloco `AWS_*` duplicado
  em um só, com o ARN `-38f26c`. O `.env` fica só com o bootstrap do secret.
- **Onde:** `apps/api-ai-squad/.env` (não versionado — sem commit)
- **Depende de:** **T3 e T5** (código lendo do secret + secret local semeado). R4.4.
- **Pronto quando:** `.env` sem nenhuma linha `CREW_*` e sem `AWS_*` duplicado.
- **Atenção:** arquivo não versionado → **backup no scratchpad antes** de editar; não há
  `git checkout` para desfazer.

## T9 — Verificação end-to-end (R5)
- **O quê:** suíte verde (≥50) + prova de que o `Settings` lê do secret **com o `.env` já
  sem os `CREW_*`**: alterar `CREW_SESSIONS` no secret local para um valor sentinela,
  resolver o `Settings`, confirmar que reflete a mudança, restaurar o valor.
- **Depende de:** T1–T8
- **Pronto quando:** ambas as evidências registradas + log de T6b mostrando origem `secret`.
- **Nota:** o boot completo pode falhar depois no Registry por falta do corpus
  (D5, fora de escopo) — a verificação alveja a resolução do `Settings`, não o boot inteiro.

---

## Ordem

```
T1 → T2 → T3 → T4 → T6b ─┐
                T3 ──────┼→ T7 ──┐
T5 [P] ──────────────────┴→ T8 ──┴→ T9
T6 [P] ──────────────────────────────┘
```
T5 e T6 são independentes do código e entre si — podem rodar em paralelo com T1–T4.
**T8 é o ponto de não-retorno:** depois dela o boot local depende do secret.

## Commits (atômicos)

1. `feat(api-ai-squad): AwsSecretSource respeita env_prefix do settings class` (T1+T2)
2. `feat(api-ai-squad): Settings carrega CREW_* do AWS Secret Manager` (T3+T4)
3. `feat(api-ai-squad): loga origem dos CREW_* no boot` (T6b)
4. `chore(dev): semeia CREW_* no secret local/aira/app` (T5)
5. `docs(api-ai-squad): documenta CREW_* via Secret Manager` (T7)

T6 (secret dev) e T8 (`.env` local) são operações fora do versionamento — sem commit;
registrar na memória/STATE.
