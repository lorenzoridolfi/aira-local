"""O `llm/provider.py` da v1 como SUPERCONJUNTO — o que o motor da v2 precisa.

Havia dois providers lendo as MESMAS envs `CREW_*`: duas construções de client, dois
tratamentos de erro e dois lugares por onde a credencial entra, sem nada que garantisse que
seguiriam concordando. O da v2 foi eliminado e o que ele tinha a mais entrou aqui.

⚠ A REGRESSÃO QUE ESTE ARQUIVO EXISTE PARA PEGAR não é a capacidade nova funcionar: é a
ANTIGA continuar idêntica. Todo parâmetro acrescentado é keyword-only com default que
reproduz o corpo de requisição anterior — um `tools=None` que virasse `"tools": None` no
JSON quebraria servidores compat locais (a mesma armadilha do `max_completion_tokens`), e o
sintoma seria 400 em produção, não teste vermelho.
"""

from __future__ import annotations

import pytest

from llm.provider import (
    NO_DASH_RULE,
    OpenAICompatProvider,
    ProviderUnavailable,
    StubProvider,
    is_terminal_provider_error,
    medindo,
    raise_if_terminal,
)


class _Msg:
    def __init__(self, content="", tool_calls=None):
        self.content = content
        self.tool_calls = tool_calls


class _Chamada:
    """Uma tool_call no formato do SDK OpenAI."""

    def __init__(self, id_, nome, args):
        self.id = id_
        self.function = type("F", (), {"name": nome, "arguments": args})()


class _Resp:
    def __init__(self, msg, usage=None):
        self.choices = [type("C", (), {"message": msg})()]
        self.usage = usage


class _ClienteFake:
    """Cliente OpenAI-compat de mentira: guarda os kwargs e devolve o roteiro."""

    def __init__(self, roteiro):
        self.roteiro = list(roteiro)
        self.chamadas: list[dict] = []
        self.chat = type("Chat", (), {"completions": self})()

    def create(self, **kwargs):
        self.chamadas.append(kwargs)
        if not self.roteiro:
            return _Resp(_Msg("fim"))
        item = self.roteiro.pop(0)
        if isinstance(item, Exception):
            raise item
        return item


def _provider(roteiro=()):
    cliente = _ClienteFake(roteiro)
    p = OpenAICompatProvider(cliente, "modelo-x", temperature=0.5, max_tokens=100)
    return p, cliente


# ── o que NÃO pode mudar ─────────────────────────────────────────────────────

def test_sem_os_campos_novos_o_corpo_da_requisicao_e_o_de_antes():
    """O guard central: um `complete()` como a v1 sempre o chamou não pode ganhar chave
    nenhuma. Servidor compat local quebra com campo desconhecido."""
    p, cliente = _provider([_Resp(_Msg("oi"))])

    p.complete("s", "u")

    kwargs = cliente.chamadas[0]
    assert set(kwargs) == {"model", "messages", "temperature", "max_tokens"}
    for proibido in ("tools", "tool_choice", "response_format"):
        assert proibido not in kwargs


def test_response_format_so_entra_quando_pedido():
    p, cliente = _provider([_Resp(_Msg("{}")), _Resp(_Msg("{}"))])
    rf = {"type": "json_schema", "json_schema": {"name": "v"}}

    p.complete("s", "u")
    p.complete("s", "u", response_format=rf)

    assert "response_format" not in cliente.chamadas[0]
    assert cliente.chamadas[1]["response_format"] == rf


# ── capacidades anunciadas ───────────────────────────────────────────────────

def test_quem_suporta_anuncia_e_quem_nao_suporta_nega():
    """O chamador NUNCA assume: quem não anuncia segue no caminho de pré-injeção, sem
    perder material."""
    p, _ = _provider()
    assert p.supports_tools() and p.supports_json_schema()
    assert not StubProvider().supports_tools()
    assert not StubProvider().supports_json_schema()


def test_provider_sem_tools_degrada_para_complete_em_vez_de_levantar():
    """Um `NotImplementedError` aqui derrubaria a fase inteira porque o modelo não sabe
    abrir dossiê — o que não é motivo para perder a lente."""
    texto = StubProvider().complete_tools(
        "sistema", "usuário", tools=[{"x": 1}], dispatch=lambda *a: "nunca chamado",
    )
    assert "[STUB]" in texto


def test_todo_provider_expoe_sem_fallback():
    """O motor da v2 lê o atributo para registrar degradação; um `getattr` com default
    espalhado pelos call sites esconderia a ausência em vez de declará-la."""
    assert StubProvider().sem_fallback == ""
    assert _provider()[0].sem_fallback == ""


# ── laço de ferramenta ───────────────────────────────────────────────────────

