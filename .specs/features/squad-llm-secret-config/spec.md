# Spec — Config de LLM do api-ai-squad vinda do Secret Manager

## Problema

Sessão do squad falhava com `orquestrador falhou: Connection error` (retries em `/chat/completions`).
O crew engine lê a config de LLM de constantes `os.getenv` (`CREW_*`, `config.py`); sem elas, cai no
default **`ollama` (localhost:11434)**, que não está no ar → connection error. O crew **não consumia o
secret para LLM** (só o `DATABASE_URL` via pydantic `Settings`); o `LlmEnvSettings` do docstring não
existe. O secret compartilhado já tinha Azure, mas com nomes que o crew não lê.

## Objetivo

O crew engine passa a ler a config de LLM/infra do MESMO secret da plataforma (local via LocalStack,
prod via secret real), injetando o secret em `os.environ` no boot. Seed do secret com todas as chaves
que o api-ai-squad precisa.

## Decisões do usuário

- Injetar secret→env no boot (o secret vira a fonte da config), não só documentar env.
- Atualizar LocalStack (`local/aira/app`) **e** o dev real (`dev/aira/app`, AIRA-DEV).

## Requisitos

- **R1** — `config.py`: injeta o secret em `os.environ` ANTES das constantes (precedência env>secret,
  `setdefault`), pulando `DATABASE_URL` (exclusivo do pydantic) e chaves de bootstrap AWS. Fail-soft;
  no-op sob pytest. Parte pura testável.
- **R2** — `provision-aws.mjs`: payload do secret inclui `CREW_LLM_PROVIDER`, `CREW_AZURE_OPENAI_MODEL`,
  `CREW_SSE_TICKET_SECRET` (derivados de `LLM_PROVIDER`/`AZURE_OPENAI_CHAT_DEPLOYMENT`/`SSE_TICKET_SECRET`).
- **R3** — Secrets atualizados: LocalStack e dev real, merge cirúrgico preservando as demais chaves.
- **R4** — Verificação: `config` resolve `azure`/deployment/endpoint/key; provider Azure constrói; suíte
  backend verde (exceto committee/sprint pré-quebrados por dados de skill ausentes).

## Env vars que o api-ai-squad precisa

`CREW_LLM_PROVIDER=azure` · `AZURE_OPENAI_API_KEY` · `AZURE_OPENAI_ENDPOINT` · `AZURE_OPENAI_API_VERSION`
· `CREW_AZURE_OPENAI_MODEL` (deployment) · `REDIS_URL` · `CREW_SSE_TICKET_SECRET` · `DATABASE_URL` (via
pydantic) · `CREW_CONTENT`.

## Fora de escopo / pendências

- Reiniciar o processo local do api-ai-squad (a injeção roda no import do `config`).
- Deploy da imagem nova em dev (roda imagem antiga) + `REDIS_URL` alcançável do ECS (ver D-SQA-02).
- Providers não-Azure (groq/openai/anthropic/ollama) seguem disponíveis por override de env.
