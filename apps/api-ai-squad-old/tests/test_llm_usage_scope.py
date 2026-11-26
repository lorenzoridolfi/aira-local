"""Escopo de medição remota: a identidade que `medindo()` guarda no thread-local.

⚠ POR QUE ESTE ARQUIVO EXISTE, e por que ele fala tanto de THREAD. O `threading.local()`
do `medindo()` é o mecanismo que carrega "de quem é esta conta" até o `_emit_usage`, e
ele **não atravessa `ThreadPoolExecutor`**. Um `with medindo(usage_id=…)` aberto em volta
de um `ex.map(...)` compila, roda, não emite erro e mede ZERO — é o mesmo bug que a
docstring de `_spawn` (`runner.py:2372-2379`) já descreve para o timing local. Os testes
com pool REAL abaixo existem para que esse erro apareça como teste vermelho, e não como
um ledger com metade das sessões faltando.

O segundo grupo de casos é sobre RESTAURAÇÃO. O `finally` de `medindo()` já tinha um
defeito histórico (`python:S1143`, ver `test_medindo.py`), e a identidade acabou de
entrar no mesmo `finally`. Um bloco que não restaura deixa a thread do pool — que é
REUTILIZADA para o próximo fragmento — publicando na identidade de uma sessão anterior.
Isso não falha: só atribui o custo ao cliente errado.
"""

from __future__ import annotations

import logging
from concurrent.futures import ThreadPoolExecutor

import pytest

from llm import provider as provider_module
from llm.provider import medindo
from llm.usage import OP_SPAWN, OP_SYNTHESIS, UsageIdentity

_TENANT = "3f1b6c2a-0000-4000-8000-000000000001"


def _ident(operation: str = OP_SPAWN, correlation: str = "sid-1") -> UsageIdentity:
    return UsageIdentity(tenant_id=_TENANT, correlation_id=correlation, operation=operation)


def _identidade_ativa() -> UsageIdentity | None:
    """O que `_emit_usage` vai ler nesta thread."""
    return getattr(provider_module._medicao, "identidade", None)


class ErroDoBloco(RuntimeError):
    """Erro próprio, para o teste não casar com engano."""


# ── A identidade fica visível dentro, e só dentro ─────────────────────────────


def test_identidade_visivel_dentro_do_bloco():
    ident = _ident()
    with medindo(usage_id=ident, session="s1", bloco="spawn"):
        assert _identidade_ativa() is ident


def test_identidade_ausente_fora_do_bloco():
    with medindo(usage_id=_ident(), session="s1", bloco="spawn"):
        pass
    assert _identidade_ativa() is None


def test_bloco_sem_usage_id_nao_tem_identidade():
    """O comportamento de todo call site da v1 e de todo teste unitário de provider:
    `medindo()` sem identidade mede local e não publica nada."""
    with medindo(session="s1", bloco="spawn"):
        assert _identidade_ativa() is None


def test_usage_id_aceita_forma_posicional():
    """Posicional-ou-nomeado, e ANTES do `**contexto`. Nenhum call site atual usa a forma
    posicional, mas a assinatura a permite — e um `medindo(ident)` que caísse dentro do
    `**contexto` viraria a chave de timing `usage_id`, publicando nada e poluindo o
    evento local."""
    ident = _ident()
    with medindo(ident, session="s1"):
        assert _identidade_ativa() is ident


# ── Restauração: o caso que atribui custo ao cliente errado ───────────────────


def test_identidade_restaurada_em_bloco_aninhado():
    externa = _ident(OP_SPAWN, "sid-externa")
    interna = _ident(OP_SYNTHESIS, "sid-interna")

    with medindo(usage_id=externa, session="s1", bloco="externo"):
        assert _identidade_ativa() is externa
        with medindo(usage_id=interna, session="s1", bloco="interno"):
            assert _identidade_ativa() is interna
        assert _identidade_ativa() is externa, "o bloco externo herdou a identidade interna"

    assert _identidade_ativa() is None


