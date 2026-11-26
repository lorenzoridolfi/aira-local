"""Montagem da v2 no app — CA-2 e CA-4 de `.specs/features/squad-endpoints-v2/`.

Duas afirmações que só valem juntas: a v2 expõe exatamente as rotas versionadas que
alguma spec pediu, e **nenhuma outra**. A segunda é a que envelhece bem — o dia em que
alguém acrescentar um `@router.get` ao módulo da v2 sem passar pela spec, é aqui que
aparece.

⚠ A lista é o CONTRATO, não um retrato: acrescentar uma linha a `ROTAS_V2` só é legítimo
com a spec que pediu a rota citada ao lado dela. Foi o que aconteceu em 2026-08-18 — a
`squad-endpoints-v2` dizia "três rotas, e só três", e as outras três entraram por specs
próprias (o slice de dossiê do R-12, o cancelamento cooperativo e a retomada). Este teste
falhou primeiro em cada uma delas, que é o comportamento desejado.
"""

from __future__ import annotations

ROTAS_V2 = {
    # `.specs/features/squad-endpoints-v2/` — o ciclo de vida da sessão no motor do demo.
    ("POST", "/squad/v2/sessions"),
    ("POST", "/squad/v2/sessions/{sid}/stream/ticket"),
    ("GET", "/squad/v2/sessions/{sid}/stream"),
    # `.specs/features/readout-do-febraban/` (R-12) — leitura de slice de dossiê, para o
    # chip de procedência do entregável ter destino.
    ("GET", "/squad/v2/knowledge/{dossier_slug}/{arquivo}"),
    # `.specs/features/squad-v2-cancelar-sessao/` (RF-1) — interromper a sessão em
    # execução. Precisa ser versionada porque a marca de cancelamento é lida pelo runner
    # do motor que está rodando: a da v2 não alcançaria uma thread da v1.
    ("POST", "/squad/v2/sessions/{sid}/cancel"),
    # `.specs/features/squad-v2-retomar-sessao/` (RF-1) — retomar sessão parada sem
    # entregável, NA MESMA sessão. Versionada porque o que ela repassa ao motor são
    # artefatos do modelo da v2 (`done_artifacts`), que o runner da v1 não consome.
    ("POST", "/squad/v2/sessions/{sid}/rerun"),
}


def _paths(app) -> dict[str, set[str]]:
    """`{path: {MÉTODO}}` a partir do schema OpenAPI.

    ⚠ Não itere `app.routes`: o FastAPI desta versão guarda `_IncludedRouter` (resolução
    preguiçosa) e um `getattr(r, "path", ...)` devolve nada para os routers incluídos — um
    teste escrito assim passaria contando zero rotas e afirmando zero.
    """
    schema = app.openapi()
    return {p: {m.upper() for m in ops} for p, ops in schema["paths"].items()}


def test_o_app_registra_as_rotas_da_v2():
    from main import app

    paths = _paths(app)
    encontradas = {
        (metodo, path)
        for path, metodos in paths.items()
        if path.startswith("/squad/v2")
        for metodo in metodos
    }
    assert encontradas == ROTAS_V2


def test_a_v2_nao_tem_nenhuma_outra_rota():
    from main import app

    sob_v2 = {p for p in _paths(app) if p.startswith("/squad/v2")}
    esperadas = {path for _, path in ROTAS_V2}
    assert sob_v2 == esperadas, f"rota nova sob /squad/v2 fora da spec: {sorted(sob_v2 - esperadas)}"


def test_a_v1_continua_com_as_rotas_de_sessao():
    """A montagem da v2 é ADITIVA: nenhum path da v1 muda de lugar."""
    from main import app

    paths = _paths(app)
    for esperado in (
        "/squad/sessions",
        "/squad/sessions/{sid}",
        "/squad/sessions/{sid}/stream",
        "/squad/sessions/{sid}/stream/ticket",
        "/squad/sessions/{sid}/approve",
        "/squad/sessions/{sid}/chat",
        "/squad/sessions/{sid}/hitl",
    ):
        assert esperado in paths, f"a v1 perdeu {esperado}"


def test_importar_a_v2_nao_levanta():
    """O import da v2 acontece DENTRO do boot da v1 (`src/main.py`). Um `raise` em tempo
    de import ali não derruba a v2: derruba o serviço inteiro."""
    import importlib

    for mod in ("v2.config", "v2.engine.runner", "v2.routes.sessions"):
        importlib.import_module(mod)


def test_a_v2_nao_tem_provider_proprio():
    """O motor da v2 usa o `llm/provider.py` da v1, que recebeu as capacidades dele
    (tool-use, json_schema, classificação de erro terminal) como superconjunto aditivo.

    Dois providers lendo as MESMAS envs `CREW_*` significavam duas construções de client,
    dois tratamentos de erro e dois lugares por onde a credencial entra — sem nada que
    garantisse que seguiriam concordando."""
    import pathlib

    v2_dir = pathlib.Path(__file__).resolve().parents[2] / "src" / "v2"
    assert not (v2_dir / "llm").exists()

    culpados = [
        p.name
        for p in v2_dir.rglob("*.py")
        if "v2.llm" in p.read_text(encoding="utf-8")
    ]
    assert culpados == [], f"ainda importam um provider próprio: {culpados}"


def test_o_motor_da_v2_resolve_o_provider_no_modulo_da_v1():
    from v2.engine import runner

    assert runner.get_llm_provider.__module__ == "llm.provider"
    assert runner.build_provider.__module__ == "llm.provider"
