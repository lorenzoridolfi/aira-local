"""Unit do relatório de uso da LLM do grupo: render (operador × cliente), service e script."""

from datetime import datetime, timedelta, timezone

import pytest

from personas_sinteticas_quali.application.llm_usage_report import (
    ReportCall,
    ReportData,
    ReportGrupo,
    fence_for,
    render_report,
)
from personas_sinteticas_quali.application.llm_usage_report_service import (
    MSG_RELATORIO_INDISPONIVEL,
    LlmUsageReportService,
    nome_do_arquivo,
)
from personas_sinteticas_quali.domain.errors import GrupoNaoEncontrado, RelatorioIndisponivel

T0 = datetime(2026, 11, 9, 13, 0, 0, tzinfo=timezone.utc)
GERADO = datetime(2026, 11, 9, 15, 0, 0, tzinfo=timezone.utc)

GRUPO = ReportGrupo(
    grupo_id="3f2a9c1e-0000-4000-8000-000000000001",
    tenant_id="tenant-1",
    label="Compradores de café",
    description="Adultos que compram café especial.\nMoram em capitais.",
    tipo="B2C",
    criado_em="2026-11-09T09:58:00",
    user_id="u1",
)


def _call(n, operation, *, persona_id=None, status="ok", output=None, error=None, prompt=None,
          minutes=0, purpose=None, user_name="Ana Souza"):
    return ReportCall(
        id=f"00000000-0000-0000-0000-00000000000{n}",
        tenant_id="tenant-1",
        correlation_id="c1",
        operation=operation,
        purpose=purpose or f"Motivo {operation}",
        model="aira-gpt-5.4",
        input=[{"role": "user", "content": f"pedido {n}"}],
        output=output if output is not None or status != "ok" else {"text": f"resposta {n}"},
        status=status,
        error=error,
        input_tokens=1000 + n,
        output_tokens=200,
        latency_ms=1500,
        user_id="u1",
        user_name=user_name,
        grupo_id=GRUPO.grupo_id,
        persona_id=persona_id,
        created_at=T0 + timedelta(minutes=minutes),
        request_meta={"mode": "structured_chat", "response_format": "PerfilLista"},
        prompt=prompt if prompt is not None else f"### user\npedido {n}",
    )


ATRIBUTOS = _call(1, "persona_attributes", minutes=-10, output={"json": {"atributos": ["a"]}})
CALLS = [
    _call(2, "persona_profiles", output={"json": {"personas": [{"nome": "Bia"}]}}),
    _call(3, "persona_narrative", persona_id="p-bia", minutes=1,
          purpose="Escrever a narrativa da persona — persona 1/1 · Bia",
          prompt="### system\nUse ```json``` no fim\n\n### user\nNarre"),
    _call(4, "persona_summary", persona_id="p-bia", minutes=2, status="error",
          error="LiteLLMHttpError: LiteLLM /chat/completions falhou (500): deployment aira-gpt-5.4"),
]
NOMES = {"p-bia": "Bia Lima"}


def _render(for_client):
    return render_report(GRUPO, ATRIBUTOS, CALLS, GERADO, persona_names=NOMES, for_client=for_client)


def test_render_operador_tem_tudo():
    md = _render(False)
    assert md.startswith("# Relatório de uso da LLM — grupo «Compradores de café»")
    assert "> Adultos que compram café especial.\n> Moram em capitais." in md
    # etapas, inclusive as sem LLM
    for etapa in ("1. Briefing do grupo", "2. Atributos sugeridos", "3. Criação do grupo",
                  "4. Perfis", "5. Construção das personas"):
        assert etapa in md
    assert "| 1. Briefing do grupo | — | — | — | sem chamada de LLM | — |" in md
    assert "**Total** | **4**" in md
    # por tipo e por persona
    assert "| Sugerir atributos do grupo de personas | `persona_attributes` | 1 |" in md
    assert "| Bia Lima | `p-bia` | 2 |" in md
    # índice com âncoras, ordem cronológica (atributos primeiro)
    assert "| [1](#chamada-1) |" in md and '<a id="chamada-4"></a>' in md
    assert md.index("### 1 · Atributos sugeridos") < md.index("### 2 · Perfis")
    # modelo e erro completo do provedor
    assert "| Modelo | `aira-gpt-5.4` |" in md
    assert "deployment aira-gpt-5.4" in md
    assert "| Persona | Bia Lima · `p-bia` |" in md
    assert "| Formato pedido | `PerfilLista` |" in md
    assert "| created_at | `2026-11-09T13:01:00.000Z` |" in md
    assert "### 2 · Perfis — 09/11/2026 10:00:00" in md  # Brasília
    assert "## Como ler" in md


