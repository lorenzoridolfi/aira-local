# Design — Identidade via JWT no api-personas

**Spec**: `spec.md` · **Contexto/decisões**: `context.md`
**Serviços tocados**: `apps/api-personas-sinteticas-quali` (código + 1 migration). `api-auth`,
`api-gateway`, `api-app` e `web` **não mudam** (D1/D2).

---

## 1. O seam

Tudo passa por duas dependências FastAPI em
`src/personas_sinteticas_quali/adapters/http/auth.py`. O desenho troca a **origem** da identidade;
as assinaturas vistas pelas rotas permanecem — nenhuma rota muda.

```
                     ANTES                                  DEPOIS
  x-user-email ──► SELECT id FROM public.users        x-user-sub ──► user_id
                   WHERE lower(email)=lower(:e)                       (0 queries)
                   + TTLCache(300s)

  x-user-sub  ──► SELECT tenant_id FROM public.users   não-MJV: x-tenant-id ──► tenant
                   WHERE keycloak_id = :sub   ✗ nunca casa            (0 queries)
                   or DEFAULT_DEV_TENANT_ID   ← mascarava             MJV: x-customer-id
                                                                       (JOIN corrigido)
```

### Contrato de entrada (headers postos pelo gateway, cliente não consegue forjar via `/api`)

| Header | Origem | Uso |
|---|---|---|
| `x-user-sub` | claim `sub` = `public.users.id` | **identidade do dono** (`user_id`) |
| `x-tenant-id` | claim `tenant_id` | tenant do usuário **não-MJV** |
| `x-app-roles` | `realm_access.roles` | decide o ramo MJV × não-MJV |
| `x-customer-id` | cliente selecionado (enviado pelo front) | tenant efetivo do usuário **MJV** |
| `x-user-email` | claim `email` | só exibição/log — **deixa de ser identidade** |

### `get_current_user_id(request) -> str`

```
sub = headers["x-user-sub"]         → ausente/vazio ⇒ 401 "Não autenticado"
return sub
```
Sem banco, sem cache, sem `directory`. O `TTLCache`, o lock, `clear_user_id_cache` e o import de
`cachetools` saem do arquivo.

### `_resolve_tenant_id(request, directory) -> str`

```
sub  = headers["x-user-sub"]                      → ausente ⇒ 401
roles = split(headers["x-app-roles"])

se roles ∩ {mjv-admin, mjv-member}:               # ramo MJV — D2
    customer = headers["x-customer-id"]
    se customer:
        mjv-admin  ⇒ return customer              # honra sem validar (comportamento atual)
        mjv-member ⇒ directory.mjv_atribuido(sub, customer) ? customer : 403
    senão:
        t = directory.customer_default_mjv(sub)   → None ⇒ 401
        return t
senão:                                            # ramo tenant — D1/D2
    t = headers["x-tenant-id"]                    → ausente/vazio ⇒ 401
    return t
```

`OperationalError` do diretório continua virando **503** com a mensagem opaca já existente
(`MSG_SERVICO_INDISPONIVEL`) — regra preservada.

### Matriz de erro (o que muda)

| Situação | Antes | Depois |
|---|---|---|
| Sem `x-user-sub` | 401 | 401 (igual) |
| Não-MJV sem `x-tenant-id` | tenant de dev (silencioso) | **401** |
| Não-MJV com `x-tenant-id` | ignorado; tenant de dev | tenant do token |
| MJV sem customer e sem default | tenant de dev | **401** |
| `mjv-member` não atribuído | 403 | 403 (igual) |
| Diretório fora do ar | 503 | 503 no ramo MJV; **não ocorre** no ramo não-MJV |

---

## 2. `user_directory.py` — os `JOIN` que precisam do conserto

`u.keycloak_id = :sub` é falso desde que o `sub` virou `public.users.id`
(`app-provision.client.ts:96-103` grava o **sub do Google** em `keycloak_id`).

| Método | SQL hoje | SQL depois |
|---|---|---|
| `mjv_atribuido` | `JOIN public.users u ON u.id = j.mjv_user_id WHERE u.keycloak_id = :sub` | `WHERE j.mjv_user_id = CAST(:sub AS uuid)` (dispensa o JOIN) |
| `customer_default_mjv` | idem | idem |
| `tenant_do_usuario` | `WHERE keycloak_id = :sub` | **removido** — sem chamador após a mudança |
| `user_id_por_email` | — | **removido** — sem chamador após a mudança |

Remover os dois métodos mortos é deliberado: um SQL provadamente errado deixado no repo é
armadilha para o próximo leitor. Sai também do port (`ports/repositories.py:222-224`) e dos dublês
de teste.

---

## 3. SSE de grupos — o tenant deixa de ser opcional

O `EventSource` não envia headers; o tenant viaja **dentro do ticket** (já é assim). A mudança é
tirar o `Optional` do caminho:

| Ponto | Antes | Depois |
|---|---|---|
| `emitir(..., tenant_id: Optional[str])` | aceita `None` | `tenant_id: str` obrigatório |
| `validar()` | devolve `tenant` podendo ser `None` | `tenant` ausente ⇒ `TicketInvalido` ⇒ **401** |
| `stream_eventos(user_id, tenant_id: Optional[str], ...)` | `print(...)` + `raise "Tenant nao informado"` (levanta `TypeError`) | `tenant_id: str`; sem `print`, sem `raise` de string |

A rota que emite o ticket já é autenticada, e com o novo `_resolve_tenant_id` o tenant nunca é
`None` ali — a validação no `validar()` é a rede de segurança para tickets antigos.

**Invariante preservada:** a chave e o TTL de `sse_ticket_used:{jti}` **não** mudam (tickets em voo
durante o deploy continuam reconhecidos), e o canal segue `personas_grupos:{user_id}` com o mesmo
`user_id` do `publicar_mudanca` — que agora é o `sub`, o mesmo valor que o lookup por e-mail
devolvia.

---

## 4. Migration de backfill (D3)

Nova revisão Alembic, `down_revision = 'm3f4a5b6c7d8'` (head atual).

```sql
UPDATE personas.<tabela> t
   SET tenant_id = u.tenant_id::text
  FROM public.users u
 WHERE u.id::text = t.user_id::text
   AND t.tenant_id = '00000000-0000-0000-0000-000000000000';
```

Tabelas com `tenant_id` + `user_id`: `grupos_persona`, `personas`, `entrevistas`,
`preview_personas` (`adapters/persistence/models.py:34/67/101/217`).

- **Linhas órfãs** (dono ausente de `public.users`) ficam em `0000…`. A migration **conta e
  registra** quantas sobraram por tabela — falhar em silêncio aqui é o pior desfecho possível.
- **`downgrade`**: no-op documentado. Reverter para `0000…` apagaria a distinção entre o que foi
  backfillado e o que já tinha tenant real.
- Ordem de aplicação: dev → homolog → produção, junto do deploy do código (o código novo sem o
  backfill esconde o acervo; o backfill sem o código novo é inócuo, logo **backfill primeiro** é a
  ordem segura).

---

## 5. O que este design NÃO resolve

- `/personas/*` continua publicado **direto pelo ALB** (memória `project_alb_direct_path_routing`):
  quem chega por ali forja `x-user-sub`/`x-tenant-id` à vontade. Isso **já** é verdade hoje com
  `x-user-email` — a feature não amplia a superfície, e fechar a regra do ALB é trabalho de infra.
- O front não envia `x-customer-id` nas rotas de personas → `mjv-admin` vê o *customer default*,
  não o cliente selecionado (comportamento de hoje, ver `context.md` § D2).
