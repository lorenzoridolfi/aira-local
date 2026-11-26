"""Cobertura de fluxo da coleta de consumo: uma sessão v2 inteira, com strict ligado.

⚠ POR QUE ESTE ARQUIVO EXISTE, e por que ele é o último da feature. Os outros testes de
`llm_usage` medem cada ponto de chamada por dentro: o `_spawn` publica, o fragmento
publica, o juiz publica. Nenhum deles responde à pergunta que a feature de fato precisa
responder — **a sessão inteira cobra tudo o que gastou?** Um ponto de chamada NOVO, ou um
que perca o escopo num refactor, passa por todos eles e só aparece aqui.

Duas decisões o tornam um instrumento e não um enfeite:

  · **`ThreadPoolExecutor` REAL.** Mockar o executor deixaria a armadilha do design §3.1
    passar batido — a identidade viaja num `threading.local()`, e um `medindo()` aberto
    em volta do `ex.map` compila, roda, não emite erro e mede ZERO. Com o pool de
    verdade, esse erro vira contagem errada.

  · **`config.LLM_USAGE_STRICT`** ligado pela fixture `usage_strict`. Sem ele, um ponto sem
    escopo só perde o evento e a contagem acusa a falta com um número. Com ele, a sessão
    FALHA no ponto — a diferença entre "o total está estranho" e "está aqui".

⚠ O `StubProvider` puro NÃO serve, e isso não é detalhe: ele chama `_emit_usage(on_usage,
None)`, e `usage=None` é o predicado de "não gastou token" (RN-021). Uma sessão inteira
de stub publica ZERO eventos — medido, e é o resultado CERTO. O dublê daqui herda o stub
real (para as perguntas de capacidade que o motor faz ao provider seguirem respondendo
como em produção) e passa a REPORTAR contagem, que é o que um provider de verdade faz.
"""

from __future__ import annotations

import threading

import pytest

from llm import provider as provider_module
from llm.provider import StubProvider
from llm.usage import (
    OP_CHAT,
    OP_GROUNDING,
    OP_ORCHESTRATION,
    OP_QUALITY_GATE,
    OP_ROUND_ROBIN,
    OP_SPAWN,
    OP_STUDIO_EXPERTS,
    OP_SYNTHESIS,
    OP_TRIAGE,
    OP_TRIAGE_V2,
    OPERACOES_CONHECIDAS,
)

_SQUAD = "opportunity-committee"
_SID = "sess-cobertura"
_TENANT = "3f1b6c2a-0000-4000-8000-000000000001"
# Autor da execução (`public.users.id`). A rota o entrega ao worker, que o entrega
# ao runner — aqui ele entra pela construção, que é o que o worker faz (RN-037).
_USER = "7a2d9e40-0000-4000-8000-000000000002"
_DESAFIO = "um desafio para o comitê de oportunidade"

# Contagem POR OPERAÇÃO de uma sessão completa da receita `opportunity-committee` com o
# dublê abaixo. Números literais de propósito: derivá-los das constantes do produto
# (`_SYNTH_RETRIES`, número de amostras do gate) faria o teste CONCORDAR com qualquer
# mudança, inclusive com a que perde um ponto de medição.
#
# O que compõe cada um: 7 fases na receita, com spawn por lente; a condução autônoma
# chama o orquestrador por fase de orquestração; a síntese conta uma vez por FRAGMENTO e
# por TENTATIVA de fragmento; o gate conta uma vez por amostra lida e por releitura.
#
# ⚠ QUANDO ESTE DICIONÁRIO MUDA. Editar a receita muda os números, e é esperado que
# mude: recompute rodando este arquivo com `-s` e a asserção comentada, e confira que o
# delta corresponde à edição. O que ele NÃO pode aceitar em silêncio é um número menor
# sem edição de receita — isso é ponto de medição perdido.
_ESPERADO_NA_SESSAO = {
    OP_SPAWN: 16,
    OP_ORCHESTRATION: 6,
    OP_SYNTHESIS: 28,
    OP_QUALITY_GATE: 4,
}

