"""Unit da reconciliação de contagem em GeradorPersonas._gerar_perfis_basicos.

Fake do LLM (via camada._llm.structured) devolve lotes de tamanho controlado por
uma fila; verifica exato/trunca/top-up/PersonaCountError. Async.
"""

from types import SimpleNamespace

import pytest

from personas_sinteticas_quali.application.geracao.gerador_personas import (
    GeradorPersonas,
    PersonaCountError,
)

_DEMOGRAFIA = {
    "nome_completo": "Fulano Silva",
    "genero": "Masculino",
    "idade": 35,
    "cidade": "Curitiba",
    "estado": "PR",
    "bairro": "Centro",
    "profissao": "Analista",
    "cargo": "",
    "escolaridade": "Superior completo",
    "classe_social": "B2",
    "renda_familiar": "R$ 6.000",
    "estado_civil": "Casado",
    "tem_filhos": True,
    "numero_filhos": 1,
}


def _fake_persona(i):
    demo = dict(_DEMOGRAFIA)
    demo["nome_completo"] = f"Persona {i}"
    return SimpleNamespace(
        demografia=SimpleNamespace(model_dump=lambda d=demo: dict(d)),
        narrativa=SimpleNamespace(
            frase_axioma="Axioma.", descricao="Desc.", ganhos=[], dores=[], necessidades=[]
        ),
        atributos_comportamentais=[],
        b2b=SimpleNamespace(model_dump=lambda: {}),
    )


class _FakeCamada:
    """Dublê de CamadaPsicografica com apenas ._llm.structured controlado."""

    def __init__(self, counts):
        self._counts = list(counts)
        self.calls = 0
        self._llm = SimpleNamespace(structured=self._structured)

    async def _structured(self, *, messages, response_model, temperature=None):
        self.calls += 1
        n = self._counts.pop(0) if self._counts else 0
        return SimpleNamespace(personas=[_fake_persona(i) for i in range(n)])


def _gerador(counts):
    return GeradorPersonas(_FakeCamada(counts))


_ATTR = {"tipo_publico": "B2C"}


async def test_exato_uma_chamada():
    g = _gerador([3])
    perfis = await g._gerar_perfis_basicos(3, atributos=dict(_ATTR))
    assert len(perfis) == 3
    assert g.camada.calls == 1


async def test_trunca_excesso():
    g = _gerador([5])
    perfis = await g._gerar_perfis_basicos(3, atributos=dict(_ATTR))
    assert len(perfis) == 3
    assert g.camada.calls == 1


async def test_topup_completa_faltantes():
    g = _gerador([1, 1, 1])  # 1 + top-ups até 3
    perfis = await g._gerar_perfis_basicos(3, atributos=dict(_ATTR))
    assert len(perfis) == 3
    assert g.camada.calls == 3


async def test_persona_count_error_ao_esgotar():
    g = _gerador([1, 0, 0, 0])  # nunca atinge 3
    with pytest.raises(PersonaCountError):
        await g._gerar_perfis_basicos(3, atributos=dict(_ATTR))