def test_o_laco_entrega_a_ferramenta_e_devolve_a_resposta_final():
    chamada = _Chamada("c1", "abrir_dossie", '{"ref": "setor-financeiro/pme.md"}')
    p, cliente = _provider([
        _Resp(_Msg("", [chamada])),      # 1ª rodada: o modelo pede
        _Resp(_Msg("resposta final")),   # 2ª: responde com o material
    ])
    entregues = []

    texto = p.complete_tools(
        "s", "u", tools=[{"type": "function"}],
        dispatch=lambda nome, args: entregues.append((nome, args)) or "CONTEÚDO",
    )

    assert texto == "resposta final"
    assert entregues == [("abrir_dossie", '{"ref": "setor-financeiro/pme.md"}')]
    # A 2ª rodada reenviou a conversa com o resultado da ferramenta.
    papeis = [m["role"] for m in cliente.chamadas[1]["messages"]]
    assert papeis == ["system", "user", "assistant", "tool"]
    assert cliente.chamadas[1]["messages"][-1]["content"] == "CONTEÚDO"


def test_force_first_exige_ferramenta_na_primeira_rodada():
    p, cliente = _provider([_Resp(_Msg("direto"))])

    p.complete_tools("s", "u", tools=[{}], dispatch=lambda *a: "", force_first=True)

    assert cliente.chamadas[0]["tool_choice"] == "required"


def test_provider_que_recusa_tool_choice_cai_no_modo_livre():
    """É o guard silencioso de maior impacto em QUALIDADE: sem `force_first` o modelo fraco
    responde sem abrir nada e a lente sai com menos material que a pré-injeção dava."""
    p, cliente = _provider([
        Exception("400: unknown parameter tool_choice"),
        _Resp(_Msg("resposta")),
    ])

    texto = p.complete_tools("s", "u", tools=[{}], dispatch=lambda *a: "", force_first=True)

    assert texto == "resposta"
    assert cliente.chamadas[0]["tool_choice"] == "required"
    assert "tool_choice" not in cliente.chamadas[1]


def test_erro_que_nao_e_de_tool_choice_propaga():
    """Repetir a chamada por causa de um 401 gastaria uma segunda para falhar igual."""
    p, _ = _provider([Exception("401 unauthorized")])

    with pytest.raises(Exception, match="401"):
        p.complete_tools("s", "u", tools=[{}], dispatch=lambda *a: "", force_first=True)


def test_rodadas_esgotadas_fecham_sem_ferramenta_para_a_fase_nao_sair_vazia():
    pedido = _Resp(_Msg("", [_Chamada("c", "f", "{}")]))
    p, cliente = _provider([pedido, pedido, _Resp(_Msg("fechamento"))])

    texto = p.complete_tools(
        "s", "u", tools=[{}], dispatch=lambda *a: "x", max_rounds=2,
    )

    assert texto == "fechamento"
    assert "tools" not in cliente.chamadas[-1], "a chamada de fechamento não pede ferramenta"


# ── erro terminal ────────────────────────────────────────────────────────────

@pytest.mark.parametrize("msg", [
    "Error code: 429 - insufficient_quota",
    "billing_hard_limit_reached",
    "invalid_api_key: chave revogada",
])
def test_falha_que_repetir_nao_resolve_e_terminal(msg):
    assert is_terminal_provider_error(RuntimeError(msg))


def test_falha_transitoria_nao_e_terminal():
    assert not is_terminal_provider_error(TimeoutError("read timeout"))


def test_status_401_e_terminal_mesmo_sem_marcador_no_texto():
    exc = RuntimeError("algo deu errado")
    exc.status_code = 401
    assert is_terminal_provider_error(exc)


def test_raise_if_terminal_converte_e_deixa_subir():
    with pytest.raises(ProviderUnavailable, match="fase 3"):
        raise_if_terminal(RuntimeError("insufficient_quota"), onde="fase 3")


def test_raise_if_terminal_e_no_op_para_falha_comum():
    """O fail-soft do chamador continua valendo: uma lente que caiu não derruba a fase."""
    assert raise_if_terminal(ValueError("json inválido"), onde="fase 3") is None


# ── medição por bloco ────────────────────────────────────────────────────────

def test_medindo_acumula_o_usage_das_chamadas_do_bloco():
    usage = type("U", (), {"prompt_tokens": 10, "completion_tokens": 4})()
    p, _ = _provider([_Resp(_Msg("a"), usage), _Resp(_Msg("b"), usage)])

    with medindo(bloco="spawn") as m:
        p.complete("s", "u")
        p.complete("s", "u")

    assert m == {"rodadas": 2, "prompt_tokens": 20, "completion_tokens": 8}


def test_fora_do_bloco_a_medicao_e_no_op():
    """Toda chamada da v1 passa por aqui sem bloco aberto: não pode custar nada nem
    levantar."""
    usage = type("U", (), {"prompt_tokens": 10, "completion_tokens": 4})()
    p, _ = _provider([_Resp(_Msg("a"), usage)])

    assert p.complete("s", "u") == "a"


def test_no_dash_rule_existe_e_fala_de_travessao():
    assert "travessão" in NO_DASH_RULE
