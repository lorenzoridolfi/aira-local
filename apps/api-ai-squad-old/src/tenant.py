"""Resolução do TENANT EFETIVO do chamador — a borda de autorização das sessões.

Porte achatado de `api-personas-sinteticas-quali/adapters/http/auth.py:74-133` para a
convenção deste serviço (módulos flat em `src/`, como `db.py`/`store.py`/`session_live.py`).
Criar `adapters/http/` só para isto importaria a árvore do personas sem o resto dela.

⚠ ESTE MÓDULO FOI REESCRITO (feature `squad-sessoes-tenant-real-do-token`). A versão
anterior resolvia TUDO no banco, por `public.users.keycloak_id = :sub`, e terminava os dois
ramos em `or DEFAULT_DEV_TENANT_ID`. Depois da remoção do Keycloak o `sub` do access token
**é** o `public.users.id`, enquanto `keycloak_id` guarda o sub do **Google**: o JOIN nunca
casava, e o fallback jogava TODO chamador no tenant de bypass. Medido no RDS dev em
02/09/2026: `keycloak_id = id` em **0 de 13** usuários, `mjv_customer_assignments` VAZIA e
**100%** das 36 sessões no tenant `00000000-…`. O filtro por tenant rodava; o balde é que
era um só. É o mesmo defeito de classe já corrigido no personas (MRs !398/!399, !427/!428).

O QUE ESTE MÓDULO NÃO FAZ, de propósito:

- **Não** monta identidade (`CurrentUser`). O AI Squad não grava `user_id` na SESSÃO
  (decisão C-1: o escopo da sessão é o TENANT, não o usuário).
- **Não** porta o `TTLCache` de `email → users.id`: não há nada a cachear. O `sub` já é o
  `public.users.id` (ver `get_current_user_id` abaixo), então a resolução que justificava
  o cache no personas deixou de existir quando ele mesmo a removeu (`auth.py:61-73`).

⚠ `get_current_user_id` PASSOU a existir aqui (2026-09-02). A ausência dele era registrada
como "sem consumidor"; o consumidor apareceu — o `user_id` do ledger de custo (RN-034). Isso
não reabre a C-1: o campo vai no EVENTO DE CONSUMO, não na sessão.
- **Não** cacheia o tenant. O personas também não cacheia (só o `user_id`), e a resolução é
  1 SELECT por request. Medir antes de otimizar.
- **Não** honra o `x-tenant-id` do gateway. O gateway o deriva do claim `tenant_id` do JWT e
  IGNORA o `x-customer-id` (`tenant-context.ts:34`): um `mjv-admin` que troca de cliente na
  interface veria as sessões do próprio tenant MJV, nunca as do cliente selecionado. É a
  decisão C-4 — o serviço resolve do zero, como o personas.

Máquina de decisão:

    sem x-user-sub                            → 401 "identidade ausente (x-user-sub)"
    roles ∩ {mjv-admin, mjv-member} ≠ ∅
    ├── x-customer-id presente
    │   ├── mjv-admin                         → x-customer-id (sem validar atribuição)
    │   └── mjv-member + atribuído            → x-customer-id
    │       mjv-member + NÃO atribuído        → 403
    └── sem x-customer-id                     → customer_default_mjv(sub), se resolver
                                                 ↓ não resolveu: cai no degrau final
    (todos os demais, MJV ou não)             → x-tenant-id (claim `tenant_id` do token)
                                                 ausente OU tenant de bypass → 401
    OperationalError em qualquer consulta     → 503 (mensagem opaca)

POR QUE A ASSIMETRIA MJV × NÃO-MJV: o claim `tenant_id` é sempre o tenant de ORIGEM do
usuário (a api-app devolve o tenant dele próprio; o `tenantId` do login só resolve feature
flags). Para um `mjv-admin` que troca de cliente na interface, usar o claim ANTES do
`x-customer-id` mostraria as sessões do tenant MJV, nunca as do cliente selecionado — é a
decisão C-4 da feature `squad-sessoes-por-tenant`, preservada aqui.

E o terceiro degrau do ramo MJV (cair no próprio `x-tenant-id`) não é conveniência:
`public.mjv_customer_assignments` está VAZIA e 8 dos 13 usuários são MJV — sem ele, 401
para a maioria de quem usa a tela. Paridade com `personas/auth.py` (`f6e45c1f`).

⚠ O 401 por `x-user-sub` ausente é o que fecha a entrada direta pelo ALB (regra prioridade
10 publica `/squad/*` sem passar pelo gateway — decisão C-3). Forja de
`x-app-roles`/`x-user-sub`/`x-tenant-id` direto no ALB não tem barreira aqui — reconhecido
em spec, e fora do escopo desta entrega (decisão D-3). A mitigação é o gateway apagar os
headers forjados (`tenant-context.ts:16-25`) e a pendência do ALB seguir registrada.
"""