def test_identidade_restaurada_quando_o_bloco_interno_levanta():
    """A thread do pool é REUTILIZADA. Sem restauração no `finally`, o próximo fragmento
    publicaria na identidade da sessão que acabou de falhar."""
    externa = _ident(OP_SPAWN, "sid-externa")

    with medindo(usage_id=externa, session="s1", bloco="externo"):
        with pytest.raises(ErroDoBloco):
            with medindo(usage_id=_ident(OP_SYNTHESIS, "sid-interna"), bloco="interno"):
                raise ErroDoBloco("provider fora do ar")
        assert _identidade_ativa() is externa


def test_identidade_limpa_quando_o_bloco_externo_levanta():
    with pytest.raises(ErroDoBloco):
        with medindo(usage_id=_ident(), session="s1"):
            raise ErroDoBloco("caiu na primeira chamada")

    assert _identidade_ativa() is None


def test_bloco_interno_sem_usage_id_NAO_herda_a_identidade_externa():
    """⚠ Decisão de design, não acidente: `None` LIMPA, não herda.

    Herdar atribuiria o custo do bloco interno à `operation` do externo — e cegaria o
    strict mode, que existe justamente para achar chamada LLM sem escopo. É a mesma
    regra do `alvo`, que também é sempre substituído por um acumulador novo: um bloco
    interno não soma no timing do externo."""
    externa = _ident()

    with medindo(usage_id=externa, session="s1", bloco="externo"):
        with medindo(session="s1", bloco="interno"):
            assert _identidade_ativa() is None
        assert _identidade_ativa() is externa


# ── O evento LOCAL não muda (RN-002) ──────────────────────────────────────────


def test_usage_id_nao_vaza_para_o_timing(monkeypatch):
    """O `timing.record(kind="usage", …)` é lido por scripts de análise que esperam o
    conjunto de chaves de hoje. Um `tenant_id` a mais ali não quebra teste nenhum — só
    muda o significado de um arquivo que já tem histórico."""
    from v2.engine import timing

    gravados: list[dict] = []
    monkeypatch.setattr(timing, "record", lambda **kw: gravados.append(kw))

    with medindo(usage_id=_ident(), session="s9", bloco="spawn") as alvo:
        alvo["rodadas"] += 1
        alvo["prompt_tokens"] += 30

    assert len(gravados) == 1
    assert "usage_id" not in gravados[0]
    assert "tenant_id" not in gravados[0]
    assert "correlation_id" not in gravados[0]
    assert "operation" not in gravados[0]
    assert set(gravados[0]) == {
        "kind",
        "session",
        "bloco",
        "rodadas",
        "prompt_tokens",
        "completion_tokens",
    }


def test_bloco_vazio_com_identidade_continua_sem_gravar_timing(monkeypatch):
    """A regra de `rodadas == 0` não muda: bloco vazio não polui o timing, com ou sem
    identidade."""
    from v2.engine import timing

    gravados: list[dict] = []
    monkeypatch.setattr(timing, "record", lambda **kw: gravados.append(kw))

    with medindo(usage_id=_ident(), session="s9", bloco="spawn"):
        pass

    assert gravados == []


def test_excecao_do_bloco_continua_propagando_com_identidade():
    """A armadilha do `@contextmanager` (`python:S1143`) segue fechada: a identidade
    entrou no MESMO `finally` que já tinha o defeito histórico."""
    with pytest.raises(ErroDoBloco):
        with medindo(usage_id=_ident(), session="s1", bloco="spawn"):
            raise ErroDoBloco("não pode ser comida")


# ── Threads: a armadilha central do design (§3.1) ─────────────────────────────


def test_identidade_NAO_atravessa_o_threadpool():
    """⚠ O teste que documenta a armadilha, e o motivo de todo call site da Fase 2 abrir
    o bloco DENTRO do callable submetido.

    Um `with medindo(usage_id=…)` em volta de um `ex.map(...)` compila, roda, não emite
    erro e mede ZERO — porque o `threading.local()` da worker thread é outro objeto. Se
    este teste algum dia passar a ver a identidade dentro do worker, o mecanismo mudou e
    a orientação de todos os call sites precisa ser revista.
    """
    vistas: list = []

    with medindo(usage_id=_ident(), session="s1", bloco="fora_do_pool"):
        with ThreadPoolExecutor(max_workers=2) as ex:
            list(ex.map(lambda _i: vistas.append(_identidade_ativa()), range(4)))

    assert vistas == [None, None, None, None], (
        "a identidade atravessou o pool — o design de propagação por parâmetro explícito "
        "assume que ela NÃO atravessa"
    )


