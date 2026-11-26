"""As 2 consultas de `public.*` contra um Postgres REAL.

POR QUE `-m pg` E NÃO MOCK: o que estes casos afirmam é SQL — o predicado
`mjv_user_id = CAST(:sub AS uuid)`, o `ORDER BY assigned_at DESC` e os dois `CAST`. Um dublê
de sessão provaria que o código chama `execute`, não que a consulta responde certo. A
DECISÃO que consome estas respostas (401/403/503) é que roda sem banco, em
`test_tenant_resolucao.py`.

⚠ ERAM 3 CONSULTAS. `tenant_do_usuario` saiu com o ramo que a chamava (o não-MJV resolve
pelo claim `x-tenant-id`), e as duas que ficaram TROCARAM DE CHAVE: casavam por
`public.users.keycloak_id = :sub`, e agora casam direto por `mjv_user_id = :sub`, porque o
`sub` do token **é** o `public.users.id`. Os casos abaixo gravam em `keycloak_id` um valor
DIFERENTE do id de propósito — é o que prova que a resolução não depende mais dele. Medido
no RDS dev em 02/09/2026: `keycloak_id = id` em 0 de 13 usuários.

Requer `AI_SQUAD_TEST_DB`. Nunca paralelizar: `prepared_db` faz `DROP SCHEMA crew CASCADE`.
"""

import uuid

import pytest
from sqlalchemy import create_engine, text

from config import _with_driver
from user_directory import SQLAlchemyUserDirectory

pytestmark = pytest.mark.pg

# O que o Keycloak gravava em `keycloak_id` (sub do Google). Fica aqui para os casos poderem
# afirmar que a resolução IGNORA esta coluna.
SUB_DO_GOOGLE = "104857392847561029384"


def _semear(url: str, linhas: list[tuple[str, dict]]) -> None:
    """Executa os INSERTs do caso pela engine SÍNCRONA (psycopg2), fora do loop do app."""
    eng = create_engine(_with_driver(url, ""))
    try:
        with eng.begin() as conn:
            for sql, params in linhas:
                conn.execute(text(sql), params)
    finally:
        eng.dispose()


def _usuario(tenant_id: str | None = None) -> tuple[str, str, dict]:
    """Uma linha de `public.users`. Devolve o `id` — que é o que o token traz como `sub`.

    `keycloak_id` recebe o sub do Google, DIFERENTE do id: é a situação real do banco, e o
    que fazia a consulta antiga não casar nunca.
    """
    uid = str(uuid.uuid4())
    return (
        uid,
        "INSERT INTO public.users (id, email, keycloak_id, tenant_id) "
        "VALUES (CAST(:id AS uuid), :email, :kc, :tenant)",
        {"id": uid, "email": f"{uid}@exemplo.test", "kc": SUB_DO_GOOGLE, "tenant": tenant_id},
    )


def _atribuicao(uid: str, customer: str, sql_extra: str = "") -> tuple[str, dict]:
    return (
        "INSERT INTO public.mjv_customer_assignments (mjv_user_id, customer_id) "
        "VALUES (CAST(:uid AS uuid), CAST(:customer AS uuid))" + sql_extra,
        {"uid": uid, "customer": customer},
    )


@pytest.fixture
def directory():
    return SQLAlchemyUserDirectory()


# ── mjv_atribuido ───────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_mjv_atribuido_true_quando_a_atribuicao_existe(public_doubles, directory):
    """E o `keycloak_id` da linha é OUTRO valor: a resolução casa pelo id, como o token manda."""
    customer = str(uuid.uuid4())
    uid, sql, params = _usuario()
    _semear(public_doubles, [(sql, params), _atribuicao(uid, customer)])

    assert await directory.mjv_atribuido(uid, customer) is True


@pytest.mark.asyncio
async def test_mjv_atribuido_false_quando_o_customer_e_de_outro(public_doubles, directory):
    """O usuário MJV existe e TEM atribuição — só não a este customer. É o caso que produz o
    403 da rota, e o que separa "não atribuído" de "usuário não existe"."""
    seu_customer = str(uuid.uuid4())
    outro_customer = str(uuid.uuid4())
    uid, sql, params = _usuario()
    _semear(public_doubles, [(sql, params), _atribuicao(uid, seu_customer)])

    assert await directory.mjv_atribuido(uid, outro_customer) is False