from dataclasses import dataclass
from typing import Optional, Protocol, runtime_checkable

from fastapi import Depends, HTTPException, Request
from sqlalchemy.exc import OperationalError

# Resposta ao cliente quando o diretório de usuários não responde. Deliberadamente OPACA:
# não nomeia banco, schema nem a query que falhou. O cliente recebe "tente de novo"; o
# diagnóstico fica no log do servidor. Um `detail` que citasse `public.users` entregaria
# topologia de banco a quem chama a rota direto pelo ALB.
MSG_SERVICO_INDISPONIVEL = "Serviço temporariamente indisponível"

# Tenant de bypass multi-tenant. ⚠ ESTE VALOR NUNCA É RETORNADO: ele existe aqui para ser
# REJEITADO, e é a diferença deliberada em relação ao personas (que só checa header vazio).
#
# O gateway ainda tem `claims.tenant_id ?? DEFAULT_DEV_TENANT_ID`
# (`api-gateway/src/plugins/auth.helpers.ts:163`): um token sem o claim chega aqui com
# `x-tenant-id: 00000000-…`. Aceitá-lo reabriria exatamente o balde compartilhado que esta
# borda existe para fechar — e, medido no RDS dev, nenhum dos 13 usuários vive nesse
# tenant, então rejeitá-lo não derruba ninguém real. O efeito de um token sem claim passa a
# ser 401 (ruidoso e diagnosticável) em vez de vazamento silencioso.
TENANT_DE_BYPASS = "00000000-0000-0000-0000-000000000000"

MJV_ADMIN_ROLE = "mjv-admin"
MJV_ROLES = {MJV_ADMIN_ROLE, "mjv-member"}


@runtime_checkable
class UserDirectory(Protocol):
    """Resolução do cliente de um usuário MJV em `public.mjv_customer_assignments`.

    É o SEAM que os testes substituem por dublê: nenhum teste de 401/403/503 precisa de
    Postgres. A implementação concreta é `user_directory.SQLAlchemyUserDirectory`.

    ⚠ `tenant_do_usuario` foi REMOVIDO do Protocol junto com o ramo que o chamava: o tenant
    do não-MJV vem do claim (`x-tenant-id`), sem ida ao banco. Mantê-lo seria manter viva a
    consulta por `keycloak_id` que nunca casa — a causa do defeito que esta feature fecha.

    Contrato de erro: as duas consultas TOLERAM falha devolvendo `None`/`False` e logam.
    Quem traduz indisponibilidade em 503 é `get_resolved_tenant_id`, abaixo.
    """

    async def mjv_atribuido(self, user_id: str, customer_id: str) -> bool: ...

    async def customer_default_mjv(self, user_id: str) -> Optional[str]: ...


def get_user_directory() -> UserDirectory:
    """Composition seam do `UserDirectory` — é o que os testes sobrescrevem.

    O import é LOCAL de propósito: `user_directory` importa `db`, que importa `config`, que
    falha alto sem as envs do serviço. Mantendo-o aqui dentro, `import tenant` continua
    barato e testável sem ambiente de banco — e é o seam, não o import, que os testes trocam.
    """
    from user_directory import SQLAlchemyUserDirectory  # noqa: PLC0415

    return SQLAlchemyUserDirectory()


def _tenant_do_token(request: Request) -> str:
    """O degrau final: o tenant que o token carrega, via `x-tenant-id` do gateway.

    Ausente ou igual ao tenant de bypass → 401. Nada de default: o que sobra é sempre
    identidade REAL do token, ou erro.
    """
    tenant_id = (request.headers.get("x-tenant-id") or "").strip()
    if not tenant_id or tenant_id == TENANT_DE_BYPASS:
        raise HTTPException(status_code=401, detail="Tenant não determinado")
    return tenant_id


