# Design — Autenticação via Gateway Trust (api-personas-sinteticas-quali)

## Arquitetura alvo

```
Browser → api-gateway → api-personas-sinteticas-quali
           │                      │
           │ 1. Valida JWT KC     │ 4. Lê headers confiáveis
           │ 2. Extrai claims     │ 5. Resolve user local (upsert)
           │ 3. Injeta headers    │ 6. Autoriza (futuro: roles)
           │    x-user-sub        │
           │    x-user-email      │
           │    x-user-name       │
           │    x-app-roles       │
           │    x-tenant-id       │
           ▼                      ▼
```

O padrão é idêntico ao fluxo `gateway → api-app`:
- O gateway é o **único** ponto de validação de JWT.
- Serviços downstream confiam nos headers derivados pelo gateway.
- O `tenant-context.ts` sanitiza headers forjados antes de injetá-los.

---

## Mudanças no api-gateway

### 1. `auth.helpers.ts` — `deriveAuthHeaders`

Adicionar `x-user-sub` e `x-user-email` ao retorno:

```typescript
export function deriveAuthHeaders(
  claims: ClientClaims,
  clientId: string
): {
  'x-app-roles'?: string;
  'x-tenant-id': string;
  'x-user-name'?: string;
  'x-user-sub': string;
  'x-user-email'?: string;
} {
  const roles = extractNativeRoles(claims, clientId);
  const headers: /* ... */ = {
    'x-tenant-id': claims.tenant_id ?? DEFAULT_DEV_TENANT_ID,
    'x-user-sub': claims.sub,  // NOVO
  };
  if (roles.length > 0) headers['x-app-roles'] = roles.join(',');
  if (claims.name) headers['x-user-name'] = claims.name;
  if (claims.email) headers['x-user-email'] = claims.email;  // NOVO
  return headers;
}
```

**Interface `ClientClaims`** — adicionar campos opcionais:
```typescript
export interface ClientClaims {
  sub?: string;     // NOVO (já existe no AuthenticatedClaims, mas faltava aqui)
  email?: string;   // NOVO
  aud?: string | string[];
  azp?: string;
  tenant_id?: string;
  name?: string;
  realm_access?: { roles: string[] };
  resource_access?: Record<string, { roles: string[] }>;
}
```

### 2. `tenant-context.ts`

Adicionar sanitização dos novos headers no início + propagação:

```typescript
// Sanitização (início do hook)
delete request.headers['x-user-sub'];
delete request.headers['x-user-email'];

// Propagação (após derivação)
request.headers['x-user-sub'] = derived['x-user-sub'];
if (derived['x-user-email']) {
  request.headers['x-user-email'] = derived['x-user-email'];
}
```

### 3. Nenhuma mudança no proxy de personas

O proxy `/personas` não precisa de `preHandler` adicional — os headers já são injetados globalmente pelo `tenant-context.ts` (que roda em `onRequest` após o `authPlugin`).

---

## Mudanças na api-personas-sinteticas-quali

### 4. `auth_dependency.py` — reescrita completa

```python
from typing import Optional
from fastapi import Depends, HTTPException, Request
from sqlalchemy.exc import OperationalError

import db
from schemas import CurrentUser


def get_current_user(request: Request) -> CurrentUser:
    """Extrai o usuário dos headers injetados pelo api-gateway."""
    sub = request.headers.get("x-user-sub")
    if not sub:
        raise HTTPException(status_code=401, detail="Não autenticado")

    return CurrentUser(
        sub=sub,
        email=request.headers.get("x-user-email", ""),
        name=request.headers.get("x-user-name", ""),
        picture=None,
    )


def get_current_user_id(
    current_user: CurrentUser = Depends(get_current_user),
) -> str:
    """Resolve (ou cria) o usuário no banco local e retorna o ID interno."""
    try:
        user = db.get_user_by_sub(current_user.sub)
    except OperationalError:
        raise HTTPException(status_code=503, detail="Serviço temporariamente indisponível")
    if not user:
        user = db.upsert_user(
            google_sub=current_user.sub,
            email=current_user.email,
            name=current_user.name,
            picture=current_user.picture,
        )
    return user["id"]
```

