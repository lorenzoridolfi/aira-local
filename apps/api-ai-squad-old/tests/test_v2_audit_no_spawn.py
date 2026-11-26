"""Caracterização da auditoria de spawn do `CrewRunner` da v2.

⚠️ ESTES TESTES EXISTEM POR UM DEFEITO REAL, E ELE DERRUBAVA A SESSÃO INTEIRA.

Quando a T5.12 da onda 3 decompôs `_spawn` (a closure `one`, de 247 linhas, virou seis
métodos), o registro de auditoria foi para `_registra_a_lente` — e duas variáveis do
escopo original ficaram para trás:

    phase_mode=prim.mode,
    word_cap=self._phase_word_cap(prim, units, phase),

`prim` e `units` não são parâmetros do método nem globais do módulo, então viram
`NameError`. E como o bloco está dentro de `if audit.enabled():`, o defeito é invisível
com a captura desligada — que é o default e é como a suíte inteira roda.

Com a captura LIGADA, a exceção sobe por `_spawn` → `_run_phase` → `_executa_fase` →
`run`: não é um registro de auditoria que se perde, é a execução do time que morre na
primeira fase com lente.

O Sonar publica `bugs = 0` para este arquivo. Ele não faz análise de fluxo de nomes.

Ver `.specs/features/sonar-api-squad-onda-4/` (SQ4-03).
"""

import pytest

from llm.provider import StubProvider
from v2.engine import audit
from v2.engine.runner import CrewRunner

SQUAD = "opportunity-committee"


@pytest.fixture
def audit_ligado(tmp_path, monkeypatch):
    """Liga a captura e aponta a raiz para o `tmp_path` do teste.

    ⚠️ É `v2.config`, NÃO `config` — os dois motores têm módulos de configuração
    separados com os mesmos nomes de constante. Mesmo padrão de
    `test_v2_audit_e_cancel.py::audit_ligado`.
    """
    from v2 import config as v2config

    monkeypatch.setattr(v2config, "AUDIT_LOG", True)
    monkeypatch.setattr(v2config, "AUDIT_LOG_DIR", str(tmp_path))
    return tmp_path


@pytest.fixture(autouse=True)
def _corpus_offline(corpus_do_disco):
    """Corpus de ARQUIVO: aqui se testa o MOTOR, não a origem do corpus."""


def _roda(session_id):
    runner = CrewRunner(provider=StubProvider(), max_workers=2)
    return runner.run(squad_slug=SQUAD, challenge="Reduzir o desperdício",
                      session_id=session_id)


def test_sessao_com_auditoria_ligada_roda_ate_o_fim(audit_ligado):
    """RED antes da correção: `NameError: name 'prim' is not defined`, em
    `runner.py:2243`, propagado até `run()` — a sessão não produz artefato nenhum."""
    resultado = _roda("t-audit-spawn")
    assert resultado.artifacts, "a sessão morreu antes de produzir artefatos"
    assert resultado.artifacts[-1].primitive == "synthesis"


def test_o_evento_de_spawn_registra_o_modo_e_o_teto_VINDOS_da_primitiva(
    audit_ligado, monkeypatch,
):
    """Não basta não levantar: um `_registra_a_lente` que gravasse `phase_mode=None`
    também passaria no teste acima. Estes dois campos são a ÚNICA razão de o método
    precisar de `prim` e `units` — se vierem vazios, o defeito só mudou de forma.

    ⚠️ **Por que a primitiva é INJETADA e não lida do disco.** Não existe
    `crew_data/engine/session-primitives/` neste checkout — o corpus que a popula vive
    no banco (ver `CREW_CORPUS_SOURCE`). `load_primitive` é fail-soft por desenho e
    devolve `Primitive(slug=…)` vazia, então `prim.mode` é `''` para TODA fase e
    `budget_per_unit` é `0`. Um teste que comparasse o registro com o que o loader
    devolve compararia `''` com `''` e passaria com o encanamento rompido — que é
    exatamente o defeito que este arquivo existe para pegar.

    Injetando uma primitiva com valores conhecidos, o que se afirma é o caminho:
    `prim` e `units` saem do escopo do spawn e chegam ao registro de auditoria.
    """
    from v2.engine import runner
    from v2.engine.models import Primitive

    PRIMITIVA = Primitive(slug="sonda", mode="divergence", record_unit="ideia",
                          budget_per_unit=137)
    monkeypatch.setattr(runner.loader, "load_primitive", lambda slug: PRIMITIVA)

    _roda("t-audit-campos")
    spawns = [e for e in audit.read("t-audit-campos") if e.get("kind") == "spawn"]
    assert spawns, "nenhum evento de spawn foi capturado"
    for evento in spawns:
        assert evento.get("phase_mode") == "divergence", (
            f"phase_mode não veio da primitiva no spawn de {evento.get('agent')}: "
            f"{evento.get('phase_mode')!r}"
        )
        assert isinstance(evento.get("word_cap"), int) and evento["word_cap"] > 0, (
            f"word_cap inválido no spawn de {evento.get('agent')}: "
            f"{evento.get('word_cap')!r}"
        )


def test_o_word_cap_registrado_e_o_MESMO_que_o_motor_calcula(audit_ligado, monkeypatch):
    """A contraprova do segundo campo: `word_cap` tem de ser o que
    `_phase_word_cap(prim, units, phase)` devolve, não um default qualquer que
    satisfaça "é int e é positivo".

    O `budget_per_unit=137` da primitiva injetada é primo e improvável — se o número
    registrado derivar dele, o `prim` chegou ao cálculo; se for o teto global
    (`CREW_SPAWN_WORD_CAP`), não chegou.
    """
    from v2.engine import runner
    from v2.engine.models import Primitive

    PRIMITIVA = Primitive(slug="sonda", mode="divergence", record_unit="ideia",
                          budget_per_unit=137)
    monkeypatch.setattr(runner.loader, "load_primitive", lambda slug: PRIMITIVA)

    vistos: list[int] = []
    original = runner.CrewRunner._phase_word_cap

    def espiao(self, prim, units, phase=None):
        valor = original(self, prim, units, phase)
        vistos.append(valor)
        return valor

    monkeypatch.setattr(runner.CrewRunner, "_phase_word_cap", espiao)

    _roda("t-audit-wordcap")
    spawns = [e for e in audit.read("t-audit-wordcap") if e.get("kind") == "spawn"]
    assert spawns and vistos, "sem spawn ou sem cálculo de teto"
    registrados = {e["word_cap"] for e in spawns}
    assert registrados <= set(vistos), (
        f"a auditoria registrou tetos que o motor nunca calculou: "
        f"{registrados - set(vistos)}"
    )
