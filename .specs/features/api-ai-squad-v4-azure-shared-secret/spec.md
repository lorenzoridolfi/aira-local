# api-ai-squad-v4 — cliente Azure OpenAI como no api-ai-squad

**Escopo:** médio (bootstrap: settings, secrets, container; adapter Azure). Sem design/tasks formais.

## Contexto

O `api-ai-squad` monta o cliente `AzureOpenAI` assim (`src/llm/provider.py::_azure_client`):

- **Fonte única:** o secret JSON compartilhado da plataforma apontado por `AWS_SECRET_ARN`
  (local: LocalStack via `AWS_ENDPOINT_URL`, secret `local/aira/app`). Dele saem
  `AZURE_OPENAI_API_KEY`, `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_API_VERSION` e o deployment
  `CREW_AZURE_OPENAI_MODEL`. Env explícita vence o secret.
- **Endpoint normalizado:** `endpoint.split("/openai/")[0].rstrip("/") + "/"`.

A v4 exigia cada valor numa env própria (`AZURE_OPENAI_ENDPOINT`, `..._API_VERSION`,
`..._ORCHESTRATOR_DEPLOYMENT`, `..._PARTICIPANT_DEPLOYMENT`) e só buscava a **chave** num
secret dedicado (`AZURE_OPENAI_SECRET_ARN`); não falava com o LocalStack.

## Requisitos

- **AZS-1** `AWS_SECRET_ARN` (ARN completa do secret compartilhado) passa a ser fonte da config
  Azure: endpoint, api version, chave e deployment (`CREW_AZURE_OPENAI_MODEL` → deployment do
  orquestrador **e** dos participantes).
- **AZS-2** Precedência: env direta > secret dedicado (`AZURE_OPENAI_SECRET_ARN`, só a chave) >
  secret compartilhado. As envs `AZURE_OPENAI_*_DEPLOYMENT` seguem valendo como override.
- **AZS-3** `AWS_ENDPOINT_URL` (opcional) aponta o boto3 para o LocalStack, como no api-ai-squad.
- **AZS-4** Com `LLM_PROVIDER=azure_openai`, `Settings` aceita `AWS_SECRET_ARN` no lugar das
  envs Azure; se o secret não trouxer alguma chave necessária, o boot falha nomeando a chave
  (nunca o valor).
- **AZS-5** A chave lida do secret compartilhado é relida a cada `SECRET_REFRESH_SECONDS`
  (rotação sem redeploy), como a do secret dedicado.
- **AZS-6** O adapter normaliza o endpoint como o api-ai-squad (aceita a URL com
  `/openai/deployments/...`).

## Fora de escopo

- Trocar Responses API por Chat Completions (`AZURE_OPENAI_USE_RESPONSES` continua decidindo).
- Retries do SDK: a v4 mantém `max_retries=0` e o retry próprio com `retry-after`.
- Cohere/DB/Redis pelo secret compartilhado.