**Decisões:**
- `get_current_user` agora lê do `Request` direto (header-based), sem Bearer/JWT.
- `get_current_user_id` faz **upsert** — provisiona o usuário na primeira requisição (AUTH-10).
- Não remove `db.upsert_user` nem `db.get_user_by_sub` — continuam sendo usados.

### 5. `main.py` — remover router de auth e simplificar dependency

```python
# ANTES
from routes import auth, health, settings, perguntas, processar, personas, entrevistas
app.include_router(auth.router, prefix="/api")
_auth = [Depends(get_current_user)]

# DEPOIS
from routes import health, settings, perguntas, processar, personas, entrevistas
_auth = [Depends(get_current_user)]
# auth.router removido — login não existe mais nesta API
```

### 6. Arquivos a remover

| Arquivo | Motivo |
|---------|--------|
| `routes/auth.py` | Rotas de login Google e credentials — auth agora é responsabilidade do api-auth via Keycloak |
| `services/auth.py` | Toda lógica de verificação Google, geração JWT HS256, autenticação por credenciais |

### 7. `config.py` — limpeza de variáveis não usadas

Remover:
- `GOOGLE_CLIENT_ID` — não mais verificado aqui
- `JWT_SECRET_PERSONAS` — não mais usado para validação/emissão
- `JWT_EXPIRE_MINUTES` — idem
- `ALLOWED_DOMAIN` — validação de domínio é responsabilidade do Keycloak/api-auth

Manter:
- `DATABASE_URL`, `OPENAI_*`, `AZURE_OPENAI_*`, `AWS_*` — usados por outras funcionalidades

### 8. `schemas.py` — manter `CurrentUser` sem mudança

```python
class CurrentUser(BaseModel):
    sub: str
    email: str
    name: str
    picture: Optional[str] = None
```

---

## Fluxo de dados resultante

```
1. Browser envia request com Bearer token (JWT Keycloak RS256)
2. Gateway authPlugin: valida JWT via JWKS, verifica RS256 + issuer + azp
3. Gateway tenant-context.ts:
   a. Deleta headers forjados (x-user-sub, x-user-email, x-app-roles, x-tenant-id, x-user-name)
   b. Deriva headers do JWT claims
   c. Injeta headers confiáveis no request
4. Gateway proxy: repassa request para api-personas com headers injetados
5. api-personas auth_dependency.get_current_user:
   a. Lê x-user-sub → se ausente, 401
   b. Monta CurrentUser com sub, email, name
6. api-personas auth_dependency.get_current_user_id:
   a. Busca user no DB por sub
   b. Se não existe → upsert (auto-provisioning)
   c. Retorna user["id"]
```

---

## Segurança

| Vetor | Mitigação |
|-------|-----------|
| Header forjado pelo cliente | `tenant-context.ts` deleta todos os headers de contexto antes de rederivar do JWT |
| Acesso direto à API (bypass do gateway) | `get_current_user` retorna 401 se `x-user-sub` ausente — em produção a API não é exposta publicamente |
| Token expirado/revogado | Validação ocorre no gateway (JWKS + exp claim) |
| Roles escalation | Headers derivados exclusivamente do token Keycloak — roles não podem ser forjadas |

---

## Compatibilidade

- **Frontend web** — nenhuma mudança necessária. O token Keycloak já é enviado e validado pelo gateway.
- **Rotas existentes** — `get_current_user_id` mantém a mesma assinatura de retorno (`str`). Rotas continuam recebendo `user_id: str = Depends(get_current_user_id)`.
- **Testes** — `tests/test_auth.py` precisará ser atualizado para o novo mecanismo (headers em vez de Bearer tokens).

---

## Fora de escopo (futuro)

- Autorização por roles na api-personas (usar `x-app-roles` para restringir funcionalidades)
- Multi-tenant isolation (usar `x-tenant-id` para isolar dados entre tenants)
- Remoção da tabela `User` local (dependeria de migrar identidade para serviço centralizado)