async def _resolve_tenant_id(request: Request, directory: UserDirectory) -> str:
    """Fonte única da resposta "de qual tenant é este chamador"."""
    sub = (request.headers.get("x-user-sub") or "").strip()
    if not sub:
        # Mesmo texto que `routes/catalog.py:119` já usa neste serviço para o 401 por
        # ausência de `x-user-sub` — os dois pontos não devem divergir.
        raise HTTPException(status_code=401, detail="identidade ausente (x-user-sub)")

    roles_csv = request.headers.get("x-app-roles", "")
    roles = {r.strip() for r in roles_csv.split(",") if r.strip()}
    is_mjv = bool(roles & MJV_ROLES)
    is_mjv_admin = MJV_ADMIN_ROLE in roles

    if is_mjv:
        customer_id = (request.headers.get("x-customer-id") or "").strip()
        try:
            if customer_id:
                # mjv-admin honra o customer selecionado SEM validar atribuição.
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
        # Sem cliente selecionado e sem atribuição: o MJV opera no próprio tenant, abaixo.

    return _tenant_do_token(request)


async def get_current_user_id(request: Request) -> str:
    """`public.users.id` do chamador, direto do `x-user-sub` — sem tocar o banco.

    Porte do `get_current_user_id` do personas (`auth.py:61-73`), incluindo a razão pela
    qual lá ele NÃO consulta mais o banco: o `sub` **é** o `public.users.id`. O
    `api-auth` assina `sub: user.id` nos três caminhos de emissão
    (`login-google.usecase.ts:63`, `login-local.usecase.ts:54`,
    `refresh-token.usecase.ts:73`), então recalculá-lo por e-mail seria um round-trip
    para reconstruir um dado que o token já carrega.

    O 401 não é modo de falha novo em nenhuma rota que use esta dependency: todas as que
    a declaram já declaram `get_resolved_tenant_id`, que exige o MESMO header e responde
    o MESMO 401 com o mesmo texto. Ela existe separada porque responde outra pergunta —
    "quem é o chamador", não "de qual tenant ele é" — e porque só uma das duas toca o
    banco.

    ⚠ O que ESTA dependency devolve não passa pela guarda de forma do ledger. Quem a
    aplica é `llm.usage.user_id_do_sub`, na montagem da identidade: um `sub` que não seja
    UUID é identidade válida para autorizar, e inválida para gravar em
    `llm_usage_events.user_id` (RN-035). Misturar as duas coisas aqui faria um token
    legado derrubar a rota em vez de só não render `user_id`.
    """
    sub = (request.headers.get("x-user-sub") or "").strip()
    if not sub:
        # Mesmo texto do 401 de `_resolve_tenant_id` e de `routes/catalog.py:126` — os
        # três pontos não devem divergir.
        raise HTTPException(status_code=401, detail="identidade ausente (x-user-sub)")
    return sub


async def require_mjv_admin(
    request: Request, sub: str = Depends(get_current_user_id)
) -> str:
    """**403** para quem não cura a biblioteca. Devolve o `sub` de quem pode.

    É o portão das sete rotas de ESCRITA do acervo do Estúdio — dossiê e, quando a
    entrega irmã chegar, agente. Ler é de todo mundo; escrever é de quem tem o papel
    (`context.md` D-3 e D-7 da spec `studio-dossies-crud`).

    **O 401 vem ANTES, e não é este código que o produz**: `get_current_user_id` é
    dependency desta, então um request sem `x-user-sub` nunca chega à linha do 403. E
    `x-tenant-id` também é exigido — as rotas declaram `get_resolved_tenant_id` junto, e
    um request só com o `sub` já é 401 hoje (`squad-sessoes-tenant-real-do-token`). A
    ordem importa porque é o portão vindo antes da forma: corpo inválido sem header
    responde 401, não 422.

    ⚠ **Mora aqui, e não em módulo novo, de propósito.** `x-app-roles` já é lido em
    `_resolve_tenant_id` (a ~40 linhas acima), com o mesmo `split(",")` e o mesmo
    `MJV_ADMIN_ROLE`. Um SEGUNDO leitor do mesmo header em outro arquivo é a semente de
    dois critérios de "é admin" que divergem — e o dia em que divergirem, um deles estará
    deixando passar quem não devia.

    ⚠ Isto NÃO fecha a forja de header por quem entra direto pelo ALB: a regra de
    prioridade 10 publica `/squad/*` sem passar pelo gateway (decisão C-3, ver o topo do
    módulo). Quem forja `x-app-roles: mjv-admin` no ALB passa por aqui. A mitigação é o
    gateway apagar headers forjados (`tenant-context.ts:16-25`), e a pendência do ALB
    segue registrada. Este gate serve ao caminho legítimo; ele não é a barreira de
    perímetro, e chamá-lo assim seria mentir sobre o que ele cobre.
    """
    roles_csv = request.headers.get("x-app-roles", "")
    roles = {r.strip() for r in roles_csv.split(",") if r.strip()}
    if MJV_ADMIN_ROLE not in roles:
        # Opaco de propósito, como o 503 de `MSG_SERVICO_INDISPONIVEL`: não diz quais
        # papéis existem nem qual faltou. Quem tem o papel não precisa da lista; quem não
        # tem, menos ainda.
        raise HTTPException(status_code=403, detail="acesso restrito à curadoria da MJV")
    return sub


