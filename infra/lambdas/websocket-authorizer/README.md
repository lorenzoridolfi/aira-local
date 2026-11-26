# Lambda: websocket-authorizer

Authorizer do API Gateway WebSocket.

Atualmente é um **stub deny-all**: a validação JWT (antes via Keycloak/JWKS) foi
removida em `.specs/features/remover-keycloak`. Enquanto a nova autenticação não é
reimplementada, todas as conexões são negadas.
