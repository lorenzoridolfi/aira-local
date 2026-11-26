"""Unit do relatório de uso da LLM da pesquisa (PRP-04..06): render, service, leitor e script."""

from datetime import datetime, timedelta, timezone

import pytest

from personas_sinteticas_quali.adapters.persistence import llm_usage_report as leitor
from personas_sinteticas_quali.application.llm_usage_report_common import ReportCall
from personas_sinteticas_quali.application.llm_usage_report_pesquisa import (
    ReportBloco,
    ReportPesquisa,
    ReportPesquisaData,
    render_pesquisa_report,
)
from personas_sinteticas_quali.application.llm_usage_report_service import (
    MSG_PESQUISA_NAO_ENCONTRADA,
    MSG_RELATORIO_PESQUISA_INDISPONIVEL,
    PesquisaLlmUsageReportService,
    nome_do_arquivo_pesquisa,
)
from personas_sinteticas_quali.domain.errors import EntrevistaNaoEncontrada, RelatorioIndisponivel

T0 = datetime(2026, 11, 9, 13, 0, 0, tzinfo=timezone.utc)
GERADO = datetime(2026, 11, 9, 15, 0, 0, tzinfo=timezone.utc)
EID = "7c1d2e3f-0000-4000-8000-000000000009"

PESQUISA = ReportPesquisa(
    entrevista_id=EID,
    tenant_id="tenant-1",
    nome="Hábitos de café",
    objetivo="Entender por que o cliente troca de marca.\nFoco em capitais.",
    criado_em="2026-11-09T09:55:00",
    user_id="u1",
    grupo_id="3f2a9c1e-0000-4000-8000-000000000001",
    grupo_label="Compradores de café",
    lote_id="lote-1",
    roteiro=(
        ReportBloco("Aquecimento", ("Como é sua rotina?",)),
        ReportBloco("Marca", ("Por que trocou?", "O que faria voltar?")),
    ),
)


def _call(n, operation, *, persona_id=None, status="ok", error=None, minutes=0,
          purpose=None, output=None):
    return ReportCall(
        id=f"00000000-0000-0000-0000-0000000000{n:02d}",
        tenant_id="tenant-1",
        correlation_id=EID,
        operation=operation,
        purpose=purpose or f"Motivo {operation}",
        model="aira-gpt-5.4",
        input=[{"role": "user", "content": f"pedido {n}"}],
        output=output if output is not None or status != "ok" else {"text": f"resposta {n}"},
        status=status,
        error=error,
        input_tokens=1000 + n,
        output_tokens=100,
        latency_ms=2000,
        user_id="u1",
        user_name="Ana Souza",
        grupo_id=None,
        persona_id=persona_id,
        created_at=T0 + timedelta(minutes=minutes),
        request_meta={"mode": "chat"},
        prompt=f"### user\npedido {n}",
        entrevista_id=EID,
    )


CALLS = [
    _call(1, "quali_questionnaire", output={"json": {"blocos": []}}),
    _call(2, "quali_interview_persona", persona_id="p-bia", minutes=5,
          purpose="Resposta da persona na entrevista — persona 1/2 · Bia Lima"),
    _call(3, "quali_interview_persona", persona_id="p-caio", minutes=5, status="error",
          error="LiteLLMHttpError: LiteLLM /chat/completions falhou (500): deployment aira-gpt-5.4",
          purpose="Resposta da persona na entrevista — persona 2/2 · Caio"),
    _call(4, "quali_synthesis_block", minutes=7,
          purpose="Sintetizar um bloco da entrevista — bloco 1/2 · Aquecimento"),
    _call(5, "quali_synthesis_question", minutes=8,
          purpose="Sintetizar uma pergunta da entrevista — pergunta 1/3 · Aquecimento › Como é sua rotina?"),
    _call(6, "quali_synthesis_overall", minutes=9, output={"json": {"resposta_objetivo": "x"}}),
]
NOMES = {"p-bia": "Bia Lima"}


def _render(for_client, calls=CALLS, pesquisa=PESQUISA):
    return render_pesquisa_report(
        pesquisa, calls, GERADO, persona_names=NOMES, for_client=for_client
    )


