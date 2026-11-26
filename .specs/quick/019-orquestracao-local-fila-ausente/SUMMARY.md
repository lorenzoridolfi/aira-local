# 019 — `POST /personas/orquestracao` falha com NonExistentQueue no local

## Sintoma

```
502 {"detail": "FalhaAoPublicar: An error occurred
 (AWS.SimpleQueueService.NonExistentQueue) when calling the SendMessage operation:
 The specified queue does not exist for this wsdl version."}
```

## Causa

Não era configuração errada — a URL no secret estava correta. **A fila não existia.**
Estado da ministack no momento do erro: zero filas, zero lambdas, zero layers; só o
secret `local/aira/app`, apontando para `aira-orchestration-local`.

Quem cria a cadeia local (fila + DLQ + 3 lambdas + layers + event source mapping) é
`scripts/dev/provision-orchestration-local.mjs`, que era **manual e invisível**: sem
script no `package.json` e não chamado pelo `infra:bootstrap`. O bootstrap provisiona
SQS, mas outras filas — `sqs-events-local`, `sqs-ai-local`, `sqs-websocket-dispatch-local`.
Como a ministack não tem volume de persistência no compose, a cadeia evapora a cada
`docker compose down/up` enquanto o secret segue prometendo a fila.

O adapter tinha duas faixas — "sem URL" (503) e "SQS quebrado" (502) — e nenhuma para o
terceiro estado, "URL aponta para fila que não existe", que caía no 502 com a mensagem
crua do serviço.

## O que foi feito

1. **Ambiente destravado**: `provision-orchestration-local.mjs` executado. Criou
   `aira-orchestration-local` + `aira-orchestration-dlq-local`, as 3 lambdas
   (`aira-orchestration-local`, `aira-persona-orchestration-local`,
   `aira-persona-generate-local`), 2 layers, o event source mapping (`Enabled`) e
   atualizou `SQS_ORCHESTRATION_QUEUE_URL` e `INTERNAL_ORCHESTRATION_TOKEN` no secret.
   ⚠️ **A api-personas precisa ser reiniciada** para reler o secret — o token interno
   do callback pode ter sido regerado.
2. **`pnpm infra:provision-orchestration`** no `package.json`.
3. **Aviso no `infra:bootstrap`**: consulta `GetQueueUrl` e, só quando a fila falta,
   diz o que fazer. Verificação e não etapa — provisionar baixa wheels linux/x86_64 e
   publica lambdas, caro demais para todo bootstrap.
4. **`NonExistentQueue` → 503** (`FilaNaoConfigurada`), sem a mensagem crua da AWS. A
   detecção é por **código de erro**, não pela classe: `client.exceptions.QueueDoesNotExist`
   só existe em clients boto3 reais. Dois códigos, porque o nome modelado
   (`QueueDoesNotExist`, o que o `GetQueueUrl` devolve) e o do corpo do erro do serviço
   (`AWS.SimpleQueueService.NonExistentQueue`, o que apareceu aqui) não coincidem.

## Verificação

- Mutação `_e_fila_inexistente → False`: falham os 2 testes do 503. ✅
- Mutação `→ True`: falha `test_outros_erros_do_sqs_continuam_502` — indisponibilidade
  real não pode ser engolida como 503. ✅
- Aviso do bootstrap exercitado nos dois sentidos (fila real encontrada; nome
  inexistente dispara o aviso). ✅
- Gate: **642 passed, 0 falhas** com `PERSONAS_QUALI_TEST_DB`.

## Não feito

O fluxo end-to-end (publicar → lambda → personas no banco) **não foi disparado**: gastaria
LLM e escreveria dados reais. O que está provado é que a fila existe, o mapping está
`Enabled` e o adapter publica nela.
