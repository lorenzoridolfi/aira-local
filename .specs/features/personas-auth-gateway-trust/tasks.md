# Tasks — Autenticação via Gateway Trust (api-personas-sinteticas-quali)

## Dependency Graph

```
T1 (gateway: ClientClaims + deriveAuthHeaders)
T2 (gateway: tenant-context sanitization) ── depends on T1
T3 (personas: rewrite auth_dependency) ── depends on T2
T4 (personas: remove auth routes + service) ── depends on T3
T5 (personas: update main.py) ── depends on T4
T6 (personas: cleanup config.py) ── depends on T4
T7 (gateway: update tests) ── depends on T2  [P with T3-T6]
T8 (personas: update tests) ── depends on T5
```

`[P]` = pode rodar em paralelo com as tasks indicadas

---

## T1 — Estender `ClientClaims` e `deriveAuthHeaders` no gateway

**What:** Adicionar `sub` e `email` à interface `ClientClaims` e incluir `x-user-sub` + `x-user-email` no retorno de `deriveAuthHeaders`.

**Where:** `apps/api-gateway/src/plugins/auth.helpers.ts`

**Depends on:** nenhuma

**Reuses:** padrão existente de `deriveAuthHeaders`

**Done when:**
- [ ] `ClientClaims` tem campos `sub?: string` e `email?: string`
- [ ] `deriveAuthHeaders` retorna `'x-user-sub': claims.sub` (obrigatório quando claims.sub existe)
- [ ] `deriveAuthHeaders` retorna `'x-user-email': claims.email` (opcional, só quando presente)
- [ ] Tipo de retorno da função atualizado

**Tests:** unit — atualizar `apps/api-gateway/src/__tests__/auth.helpers.spec.ts`

**Gate:** `pnpm --filter api-gateway test`

**Traces:** AUTH-02, AUTH-03

---

## T2 — Sanitizar e propagar novos headers no `tenant-context.ts`

**What:** Deletar `x-user-sub` e `x-user-email` forjados no início do hook e propagar os valores derivados.

**Where:** `apps/api-gateway/src/plugins/tenant-context.ts`

**Depends on:** T1

**Done when:**
- [ ] `delete request.headers['x-user-sub']` no início do hook (junto aos outros deletes)
- [ ] `delete request.headers['x-user-email']` no início do hook
- [ ] `request.headers['x-user-sub'] = derived['x-user-sub']` propagado após derivação
- [ ] `request.headers['x-user-email'] = derived['x-user-email']` propagado (quando presente)

**Tests:** unit — atualizar `apps/api-gateway/src/__tests__/tenant-context.spec.ts`

**Gate:** `pnpm --filter api-gateway test`

**Traces:** AUTH-02, AUTH-03

---

## T3 — Reescrever `auth_dependency.py` para header-based

**What:** Substituir validação JWT HS256 por leitura de headers do gateway. Implementar upsert no `get_current_user_id`.

**Where:** `apps/api-personas-sinteticas-quali/auth_dependency.py`

**Depends on:** T2

**Done when:**
- [ ] `get_current_user(request: Request) -> CurrentUser` lê `x-user-sub`, `x-user-email`, `x-user-name`
- [ ] Retorna 401 se `x-user-sub` ausente
- [ ] Não importa `jwt`, `HTTPBearer`, `HTTPAuthorizationCredentials`, `config`
- [ ] `get_current_user_id` faz upsert via `db.upsert_user` quando user não encontrado
- [ ] Classe `_Bearer` e variável `security` removidas
- [ ] `CurrentUser` continua com mesma estrutura (sub, email, name, picture)

**Tests:** unit — atualizar `apps/api-personas-sinteticas-quali/tests/test_auth.py`

**Gate:** `cd apps/api-personas-sinteticas-quali && python -m pytest tests/test_auth.py -q`

**Traces:** AUTH-01, AUTH-06, AUTH-08, AUTH-09, AUTH-10

---

## T4 — Remover rotas e serviço de auth da api-personas

**What:** Deletar `routes/auth.py` e `services/auth.py` — login Google/credentials não são mais responsabilidade desta API.

**Where:**
- `apps/api-personas-sinteticas-quali/routes/auth.py` (deletar)
- `apps/api-personas-sinteticas-quali/services/auth.py` (deletar)

