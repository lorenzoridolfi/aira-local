"""Dependências FastAPI de autenticação/autorização (gateway trust).

Extrai a identidade dos headers postos pelo gateway a partir dos claims do JWT
(`x-user-sub` = `public.users.id`, `x-tenant-id` = claim `tenant_id`), resolve o
tenant efetivo e valida o token interno.

`x-user-sub` **é** o `public.users.id`: a api-auth assina `sub = user.id`
(`jwt-token.service.ts`), o gateway o propaga (`plugins/tenant-context.ts`) e
aceita um **único** emissor, com chave RS256 estática e `iss` obrigatório
(`plugins/auth.ts`). Por isso a identidade não precisa mais ser reconstruída no
banco. Se um dia houver um segundo emissor cujo `sub` não seja o id do usuário,
esta premissa cai — ver `.specs/features/personas-identidade-via-jwt/context.md`.

O `UserDirectory` (`adapters/persistence/user_directory.py`) segue necessário
só no ramo MJV, para resolver o cliente selecionado.
"""

from __future__ import annotations

from fastapi import Depends, HTTPException, Request
from sqlalchemy.exc import OperationalError

from personas_sinteticas_quali.adapters.http.schemas import CurrentUser
from personas_sinteticas_quali.adapters.persistence.database import get_sessionmaker
from personas_sinteticas_quali.adapters.persistence.user_directory import SQLAlchemyUserDirectory
from personas_sinteticas_quali.config import get_settings
from personas_sinteticas_quali.ports import UserDirectory

# Resposta ao cliente quando o diretório de usuários não responde (OperationalError
# do SQLAlchemy). Deliberadamente OPACA: não nomeia o banco, o schema nem a query que
# falhou — o cliente recebe "tente de novo", e o diagnóstico fica no log do servidor.
MSG_SERVICO_INDISPONIVEL = "Serviço temporariamente indisponível"

# Roles MJV (cross-tenant): quem as tem opera no cliente SELECIONADO, não no
# próprio tenant — por isso o ramo MJV não usa o claim `tenant_id` do token.
MJV_ADMIN_ROLE = "mjv-admin"
MJV_ROLES = {MJV_ADMIN_ROLE, "mjv-member"}


def get_user_directory() -> UserDirectory:
    """Composition seam do UserDirectory (sobrescrito por fake nos testes)."""
    return SQLAlchemyUserDirectory(get_sessionmaker())


async def get_current_user(
    request: Request,
    directory: UserDirectory = Depends(get_user_directory),
) -> CurrentUser:
    sub = request.headers.get("x-user-sub")
    if not sub:
        raise HTTPException(status_code=401, detail="Não autenticado")
    return CurrentUser(
        sub=sub,
        email=request.headers.get("x-user-email", ""),
        name=request.headers.get("x-user-name", ""),
        picture=None,
        tenant_id=await _resolve_tenant_id(request, directory),
    )


async def get_current_user_id(request: Request) -> str:
    """`public.users.id` do dono, direto do `x-user-sub` — sem tocar o banco.

    Antes esta dependência casava o `x-user-email` contra `public.users` e
    cacheava o resultado por 5 min. O round-trip existia para recalcular um dado
    que o token **já** carrega: o `sub` É o `public.users.id`. Sem `x-user-sub`
    → 401 (nunca um dono implícito). O `x-user-email` segue chegando, mas vale
    só para exibição/log — não é identidade.
    """
    sub = (request.headers.get("x-user-sub") or "").strip()
    if not sub:
        raise HTTPException(status_code=401, detail="Não autenticado")
    return sub