def test_render_operador_tem_cabecalho_etapas_e_por_persona():
    md = _render(False)
    assert md.startswith("# Relatório de uso da LLM — pesquisa «Hábitos de café»")
    assert (
        "> Cliente `tenant-1` · pedido por **Ana Souza** · grupo «Compradores de café» "
        "(`3f2a9c1e-0000-4000-8000-000000000001`) · lote `lote-1` · "
        "pesquisa criada em 09/11/2026 09:55:00"
    ) in md
    assert "> Entender por que o cliente troca de marca.\n> Foco em capitais." in md
    assert "## Roteiro" in md and "**Marca**" in md and "3. O que faria voltar?" in md
    assert "| 1. Objetivo e público | — | — | — | sem chamada de LLM | — |" in md
    for etapa in ("2. Questionário", "3. Entrevista com cada persona", "4. Síntese por bloco",
                  "5. Síntese por pergunta", "6. Síntese geral"):
        assert f"| {etapa} | " in md
    # milhar com espaço fino (U+2009), como no relatório do grupo
    assert "| 3. Entrevista com cada persona | 2 | 2\u2009005 | 200 | 4,0 s | 1 |" in md
    assert "**Total** | **6**" in md
    assert "### Por persona entrevistada" in md
    assert "| Bia Lima | `p-bia` | 1 |" in md
    assert "| persona removida (`p-caio`) | `p-caio` | 1 |" in md
    assert "| Resposta da persona na entrevista | `quali_interview_persona` | 2 |" in md
    assert "| [1](#chamada-1) |" in md and '<a id="chamada-6"></a>' in md
    assert "### 2 · Entrevista — 09/11/2026 10:05:00" in md
    assert "| Persona | Bia Lima · `p-bia` |" in md
    assert "| Modelo | `aira-gpt-5.4` |" in md
    assert "deployment aira-gpt-5.4" in md
    assert "## Como ler" in md and "tempo de relógio da pesquisa" in md


def test_render_cliente_sem_modelo_e_erro_so_com_a_classe():
    md = _render(True)
    assert "aira-gpt-5.4" not in md
    assert "Modelo" not in md
    assert "deployment" not in md
    assert "LiteLLMHttpError" in md
    assert "o tipo do erro" in md


def test_etapas_sem_chamada_e_pesquisa_minima():
    minima = ReportPesquisa(entrevista_id=EID, tenant_id="t", nome="")
    md = _render(False, calls=CALLS[:1], pesquisa=minima)
    assert md.startswith(f"# Relatório de uso da LLM — pesquisa «{EID[:8]}»")
    assert "grupo não registrado" in md and "lote" not in md.split("\n")[2]
    assert "Objetivo não registrado na pesquisa." in md
    assert "## Roteiro" not in md
    assert "| 3. Entrevista com cada persona | — | — | — | não registrada | — |" in md
    assert "Nenhuma chamada ligada a uma persona." in md


def test_operacao_fora_do_catalogo_nao_some():
    md = _render(False, calls=[*CALLS[:1], _call(9, "quali_nova", minutes=1)])
    assert "| Outras chamadas | 1 |" in md
    assert "### 2 · Outras —" in md


# --- service -----------------------------------------------------------------


class _Reader:
    def __init__(self, data):
        self.data = data
        self.pedidos = []

    async def load(self, entrevista_id, tenant_id):
        self.pedidos.append((entrevista_id, tenant_id))
        return self.data


async def test_service_gera_relatorio_e_nome_do_arquivo():
    reader = _Reader(ReportPesquisaData(PESQUISA, CALLS, NOMES))
    rel = await PesquisaLlmUsageReportService(reader, clock=lambda: GERADO).gerar(
        EID, "tenant-1", for_client=True
    )
    assert rel.filename == "relatorio-llm-pesquisa-2026-11-09-7c1d2e3f.md"
    assert "Modelo" not in rel.markdown
    assert reader.pedidos == [(EID, "tenant-1")]


