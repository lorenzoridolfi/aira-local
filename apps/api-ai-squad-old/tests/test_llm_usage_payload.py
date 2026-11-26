"""Payload de `llm_usage`: o contrato com o api-app, verificado deste lado.

⚠ POR QUE ESTE ARQUIVO EXISTE. O consumidor deste payload é um `zod` em OUTRO
repositório (`apps/api-app/src/presentation/internal/dto/record-llm-usage.dto.ts`), e
a resposta a um payload errado é um 404/400 que só aparece no log do sink — nunca no
gate deste serviço, nunca numa sessão vermelha. Um evento malformado não quebra a
geração: ele apenas não conta o custo, em silêncio, até alguém perguntar por que a
fatura não fecha.

As chaves são listadas EXPLÍCITAMENTE abaixo, e não derivadas do dataclass, de
propósito: derivá-las faria o teste concordar com qualquer mudança que fizéssemos aqui
— inclusive com a que quebra o outro lado.
"""

from __future__ import annotations

from dataclasses import MISSING, FrozenInstanceError, fields
from datetime import datetime, timedelta, timezone

import pytest

from llm.usage import (
    OP_SPAWN,
    OP_SYNTHESIS,
    OPERACOES_CONHECIDAS,
    UsageEvent,
    UsageIdentity,
    agora_utc,
    event_key_de,
    user_id_do_sub,
)

# Espelho de `RecordLlmUsageSchema`. Manter em ordem alfabética não importa; manter
# COMPLETO importa.
_CHAVES_DO_DTO = {
    "event_key",
    "provider_response_id",
    "tenant_id",
    "user_id",
    "correlation_id",
    "operation",
    "provider",
    "model",
    "input_tokens",
    "output_tokens",
    "cached_tokens",
    "cache_write_tokens",
    "reasoning_tokens",
    "total_tokens",
    "occurred_at",
}

_TENANT = "3f1b6c2a-0000-4000-8000-000000000001"
# `public.users.id` do chamador. UUID pela mesma razão do tenant: o DTO exige
# `z.string().uuid()` nos dois campos (RN-034/RN-035).
_USER = "7a2d9e40-0000-4000-8000-000000000002"


def _evento(**overrides) -> UsageEvent:
    campos = {
        "event_key": "azure:resp-1",
        "provider_response_id": "resp-1",
        "tenant_id": _TENANT,
        "user_id": _USER,
        "correlation_id": "sid-1",
        "operation": OP_SPAWN,
        "provider": "azure",
        "model": "gpt-5.4",
        "input_tokens": 100,
        "output_tokens": 30,
        "cached_tokens": None,
        "cache_write_tokens": None,
        "reasoning_tokens": None,
        "occurred_at": datetime(2026, 9, 1, 12, 0, 0, tzinfo=timezone.utc),
    }
    campos.update(overrides)
    return UsageEvent(**campos)


# ── Taxonomia (RN-001) ────────────────────────────────────────────────────────


def test_as_operacoes_estao_declaradas_e_catalogadas():
    """Sem sobra e sem falta. `OPERACOES_CONHECIDAS` é o que o teste de cobertura de
    fluxo usa para reprovar uma `operation` inventada em call site.

    A contagem é cravada de PROPÓSITO: é ela que impede um ponto de chamada novo de
    acrescentar operação em silêncio e virar linha órfã no ledger. Mexer neste número
    tem de ser um ato deliberado, com a operação nova listada abaixo.

    Eram 9 (as da spec original). A 10ª, `squad_studio_experts`, entrou em 23/09/2026 com
    a sugestão de elenco do Estúdio — outro prompt, outro universo (experts, não times) e
    outra pergunta de custo: "quanto custa AUTORAR um squad" não é "quanto custa escolher
    um time pronto".
    """
    assert len(OPERACOES_CONHECIDAS) == 10
    assert len(set(OPERACOES_CONHECIDAS)) == 10, "há operação duplicada na tupla"
    assert set(OPERACOES_CONHECIDAS) == {
        "squad_spawn",
        "squad_round_robin",
        "squad_orchestration",
        "squad_synthesis",
        "squad_quality_gate",
        "squad_grounding",
        "squad_chat",
        "squad_triage",
        "squad_triage_v2",
        "squad_studio_experts",
    }


