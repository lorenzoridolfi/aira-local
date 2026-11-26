"""Campos locais preservados na troca do `crew_data` — CA-10 / RN-7.

O `crew_data` passou a ser o do `aira-demo-febraban`. Os agentes de lá NÃO declaram
`model:` no frontmatter; os daqui declaram em 15 arquivos, e o parser da v1 lê esse campo
(`src/corpus/parser.py`), que vira coluna em `crew_agents`.

Uma substituição crua apagaria os 15 — e o sintoma só apareceria na PRÓXIMA ingestão do
corpus, longe da mudança que a causou.
"""

from __future__ import annotations

import pathlib

AGENTES = pathlib.Path(__file__).resolve().parents[2] / "crew_data" / "library" / "agents"

# Os 15 arquivos que declaravam `model:` antes da troca, com o valor de cada.
ESPERADO = {
    "analisador-de-padroes.md": "haiku",
    "analista-de-mercado.md": "haiku",
    "antropologo-especulativo.md": "haiku",
    "arquiteto-de-dados-ia.md": "haiku",
    "avaliador-critico.md": "haiku",
    "catalisador-criativo.md": "haiku",
    "cientista-de-sistemas-complexos.md": "haiku",
    "design-thinker.md": "haiku",
    "especialista-de-setor-financeiro.md": "haiku",
    "especialista-de-viabilidade.md": "haiku",
    "estrategista-de-negocio.md": "haiku",
    "expert-em-tecnologia.md": "haiku",
    "ficcionista-especulativo.md": "haiku",
    "gestora-de-risco-e-compliance.md": "haiku",
    "historiador-de-longa-duracao.md": "haiku",
}


def _model_de(caminho: pathlib.Path) -> str | None:
    for linha in caminho.read_text(encoding="utf-8").splitlines():
        if linha.startswith("model:"):
            return linha.split(":", 1)[1].strip()
        if linha.strip() == "---" and linha is not None:
            continue
    return None


def test_os_quinze_agentes_seguem_com_o_campo_model():
    faltando = {
        nome: valor
        for nome, valor in ESPERADO.items()
        if _model_de(AGENTES / nome) != valor
    }
    assert faltando == {}, f"campo `model:` perdido na troca do crew_data: {faltando}"


def test_o_campo_esta_dentro_do_frontmatter():
    """Reaplicar a linha DEPOIS do `---` de fechamento a tornaria corpo do documento: o
    parser não a leria e o teste acima ainda passaria."""
    for nome in ESPERADO:
        linhas = (AGENTES / nome).read_text(encoding="utf-8").splitlines()
        fecha = linhas.index("---", 1)
        onde = next(i for i, l in enumerate(linhas) if l.startswith("model:"))
        assert 0 < onde < fecha, f"{nome}: `model:` fora do frontmatter (linha {onde})"