async def test_service_pesquisa_inexistente_404():
    with pytest.raises(EntrevistaNaoEncontrada) as info:
        await PesquisaLlmUsageReportService(_Reader(None)).gerar("x", "t", for_client=True)
    assert str(info.value) == MSG_PESQUISA_NAO_ENCONTRADA


async def test_service_pesquisa_sem_chamadas_404():
    svc = PesquisaLlmUsageReportService(_Reader(ReportPesquisaData(PESQUISA, [])))
    with pytest.raises(RelatorioIndisponivel) as info:
        await svc.gerar("x", "t", for_client=True)
    assert str(info.value) == (
        "Relatório indisponível: esta pesquisa não tem chamadas registradas."
    ) == MSG_RELATORIO_PESQUISA_INDISPONIVEL


def test_nome_do_arquivo_pesquisa_usa_a_data_de_brasilia():
    madrugada_utc = datetime(2026, 11, 10, 1, 0, tzinfo=timezone.utc)
    assert (
        nome_do_arquivo_pesquisa("abcdef123456", madrugada_utc)
        == "relatorio-llm-pesquisa-2026-11-09-abcdef12.md"
    )


# --- leitor SQL (sessão falsa) ---------------------------------------------------


def _row(n, *, entrevista_id, persona_id=None):
    return {
        "id": f"id-{n}", "tenant_id": "tenant-1", "correlation_id": EID,
        "operation": "quali_interview_persona", "purpose": "p", "model": "m",
        "input": '[{"role": "user", "content": "oi"}]', "prompt": "### user\noi",
        "request_meta": {"mode": "chat"}, "output": {"text": "r"}, "status": "ok",
        "error": None, "input_tokens": 1, "output_tokens": 1, "latency_ms": 1,
        "user_id": "u1", "user_name": None, "grupo_id": None, "persona_id": persona_id,
        "created_at": T0 + timedelta(minutes=n), "entrevista_id": entrevista_id,
    }


class _Result:
    def __init__(self, rows=None, scalar=None):
        self._rows, self._scalar = rows or [], scalar

    def mappings(self):
        return self

    def all(self):
        return self._rows

    def first(self):
        return self._rows[0] if self._rows else None

    def scalar(self):
        return self._scalar


class _Sessao:
    def __init__(self, *, entrevista):
        self.entrevista = entrevista
        self.executados: list[tuple] = []

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def execute(self, stmt, params):
        self.executados.append((stmt, params))
        if stmt is leitor._ENTREVISTA_SQL:
            return _Result([self.entrevista] if self.entrevista else [])
        if stmt is leitor._GRUPO_LABEL_SQL:
            return _Result(scalar="Compradores de café")
        if stmt is leitor._PESQUISA_CALLS_SQL:
            # gravada antes da coluna (fallback por correlation_id) + gravada com a coluna
            return _Result([_row(1, entrevista_id=None, persona_id="p-bia"),
                            _row(2, entrevista_id=EID, persona_id="p-velha")])
        if stmt is leitor._NAMES_SQL:
            return _Result([{"id": "p-bia", "nome": "Bia Lima"}])
        if stmt is leitor._NAMES_FROM_STATUS_SQL:
            return _Result([{"persona_id": "p-velha", "persona_nome": "Velha (apagada)"}])
        raise AssertionError(stmt)


ENTREVISTA_ROW = {
    "id": EID, "tenant_id": "tenant-1", "nome": "Hábitos", "objetivo": "obj",
    "criado_em": "2026-11-09T09:55:00", "user_id": "u1", "lote_id": "lote-1",
    "questionario": None,
    "roteiro": '[{"bloco": "Aquecimento", "pergunta": "Como é sua rotina?"}]',
    "grupo_id": "g1",
}