def test_toda_operacao_leva_o_prefixo_do_servico():
    """As 12 operações do quali (`persona_*`, `quali_*`) já estão gravadas na MESMA
    tabela em produção. Uma colisão de nome somaria custo de dois produtos."""
    assert all(op.startswith("squad_") for op in OPERACOES_CONHECIDAS)


# ── UsageIdentity (RN-002) ────────────────────────────────────────────────────


def test_identidade_e_imutavel():
    """Este objeto atravessa `ThreadPoolExecutor`: mutá-lo de dentro de uma lente
    reatribuiria o custo das outras lentes da mesma fase."""
    ident = UsageIdentity(tenant_id=_TENANT, correlation_id="sid-1", operation=OP_SPAWN)
    with pytest.raises(FrozenInstanceError):
        ident.operation = OP_SYNTHESIS  # type: ignore[misc]


def test_identidade_usa_slots():
    """`slots=True` fecha a porta do atributo ad-hoc: um `ident.tenant = …` com o nome
    errado passaria despercebido e o evento sairia com o tenant vazio."""
    with pytest.raises(AttributeError):
        UsageIdentity(_TENANT, "sid-1", OP_SPAWN).qualquer_coisa = 1  # type: ignore[attr-defined]


def test_com_operacao_deriva_copia_sem_tocar_a_original():
    ident = UsageIdentity(tenant_id=_TENANT, correlation_id="sid-1", operation=OP_SPAWN)
    outra = ident.com_operacao(OP_SYNTHESIS)

    assert outra is not ident
    assert outra.operation == OP_SYNTHESIS
    assert (outra.tenant_id, outra.correlation_id) == (_TENANT, "sid-1")
    assert ident.operation == OP_SPAWN, "a original foi mutada"


def test_com_operacao_nao_perde_o_user_id():
    """RN-036. `com_operacao` é o caminho por onde a identidade da sessão chega a
    `deliverable.py` e `verification.py`: um campo que ela esqueça sai nulo em toda a
    cauda da sessão (síntese, gate, grounding) e preenchido no resto — o pior dos dois
    mundos, porque o ledger fica meio atribuído e ninguém desconfia."""
    ident = UsageIdentity(tenant_id=_TENANT, correlation_id="sid-1", operation=OP_SPAWN,
                          user_id=_USER)

    assert ident.com_operacao(OP_SYNTHESIS).user_id == _USER


def test_user_id_e_o_unico_campo_opcional_da_identidade():
    """Tenant e correlation seguem obrigatórios: sem eles o evento não tem dono nem
    grupo. `user_id` tem default porque execução sem chamador HTTP existe (RN-037)."""
    ident = UsageIdentity(tenant_id=_TENANT, correlation_id="sid-1", operation=OP_SPAWN)

    assert ident.user_id is None


# ── user_id_do_sub: a guarda de forma (RN-035) ─────────────────────────────────


def test_sub_em_uuid_vira_user_id_sem_normalizar():
    """Sem `str(UUID(...))`: normalizar devolveria minúsculas com hífens, e o valor
    gravado deixaria de ser byte a byte o que o chamador mandou."""
    maiusculo = "7A2D9E40-0000-4000-8000-000000000002"

    assert user_id_do_sub(maiusculo) == maiusculo


@pytest.mark.parametrize(
    "sub",
    [
        pytest.param("105566393512400349344", id="sub-numerico-do-provedor"),
        pytest.param("sub-do-chamador", id="texto-livre"),
        pytest.param("7a2d9e40-0000-4000-8000", id="uuid-truncado"),
        pytest.param("", id="vazio"),
        pytest.param("   ", id="so-espaco"),
        pytest.param(None, id="ausente"),
    ],
)
def test_sub_que_nao_e_uuid_nao_viaja(sub):
    """RN-035, e é a regra que PRESERVA a disciplina da RN-014 original: um id 'quase
    certo' continua sendo pior que nenhum.

    O caso `sub-numerico-do-provedor` não é hipotético — é a forma do `sub` do Keycloak,
    que `user_directory.py` ainda espera. Se um token daqueles voltar a circular, o
    evento sai sem autor em vez de tomar 400 em série e abrir o breaker."""
    assert user_id_do_sub(sub) is None


