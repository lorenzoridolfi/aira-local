"""`POST /squad/studio/squads/{slug}/suggest-experts`: a LLM montando a mesa.

As duas regras do módulo, que são as mesmas da triagem e por isso têm teste próprio:

1. **A LLM escolhe, não inventa.** Ela recebe slugs e devolve slugs. O que volta é
   validado contra o universo, e `slug`/`name` da resposta saem do BANCO. Slug alucinado
   não senta — o papel vira LACUNA (`gaps`), como no `validar` do mock.
2. **Sem nada aproveitável não há sugestão.** Nada de mesa assumida quando a LLM falha ou
   quando não sobra nem assento nem lacuna: 502.

E uma regra que é do produto, não do modelo: **o universo é o acervo inteiro**, de todos
os tenants (D-2/D-5 de `.specs/features/studio-suggest-experts-compose/context.md`) — um
agente pode sentar em squad de um ou mais tenants.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

import tenant
from conftest import AI_CREW_SCHEMA

pytestmark = pytest.mark.pg

S = AI_CREW_SCHEMA
# UUID de verdade: o `user_id` do ledger só viaja quando o sub parseia como
# UUID (RN-035). Um sub de fantasia faria a rota publicar `user_id: null` e o
# teste de autoria provaria o contrário do que promete.
SUB, TENANT = "9c3f0b2e-0000-4000-8000-0000000000a1", "cliente-a"
H = {"x-user-sub": SUB, "x-tenant-id": TENANT}

SQUAD = "/squad/studio/squads/squad-novo"
SUGERIR = f"{SQUAD}/suggest-experts"

CORPO = {
    "name": "Comitê de precificação",
    "recipe_slug": "squad-novo-receita",
    "objective_decision": "Entrar ou não no mercado B2B?",
    "objective_goal": "Crescer receita recorrente",
    "objective_truth": "Margem B2B acima de 30%",
    "context": "Fintech regulada pelo BCB",
    "roles": [
        {"role_id": "analista", "archetype": "expert", "hint": "lê números", "ordinal": 0},
        {"role_id": "cetico", "archetype": "evaluator", "hint": "procura o furo", "ordinal": 1},
    ],
}


class _DiretorioFalso:
    async def mjv_atribuido(self, _user_id, _customer_id):
        return False

    async def customer_default_mjv(self, _user_id):
        return None


class _ConsumoFalso:
    """Contagem no vocabulário do `chat.completions` — o caminho mais comum."""

    prompt_tokens = 40
    completion_tokens = 10


class _SinkFalso:
    def __init__(self):
        self.eventos: list = []

    def enqueue(self, evento) -> None:
        self.eventos.append(evento)


class _ProviderDuble:
    """Devolve as escolhas combinadas, e registra o que viu no prompt."""

    provider_name = "dublê"
    model = "estudio-de-teste"

    def __init__(self, escolhas=(), *, levanta: Exception | None = None, publica: bool = False):
        self._escolhas = list(escolhas)
        self._levanta = levanta
        # Publicar é OPT-IN: o `conftest` reprova (corretamente) qualquer teste que emita
        # consumo sem a fixture `sink` no lugar. Só os testes de ledger pedem os dois.
        self._publica = publica
        self.prompt = ""
        self.system = ""
        self.chamadas = 0
        self.thread = None

    def structured(self, _system, user, response_model, **_kw):
        import threading

        from llm import provider as provider_module

        self.chamadas += 1
        self.prompt = user
        self.system = _system
        self.thread = threading.current_thread().name
        if self._levanta:
            raise self._levanta
        if self._publica:
            # Como um provider de verdade: é o que torna observável se o `medindo()` foi
            # aberto na thread CERTA. A identidade viaja num `threading.local()`, e um
            # escopo aberto fora do callable do threadpool compila, roda e mede ZERO.
            provider_module._emit_usage(
                None, _ConsumoFalso(),
                provider=self.provider_name, model=self.model, response_id="resp-estudio",
            )
        return response_model(escolhas=self._escolhas)


@pytest.fixture
def client(prepared_db):
    """Lifespan ATIVO — sem ele o `TestClient` usa um event loop por request e a segunda
    chamada morre com "got Future attached to a different loop" (ver test_pg_routes_studio)."""
    import main

    assert prepared_db
    main.app.dependency_overrides[tenant.get_user_directory] = lambda: _DiretorioFalso()
    c = TestClient(main.app)
    c.__enter__()
    try:
        yield c
    finally:
        main.app.dependency_overrides.pop(tenant.get_user_directory, None)
        c.__exit__(None, None, None)


@pytest.fixture
def banco(prepared_db):
    """Semeadura do acervo, em AUTOCOMMIT.

    Não é preferência de estilo: a rota roda noutra conexão (o pool asyncpg do app). Com
    `eng.begin()`, os INSERTs só seriam commitados no teardown do fixture — depois do
    teste — e a rota responderia "não há agentes disponíveis" com o banco cheio. Medido.
    """
    from config import _with_driver

    eng = create_engine(_with_driver(prepared_db, ""))
    with eng.connect().execution_options(isolation_level="AUTOCOMMIT") as c:
        yield c
    eng.dispose()


def _expert(
    conn, slug: str, tenant: str | None, *, nome: str, desc: str = "um agente",
    persona: str = "", modelo: str | None = None,
):
    """⚠ `persona` e `model` entram no INSERT, não num UPDATE depois: versão publicada é
    IMUTÁVEL por trigger (INV-10), e o UPDATE é recusado pelo banco — corretamente."""
    conn.execute(
        text(f"INSERT INTO {S}.expert (slug, tenant_id) VALUES (:s, :t)"), {"s": slug, "t": tenant}
    )
    eid = conn.execute(
        text(f"SELECT id FROM {S}.expert WHERE slug = :s AND tenant_id IS NOT DISTINCT FROM :t"),
        {"s": slug, "t": tenant},
    ).scalar()
    vid = conn.execute(
        text(
            f"INSERT INTO {S}.expert_version (expert_id, version, status, content_hash, name, "
            f"archetype, description, persona, model, source_path, published_at) "
            f"VALUES (:e, 1, 'published', :h, :n, 'expert', :d, :p, :m, 'crew_data/x.md', now()) "
            f"RETURNING id"
        ),
        {"e": eid, "h": f"h-{slug}-{tenant}", "n": nome, "d": desc, "p": persona, "m": modelo},
    ).scalar()
    conn.execute(
        text(f"UPDATE {S}.expert SET published_version_id = :v WHERE id = :e"), {"v": vid, "e": eid}
    )


@pytest.fixture
def sink(monkeypatch):
    """Torna a publicação observável, sem sink, sem fila e sem rede."""
    from llm import provider as provider_module

    falso = _SinkFalso()
    monkeypatch.setattr(provider_module, "get_usage_sink", lambda: falso)
    monkeypatch.setattr(provider_module.config, "LLM_USAGE_STRICT", False)
    return falso


def _liga(monkeypatch, provider):
    import routes.studio as rota

    monkeypatch.setattr(rota, "get_llm_provider", lambda: provider)
    return provider


def _escolha(papel: str, slug: str | None, motivo: str = "atende ao papel", novo=None):
    return {"role_id": papel, "agente": slug, "novo": novo, "motivo": motivo}


# ── Caminho feliz ────────────────────────────────────────────────────────────


def test_sugere_um_agente_por_papel(client, banco, monkeypatch):
    _expert(banco, "analista-de-precos", None, nome="Analista de preços")
    _expert(banco, "advogado-do-diabo", None, nome="Advogado do diabo")
    client.put(SQUAD, json=CORPO, headers=H)
    _liga(monkeypatch, _ProviderDuble([
        _escolha("analista", "analista-de-precos"),
        _escolha("cetico", "advogado-do-diabo"),
    ]))

    r = client.post(SUGERIR, headers=H)

    assert r.status_code == 200, r.text
    assert [(s["roleId"], s["slug"], s["name"]) for s in r.json()["suggestions"]] == [
        ("analista", "analista-de-precos", "Analista de preços"),
        ("cetico", "advogado-do-diabo", "Advogado do diabo"),
    ]
    assert r.json()["gaps"] == []


def test_o_prompt_leva_o_bloco_1_inteiro_e_as_regras_do_compositor(client, banco, monkeypatch):
    """SES-01/02: decisão, objetivo, verdade e contexto do squad GRAVADO vão ao pedido."""
    _expert(banco, "analista-de-precos", None, nome="Analista")
    client.put(SQUAD, json=CORPO, headers=H)
    provider = _liga(monkeypatch, _ProviderDuble([_escolha("analista", "analista-de-precos")]))

    client.post(SUGERIR, headers=H)

    for trecho in (
        "Decisão que o squad ajuda a tomar: Entrar ou não no mercado B2B?",
        "Objetivo maior: Crescer receita recorrente",
        "O que precisa ser verdade ao final: Margem B2B acima de 30%",
        "Contexto (domínio, situação, vocabulário): Fintech regulada pelo BCB",
        "- analista [expert]: lê números",
        "- analista-de-precos — Analista [expert]",
    ):
        assert trecho in provider.prompt, trecho
    assert "O contexto escolhe o domínio" in provider.system


def test_a_resposta_nao_revela_provider_nem_modelo(client, banco, monkeypatch):
    """`/squad/*` é publicado pelo ALB sem passar pelo gateway."""
    _expert(banco, "analista-de-precos", None, nome="Analista")
    client.put(SQUAD, json=CORPO, headers=H)
    _liga(monkeypatch, _ProviderDuble([_escolha("analista", "analista-de-precos")]))

    corpo = client.post(SUGERIR, headers=H).text.lower()

    for proibido in ("dublê", "estudio-de-teste", "provider", "model", "endpoint", "openai"):
        assert proibido not in corpo, f"a resposta menciona {proibido!r}"


def test_o_nome_vem_do_banco_e_nao_do_texto_do_modelo(client, banco, monkeypatch):
    _expert(banco, "analista-de-precos", None, nome="Nome oficial do banco")
    client.put(SQUAD, json=CORPO, headers=H)
    _liga(monkeypatch, _ProviderDuble([_escolha("analista", "analista-de-precos")]))

    assert client.post(SUGERIR, headers=H).json()["suggestions"][0]["name"] == (
        "Nome oficial do banco"
    )


# ── A LLM escolhe, não inventa ───────────────────────────────────────────────


def test_slug_alucinado_nao_senta_e_o_papel_vira_lacuna(client, banco, monkeypatch):
    _expert(banco, "analista-de-precos", None, nome="Analista")
    client.put(SQUAD, json=CORPO, headers=H)
    _liga(monkeypatch, _ProviderDuble([
        _escolha("analista", "analista-de-precos"),
        _escolha("cetico", "agente-que-nao-existe"),
    ]))

    corpo = client.post(SUGERIR, headers=H).json()

    assert [s["roleId"] for s in corpo["suggestions"]] == ["analista"]
    assert [(g["roleId"], g["nome"]) for g in corpo["gaps"]] == [("cetico", "procura o furo")]
    assert "agente-que-nao-existe" not in str(corpo["gaps"][0]["nome"])


def test_lacuna_declarada_pela_llm_volta_em_gaps(client, banco, monkeypatch):
    """SES-10: `agente` nulo com `novo` é a lente que falta, declarada."""
    _expert(banco, "analista-de-precos", None, nome="Analista")
    client.put(SQUAD, json=CORPO, headers=H)
    _liga(monkeypatch, _ProviderDuble([
        _escolha("analista", "analista-de-precos"),
        _escolha(
            "cetico", None, motivo="ninguém do acervo lê regulação do BCB",
            novo={"nome": "Regulador BCB", "descricao": "Lê a norma do BCB contra a proposta."},
        ),
    ]))

    (lacuna,) = client.post(SUGERIR, headers=H).json()["gaps"]

    assert lacuna == {
        "roleId": "cetico",
        "nome": "Regulador BCB",
        "descricao": "Lê a norma do BCB contra a proposta.",
        "motivo": "ninguém do acervo lê regulação do BCB",
    }


def test_so_lacunas_e_200(client, banco, monkeypatch):
    """SES-14: declarar a lacuna é resposta útil — não é falha do motor."""
    _expert(banco, "analista-de-precos", None, nome="Analista")
    client.put(SQUAD, json=CORPO, headers=H)
    _liga(monkeypatch, _ProviderDuble([_escolha("cetico", None, novo={"nome": "Regulador"})]))

    r = client.post(SUGERIR, headers=H)

    assert r.status_code == 200, r.text
    assert r.json()["suggestions"] == [] and len(r.json()["gaps"]) == 1


def test_papel_fora_do_processo_e_descartado(client, banco, monkeypatch):
    _expert(banco, "analista-de-precos", None, nome="Analista")
    client.put(SQUAD, json=CORPO, headers=H)
    _liga(monkeypatch, _ProviderDuble([
        _escolha("papel-inventado", "analista-de-precos"),
        _escolha("analista", "analista-de-precos"),
    ]))

    sugestoes = client.post(SUGERIR, headers=H).json()["suggestions"]

    assert [s["roleId"] for s in sugestoes] == ["analista"]


def test_o_mesmo_agente_nao_ocupa_dois_papeis(client, banco, monkeypatch):
    _expert(banco, "analista-de-precos", None, nome="Analista")
    client.put(SQUAD, json=CORPO, headers=H)
    _liga(monkeypatch, _ProviderDuble([
        _escolha("analista", "analista-de-precos"),
        _escolha("cetico", "analista-de-precos"),
    ]))

    sugestoes = client.post(SUGERIR, headers=H).json()["suggestions"]

    assert len(sugestoes) == 1


def test_papel_que_a_llm_nao_citou_nao_vira_lacuna(client, banco, monkeypatch):
    """SES-12: a LLM não declarou lacuna; o autor já vê o assento vazio."""
    _expert(banco, "analista-de-precos", None, nome="Analista")
    client.put(SQUAD, json=CORPO, headers=H)
    _liga(monkeypatch, _ProviderDuble([_escolha("analista", "analista-de-precos")]))

    assert client.post(SUGERIR, headers=H).json()["gaps"] == []


# ── Sem escolha válida não há sugestão ───────────────────────────────────────


def test_llm_fora_e_502_com_mensagem_opaca(client, banco, monkeypatch):
    _expert(banco, "analista-de-precos", None, nome="Analista")
    client.put(SQUAD, json=CORPO, headers=H)
    _liga(monkeypatch, _ProviderDuble(levanta=RuntimeError("azure://deployment-x fora do ar")))

    r = client.post(SUGERIR, headers=H)

    assert r.status_code == 502, r.text
    assert "azure" not in r.text.lower() and "deployment" not in r.text.lower()


def test_nenhuma_escolha_valida_e_502(client, banco, monkeypatch):
    """Nem assento nem lacuna: todas as escolhas citam papel que o processo não tem."""
    _expert(banco, "analista-de-precos", None, nome="Analista")
    client.put(SQUAD, json=CORPO, headers=H)
    _liga(monkeypatch, _ProviderDuble([_escolha("papel-inventado", "analista-de-precos")]))

    assert client.post(SUGERIR, headers=H).status_code == 502


def test_sem_agente_no_acervo_e_502_sem_gastar_llm(client, monkeypatch):
    """O problema é de acervo, e a chamada não mudaria isso."""
    client.put(SQUAD, json=CORPO, headers=H)
    provider = _liga(monkeypatch, _ProviderDuble([]))

    assert client.post(SUGERIR, headers=H).status_code == 502
    assert provider.chamadas == 0


# ── Portões da rota ──────────────────────────────────────────────────────────


def test_squad_sem_papeis_e_422(client, banco, monkeypatch):
    """Não existe assento sem papel: `squad_expert` tem FK composta para `squad_role`."""
    _expert(banco, "analista-de-precos", None, nome="Analista")
    client.put(SQUAD, json={**CORPO, "roles": []}, headers=H)
    provider = _liga(monkeypatch, _ProviderDuble([]))

    r = client.post(SUGERIR, headers=H)

    assert r.status_code == 422, r.text
    assert provider.chamadas == 0


def test_squad_inexistente_e_404(client, monkeypatch):
    _liga(monkeypatch, _ProviderDuble([]))

    assert client.post("/squad/studio/squads/nao-existe/suggest-experts", headers=H).status_code == 404


def test_sem_identidade_e_401(client):
    assert client.post(SUGERIR).status_code == 401


# ── Acervo sem recorte por tenant (D-2/D-5) ──────────────────────────────────


def test_o_agente_de_outro_cliente_entra_no_prompt_e_na_sugestao(client, banco, monkeypatch):
    """SES-05: TODOS os agentes vão à LLM; um agente pode sentar em squad de qualquer
    tenant. E a sugestão aplicada GRAVA — é o que prova que as duas pontas concordam."""
    _expert(banco, "analista-de-precos", None, nome="Analista da casa")
    _expert(banco, "perito-do-b", "cliente-b", nome="Perito do cliente B")
    client.put(SQUAD, json=CORPO, headers=H)
    provider = _liga(monkeypatch, _ProviderDuble([_escolha("cetico", "perito-do-b")]))

    (sugestao,) = client.post(SUGERIR, headers=H).json()["suggestions"]

    assert "analista-de-precos" in provider.prompt and "perito-do-b" in provider.prompt
    assert (sugestao["slug"], sugestao["name"]) == ("perito-do-b", "Perito do cliente B")
    membros = [{"role": "cetico", "agent": "perito-do-b", "ordinal": 0}]
    assert client.put(SQUAD, json={**CORPO, "members": membros}, headers=H).status_code == 200


def test_slug_repetido_entre_donos_vai_uma_vez_ao_prompt(client, banco, monkeypatch):
    """SES-06: o do tenant da requisição vence o compartilhado e o alheio."""
    _expert(banco, "perito", None, nome="Perito da casa")
    _expert(banco, "perito", "cliente-b", nome="Perito do B")
    _expert(banco, "perito", TENANT, nome="Perito do A")
    client.put(SQUAD, json=CORPO, headers=H)
    provider = _liga(monkeypatch, _ProviderDuble([_escolha("analista", "perito")]))

    (sugestao,) = client.post(SUGERIR, headers=H).json()["suggestions"]

    assert provider.prompt.count("- perito — ") == 1
    assert sugestao["name"] == "Perito do A"


def test_persona_e_modelo_do_agente_nao_entram_no_prompt(client, banco, monkeypatch):
    """O que vai ao prompt volta na justificativa, e a justificativa chega ao cliente."""
    _expert(
        banco, "analista-de-precos", None, nome="Analista",
        persona="PERSONA-SECRETA", modelo="azure:gpt-9",
    )
    client.put(SQUAD, json=CORPO, headers=H)
    provider = _liga(monkeypatch, _ProviderDuble([_escolha("analista", "analista-de-precos")]))

    client.post(SUGERIR, headers=H)

    assert "PERSONA-SECRETA" not in provider.prompt
    assert "azure:gpt-9" not in provider.prompt


# ── Ledger de consumo ────────────────────────────────────────────────────────


def test_a_sugestao_publica_um_evento_de_consumo(client, banco, monkeypatch, sink):
    """É este teste que dá dono à operação `squad_studio_experts` na taxonomia.

    `tests/v2/test_llm_usage_cobertura_v2.py` compara a tabela de cobertura contra
    `OPERACOES_CONHECIDAS` nos dois sentidos: uma operação nova SEM lugar que a exercite
    reprova lá. Autorar um squad gasta token de um cliente, e custo sem dono é o defeito
    que a coleta existe para fechar.
    """
    from llm.usage import OP_STUDIO_EXPERTS

    _expert(banco, "analista-de-precos", None, nome="Analista")
    client.put(SQUAD, json=CORPO, headers=H)
    _liga(monkeypatch, _ProviderDuble([_escolha("analista", "analista-de-precos")], publica=True))

    assert client.post(SUGERIR, headers=H).status_code == 200

    (evento,) = sink.eventos
    assert evento.operation == OP_STUDIO_EXPERTS
    assert evento.tenant_id == TENANT
    assert evento.user_id == SUB


def test_o_escopo_de_custo_vive_na_thread_do_pool(client, banco, monkeypatch, sink):
    """O `medindo()` abre DENTRO do callable que vai ao `run_in_threadpool`.

    Aberto do lado de fora, ele compila, roda, não emite erro e publica ZERO evento — a
    identidade viaja num `threading.local()` e o worker do pool é outra thread. Este
    teste é a diferença entre "o escopo está no lugar" e "o escopo mede nada".
    """
    _expert(banco, "analista-de-precos", None, nome="Analista")
    client.put(SQUAD, json=CORPO, headers=H)
    provider = _liga(
        monkeypatch, _ProviderDuble([_escolha("analista", "analista-de-precos")], publica=True)
    )

    client.post(SUGERIR, headers=H)

    assert sink.eventos, "nenhum evento publicado — o escopo de custo não alcançou a chamada"
    assert provider.thread is not None and "MainThread" not in provider.thread
