"""A pesquisa nasce como rascunho no setup e guarda o questionário desde então.

- `POST /pesquisas/setup` abre o rascunho; falha de banco não muda a resposta.
- `DELETE /pesquisas/setup/{id}` descarta o rascunho junto da chave.
- `PUT /pesquisas/{id}/questionario` sobrescreve o questionário do rascunho.
- `GET /pesquisas/questionarios` lista o das pesquisas do tenant.
"""

from tests.unit.test_rotas_pesquisas_setup import (
    HEADERS,
    OUTRO_TENANT,
    PESQUISA,
    TENANT,
    USER,
    RascunhosSpy,
    _app,
    _client,
    redis_fake,  # noqa: F401 (fixture)
)

BLOCOS = [{"titulo_bloco": "Empatização", "perguntas": ["Como foi?", "E depois?"]}]


# --- POST / DELETE do setup --------------------------------------------------

async def test_post_abre_o_rascunho_com_o_id_cunhado_e_o_grupo(redis_fake):
    spy = RascunhosSpy()
    async with _client(_app(redis_fake, spy)) as c:
        r = await c.post("/personas/pesquisas/setup", json={"grupo_id": "g1"}, headers=HEADERS)

    assert r.status_code == 200
    assert spy.abertos == [(r.json()["pesquisa_id"], TENANT, USER, "g1")]


async def test_post_com_banco_fora_ainda_devolve_o_id(redis_fake):
    async with _client(_app(redis_fake, RascunhosSpy(falha=True))) as c:
        r = await c.post("/personas/pesquisas/setup", json={}, headers=HEADERS)

    assert r.status_code == 200
    assert r.json()["pesquisa_id"]


async def test_post_ignora_grupo_id_maior_que_a_coluna(redis_fake):
    spy = RascunhosSpy()
    async with _client(_app(redis_fake, spy)) as c:
        await c.post("/personas/pesquisas/setup", json={"grupo_id": "x" * 37}, headers=HEADERS)

    assert spy.abertos[0][3] is None


async def test_delete_descarta_o_rascunho(redis_fake):
    spy = RascunhosSpy(rascunhos={PESQUISA: TENANT})
    async with _client(_app(redis_fake, spy)) as c:
        r = await c.delete(f"/personas/pesquisas/setup/{PESQUISA}", headers=HEADERS)

    assert r.status_code == 204
    assert spy.descartados == [(PESQUISA, TENANT)]
    assert PESQUISA not in spy.rascunhos


async def test_delete_com_banco_fora_ainda_e_204(redis_fake):
    async with _client(_app(redis_fake, RascunhosSpy(falha=True))) as c:
        r = await c.delete(f"/personas/pesquisas/setup/{PESQUISA}", headers=HEADERS)

    assert r.status_code == 204


# --- PUT do questionário -----------------------------------------------------

async def test_put_sobrescreve_o_questionario_do_rascunho(redis_fake):
    spy = RascunhosSpy(rascunhos={PESQUISA: TENANT})
    url = f"/personas/pesquisas/{PESQUISA}/questionario"
    async with _client(_app(redis_fake, spy)) as c:
        await c.put(url, json={"blocos": BLOCOS}, headers=HEADERS)
        novo = [{"titulo_bloco": "Outro", "perguntas": ["Só esta?"]}]
        r = await c.put(url, json={"blocos": novo}, headers=HEADERS)

    assert r.status_code == 204
    assert spy.questionarios[PESQUISA] == novo


async def test_put_sem_rascunho_do_tenant_e_404(redis_fake):
    spy = RascunhosSpy(rascunhos={PESQUISA: OUTRO_TENANT})
    async with _client(_app(redis_fake, spy)) as c:
        r = await c.put(
            f"/personas/pesquisas/{PESQUISA}/questionario",
            json={"blocos": BLOCOS}, headers=HEADERS,
        )

    assert r.status_code == 404
    assert spy.questionarios == {}


async def test_put_com_bloco_sem_pergunta_e_422(redis_fake):
    spy = RascunhosSpy(rascunhos={PESQUISA: TENANT})
    async with _client(_app(redis_fake, spy)) as c:
        r = await c.put(
            f"/personas/pesquisas/{PESQUISA}/questionario",
            json={"blocos": [{"titulo_bloco": "Vazio", "perguntas": ["  "]}]},
            headers=HEADERS,
        )

    assert r.status_code == 422


# --- GET dos questionários das pesquisas ------------------------------------

async def test_get_lista_os_questionarios_do_tenant(redis_fake):
    spy = RascunhosSpy()
    spy.lista = [
        {"id": "p1", "nome": "Ouvintes", "criado_em": "2026-10-07T10:00:00",
         "grupo": {"id": "g1", "label": "Rádio", "tipo": "B2C"}, "blocos": BLOCOS},
        {"id": "p2", "nome": "Outro cliente", "criado_em": "2026-10-07T11:00:00",
         "grupo": None, "blocos": BLOCOS, "_tenant": OUTRO_TENANT},
    ]
    async with _client(_app(redis_fake, spy)) as c:
        r = await c.get("/personas/pesquisas/questionarios", headers=HEADERS)

    assert r.status_code == 200
    assert r.json() == [{
        "id": "p1", "nome": "Ouvintes", "criado_em": "2026-10-07T10:00:00",
        "grupo": {"id": "g1", "label": "Rádio", "tipo": "B2C"}, "blocos": BLOCOS,
    }]