# Onde cada `operation` da taxonomia é exercitada. A sessão v2 alcança 4 das 10; as
# outras 6 não são alcançáveis pela receita (não há squad em `crew_data/squads` com fase
# `round-robin`, o grounding exige amostras que parseiam, o chat não tem rota v2, e as
# duas triagens e a autoria do Estúdio são rotas HTTP). O teste no fim do arquivo obriga
# a atualizar esta tabela quando a taxonomia crescer — uma `operation` nova sem lugar que
# a exercite é exatamente o defeito que a feature inteira existe para não ter.
_ONDE_CADA_OPERACAO_E_COBERTA = {
    OP_SPAWN: "aqui — sessão completa",
    OP_ORCHESTRATION: "aqui — sessão completa",
    OP_SYNTHESIS: "aqui — sessão completa",
    OP_QUALITY_GATE: "aqui — sessão completa",
    OP_ROUND_ROBIN: "tests/v2/test_llm_usage_runner.py — `_uma_fala` (receita sem fase)",
    OP_CHAT: "tests/v2/test_llm_usage_runner.py — `answer` (sem rota v2)",
    OP_GROUNDING: "tests/v2/test_llm_usage_verification.py — `ground_claims`",
    OP_TRIAGE: "tests/test_llm_usage_triagem.py — POST /squad/triage/suggest",
    OP_TRIAGE_V2: "tests/test_llm_usage_triagem.py — POST /squad/triage/suggest/v2",
    OP_STUDIO_EXPERTS: (
        "tests/test_pg_routes_studio_experts.py — POST "
        "/squad/studio/squads/{slug}/suggest-experts"
    ),
}


class _UsageFalso:
    """Contagem no vocabulário do `chat.completions` — o caminho mais comum."""

    prompt_tokens = 40
    completion_tokens = 10


class _ProviderQueCobra(StubProvider):
    """O `StubProvider` REAL, que passa a reportar consumo.

    Herda em vez de dublar por um motivo concreto: o motor pergunta ao provider se ele
    fala ferramenta e `json_schema` ANTES de escolher o caminho do spawn. Um dublê
    duck-typed devolveria ausência de atributo, não `False`, e a sessão medida aqui não
    seria a que o produto roda (é a mesma razão registrada em
    `test_cancelar_sessao._StubContador`).

    A chamada ao stub vai com `on_usage=None` e a publicação acontece depois, uma vez
    só: sem isso, o trace da sessão receberia DUAS linhas por resposta — a de ausência,
    do stub, e a com contagem, daqui.
    """

    provider_name = "stub"

    def __init__(self) -> None:
        super().__init__()
        self._n = 0
        self._lock = threading.Lock()

    def complete(self, system, user, *, on_usage=None, **kwargs) -> str:
        texto = super().complete(system, user, on_usage=None, **kwargs)
        with self._lock:
            # Sob pool real, `+= 1` sem lock produziria `response_id` repetido — e id
            # repetido é o que o api-app DEDUPLICA. O custo sairia pela metade.
            self._n += 1
            n = self._n
        provider_module._emit_usage(
            on_usage,
            _UsageFalso(),
            provider=self.provider_name,
            model="stub-medido",
            response_id=f"resp-{n}",
        )
        return texto


@pytest.fixture
def sessao(usage_sink_fake, usage_strict):  # noqa: ARG001 — `usage_strict` é efeito
    """Roda UMA sessão v2 completa e devolve `(resultado, sink)`.

    Escopo de função e sessão de verdade: ~2 s de relógio, pagos uma vez por teste deste
    arquivo. Reaproveitar a run entre casos (fixture de módulo) tornaria a ordem de
    coleta parte do resultado — e a lista de eventos é mutável.
    """
    from v2.engine.runner import CrewRunner

    dublê = _ProviderQueCobra()
    runner = CrewRunner(
        provider=dublê,
        synth_provider=dublê,
        # >1 para o pool ser pool. Com 1 worker o `ex.map` roda na thread do chamador e
        # a armadilha do §3.1 ficaria invisível — o escopo de fora "funcionaria".
        max_workers=4,
        tenant_id=_TENANT,
        user_id=_USER,
    )
    resultado = runner.run(squad_slug=_SQUAD, challenge=_DESAFIO, session_id=_SID)
    return resultado, usage_sink_fake


# ── A contagem exata ──────────────────────────────────────────────────────────


def test_a_sessao_completa_cobra_o_esperado_por_operacao(sessao):
    """O teste que barra a regressão: contagem por `operation`, exata.

    Um número MENOR é ponto de medição perdido — a fatura do tenant passa a ficar abaixo
    do que ele consumiu, e nada fica vermelho hoje sem esta asserção. Um número MAIOR é
    publicação dobrada, que o api-app só deduplica quando o `event_key` repete.
    """
    _resultado, sink = sessao

    assert sink.por_operacao() == _ESPERADO_NA_SESSAO


def test_nenhuma_operacao_fora_da_taxonomia(sessao):
    """Um ponto novo que nasça com `operation` inventada viraria linha órfã no ledger:
    custo gravado que nenhuma consulta do api-app agrega, porque ninguém sabe o nome."""
    _resultado, sink = sessao

    fora = {e.operation for e in sink.eventos} - set(OPERACOES_CONHECIDAS)
    assert fora == set()


