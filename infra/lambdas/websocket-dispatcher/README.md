# Lambda: websocket-dispatcher

Consome `sqs-websocket-dispatch-{env}` com payload `{ tenantId, userId?, channel, event, data }`,
consulta a tabela DynamoDB de conexões e entrega ao cliente correto via
`@aws-sdk/client-apigatewaymanagementapi`.

Implementação entra junto com a primeira US que usa realtime.