def test_identidade_aberta_DENTRO_do_callable_e_por_thread():
    """A forma correta, e a que os call sites da Fase 2 usam: o bloco é aberto dentro do
    callable submetido. Cada worker tem a sua, sem vazar para as vizinhas."""
    ident_por_indice = {i: _ident(OP_SPAWN, f"sid-{i}") for i in range(4)}
    vistas: dict[int, UsageIdentity | None] = {}

    def _um_membro(i: int) -> None:
        with medindo(usage_id=ident_por_indice[i], session=f"sid-{i}", bloco="spawn"):
            vistas[i] = _identidade_ativa()

    with ThreadPoolExecutor(max_workers=2) as ex:
        list(ex.map(_um_membro, range(4)))

    assert vistas == ident_por_indice


def test_thread_reutilizada_nao_carrega_identidade_da_anterior():
    """`max_workers=1` força a MESMA thread a rodar os quatro blocos — o cenário real do
    pool de fragmentos do entregável. Sem a restauração no `finally`, o fragmento N+1
    publicaria na identidade do fragmento N."""
    antes: list = []

    def _um_fragmento(i: int) -> None:
        antes.append(_identidade_ativa())
        with medindo(usage_id=_ident(OP_SYNTHESIS, f"sid-{i}"), bloco="synthesis"):
            pass

    with ThreadPoolExecutor(max_workers=1) as ex:
        list(ex.map(_um_fragmento, range(4)))

    assert antes == [None, None, None, None], "identidade sobreviveu ao bloco anterior"


# ═══════════════════════════════════════════════════════════════════════════════
# T6 — `_emit_usage`: montagem, enfileiramento e cobrança do escopo
# ═══════════════════════════════════════════════════════════════════════════════
#
# ⚠ A ordem das três etapas é normativa (RN-003): acumular → enfileirar → `on_usage`.
# A telemetria local que JÁ EXISTIA não pode passar a depender de a nova funcionar, e é
# por isso que vários casos abaixo verificam o que acontece com o timing e com o trace
# quando a publicação falha — não só o caminho feliz.
#
# As fixtures de estado entram por `@pytest.mark.usefixtures` quando o teste não usa o
# valor delas. É a forma idiomática do pytest para fixture de efeito colateral, e evita
# o `ARG001` que o ruff (corretamente) aponta num parâmetro que ninguém lê.


class _UsageFalso:
    """Contagem no vocabulário do `chat.completions` da OpenAI.

    `None` num campo o OMITE do objeto, em vez de o pôr como nulo — é assim que um
    provider que não reporta a contagem se comporta de verdade.
    """

    def __init__(self, prompt_tokens=100, completion_tokens=30):
        if prompt_tokens is not None:
            self.prompt_tokens = prompt_tokens
        if completion_tokens is not None:
            self.completion_tokens = completion_tokens


class _SinkFalso:
    """Coletor em memória. Não faz rede, não tem thread."""

    def __init__(self, ao_enfileirar=None):
        self.eventos: list = []
        self._ao_enfileirar = ao_enfileirar

    def enqueue(self, evento) -> None:
        if self._ao_enfileirar is not None:
            self._ao_enfileirar()
        self.eventos.append(evento)


@pytest.fixture(autouse=True)
def _strict_desligado_por_default(monkeypatch):
    """`LLM_USAGE_STRICT=False` em todo teste deste arquivo, salvo opt-in explícito.

    ⚠ AUTOUSE, e a razão é de ORDEM, não de conveniência. O pytest instancia as fixtures
    autouse ANTES das pedidas por parâmetro ou por `usefixtures` no mesmo escopo — então
    a fixture `strict` abaixo sempre vence esta, qualquer que seja a forma de pedi-la.
    A primeira versão deste arquivo punha o `False` dentro da fixture `sink` e pedia
    `strict` por `usefixtures`: como `usefixtures` roda ANTES dos parâmetros, o `sink`
    desfazia o `strict` e dois testes de "levanta sob strict" passavam por não levantar.
    Verde por motivo errado é pior que vermelho.

    Explícito mesmo sendo hoje o default da suíte (`conftest._TEST_ENV`): T17 liga o
    strict para os testes de fluxo, e sem esta linha metade deste arquivo passaria a
    medir outra coisa naquele dia, sem ninguém tocar nele.
    """
    monkeypatch.setattr(provider_module.config, "LLM_USAGE_STRICT", False)