def test_todo_evento_carrega_o_sid_e_o_tenant_da_sessao(sessao):
    """RN-005/RN-006: o custo da sessão é atribuível a UM tenant e agregável por UM
    `correlation_id`. Um evento com correlation de outra sessão não some — ele soma no
    lugar errado, e é o tipo de erro que só aparece quando alguém contesta a fatura."""
    _resultado, sink = sessao

    assert {e.correlation_id for e in sink.eventos} == {_SID}
    assert {e.tenant_id for e in sink.eventos} == {_TENANT}


def test_todo_evento_da_sessao_carrega_o_autor(sessao):
    """RN-036/RN-037 na CAUDA da sessão, que é onde a propagação costuma vazar.

    Síntese, quality-gate e grounding não recebem a identidade do runner: recebem a que
    `build_deliverable`/`verify_deliverable` derivam com `com_operacao`. Um campo perdido
    ali produziria eventos de fase COM autor e eventos de entregável SEM — meio ledger
    atribuído, que é pior que nenhum, porque a soma por usuário passa a mentir para baixo
    sem nada indicar isso."""
    _resultado, sink = sessao

    assert {e.user_id for e in sink.eventos} == {_USER}


def test_a_sessao_degradada_ainda_cobra_o_que_gastou(sessao):
    """O texto canônico do stub não parseia em toda fase, então esta sessão termina
    `degraded` — e é justamente o caso que interessa afirmar: o token foi gasto no
    provedor, e o ledger não é o lugar de julgar a qualidade do que voltou. Cobrar só a
    sessão perfeita subcontaria exatamente as sessões que mais tentaram."""
    resultado, sink = sessao

    assert resultado.status == "degraded"
    assert len(sink.eventos) == sum(_ESPERADO_NA_SESSAO.values())


# ── O pool é real, e é por isso que o teste vale ──────────────────────────────


def test_os_eventos_vem_de_mais_de_uma_thread(sessao):
    """A prova de que o pool rodou de verdade — e o que dá sentido à contagem acima.

    Se o escopo estivesse aberto em volta do `ex.map` em vez de dentro do callable, as
    threads do pool não veriam identidade nenhuma e a contagem seria zero nas fases
    paralelas. Com `max_workers=1` ou com executor mockado, o mesmo código passaria: o
    `ex.map` rodaria na thread do chamador, que É a dona do escopo de fora.
    """
    _resultado, sink = sessao

    assert len(set(sink.threads)) > 1, "nenhuma fase publicou de dentro do pool"


def test_o_strict_esta_armado_neste_arquivo(usage_sink_fake, usage_strict):  # noqa: ARG001
    """Sem isto, a suíte de fluxo poderia estar rodando sem dente e ninguém notaria.

    Uma chamada FORA de `medindo(usage_id=…)` levanta na cara do teste — é o que
    transforma "um ponto novo esqueceu o escopo" em falha localizada, em vez de num
    número menor no dicionário acima.
    """
    with pytest.raises(RuntimeError, match="usage_scope_missing"):
        _ProviderQueCobra().complete("sistema", "usuário")

    assert usage_sink_fake.eventos == []


def test_a_suite_segue_sem_sink_e_sem_strict_por_default():
    """O strict e a coleta são OPT-IN por fixture, e é o que mantém intocados os testes
    de provider isolado (design §6, guarda 2). Se um dia o default da suíte passar a
    construir sink, este teste é o que avisa — antes de dezenas de arquivos começarem a
    medir outra coisa sem ninguém tocar neles.

    ⚠ O que garante o `None` MUDOU, e é o ponto. Antes era `CREW_LLM_USAGE_ENABLED=false`
    no `_TEST_ENV`; a env não existe mais, e o que segura o sink desconstruído é a suíte
    nunca chamar `init_usage_sink` fora dos arquivos que o exercitam de propósito. Se
    alguém construir um sink em fixture `autouse`, é aqui que aparece.
    """
    from llm import provider as pm

    assert pm.config.LLM_USAGE_STRICT is False
    assert pm.get_usage_sink() is None


# ── A taxonomia inteira tem dono ──────────────────────────────────────────────


def test_toda_operacao_conhecida_tem_um_lugar_que_a_exercita():
    """A tabela acima é a resposta a "todas as operações estão cobertas?".

    Comparação nos DOIS sentidos: uma `operation` nova na taxonomia sem lugar que a
    exercite falha aqui, e um nome que saia da taxonomia deixa a tabela mentindo. É o
    mesmo raciocínio de `test_llm_usage_payload::test_as_nove_operacoes_estao_declaradas`,
    um nível acima — lá é a declaração, aqui é o exercício.
    """
    assert set(_ONDE_CADA_OPERACAO_E_COBERTA) == set(OPERACOES_CONHECIDAS)