async def _resolve_tenant_id(request: Request, directory: UserDirectory) -> str:
    """Resolve o tenant efetivo. Fonte única, reusada por `get_current_user`.

    Desenho HÍBRIDO, e a assimetria é deliberada:

    - **não-MJV** → o `x-tenant-id`, derivado do claim `tenant_id` do token. Zero
      consulta ao banco. O gateway apaga o header vindo do cliente e reinjeta o
      derivado do JWT, então ele não é forjável por quem entra por `/api`.
    - **MJV** (`mjv-admin`/`mjv-member`) → o cliente SELECIONADO (`x-customer-id`),
      ou o customer default quando há atribuição. O claim `tenant_id` desses
      usuários é o tenant de ORIGEM (a api-app devolve o tenant do próprio
      usuário; o `tenantId` do login só resolve feature flags), então usá-lo
      ANTES do customer quebraria a troca de cliente.
    - **MJV sem cliente nenhum resolvido** → o próprio `x-tenant-id`. Não é
      fallback de conveniência: em dev, `public.mjv_customer_assignments` está
      VAZIA e 100% dos grupos/entrevistas pertencem a usuários MJV — sem este
      degrau, a tela de grupos responderia 401 para todo mundo que tem dado. E é
      para esse mesmo tenant que o backfill (`n4g5b6c7d8e9`) manda as linhas
      deles, então os dois lados casam.

    Nada de tenant default: o que sobra é sempre identidade REAL do token. O
    fallback anterior (`or DEFAULT_DEV_TENANT_ID`) mascarava uma resolução que
    nunca casava e jogava todos os clientes no mesmo balde.
    """
    sub = (request.headers.get("x-user-sub") or "").strip()
    if not sub:
        raise HTTPException(status_code=401, detail="Não autenticado")

    roles_csv = request.headers.get("x-app-roles", "")
    roles = {r.strip() for r in roles_csv.split(",") if r.strip()}
    is_mjv = bool(roles & MJV_ROLES)
    is_mjv_admin = MJV_ADMIN_ROLE in roles

    if is_mjv:
        customer_id = (request.headers.get("x-customer-id") or "").strip()
        try:
            if customer_id:
                # mjv-admin honra o customer selecionado sem validar atribuição.
                if is_mjv_admin:
                    return customer_id
                # mjv-member precisa estar atribuído ao customer selecionado.
                if not await directory.mjv_atribuido(sub, customer_id):
                    raise HTTPException(
                        status_code=403,
                        detail="Usuário MJV não atribuído a este customer",
                    )
                return customer_id
            default_customer = await directory.customer_default_mjv(sub)
        except OperationalError:
            raise HTTPException(status_code=503, detail=MSG_SERVICO_INDISPONIVEL)
        if default_customer:
            return default_customer
        # Sem cliente selecionado e sem atribuição: o MJV opera no próprio tenant.

    tenant_id = (request.headers.get("x-tenant-id") or "").strip()
    if not tenant_id:
        raise HTTPException(status_code=401, detail="Tenant não determinado")
    return tenant_id


async def get_resolved_tenant_id(
    request: Request,
    directory: UserDirectory = Depends(get_user_directory),
) -> str:
    """Dependency FastAPI do tenant efetivo (fina camada sobre `_resolve_tenant_id`)."""
    return await _resolve_tenant_id(request, directory)


def get_is_mjv(request: Request) -> bool:
    """True quando o token traz role MJV (`mjv-admin`/`mjv-member`).

    O `x-app-roles` é reinjetado pelo gateway a partir do JWT (o valor vindo do
    cliente é apagado), então não é forjável por quem entra por `/api`.
    """
    roles_csv = request.headers.get("x-app-roles", "")
    roles = {r.strip() for r in roles_csv.split(",") if r.strip()}
    return bool(roles & MJV_ROLES)


def get_current_user_name(request: Request) -> str | None:
    """Nome de exibição do usuário (`x-user-name`), ou `None` quando vazio.

    Só enriquece o log de chamadas da LLM (`personas.llm_call.user_name`) — não é
    identidade e nunca autoriza nada.
    """
    nome = (request.headers.get("x-user-name") or "").strip()
    return nome or None


def require_mjv_admin(request: Request) -> None:
    """Guard das rotas só de `mjv-admin` (papel em `x-app-roles`); outro papel → 403.

    O `x-app-roles` é reinjetado pelo gateway a partir do JWT (ver `get_is_mjv`).
    """
    roles_csv = request.headers.get("x-app-roles", "")
    roles = {r.strip() for r in roles_csv.split(",") if r.strip()}
    if MJV_ADMIN_ROLE not in roles:
        raise HTTPException(status_code=403, detail="Acesso restrito a mjv-admin")


def verify_internal_token(request: Request) -> None:
    """Valida o header `X-Internal-Token` contra o secret (rotas internas)."""
    token = request.headers.get("x-internal-token")
    if not token or token != get_settings().internal_orchestration_token:
        raise HTTPException(status_code=401, detail="Token interno inválido")