@pytest.fixture
def sink(monkeypatch) -> _SinkFalso:
    """Coleta LIGADA, com um sink em memória.

    Substitui `get_usage_sink` no namespace do `provider` (é de lá que `_publica_usage`
    o resolve), e não o singleton de `llm.usage` — assim nenhum teste deste arquivo
    depende do estado de processo do sink real.
    """
    falso = _SinkFalso()
    monkeypatch.setattr(provider_module, "get_usage_sink", lambda: falso)
    return falso


@pytest.fixture
def strict(monkeypatch):
    """Opt-in do modo estrito. Vence a autouse acima por ordem garantida pelo pytest."""
    monkeypatch.setattr(provider_module.config, "LLM_USAGE_STRICT", True)


@pytest.fixture
def sem_coleta(monkeypatch):
    """Sink não construído neste processo: `get_usage_sink()` devolve `None`."""
    monkeypatch.setattr(provider_module, "get_usage_sink", lambda: None)


def _emite(**kwargs):
    """`_emit_usage` com os argumentos que todo call site passará depois de T7/T8."""
    campos = {
        "on_usage": None,
        "usage": _UsageFalso(),
        "provider": "azure",
        "model": "gpt-5.4",
        "response_id": "resp-1",
    }
    campos.update(kwargs)
    on_usage = campos.pop("on_usage")
    usage = campos.pop("usage")
    provider_module._emit_usage(on_usage, usage, **campos)


# ── Caminho feliz ─────────────────────────────────────────────────────────────


def test_com_escopo_enfileira_um_evento(sink):
    with medindo(usage_id=_ident(), session="s1", bloco="spawn"):
        _emite()

    assert len(sink.eventos) == 1
    evento = sink.eventos[0]
    assert evento.tenant_id == _TENANT
    assert evento.correlation_id == "sid-1"
    assert evento.operation == OP_SPAWN
    assert evento.provider == "azure"
    assert evento.model == "gpt-5.4"
    assert evento.input_tokens == 100
    assert evento.output_tokens == 30
    assert evento.event_key == "azure:resp-1"
    assert evento.provider_response_id == "resp-1"


def test_cada_resposta_vira_um_evento_proprio(sink):
    """D-03: `complete_tools` faz 2+ chamadas HTTP ao provedor e CADA uma vira evento.
    O `medindo()` segue agregando para o timing local (campo `rodadas`) — os dois
    mecanismos passam a discordar de propósito, e é o ledger que tem o custo real."""
    with medindo(usage_id=_ident(), session="s1", bloco="spawn") as alvo:
        _emite(response_id="resp-1")
        _emite(response_id="resp-2")

    assert [e.event_key for e in sink.eventos] == ["azure:resp-1", "azure:resp-2"]
    assert alvo["rodadas"] == 2, "o timing local continua agregando o bloco"


def test_a_operacao_vem_da_identidade_do_bloco(sink):
    with medindo(usage_id=_ident(OP_SYNTHESIS, "sid-9"), bloco="synthesis"):
        _emite()

    assert sink.eventos[0].operation == OP_SYNTHESIS
    assert sink.eventos[0].correlation_id == "sid-9"


def test_response_id_ausente_gera_event_key_unica(sink):
    """Streaming que não devolve id: perde-se a idempotência, não o evento. Duas
    chamadas não podem colidir, senão o api-app deduplicaria eventos DISTINTOS e o custo
    sairia pela metade."""
    with medindo(usage_id=_ident(), bloco="spawn"):
        _emite(response_id=None)
        _emite(response_id=None)

    chaves = [e.event_key for e in sink.eventos]
    assert all(k.startswith("azure:call:") for k in chaves)
    assert chaves[0] != chaves[1]
    assert all(e.provider_response_id is None for e in sink.eventos)