@pytest.mark.asyncio
async def test_mjv_atribuido_pelo_keycloak_id_nao_casa_mais(public_doubles, directory):
    """⚠ A REGRESSÃO QUE ESTA FEATURE FECHA, fixada como caso.

    Passar o sub do Google (o conteúdo de `keycloak_id`) no lugar do id devolve False. Era
    exatamente isso que a plataforma fazia em produção: o header trazia o id, a consulta
    procurava por `keycloak_id`, nada casava, e o `or DEFAULT_DEV_TENANT_ID` jogava o
    chamador no balde compartilhado sem que nada falhasse.
    """
    customer = str(uuid.uuid4())
    uid, sql, params = _usuario()
    _semear(public_doubles, [(sql, params), _atribuicao(uid, customer)])

    assert await directory.mjv_atribuido(SUB_DO_GOOGLE, customer) is False


@pytest.mark.asyncio
async def test_mjv_atribuido_com_argumento_malformado_e_false_nao_excecao(
    public_doubles, directory
):
    """⚠ O caso que justifica os DOIS `CAST(... AS uuid)`.

    `x-customer-id` e `x-user-sub` vêm de header, logo são texto arbitrário: `"; DROP TABLE"`,
    `"abc"`, vazio. A resposta correta é False — "não, este usuário não está atribuído a
    isso" — e não uma exceção subindo até a rota. Sem os casts, o Postgres reclamaria do tipo
    do literal.
    """
    uid, sql, params = _usuario()
    _semear(public_doubles, [(sql, params)])

    assert await directory.mjv_atribuido(uid, "nao-e-uuid") is False
    assert await directory.mjv_atribuido(uid, "'; DROP TABLE public.users; --") is False
    assert await directory.mjv_atribuido("sub-que-nao-e-uuid", str(uuid.uuid4())) is False


# ── customer_default_mjv ────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_customer_default_pega_a_atribuicao_mais_recente(public_doubles, directory):
    """Duas atribuições, e a esperada é a de `assigned_at` maior — não a última inserida.

    Os `assigned_at` são explícitos e FORA de ordem em relação à ordem de INSERT de
    propósito: se o `ORDER BY` desaparecesse, o teste ainda poderia passar por acidente com
    linhas inseridas em ordem crescente.
    """
    antigo = str(uuid.uuid4())
    recente = str(uuid.uuid4())
    uid, sql, params = _usuario()
    _semear(
        public_doubles,
        [
            (sql, params),
            (
                "INSERT INTO public.mjv_customer_assignments "
                "(mjv_user_id, customer_id, assigned_at) VALUES "
                "(CAST(:uid AS uuid), CAST(:recente AS uuid), now()), "
                "(CAST(:uid AS uuid), CAST(:antigo AS uuid), now() - interval '10 days')",
                {"uid": uid, "recente": recente, "antigo": antigo},
            ),
        ],
    )

    assert await directory.customer_default_mjv(uid) == recente


@pytest.mark.asyncio
async def test_customer_default_sem_atribuicao_devolve_none(public_doubles, directory):
    """None aqui é o que leva o MJV ao próprio tenant do token (D-2), não a 403.

    É o estado REAL do banco de dev: `public.mjv_customer_assignments` está vazia, e 8 dos 13
    usuários são MJV — por isso o terceiro degrau da precedência existe.
    """
    uid, sql, params = _usuario()
    _semear(public_doubles, [(sql, params)])

    assert await directory.customer_default_mjv(uid) is None


@pytest.mark.asyncio
async def test_customer_default_com_sub_malformado_e_none(public_doubles, directory):
    """Mesmo motivo do `CAST` acima, no outro método: texto de header não vira exceção."""
    assert await directory.customer_default_mjv("nao-e-uuid") is None


# ── Guardas de entrada (sem round-trip) ─────────────────────────────────────

@pytest.mark.asyncio
async def test_sub_vazio_nao_consulta_o_banco(public_doubles, directory):
    """As guardas de entrada. Não é redundância com a dependency (que já exige `x-user-sub`):
    o adapter é chamável por outro caminho, e um `sub` vazio produziria um SELECT que só pode
    dar em nada."""
    assert await directory.mjv_atribuido("", "qualquer") is False
    assert await directory.mjv_atribuido("qualquer", "") is False
    assert await directory.customer_default_mjv("") is None
