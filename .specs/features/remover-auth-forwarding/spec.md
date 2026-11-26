# Remover Auth Forwarding Gateway → Personas API

## Contexto

Foram adicionadas alterações não-commitadas que implementam forwarding de dados de autenticação do api-gateway para a api-personas-sinteticas-quali via headers HTTP (`x-forwarded-user-*`). Essas alterações devem ser revertidas para manter o fluxo original onde a API de personas valida o token JWT diretamente.

## Escopo

| ID | Requisito | Prioridade |
|----|-----------|-----------|
| REM-01 | Remover `preHandler` do proxy `/personas` no api-gateway que injeta headers x-forwarded-user-* | Must |
| REM-02 | Remover lógica de bypass do Bearer no `_Bearer.__call__` quando header x-forwarded-user-sub está presente | Must |
| REM-03 | Restaurar assinatura original de `get_current_user` (sem parâmetro `request`, `credentials` obrigatório) | Must |
| REM-04 | Remover bloco de trust em gateway-forwarded headers dentro de `get_current_user` | Must |
| REM-05 | Restaurar comportamento original de `get_current_user_id` — lançar 401 quando user não encontrado (sem auto-upsert) | Must |

## Arquivos afetados

- `apps/api-gateway/src/app.ts` (linhas 130-136 — preHandler)
- `apps/api-personas-sinteticas-quali/auth_dependency.py` (todo o diff)

## Critério de aceite

- O api-gateway NÃO injeta headers x-forwarded-user-* no proxy de personas
- A api-personas-sinteticas-quali valida tokens JWT diretamente, sem fallback de headers
- `get_current_user_id` retorna 401 quando o usuário não existe no banco (sem criação automática)
- Nenhuma regressão no fluxo de autenticação direto via JWT