def test_occurred_at_e_do_momento_da_resposta(sink):
    """RN-022: o instante é capturado aqui, não no despacho pela fila — que pode atrasar
    segundos e agregaria o custo na janela errada."""
    with medindo(usage_id=_ident(), bloco="spawn"):
        _emite()

    assert sink.eventos[0].occurred_at.tzinfo is not None


# ── Guarda 1: `usage is None` ─────────────────────────────────────────────────


@pytest.mark.usefixtures("strict")
def test_usage_nulo_nao_enfileira_e_nao_levanta_nem_sob_strict(sink):
    """O `StubProvider` chama `_emit_usage(on_usage, None)`, e `usage=None` já é o
    predicado de "não gastou token". Sem esta guarda, TODO teste com stub quebraria sob
    strict (risco A-7 da spec)."""
    with medindo(usage_id=_ident(), bloco="spawn"):
        _emite(usage=None)
    assert sink.eventos == []

    # E fora de escopo também não levanta, que é o caso real do stub na v1.
    _emite(usage=None)
    assert sink.eventos == []


@pytest.mark.usefixtures("sink", "strict")
def test_usage_nulo_ainda_alimenta_o_trace():
    """Comportamento de hoje, preservado: o trace recebe as duas chaves nulas. É o que o
    `StubProvider` produz, e mudar isso alteraria o run_trace de toda sessão com stub."""
    recebidos: list = []
    _emite(usage=None, on_usage=recebidos.append)

    assert recebidos == [{"prompt_tokens": None, "completion_tokens": None}]


# ── Guarda 2: coleta desligada ────────────────────────────────────────────────


@pytest.mark.usefixtures("sem_coleta", "strict")
def test_coleta_desligada_nao_levanta_nem_sob_strict():
    """Sem sink construído, strict é irrelevante — a guarda 2 sai antes da 3. É ela que
    permite `test_openai_compat_provider`, `test_anthropic_provider` e `test_medindo`
    seguirem sem uma linha de alteração, mesmo agora que a coleta não tem env que a
    desligue: quem não chama `init_usage_sink` não paga escopo."""
    _emite()  # sem escopo, strict ligado, e ainda assim não levanta


@pytest.mark.usefixtures("sem_coleta", "strict")
def test_coleta_desligada_nao_afeta_o_timing_local():
    with medindo(usage_id=_ident(), bloco="spawn") as alvo:
        _emite()
    assert alvo["rodadas"] == 1, "o timing local segue medindo com a coleta desligada"


# ── Guarda 3: escopo ausente ──────────────────────────────────────────────────


@pytest.mark.usefixtures("strict")
def test_sem_escopo_com_strict_levanta(sink):
    """O mecanismo que barra a regressão: um 13º ponto de chamada que nasça sem escopo
    quebra a suíte, em vez de virar uma linha de log que ninguém lê."""
    with pytest.raises(RuntimeError, match="usage_scope_missing"):
        _emite()

    assert sink.eventos == []


@pytest.mark.usefixtures("sink", "strict")
def test_a_mensagem_do_strict_aponta_a_causa_provavel():
    """A armadilha nº 1 desta feature é abrir o escopo em volta do `ex.map`. A mensagem
    diz isso, porque quem a lê está justamente procurando por que não mediu."""
    with pytest.raises(RuntimeError) as exc:
        _emite(provider="groq", model="gpt-oss-120b")

    texto = str(exc.value)
    assert "provider=groq" in texto and "model=gpt-oss-120b" in texto
    assert "medindo(usage_id" in texto
    assert "threading.local" in texto


def test_sem_escopo_sem_strict_apenas_loga(sink, caplog):
    with caplog.at_level(logging.ERROR, logger="llm.provider"):
        _emite()

    assert sink.eventos == []
    assert "usage_scope_missing" in caplog.text


@pytest.mark.usefixtures("sink")
def test_sem_escopo_sem_strict_nao_interrompe_o_trace():
    """Em produção strict é `false`, e o resto da telemetria tem de seguir: derrubar uma
    geração já concluída para reclamar de medição seria trocar o problema por um pior."""
    recebidos: list = []
    _emite(on_usage=recebidos.append)

    assert len(recebidos) == 1
    assert recebidos[0]["prompt_tokens"] == 100