# ── to_payload (RN-014, RN-017, RN-022) ───────────────────────────────────────


def test_payload_tem_exatamente_as_chaves_do_dto():
    """Nem chave a menos (o `zod` rejeita obrigatória ausente) nem a mais (chave extra
    é ruído que a próxima revisão do DTO pode passar a recusar)."""
    assert set(_evento().to_payload()) == _CHAVES_DO_DTO


def test_total_tokens_e_calculado_e_nao_e_campo_do_evento():
    """RN-017. O `refine` do DTO rejeita `total != input + output`, e o `total_tokens`
    da OpenAI não fecha a soma quando há raciocínio ou cache. Não existe caminho para
    o número do provedor chegar aqui: `UsageEvent` não tem o campo."""
    assert not hasattr(_evento(), "total_tokens")

    payload = _evento(input_tokens=100, output_tokens=30).to_payload()
    assert payload["total_tokens"] == 130


def test_total_tokens_ignora_cache_e_raciocinio_na_soma():
    """`cached_tokens` e `reasoning_tokens` são DETALHE do input/output, não parcelas
    novas: somá-los faria o `refine` do DTO recusar o evento."""
    payload = _evento(
        input_tokens=100,
        output_tokens=30,
        cached_tokens=80,
        cache_write_tokens=10,
        reasoning_tokens=25,
    ).to_payload()

    assert payload["total_tokens"] == 130
    assert payload["cached_tokens"] == 80
    assert payload["cache_write_tokens"] == 10
    assert payload["reasoning_tokens"] == 25


def test_user_id_sai_como_veio():
    """RN-014 revista: o campo carrega o `public.users.id` do chamador.

    A versão anterior deste teste afirmava `is None` SEMPRE, e a justificativa era que o
    worker da sessão não recebe o `x-user-sub`. A rota que dispara o worker recebe — e o
    `sub` já É o `users.id` (RN-034), então não havia id a adivinhar, só a propagar."""
    assert _evento().to_payload()["user_id"] == _USER


def test_user_id_nulo_segue_sendo_payload_valido():
    """Execução sem chamador HTTP (RN-037): o campo é `nullable().optional()` no DTO e a
    coluna não tem FK. Nulo aqui é dado válido, não lacuna — e continuar aceitando nulo é
    o que impede alguém de "consertar" isso com um id sintético."""
    payload = _evento(user_id=None).to_payload()

    assert payload["user_id"] is None
    assert set(payload) == _CHAVES_DO_DTO


def test_occurred_at_sai_em_iso_com_offset():
    """O DTO exige `z.string().datetime({ offset: true })`. Sem offset é 400 — e o 400
    só aparece no log do sink, longe da causa."""
    iso = _evento().to_payload()["occurred_at"]
    assert iso == "2026-09-01T12:00:00+00:00"


def test_datetime_ingenuo_e_normalizado_para_utc_em_vez_de_virar_400():
    """Um chamador que esqueça o timezone tem o evento CORRIGIDO, não perdido: sem
    isto o api-app devolveria 400 e o custo daquela chamada sumiria."""
    iso = _evento(occurred_at=datetime(2026, 9, 1, 12, 0, 0)).to_payload()["occurred_at"]
    assert iso.endswith("+00:00")


def test_offset_nao_utc_e_preservado():
    """Normalizar o ingênuo não pode virar 'reescrever o instante de quem informou um'."""
    tz = timezone(timedelta(hours=-3))
    iso = _evento(occurred_at=datetime(2026, 9, 1, 9, 0, 0, tzinfo=tz)).to_payload()["occurred_at"]
    assert iso == "2026-09-01T09:00:00-03:00"


def test_agora_utc_tem_timezone():
    """RN-022: o instante é o da RESPOSTA do provedor. Se nascer ingênuo aqui, todo
    evento dependeria da normalização defensiva do `to_payload`."""
    assert agora_utc().tzinfo is not None
    assert agora_utc().utcoffset() == timedelta(0)