def test_render_cliente_sem_modelo_e_erro_so_com_a_classe():
    md = _render(True)
    assert "aira-gpt-5.4" not in md
    assert "Modelo" not in md
    assert "deployment" not in md
    assert "LiteLLMHttpError" in md
    assert "| # | Quando | Etapa | Motivo | Tokens (entrada / saída) | Latência | Status |" in md


def test_cerca_maior_que_crases_do_conteudo():
    md = _render(False)
    assert fence_for("a ```json``` b") == "````"
    assert fence_for("``````") == "```````"
    assert "````text\n### system\nUse ```json``` no fim" in md


def test_atributos_nao_registrados_e_sem_persona():
    md = render_report(GRUPO, None, CALLS[:1], GERADO)
    assert "| 2. Atributos sugeridos | — | — | — | não registrada | — |" in md
    assert "Nenhuma chamada ligada a uma persona." in md


def test_ordem_estavel_por_created_at_e_id_sem_duplicar_atributos():
    a = _call(5, "persona_narrative", persona_id="p1")
    b = _call(2, "persona_narrative", persona_id="p2")
    md = render_report(GRUPO, ATRIBUTOS, [a, b, ATRIBUTOS], GERADO)
    assert md.count('<a id="chamada-') == 3
    assert md.index("pedido 2") < md.index("pedido 5")


# --- service -----------------------------------------------------------------


class _Reader:
    def __init__(self, data):
        self.data = data
        self.pedidos = []

    async def load(self, grupo_id, tenant_id):
        self.pedidos.append((grupo_id, tenant_id))
        return self.data


async def test_service_gera_relatorio_e_nome_do_arquivo():
    reader = _Reader(ReportData(GRUPO, ATRIBUTOS, CALLS, NOMES))
    svc = LlmUsageReportService(reader, clock=lambda: GERADO)
    rel = await svc.gerar(GRUPO.grupo_id, "tenant-1", for_client=True)
    assert rel.filename == "relatorio-llm-2026-11-09-3f2a9c1e.md"
    assert "Modelo" not in rel.markdown
    assert reader.pedidos == [(GRUPO.grupo_id, "tenant-1")]


async def test_service_grupo_inexistente_404():
    with pytest.raises(GrupoNaoEncontrado):
        await LlmUsageReportService(_Reader(None)).gerar("x", "t", for_client=True)


async def test_service_grupo_sem_chamadas_404():
    svc = LlmUsageReportService(_Reader(ReportData(GRUPO, None, [])))
    with pytest.raises(RelatorioIndisponivel) as info:
        await svc.gerar("x", "t", for_client=True)
    assert str(info.value) == MSG_RELATORIO_INDISPONIVEL


def test_nome_do_arquivo_usa_a_data_de_brasilia():
    madrugada_utc = datetime(2026, 11, 10, 1, 0, tzinfo=timezone.utc)  # 22h do dia 9 em SP
    assert nome_do_arquivo("abcdef123456", madrugada_utc) == "relatorio-llm-2026-11-09-abcdef12.md"


# --- script ------------------------------------------------------------------


def test_script_sem_database_url_falha_no_stderr(monkeypatch, capsys):
    from scripts import llm_usage_report as script

    monkeypatch.delenv("DATABASE_URL", raising=False)
    assert script.main(["--grupo", "g1"]) == script.EXIT_ERRO
    out = capsys.readouterr()
    assert out.out == ""
    assert "DATABASE_URL" in out.err


def test_script_imprime_o_markdown_no_stdout(monkeypatch, capsys):
    from scripts import llm_usage_report as script
    from personas_sinteticas_quali.application.llm_usage_report_service import RelatorioLlm

    pedidos = []

    async def _gerar(url, grupo_id):
        pedidos.append((url, grupo_id))
        return RelatorioLlm("r.md", "# relatório\n")

    monkeypatch.setenv("DATABASE_URL", "postgresql://u:p@h/db")
    monkeypatch.setattr(script, "gerar", _gerar)
    assert script.main(["--grupo", "g1"]) == 0
    assert capsys.readouterr().out == "# relatório\n"
    assert pedidos == [("postgresql://u:p@h/db", "g1")]


def test_script_grupo_sem_chamadas_stderr(monkeypatch, capsys):
    from scripts import llm_usage_report as script

    async def _gerar(url, grupo_id):
        raise RelatorioIndisponivel("x")

    monkeypatch.setenv("DATABASE_URL", "postgresql://u:p@h/db")
    monkeypatch.setattr(script, "gerar", _gerar)
    assert script.main(["--grupo", "g1"]) == script.EXIT_ERRO
    out = capsys.readouterr()
    assert out.out == "" and "não tem chamadas" in out.err