@pytest.mark.usefixtures("sink")
def test_strict_e_lido_a_cada_chamada(monkeypatch):
    """Capturado no import, o valor não poderia ser ligado por fixture — e é assim que a
    suíte de fluxo liga o strict só para si (T17)."""
    _emite()  # a autouse deixou strict=False: só loga

    monkeypatch.setattr(provider_module.config, "LLM_USAGE_STRICT", True)
    with pytest.raises(RuntimeError):
        _emite()


# ── Contagem ausente: descarta, nunca zera (RN-018) ───────────────────────────


@pytest.mark.parametrize(
    "faltante, usage",
    [
        ("input", _UsageFalso(prompt_tokens=None)),
        ("output", _UsageFalso(completion_tokens=None)),
        ("ambos", _UsageFalso(prompt_tokens=None, completion_tokens=None)),
    ],
)
def test_token_obrigatorio_ausente_descarta_o_evento(sink, caplog, faltante, usage):
    """Zero é uma medição ("não gastou token"); ausência é "o provider não contou".
    Publicar `0` faria a soma da sessão mentir PARA BAIXO, em silêncio — que é o modo de
    erro mais caro possível num ledger de custo."""
    with caplog.at_level(logging.ERROR, logger="llm.provider"):
        with medindo(usage_id=_ident(), bloco="spawn"):
            _emite(usage=usage)

    assert sink.eventos == [], f"evento com {faltante} ausente foi publicado"
    assert "usage_contagem_ausente" in caplog.text


def test_zero_legitimo_e_publicado(sink):
    """A contrapartida do caso acima: `0` REPORTADO pelo provider é uma medição válida e
    tem de chegar ao ledger. Tratar zero como ausência perderia eventos reais."""
    with medindo(usage_id=_ident(), bloco="spawn"):
        _emite(usage=_UsageFalso(prompt_tokens=0, completion_tokens=0))

    assert len(sink.eventos) == 1
    assert sink.eventos[0].input_tokens == 0
    assert sink.eventos[0].output_tokens == 0


def test_contagem_ausente_nao_impede_o_timing_nem_o_trace(sink):
    """A ordem normativa em ação: a etapa 2 desiste e as etapas 1 e 3 seguem intactas."""
    recebidos: list = []
    with medindo(usage_id=_ident(), bloco="spawn") as alvo:
        _emite(usage=_UsageFalso(prompt_tokens=None), on_usage=recebidos.append)

    assert sink.eventos == []
    assert alvo["rodadas"] == 1
    assert len(recebidos) == 1


def test_nomes_da_responses_api_tambem_sao_lidos(sink):
    """A Responses API chama a MESMA grandeza de `input_tokens`/`output_tokens`. Um
    helper único tenta os dois nomes, em vez de três cópias divergentes da extração."""

    class _UsageResponses:
        input_tokens = 77
        output_tokens = 11

    with medindo(usage_id=_ident(), bloco="spawn"):
        _emite(usage=_UsageResponses())

    assert sink.eventos[0].input_tokens == 77
    assert sink.eventos[0].output_tokens == 11


def test_dubles_que_devolvem_objeto_para_tudo_nao_viram_evento(sink):
    """Um dublê que responde qualquer atributo (Mock e parentes) não pode produzir um
    evento com um objeto no lugar do inteiro — o erro apareceria longe daqui, na
    serialização do POST, dentro da thread do sink."""

    class _RespondeTudo:
        def __getattr__(self, _nome):
            return object()

    with medindo(usage_id=_ident(), bloco="spawn"):
        _emite(usage=_RespondeTudo())

    assert sink.eventos == []


# ── Origem ausente: o call site que nasce sem `provider=`/`model=` ────────────


@pytest.mark.parametrize(
    "vazios", [{"provider": ""}, {"model": ""}, {"provider": "", "model": ""}]
)
def test_call_site_sem_origem_descarta_em_vez_de_tomar_400(sink, caplog, vazios):
    """O DTO exige `provider` e `model` não-vazios (`z.string().min(1)`). Publicar seria
    gastar um POST para tomar 400 — e 5 rejeições consecutivas abrem o breaker, calando a
    coleta LEGÍTIMA por 30 s por causa de um evento que nunca teve chance. Mesma lógica
    do descarte por tenant vazio (RN-015)."""
    with caplog.at_level(logging.ERROR, logger="llm.provider"):
        with medindo(usage_id=_ident(), bloco="spawn"):
            _emite(**vazios)

    assert sink.eventos == []
    assert "usage_origem_ausente" in caplog.text