async def get_resolved_tenant_id(
    request: Request,
    directory: UserDirectory = Depends(get_user_directory),
) -> str:
    """Dependency FastAPI do tenant efetivo. É ela que as rotas de sessão declaram.

    ⚠ MEDIDO (design §M-1, reconfirmado em `fastapi 0.140.2`): quando esta dependency
    levanta 401, o FastAPI a resolve ANTES de validar o body — um POST com corpo inválido e
    sem header responde **401**, não 422. Não é regressão: é o portão vindo antes da forma.
    """
    return await _resolve_tenant_id(request, directory)


@dataclass(frozen=True)
class EscopoDeLeitura:
    """O recorte de uma LEITURA de acervo: um tenant, ou "tudo".

    Existe para `GET /squad/v3/participants` (`.specs/features/squad-studio-participants`,
    D-3), onde um `mjv-admin` sem cliente selecionado vê agentes e personas de todos os
    tenants. As sessões NÃO usam isto: lá "sem cliente" continua caindo no customer padrão.

    ⚠ **Um objeto, e não `str | None`**, de propósito. `None` como "tudo" é o valor que um
    chamador distraído produz sem querer — um `.get()` que falhou, um default esquecido —, e
    o efeito seria ver os dados de todos os clientes em silêncio. Aqui "tudo" só existe se
    alguém o pedir por nome (`EscopoDeLeitura.todos_os_tenants()`), e o único que pede é
    `get_escopo_de_leitura`, abaixo.
    """

    tenant_id: Optional[str]

    def __post_init__(self) -> None:
        if self.tenant_id is not None and not self.tenant_id.strip():
            raise ValueError("tenant_id vazio: use EscopoDeLeitura.todos_os_tenants()")

    @classmethod
    def todos_os_tenants(cls) -> "EscopoDeLeitura":
        return cls(tenant_id=None)

    @property
    def todos(self) -> bool:
        return self.tenant_id is None


async def get_escopo_de_leitura(
    request: Request,
    directory: UserDirectory = Depends(get_user_directory),
) -> EscopoDeLeitura:
    """Dependency do recorte de leitura: "tudo" para `mjv-admin` sem cliente, senão o tenant.

    O ÚNICO ramo novo é o primeiro: `mjv-admin` com `x-customer-id` ausente ou vazio. Todo o
    resto é `_resolve_tenant_id`, sem uma linha de diferença — os 401, 403 e 503, o header
    de cliente ignorado para quem não é MJV e o customer padrão do `mjv-member`.

    O 401 sem `x-user-sub` vem ANTES do ramo novo: "tudo" exige identidade, como qualquer
    outra resposta daqui. E o ramo não toca o banco, porque não há o que resolver.

    ⚠ `x-app-roles` é lido do MESMO jeito que `_resolve_tenant_id` o lê (mesmo `split`, mesmo
    `MJV_ADMIN_ROLE`), e neste arquivo — a razão está no docstring de `require_mjv_admin`.
    """
    sub = (request.headers.get("x-user-sub") or "").strip()
    if not sub:
        raise HTTPException(status_code=401, detail="identidade ausente (x-user-sub)")

    roles = {r.strip() for r in request.headers.get("x-app-roles", "").split(",") if r.strip()}
    customer_id = (request.headers.get("x-customer-id") or "").strip()
    if MJV_ADMIN_ROLE in roles and not customer_id:
        return EscopoDeLeitura.todos_os_tenants()

    return EscopoDeLeitura(await _resolve_tenant_id(request, directory))