def test_ausencia_de_contagem_opcional_vira_nulo_e_nao_zero():
    """RN-018 no payload: zero é uma medição ('não usou cache'); nulo é 'o provider não
    contou'. Confundir os dois faz a economia de cache parecer inexistente."""
    payload = _evento().to_payload()
    for chave in ("cached_tokens", "cache_write_tokens", "reasoning_tokens"):
        assert payload[chave] is None, chave


def test_provider_response_id_atravessa_o_payload_e_aceita_nulo():
    """O id do provedor vai no payload ALÉM de compor a `event_key`.

    São dois papéis diferentes: a chave é o que o api-app deduplica, e o id é o que
    permite reconciliar uma linha do ledger com a chamada no painel do provedor. O
    streaming sem `stream_options` não devolve id — e aí o evento vale com `None`, em vez
    de sumir: `event_key` cai no `uuid4` e o custo continua contado.
    """
    assert _evento().to_payload()["provider_response_id"] == "resp-1"

    sem_id = _evento(provider_response_id=None, event_key="azure:call:abc").to_payload()
    assert sem_id["provider_response_id"] is None
    assert sem_id["event_key"] == "azure:call:abc"


@pytest.mark.parametrize("obrigatorio", ["input_tokens", "output_tokens"])
def test_contagem_obrigatoria_nao_tem_default_no_evento(obrigatorio):
    """RN-018 na estrutura, não só no fluxo.

    `_publica_usage` DESCARTA a chamada cuja contagem obrigatória faltou, com log — a
    guarda certa, porque o DTO exige as duas. Um default aqui abriria um caminho por
    fora dela: o evento seria montado, aceito pelo api-app e somaria zero à conta. Perder
    o evento é ruim; contá-lo como zero mente para baixo e não deixa rastro.

    ⚠ MEDIDO: o default MÍNIMO (`= 0` só nestes dois) já é impossível — a ordenação do
    dataclass o recusa em tempo de import, porque `cached_tokens` vem depois e não tem
    default. Este teste cobre a forma que PASSARIA por ali: uma revisão que dê default a
    todo o resto do evento (`None` nos opcionais, `default_factory=agora_utc` no
    instante) e leve os dois obrigatórios de carona.
    """
    campo = next(f for f in fields(UsageEvent) if f.name == obrigatorio)
    assert campo.default is MISSING and campo.default_factory is MISSING


def test_zero_em_ambas_as_contagens_e_evento_valido_de_total_zero():
    """Zero é MEDIÇÃO, e o payload tem de fechar: o `refine` do DTO compara o total com
    a soma, e `0 == 0 + 0`. É o caso da chamada que o provedor recusou depois de contar."""
    payload = _evento(input_tokens=0, output_tokens=0).to_payload()

    assert (payload["input_tokens"], payload["output_tokens"]) == (0, 0)
    assert payload["total_tokens"] == 0


def test_evento_e_imutavel():
    with pytest.raises(FrozenInstanceError):
        _evento().input_tokens = 999  # type: ignore[misc]


# ── event_key (RN-016) ────────────────────────────────────────────────────────


def test_event_key_com_id_do_provedor_e_deterministica():
    """A chave determinística é o que torna o reenvio seguro: o api-app deduplica por
    ela, então um evento que na verdade chegou pode ser reenviado sem dobrar o custo."""
    assert event_key_de("azure", "resp-1") == "azure:resp-1"
    assert event_key_de("azure", "resp-1") == event_key_de("azure", "resp-1")


@pytest.mark.parametrize("sem_id", [None, ""])
def test_event_key_sem_id_do_provedor_cai_em_uuid_unico(sem_id):
    """Perde-se a idempotência, não o evento — é o caso do streaming que não devolve
    id. Duas chamadas nunca colidem, senão o api-app deduplicaria eventos DISTINTOS e
    o custo sairia pela metade."""
    a = event_key_de("groq", sem_id)
    b = event_key_de("groq", sem_id)
    assert a.startswith("groq:call:")
    assert a != b
