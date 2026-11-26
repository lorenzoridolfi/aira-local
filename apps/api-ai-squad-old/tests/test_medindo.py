"""O bloco `medindo()` mede consumo de LLM — e não pode comer a exceção do bloco.

⚠️ ESTES TESTES EXISTEM POR UM DEFEITO REAL, não por métrica. O `finally` de `medindo()`
trazia um `return` seco quando nenhuma rodada tinha sido medida. Num `@contextmanager`
isso é fatal: o `contextlib` injeta a exceção do bloco no gerador, o `return` faz o
gerador RETORNAR em vez de relevantar, e `_GeneratorContextManager.__exit__` devolve
`True` — o `with` engole o erro e o chamador segue como se tivesse dado certo.

A condição `rodadas == 0` é exatamente o caso de falha na PRIMEIRA chamada ao provider
(credencial inválida, conexão recusada, timeout antes da primeira resposta). E `medindo()`
embrulha os quatro pontos onde o motor da v2 fala com o LLM:
`v2/engine/deliverable.py` (síntese), `v2/engine/runner.py` (spawn e round-robin) e
`v2/engine/verification.py` (grounding). Ou seja: o erro que mais importa era o único
que sumia.

`python:S1143` no sonarlab — ver `.specs/features/sonar-api-squad-onda-3/`.
"""

import pytest

from llm.provider import medindo


class ErroDoProvider(RuntimeError):
    """Erro do bloco. Classe própria para o teste não casar com engano."""


def test_excecao_propaga_quando_nada_foi_medido():
    """O caso do defeito: zero rodadas + exceção = exceção COMIDA no código antigo."""
    with pytest.raises(ErroDoProvider):
        with medindo(session="s1", bloco="synthesis"):
            raise ErroDoProvider("provider fora do ar na primeira chamada")


def test_excecao_propaga_quando_houve_rodada(monkeypatch):
    """Com rodada medida a exceção também sobe — e a medição NÃO vira refém do conserto."""
    from v2.engine import timing

    gravados = []
    monkeypatch.setattr(timing, "record", lambda **kw: gravados.append(kw))

    with pytest.raises(ErroDoProvider):
        with medindo(session="s2", bloco="spawn") as alvo:
            alvo["rodadas"] += 1
            alvo["prompt_tokens"] += 30
            raise ErroDoProvider("caiu na segunda rodada")

    assert len(gravados) == 1, "a rodada já medida tem de ser gravada mesmo com erro"
    assert gravados[0]["kind"] == "usage"
    assert gravados[0]["rodadas"] == 1
    assert gravados[0]["prompt_tokens"] == 30
    assert gravados[0]["bloco"] == "spawn"


def test_sem_rodada_e_sem_erro_nao_grava_nada(monkeypatch):
    """O caminho que o `return` protegia: bloco vazio não polui o timing.

    Comportamento IDÊNTICO ao de antes do conserto — é o que garante que a correção não
    trocou um defeito por outro."""
    from v2.engine import timing

    gravados = []
    monkeypatch.setattr(timing, "record", lambda **kw: gravados.append(kw))

    with medindo(session="s3", bloco="orch"):
        pass

    assert gravados == []


def test_alvo_anterior_e_restaurado_apos_erro():
    """Blocos aninhados: o erro do interno não pode deixar o externo apontando para o
    acumulador errado — a restauração vem ANTES da gravação no `finally`."""
    with medindo(session="s4", bloco="externo") as externo:
        with pytest.raises(ErroDoProvider):
            with medindo(session="s4", bloco="interno"):
                raise ErroDoProvider("erro do bloco interno")
        externo["rodadas"] += 1

    assert externo["rodadas"] == 1