async def test_leitor_carrega_pesquisa_chamadas_e_nomes():
    sessao = _Sessao(entrevista=ENTREVISTA_ROW)
    data = await leitor.SqlPesquisaLlmUsageReportReader(lambda: sessao).load(EID, "tenant-1")

    assert data.pesquisa.grupo_label == "Compradores de café"
    assert data.pesquisa.roteiro == (ReportBloco("Aquecimento", ["Como é sua rotina?"]),)
    assert [c.entrevista_id for c in data.calls] == [None, EID]
    assert data.calls[0].input == [{"role": "user", "content": "oi"}]
    assert data.persona_names == {"p-bia": "Bia Lima", "p-velha": "Velha (apagada)"}
    (_, params), *_ = sessao.executados
    assert params == {"entrevista_id": EID, "tenant_id": "tenant-1", "unscoped": False}


def test_sql_das_chamadas_tem_o_fallback_por_correlation_id():
    sql = " ".join(str(leitor._PESQUISA_CALLS_SQL).split())
    assert "WHERE entrevista_id = :entrevista_id" in sql
    assert (
        "OR (entrevista_id IS NULL AND correlation_id = :entrevista_id "
        "AND operation LIKE 'quali\\_%' ESCAPE '\\')"
    ) in sql
    assert sql.endswith("ORDER BY created_at, id")


def test_sql_da_pesquisa_recorta_tenant_e_excluida():
    sql = " ".join(str(leitor._ENTREVISTA_SQL).split())
    assert "(CAST(:unscoped AS boolean) OR (e.tenant_id = :tenant_id AND e.deletado_em IS NULL))" in sql


async def test_leitor_pesquisa_de_outro_tenant_e_none():
    sessao = _Sessao(entrevista=None)
    assert await leitor.SqlPesquisaLlmUsageReportReader(lambda: sessao).load(EID, "x") is None
    assert len(sessao.executados) == 1


async def test_leitor_do_operador_sem_tenant():
    sessao = _Sessao(entrevista={**ENTREVISTA_ROW, "questionario": [
        {"titulo_bloco": "B", "perguntas": ["q1", {"texto": "q2"}, 3]}]})
    data = await leitor.SqlPesquisaLlmUsageReportReader(lambda: sessao).load(EID, None)
    assert data.pesquisa.roteiro == (ReportBloco("B", ["q1", "q2"]),)
    assert sessao.executados[0][1]["unscoped"] is True


# --- script ------------------------------------------------------------------


def test_script_entrevista_imprime_o_markdown(monkeypatch, capsys):
    from scripts import llm_usage_report as script
    from personas_sinteticas_quali.application.llm_usage_report_service import RelatorioLlm

    pedidos = []

    async def _gerar_pesquisa(url, entrevista_id):
        pedidos.append((url, entrevista_id))
        return RelatorioLlm("r.md", "# pesquisa\n")

    monkeypatch.setenv("DATABASE_URL", "postgresql://u:p@h/db")
    monkeypatch.setattr(script, "gerar_pesquisa", _gerar_pesquisa)
    assert script.main(["--entrevista", " e1 "]) == 0
    assert capsys.readouterr().out == "# pesquisa\n"
    assert pedidos == [("postgresql://u:p@h/db", "e1")]


@pytest.mark.parametrize("argv", [[], ["--grupo", "g1", "--entrevista", "e1"]])
def test_script_exige_exatamente_um_alvo(argv, capsys):
    from scripts import llm_usage_report as script

    with pytest.raises(SystemExit) as info:
        script.main(argv)
    assert info.value.code == 2
    assert capsys.readouterr().out == ""


@pytest.mark.parametrize(
    ("erro", "trecho"),
    [(EntrevistaNaoEncontrada("x"), "não encontrada em personas.entrevistas"),
     (RelatorioIndisponivel("x"), "A pesquisa e1 não tem chamadas")],
)
def test_script_entrevista_erros_no_stderr(monkeypatch, capsys, erro, trecho):
    from scripts import llm_usage_report as script

    async def _gerar_pesquisa(url, entrevista_id):
        raise erro

    monkeypatch.setenv("DATABASE_URL", "postgresql://u:p@h/db")
    monkeypatch.setattr(script, "gerar_pesquisa", _gerar_pesquisa)
    assert script.main(["--entrevista", "e1"]) == script.EXIT_ERRO
    out = capsys.readouterr()
    assert out.out == "" and trecho in out.err
