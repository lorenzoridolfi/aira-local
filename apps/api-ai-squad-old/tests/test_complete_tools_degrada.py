"""O `complete_tools` da base degrada para `complete()` — e agora DIZ que degradou.

⚠️ Até 2026-08-16 essa degradação era **silenciosa**. Um provider sem suporte a laço de
ferramenta (Anthropic, Stub) recebia o catálogo de dossiês, descartava tudo e chamava
`complete()` sem uma linha de log. No artefato, o resultado é um agente que "não consultou
nada" — indistinguível de um agente que consultou e não achou.

O log nasceu junto com a correção do `python:S1172`, mas não é subproduto dela: a regra
apontou para os quatro parâmetros ignorados, e olhar para eles mostrou que o silêncio era o
defeito de verdade.

Ver `.specs/quick/015-sonar-onda-3-retorno-da-analise/`.
"""

import logging

from llm.provider import LLMProvider


class _SemFerramenta(LLMProvider):
    """Um provider que NÃO sobrescreve `complete_tools` — herda o default que degrada."""

    def __init__(self):
        self.recebeu = None

    def complete(self, system, user, *, temperature=None, max_tokens=None,
                 on_delta=None, on_usage=None, response_format=None):
        self.recebeu = (system, user)
        return "resposta sem ferramenta"


def _despacho(nome, args):  # pragma: no cover - nunca chamado, e é esse o ponto
    raise AssertionError("o dispatch não pode ser chamado no caminho degradado")


def test_degrada_para_complete_sem_levantar():
    """Não levanta `NotImplementedError` de propósito: quem chama já consultou
    `supports_tools()`, e um provider que não suporta tem de produzir TEXTO. A alternativa
    seria a fase inteira cair porque o modelo não sabe abrir dossiê."""
    p = _SemFerramenta()
    saida = p.complete_tools(
        "sistema", "tarefa",
        tools=[{"name": "abrir_dossie"}], dispatch=_despacho,
    )
    assert saida == "resposta sem ferramenta"
    assert p.recebeu == ("sistema", "tarefa")


def test_a_degradacao_deixa_rastro_no_log(caplog):
    """O que este teste protege é o RASTRO, não o texto: sem ele, a diferença entre
    'o agente não quis abrir' e 'o provider não pôde oferecer' some do log."""
    p = _SemFerramenta()
    with caplog.at_level(logging.DEBUG, logger="llm.provider"):
        p.complete_tools(
            "s", "u",
            tools=[{"name": "a"}, {"name": "b"}], dispatch=_despacho,
            max_rounds=4, force_first=True,
        )
    registro = "\n".join(r.getMessage() for r in caplog.records)
    assert "não suporta laço de ferramenta" in registro
    assert "2 ferramenta(s)" in registro
    assert "_SemFerramenta" in registro, "o log tem de dizer QUAL provider degradou"


def test_sem_ferramenta_nenhuma_nao_ha_o_que_avisar(caplog):
    """Chamada sem `tools` não é degradação — é uso normal do caminho de texto, e um
    aviso ali viraria ruído em toda fase sem dossiê."""
    p = _SemFerramenta()
    with caplog.at_level(logging.DEBUG, logger="llm.provider"):
        p.complete_tools("s", "u", tools=[], dispatch=_despacho)
    assert p.recebeu == ("s", "u")
    assert "não suporta laço de ferramenta" not in "\n".join(
        r.getMessage() for r in caplog.records
    )
