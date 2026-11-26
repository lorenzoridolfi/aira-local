"""Os readouts do corpus renderizam de verdade no env Jinja da v1.

Este módulo existe por causa de um defeito que a suíte inteira deixou passar. A troca do
`crew_data` pelo corpus do `aira-demo-febraban` (T3 de `.specs/features/squad-endpoints-v2/`)
trouxe um `readout-opportunity-committee.html` que usa os filtros `clean_refs` e
`committee_order`. O `_jinja_env` daqui não registrava filtro nenhum.

O resultado NÃO foi erro. Foi o `_renderizar` cair no seu fail-soft e devolver `None`, o
que faz o motor trocar o entregável HTML por markdown — **em silêncio**, com um `WARNING`
no log como único sinal e a resposta da API sem nenhuma marca de que o readout degradou.

Nada na suíte olhava para isso: os testes de corpus conferem PARSE (o template está lá, é
legível, tem contexto companheiro) e os testes de motor conferem que a sessão termina. Um
template que parseia mas não renderiza passa entre os dois.

⚠ A régua aqui é `is not None`, e é ela que vale: `_renderizar` engole QUALQUER exceção do
Jinja — filtro ausente, `{% include %}` quebrado, macro renomeada. Testar o HTML de saída
seria fixar aparência; testar que ele existe é fixar a capacidade de render, que é o que
degradava calado.
"""

from __future__ import annotations

import os

import pytest

import config
import corpus_files
from engine.deliverable import _renderizar

_ARTEFATOS = os.path.join("library", "visual-artifacts")


def _readouts() -> list[str]:
    """Caminhos relativos dos readouts do corpus, como a receita os declara."""
    pasta = os.path.join(config.CREW_SKILL_DIR, _ARTEFATOS)
    return [
        "/".join(("library", "visual-artifacts", nome))
        for nome in sorted(os.listdir(pasta))
        if nome.startswith("readout-") and nome.endswith(".html")
    ]


def test_o_corpus_tem_readouts_para_conferir():
    """Guarda do parametrize: uma lista vazia deixaria os testes abaixo verdes sem
    renderizar nada — o modo de falha silencioso que este módulo existe para impedir."""
    assert len(_readouts()) == 7


@pytest.mark.parametrize("rel", _readouts(), ids=os.path.basename)
def test_readout_do_corpus_renderiza_no_env_da_v1(rel):
    """Render real: template + partials + o contexto companheiro (`.context.json`).

    `context_schema` é o exemplo que acompanha o readout no corpus — a mesma forma que a
    síntese produz, e por isso o substituto honesto do JSON do LLM."""
    bundle = corpus_files.load_visual_bundle(rel)
    assert bundle is not None, f"{rel} não montou bundle"
    assert bundle.context_schema, f"{rel} sem contexto companheiro"

    html = _renderizar(bundle, bundle.context_schema, rel)

    assert html is not None, (
        f"{rel} não renderizou — ver o WARNING 'render do template falhou' no log. "
        "Filtro que o template usa e o env não registra é a causa mais provável; "
        "registre-o em `engine.deliverable._jinja_env`."
    )
    assert "<" in html and html.strip()


def test_filtros_do_corpus_estao_registrados_no_env():
    """Nomeia os filtros, para o diagnóstico não depender de ler log de render.

    Quando o teste acima cai por filtro ausente, a mensagem do Jinja diz o nome — mas só
    no WARNING que o fail-soft engole. Este aqui falha citando o filtro direto."""
    from engine.deliverable import _jinja_env

    class _Vazio:
        templates: dict = {}
        entry = ""

    filtros = _jinja_env(_Vazio()).filters
    assert "clean_refs" in filtros
    assert "committee_order" in filtros