@pytest.mark.usefixtures("strict")
def test_call_site_sem_origem_nao_derruba_a_geracao(sink):
    """Degrada a medição remota, NÃO quebra a geração — é o que os defaults dos três
    parâmetros novos existem para garantir. Nem sob strict isto levanta: o escopo está
    aberto, e o strict cobra ESCOPO, não argumento."""
    with medindo(usage_id=_ident(), bloco="spawn") as alvo:
        provider_module._emit_usage(None, _UsageFalso())  # como um 7º call site novo

    assert sink.eventos == []
    assert alvo["rodadas"] == 1


# ── Nada do sink escapa para o motor (RN-028) ─────────────────────────────────


@pytest.mark.usefixtures("sink")
def test_excecao_do_sink_nao_sobe(monkeypatch, caplog):
    def _pifa():
        raise RuntimeError("sink pifou")

    monkeypatch.setattr(
        provider_module, "get_usage_sink", lambda: _SinkFalso(ao_enfileirar=_pifa)
    )

    with caplog.at_level(logging.WARNING, logger="llm.provider"):
        with medindo(usage_id=_ident(), bloco="spawn"):
            _emite()  # não levanta

    assert "publicação de usage falhou" in caplog.text


@pytest.mark.usefixtures("sink")
def test_excecao_do_sink_nao_impede_o_trace(monkeypatch):
    """A etapa 3 roda mesmo com a 2 quebrada — a ordem normativa protege o que já
    existia de quem acabou de chegar."""

    def _pifa():
        raise RuntimeError("sink pifou")

    monkeypatch.setattr(
        provider_module, "get_usage_sink", lambda: _SinkFalso(ao_enfileirar=_pifa)
    )
    recebidos: list = []

    with medindo(usage_id=_ident(), bloco="spawn"):
        _emite(on_usage=recebidos.append)

    assert len(recebidos) == 1


@pytest.mark.usefixtures("sink")
def test_resolucao_do_sink_que_levanta_e_o_limite_conhecido_do_blindamento(monkeypatch):
    """⚠ Documenta um LIMITE, não uma garantia. `get_usage_sink` fica FORA do `try`,
    junto das guardas de fluxo, porque embrulhá-lo esconderia o `raise` do strict mode.

    O risco é aceitável e conhecido: `get_usage_sink` é um `return _sink_singleton`, sem
    nada que possa falhar. Um `try` ali compraria robustez inexistente com opacidade
    real. Se algum dia essa função ganhar lógica, este teste é o lembrete de que ela
    passou a ser um caminho por onde a telemetria alcança o motor."""

    def _pifa():
        raise RuntimeError("resolução do sink pifou")

    monkeypatch.setattr(provider_module, "get_usage_sink", _pifa)

    with pytest.raises(RuntimeError, match="resolução do sink pifou"):
        with medindo(usage_id=_ident(), bloco="spawn"):
            _emite()


# ── Ordem das três etapas (RN-003) ────────────────────────────────────────────


@pytest.mark.usefixtures("sink")
def test_ordem_acumular_enfileirar_on_usage(monkeypatch):
    """A ordem é normativa, e a razão é de dependência: a telemetria local que já existia
    não pode passar a depender de a nova funcionar."""
    ordem: list[str] = []

    class _SinkQueRegistra:
        def enqueue(self, _evento):
            ordem.append("enfileirar")

    monkeypatch.setattr(provider_module, "get_usage_sink", lambda: _SinkQueRegistra())

    acumular_original = provider_module._acumular_usage

    def _acumular_espionado(usage):
        ordem.append("acumular")
        return acumular_original(usage)

    monkeypatch.setattr(provider_module, "_acumular_usage", _acumular_espionado)

    with medindo(usage_id=_ident(), bloco="spawn"):
        _emite(on_usage=lambda _e: ordem.append("on_usage"))

    assert ordem == ["acumular", "enfileirar", "on_usage"]