**Depends on:** T3

**Done when:**
- [ ] `routes/auth.py` removido
- [ ] `services/auth.py` removido
- [ ] Nenhum import residual para esses módulos no codebase

**Tests:** nenhum — verificar que imports não quebram

**Gate:** `cd apps/api-personas-sinteticas-quali && python -c "from routes import health, settings, perguntas, processar, personas, entrevistas; print('ok')"`

**Traces:** AUTH-07

---

## T5 — Atualizar `main.py` — remover router de auth

**What:** Remover import e registro do `auth.router`. Manter todos os outros routers com dependency `get_current_user`.

**Where:** `apps/api-personas-sinteticas-quali/main.py`

**Depends on:** T4

**Done when:**
- [ ] `from routes import auth` removido
- [ ] `app.include_router(auth.router, prefix="/api")` removido
- [ ] Demais routers mantidos com `dependencies=_auth`
- [ ] `_auth = [Depends(get_current_user)]` mantido

**Tests:** smoke — app inicia sem erro

**Gate:** `cd apps/api-personas-sinteticas-quali && python -c "from main import app; print('ok')"`

**Traces:** AUTH-07

---

## T6 — Limpar variáveis de config não utilizadas

**What:** Remover `GOOGLE_CLIENT_ID`, `JWT_SECRET_PERSONAS`, `JWT_EXPIRE_MINUTES`, `ALLOWED_DOMAIN` do `config.py` (ambos blocos: AWS Secret Manager e dev local).

**Where:** `apps/api-personas-sinteticas-quali/config.py`

**Depends on:** T4 (garante que services/auth.py não existe mais para referenciar essas vars)

**Done when:**
- [ ] `GOOGLE_CLIENT_ID` removido de ambos os blocos (AWS e local)
- [ ] `JWT_SECRET_PERSONAS` removido de ambos os blocos
- [ ] `JWT_EXPIRE_MINUTES` removido de ambos os blocos
- [ ] `ALLOWED_DOMAIN` removido de ambos os blocos
- [ ] Nenhum `import config` residual referenciando essas variáveis

**Tests:** nenhum adicional

**Gate:** `cd apps/api-personas-sinteticas-quali && python -c "import config; print(config.DATABASE_URL[:10])"`

**Traces:** AUTH-07

---

## T7 — Atualizar testes do gateway [P]

**What:** Ajustar testes existentes de `auth.helpers.spec.ts` e `tenant-context.spec.ts` para cobrir `x-user-sub` e `x-user-email`.

**Where:**
- `apps/api-gateway/src/__tests__/auth.helpers.spec.ts`
- `apps/api-gateway/src/__tests__/tenant-context.spec.ts`

**Depends on:** T2

**Done when:**
- [ ] Teste verifica que `deriveAuthHeaders` retorna `x-user-sub` com valor de `claims.sub`
- [ ] Teste verifica que `deriveAuthHeaders` retorna `x-user-email` quando `claims.email` presente
- [ ] Teste verifica que `deriveAuthHeaders` omite `x-user-email` quando `claims.email` ausente
- [ ] Teste de tenant-context verifica sanitização de `x-user-sub` e `x-user-email`

**Gate:** `pnpm --filter api-gateway test`

**Traces:** AUTH-02, AUTH-03

---

## T8 — Atualizar testes da api-personas

**What:** Reescrever `tests/test_auth.py` para testar o novo mecanismo header-based. Atualizar `tests/conftest.py` se necessário.

**Where:**
- `apps/api-personas-sinteticas-quali/tests/test_auth.py`
- `apps/api-personas-sinteticas-quali/tests/conftest.py` (se fixtures de auth existirem)

**Depends on:** T5

**Done when:**
- [ ] Testes verificam que request com `x-user-sub` header retorna 200
- [ ] Testes verificam que request sem `x-user-sub` retorna 401
- [ ] Testes verificam auto-provisioning (upsert) de user novo
- [ ] Testes verificam que user existente é resolvido corretamente
- [ ] Nenhuma referência a JWT HS256 ou Bearer token nos testes

**Gate:** `cd apps/api-personas-sinteticas-quali && python -m pytest tests/ -q`

**Traces:** AUTH-06, AUTH-08, AUTH-09, AUTH-10
