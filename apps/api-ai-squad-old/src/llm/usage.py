"""Coleta de consumo de LLM (`llm_usage`) — tipos, taxonomia e transporte.

Este módulo responde a UMA pergunta: quanto token uma sessão de squad gastou, e de
quem é a conta. O motor mede latência há tempo (`medindo()` → `timing.record`), mas
esse instrumento é local e agregado por bloco; ele não sabe de tenant, não sai do
processo e não fecha custo. O ledger de custo vive no `api-app`, em
`llm_usage_events`, e chega lá por `POST /internal/llm-usage`.

⚠ DEPENDÊNCIA DE SENTIDO ÚNICO. `llm/provider.py` importa este módulo; este módulo
**não** importa `provider`, `config`, `engine` nem `v2`. A URL base chega por
parâmetro do construtor — quem lê `config` é o `main.py`, no boot. É o mesmo motivo
pelo qual `medindo()` importa `timing` tarde e tolerante (`provider.py:365-373`):
manter este arquivo importável em teste sem env e sem o fail-loud do `config`.

Três defesas, nesta ordem, para que medir custo nunca custe a geração — herdadas do
`ApiAppUsageClient` do api-personas-sinteticas-quali, portadas de `asyncio` para
thread:

1. **Fila + uma thread daemon.** `enqueue` é `put_nowait` (≈µs) e nunca bloqueia. O
   POST acontece fora do caminho crítico. Em linha, o pior caso (3 tentativas + 1 s
   de backoff) somaria ~7 s **por chamada LLM** — inviável com 100–300 chamadas por
   sessão e SSE ao vivo.
2. **Retry com backoff** só em falha transitória (timeout, conexão, 5xx). `4xx` é
   contrato quebrado: reenviar o mesmo payload dá a mesma resposta.
3. **Circuit breaker.** Sem ele, "api-app fora do ar" viraria latência de retry em
   todo evento. Depois de 5 falhas seguidas o circuito abre por 30 s e os eventos
   daquela janela são descartados **sem I/O de rede**.

O que este módulo NÃO faz: recuperar evento perdido. Não há DLQ nem buffer em disco.
`api-app` fora por 30 s = os eventos daquela janela somem, com log. O objetivo do
breaker é não pagar RTT com o serviço fora, não garantir entrega.
"""

from __future__ import annotations

import logging
import queue
import threading
import time
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Callable, Optional

import httpx

logger = logging.getLogger(__name__)

# ── Taxonomia de `operation` (RN-001) ────────────────────────────────────────
# Strings ESTÁVEIS: alimentam `llm_usage_events.operation` no api-app, que aceita
# string livre. Mudar uma delas não quebra teste nenhum — quebra o HISTÓRICO, que
# passa a somar a mesma operação sob dois nomes.
#
# O prefixo `squad_` não é enfeite: as 12 operações do quali (`persona_*`, `quali_*`)
# já estão gravadas em produção na MESMA tabela.
#
# `squad_triage` e `squad_triage_v2` são separadas de propósito: prompts, catálogos e
# schemas diferentes. Juntá-las apagaria a comparação de custo entre as duas gerações,
# que é uma das perguntas que este ledger existe para responder.

OP_SPAWN = "squad_spawn"
OP_ROUND_ROBIN = "squad_round_robin"
OP_ORCHESTRATION = "squad_orchestration"
OP_SYNTHESIS = "squad_synthesis"
OP_QUALITY_GATE = "squad_quality_gate"
OP_GROUNDING = "squad_grounding"
OP_CHAT = "squad_chat"
OP_TRIAGE = "squad_triage"
OP_TRIAGE_V2 = "squad_triage_v2"
# Sugestão de elenco do Estúdio (23/09/2026). Separada da triagem pelo mesmo critério que
# separa `squad_triage` de `squad_triage_v2`: outro prompt, outro universo (experts, não
# times) e outra pergunta de custo — "quanto custa AUTORAR um squad" não é "quanto custa
# escolher um time pronto".
OP_STUDIO_EXPERTS = "squad_studio_experts"

# Usada pelo teste de cobertura de fluxo: um ponto de chamada novo que nasça com uma
# `operation` fora desta tupla quebra a contagem exata, em vez de virar linha órfã no
# ledger.
OPERACOES_CONHECIDAS: tuple[str, ...] = (
    OP_SPAWN,
    OP_ROUND_ROBIN,
    OP_ORCHESTRATION,
    OP_SYNTHESIS,
    OP_QUALITY_GATE,
    OP_GROUNDING,
    OP_CHAT,
    OP_TRIAGE,
    OP_TRIAGE_V2,
    OP_STUDIO_EXPERTS,
)


# ── Identidade e evento ──────────────────────────────────────────────────────


def user_id_do_sub(sub: Optional[str]) -> Optional[str]:
    """O `x-user-sub` como `user_id` do ledger, ou `None` quando não serve (RN-035).

    O `sub` não precisa de tradução: o `api-auth` assina `sub: user.id` nos três
    caminhos de emissão (`login-google.usecase.ts:63`, `login-local.usecase.ts:54`,
    `refresh-token.usecase.ts:73`), então o header já É o `public.users.id` que o DTO
    quer. O quali chegou nessa conclusão antes e REMOVEU o round-trip por e-mail que
    tinha (`auth.py:61-73`) — é por isso que aqui não há cache: não há nada a cachear.

    ⚠ Não confundir com `user_directory.py`, que casa o `sub` contra `users.keycloak_id`.
    Aquela premissa é anterior à D-AJR-01 (JWT RS256 próprio) e é pendência à parte; ela
    não governa este campo.

    A guarda de UUID é o que preserva a disciplina da RN-014 ORIGINAL, que fixava
    `null` para não emitir um id "quase certo". O DTO exige `z.string().uuid()`, e um
    `sub` fora dessa forma (token legado, cujo `sub` era o id numérico do provedor)
    produziria 400 em série — 5 deles abrem o breaker e calam a coleta de todos os
    tenants. Mesma escolha do descarte por tenant vazio (RN-015): recusar barato aqui
    em vez de gastar POST para tomar 400.

    O log é `warning` e sai na BORDA (uma vez por request), não por chamada LLM: uma
    sessão faz dezenas delas, e um log por chamada transformaria a telemetria na fonte
    do ruído que ela deveria reportar (mesma razão do teto do log de fila cheia).
    """
    if not sub:
        return None
    candidato = sub.strip()
    if not candidato:
        return None
    try:
        # `str(UUID(...))` NÃO é devolvido de propósito: ele normaliza (minúsculas, com
        # hífens) e o valor gravado deixaria de ser byte a byte o que o chamador mandou.
        # Aqui o construtor serve só de validador de forma.
        uuid.UUID(candidato)
    except (ValueError, AttributeError, TypeError):
        logger.warning(
            "usage_user_id_invalido — `x-user-sub` não é UUID; o evento vai sem "
            "user_id. O DTO do api-app exige z.string().uuid(), e publicar assim "
            "custaria 400 em série (RN-035)",
        )
        return None
    return candidato


@dataclass(frozen=True, slots=True)
class UsageIdentity:
    """Quem paga (`tenant_id`), quem gastou (`user_id`) e o que agrega
    (`correlation_id`), mais a operação.

    `frozen=True` porque este objeto ATRAVESSA THREADS: ele é lido dentro dos
    `ThreadPoolExecutor` do motor, e um objeto mutável compartilhado entre lentes
    concorrentes de uma fase produziria atribuição cruzada de custo — o tipo de bug
    que só aparece na fatura.

    `user_id` tem default `None`, e é o único campo que tem: uma execução sem chamador
    HTTP existe de verdade (reconciliação de sessões órfãs no boot), e ali nulo é a
    resposta certa, não lacuna — o DTO o declara `nullable().optional()` e a coluna não
    tem FK. Já `tenant_id` e `correlation_id` seguem obrigatórios: sem eles o evento não
    tem dono nem grupo, e a feature inteira existe para isso.
    """

    tenant_id: str
    correlation_id: str
    operation: str
    user_id: Optional[str] = None

    def com_operacao(self, operation: str) -> "UsageIdentity":
        """Deriva uma cópia trocando só a operação.

        É como o runner reaproveita a identidade da sessão em blocos de operação
        diferentes (spawn, orquestração, síntese…) sem recarregar tenant e
        correlation em cada call site — e sem poder mutar o original por engano.
        """
        return UsageIdentity(
            tenant_id=self.tenant_id,
            correlation_id=self.correlation_id,
            operation=operation,
            user_id=self.user_id,
        )


@dataclass(frozen=True, slots=True)
class UsageEvent:
    """Uma resposta do provedor, já no vocabulário do `POST /internal/llm-usage`.

    Note o que NÃO existe aqui: `total_tokens`. Ele é derivado em `to_payload()`, não
    campo — ver o docstring de lá. `user_id` ERA o segundo da lista, quando a RN-014
    fixava `null`; desde a revisão ele é campo, porque tem valor a carregar.
    """

    event_key: str
    provider_response_id: Optional[str]
    tenant_id: str
    user_id: Optional[str]
    correlation_id: str
    operation: str
    provider: str
    model: str
    input_tokens: int
    output_tokens: int
    cached_tokens: Optional[int]
    cache_write_tokens: Optional[int]
    reasoning_tokens: Optional[int]
    occurred_at: datetime

    def to_payload(self) -> dict:
        """Monta o corpo do POST, no contrato de `record-llm-usage.dto.ts`.

        Uma regra está CODIFICADA aqui, não delegada ao chamador:

        · **`total_tokens` é sempre calculado** (RN-017), nunca lido do provedor. O
          DTO tem um `refine` que rejeita divergência, e o `total_tokens` da OpenAI
          não fecha a soma quando há tokens de raciocínio ou de cache. Ler o do
          provedor trocaria um número certo por um 400.

        `user_id` era a segunda: a RN-014 o fixava em `None` aqui, com a justificativa
        de que o worker da sessão não recebe o `x-user-sub`. A rota que dispara o worker
        recebe — e o `sub` já É o `users.id` (ver `user_id_do_sub`), então não havia id
        a adivinhar, só a propagar. Hoje o campo é do evento e sai como veio; a guarda
        de forma mora na borda, não aqui, porque aqui ela rodaria uma vez por chamada
        LLM em vez de uma vez por request.
        """
        # O DTO exige `z.string().datetime({ offset: true })`: um datetime ingênuo
        # serializaria sem offset e o api-app devolveria 400 — erro que só apareceria
        # no log do sink, longe da causa. Normalizar para UTC transforma um descuido
        # de chamador em medição correta, em vez de evento perdido.
        instante = self.occurred_at
        if instante.tzinfo is None:
            instante = instante.replace(tzinfo=timezone.utc)

        return {
            "event_key": self.event_key,
            "provider_response_id": self.provider_response_id,
            "tenant_id": self.tenant_id,
            "user_id": self.user_id,
            "correlation_id": self.correlation_id,
            "operation": self.operation,
            "provider": self.provider,
            "model": self.model,
            "input_tokens": self.input_tokens,
            "output_tokens": self.output_tokens,
            "cached_tokens": self.cached_tokens,
            "cache_write_tokens": self.cache_write_tokens,
            "reasoning_tokens": self.reasoning_tokens,
            "total_tokens": self.input_tokens + self.output_tokens,
            "occurred_at": instante.isoformat(),
        }


def agora_utc() -> datetime:
    """Instante da RESPOSTA do provedor, com timezone (RN-022).

    Existe como função para o momento ficar sob controle de quem monta o evento, não
    de quem o despacha: a fila pode atrasar segundos, e um `occurred_at` do momento do
    POST agregaria custo na janela errada.
    """
    return datetime.now(timezone.utc)


def event_key_de(provider: str, response_id: Optional[str]) -> str:
    """Chave de deduplicação do api-app (RN-016).

    Com id do provedor, a chave é determinística e reenviar o mesmo evento é seguro —
    o api-app deduplica. Sem id (streaming que não devolve, provider que não reporta),
    cai num `uuid4`: perde-se a idempotência, mas não o evento. Mesma escolha do quali
    (`openai_client.py:237`).
    """
    if response_id:
        return f"{provider}:{response_id}"
    return f"{provider}:call:{uuid.uuid4()}"


# ── Parâmetros do transporte ─────────────────────────────────────────────────
# Os quatro primeiros são os do `ApiAppUsageClient` do quali, deliberadamente iguais:
# os dois serviços publicam no MESMO endpoint, e divergir faria o comportamento sob
# api-app degradado depender de qual serviço está chamando.

TENTATIVAS_MAX = 3
BACKOFF_SEGUNDOS = (0.25, 0.75)  # espera ANTES da 2ª e da 3ª tentativa
FALHAS_PARA_ABRIR = 5
JANELA_ABERTO_SEGUNDOS = 30.0

# 1000 slots × ~300 B ≈ 300 KB. Uma sessão grande gera 100–300 eventos; a fila só
# enche se o api-app estiver lento E houver várias sessões concorrentes — que é
# exatamente quando descartar é o comportamento certo.
FILA_MAXSIZE = 1000

# O log de fila cheia é limitado no tempo porque a fila enche justamente sob pressão:
# um log por evento descartado transformaria o coletor de telemetria na fonte da
# pressão que ele está reportando (RN-024).
LOG_FILA_CHEIA_INTERVALO_SEGUNDOS = 30.0

# Passo do `get` do despachante. Não é espera: é o que permite a thread perceber o
# pedido de encerramento sem sentinela na fila — e uma sentinela precisaria de espaço
# numa fila que pode estar CHEIA, que é justamente o caso em que `close` não pode
# pendurar (RN-029). É também o teto da latência de `close`, e por isso é curto: a
# suíte constrói um sink por caso, e cada milissegundo aqui é pago dezenas de vezes.
_POLL_SEGUNDOS = 0.02

_STATUS_OK = frozenset({200, 201})


class UsageSink:
    """Fila de eventos + uma thread despachante, por processo.

    `enqueue` é o único método que o motor chama, e ele **nunca bloqueia e nunca
    levanta**: é chamado de dentro de `_emit_usage`, no caminho crítico de toda
    resposta do provedor.
    """

    def __init__(
        self,
        base_url: str,
        *,
        timeout: float = 2.0,
        maxsize: int = FILA_MAXSIZE,
        sleep: Optional[Callable[[float], None]] = None,
        monotonic: Optional[Callable[[], float]] = None,
        transport: Optional[httpx.BaseTransport] = None,
    ) -> None:
        """Sobe a fila, o cliente HTTP compartilhado e a thread despachante.

        Args:
            base_url: URL base do api-app. O path interno é acrescentado aqui.
            timeout: Timeout de CADA tentativa, em segundos.
            maxsize: Teto da fila. Cheia, o evento NOVO é descartado.
            sleep: Injeção do backoff (os testes passam um no-op).
            monotonic: Injeção do relógio do breaker (os testes controlam o tempo).
            transport: Transporte httpx. `None` = o real. Os testes passam um dublê.

        `sleep` e `monotonic` são injetáveis pelo mesmo motivo do
        `ApiAppUsageClient` (`api_app_usage_client.py:75-77`): testar a janela de 30 s
        do breaker sem esperar 30 s de relógio real. A suíte deste serviço já pagou
        essa conta uma vez — foi de 26 s para 133 s quando um retry passou a dormir de
        verdade (ver `_sem_espera_entre_tentativas`, `conftest.py:161`).

        `transport` existe pelo mesmo motivo, e o número foi MEDIDO: o transporte
        default do httpx custa ~0,22 s de construção (contexto SSL + pool), contra
        ~0,1 ms com um transporte dado. Com um sink por caso de teste, isso somava ~8 s
        de relógio de parede. O dublê ainda é melhor por fidelidade: o teste passa pelo
        código real do httpx (status, exceções, serialização), em vez de substituir o
        `post` e verificar o dublê em vez do produto.
        """
        self._url = f"{base_url.rstrip('/')}/internal/llm-usage"
        self._timeout = timeout
        self._sleep = sleep or time.sleep
        self._monotonic = monotonic or time.monotonic

        self._fila: "queue.Queue[UsageEvent]" = queue.Queue(maxsize=maxsize)
        # Cliente compartilhado: um `httpx.Client` por evento pagaria handshake
        # TCP/TLS em cada publicação. É thread-safe, mas só UMA thread o usa.
        self._client = httpx.Client(timeout=timeout, transport=transport)

        self._falhas_consecutivas = 0
        self._aberto_ate = 0.0
        # `-inf` para o PRIMEIRO descarte por fila cheia sempre logar, qualquer que
        # seja a origem do relógio monotônico injetado.
        self._ultimo_log_fila_cheia = float("-inf")
        self._descartados_fila_cheia = 0

        self._encerrando = threading.Event()
        self._thread = threading.Thread(
            target=self._dispatch_loop, name="llm-usage-sink", daemon=True
        )
        self._thread.start()

    # ── caminho crítico: só isto roda nas threads do motor ───────────────────

    def enqueue(self, event: UsageEvent) -> None:
        """Enfileira sem bloquear e sem levantar. Fila cheia descarta o evento NOVO.

        Descartar o novo em vez do mais antigo é deliberado: com a fila cheia, o mais
        antigo já está a caminho de ser despachado, e um `get_nowait` para abrir espaço
        competiria com o despachante por lock — no caminho crítico do motor.
        """
        try:
            self._fila.put_nowait(event)
        except queue.Full:
            self._registrar_fila_cheia()
        # Exceção ampla proposital: telemetria nunca propaga para o motor (RN-028).
        except Exception:  # noqa: BLE001
            logger.warning("usage_enqueue_falhou", exc_info=True)

    def _registrar_fila_cheia(self) -> None:
        """Conta o descarte e loga no máximo 1×/30 s.

        O contador é best-effort de propósito: um lock aqui seria contenção entre
        todas as worker threads do motor para acertar o número de uma linha de log.
        """
        self._descartados_fila_cheia += 1
        agora = self._monotonic()
        if agora - self._ultimo_log_fila_cheia < LOG_FILA_CHEIA_INTERVALO_SEGUNDOS:
            return
        self._ultimo_log_fila_cheia = agora
        logger.error(
            "usage_queue_full descartados_acumulados=%d maxsize=%d — api-app lento ou "
            "fora; os eventos desta janela não voltam",
            self._descartados_fila_cheia,
            self._fila.maxsize,
        )

    # ── despachante: roda na thread daemon, fora do motor ────────────────────

    def _dispatch_loop(self) -> None:
        """Consome a fila até ela secar com `close()` pedido.

        Sem sentinela na fila, e o motivo é concreto: a sentinela precisaria de um slot
        numa fila que pode estar CHEIA — exatamente o caso em que `close` não pode
        pendurar. O `get` com timeout curto resolve sem esse acoplamento.
        """
        while True:
            try:
                event = self._fila.get(timeout=_POLL_SEGUNDOS)
            except queue.Empty:
                if self._encerrando.is_set():
                    return
                continue
            try:
                self._despachar(event)
            # Exceção ampla proposital: nada aqui pode matar a thread despachante —
            # uma thread morta faz a coleta parar em silêncio pelo resto do processo.
            except Exception:  # noqa: BLE001
                logger.warning("usage_dispatch_falhou", exc_info=True)
            finally:
                self._fila.task_done()

    def _despachar(self, event: UsageEvent) -> None:
        """Aplica as duas recusas baratas e, sobrando, publica."""
        if not event.tenant_id:
            # RN-015: publicar com tenant vazio produziria 4xx em série no api-app
            # (`z.string().uuid()` + FK) e abriria o breaker por um erro NOSSO de
            # programação, calando a coleta legítima de todos os outros tenants.
            logger.error(
                "usage_tenant_ausente event_key=%s operation=%s correlation_id=%s — "
                "chamada LLM medida sem tenant; evento descartado sem POST",
                event.event_key,
                event.operation,
                event.correlation_id,
            )
            return

        if self._circuito_aberto():
            logger.warning(
                "usage_publish_skipped motivo=circuito_aberto event_key=%s correlation_id=%s",
                event.event_key,
                event.correlation_id,
            )
            return

        self._post_com_retry(event)

    def _post_com_retry(self, event: UsageEvent) -> None:
        """Publica com até `TENTATIVAS_MAX` tentativas. Nunca levanta.

        Uma passagem por aqui conta como UMA falha para o breaker, não uma por
        tentativa: senão dois eventos consecutivos com 5xx já abririam o circuito.
        """
        payload = event.to_payload()

        for tentativa in range(TENTATIVAS_MAX):
            try:
                response = self._client.post(self._url, json=payload)
            except httpx.HTTPError as exc:
                # Timeout e erro de conexão são transitórios: é o caso que o retry
                # existe para cobrir.
                if self._esperar_ou_desistir(tentativa):
                    continue
                logger.error(
                    "usage_publish_failed event_key=%s correlation_id=%s operation=%s "
                    "tentativas=%d error=%s",
                    event.event_key,
                    event.correlation_id,
                    event.operation,
                    TENTATIVAS_MAX,
                    exc,
                )
                self._registrar_falha(event.event_key)
                return
            # Exceção ampla proposital: medir não derruba nada, nem a própria thread.
            except Exception as exc:  # noqa: BLE001
                logger.error(
                    "usage_publish_failed event_key=%s correlation_id=%s error=%s",
                    event.event_key,
                    event.correlation_id,
                    exc,
                )
                self._registrar_falha(event.event_key)
                return

            if response.status_code in _STATUS_OK:
                self._registrar_sucesso()
                return

            if response.status_code < 500:
                # 4xx é o api-app dizendo que o PAYLOAD está errado — reenviar o
                # mesmo payload daria a mesma resposta. Desiste na hora e loga, para
                # o evento não sumir sem rastro.
                logger.error(
                    "usage_publish_rejected status=%d event_key=%s correlation_id=%s "
                    "operation=%s",
                    response.status_code,
                    event.event_key,
                    event.correlation_id,
                    event.operation,
                )
                self._registrar_falha(event.event_key)
                return

            if self._esperar_ou_desistir(tentativa):
                continue

            logger.error(
                "usage_publish_failed status=%d event_key=%s correlation_id=%s "
                "operation=%s tentativas=%d",
                response.status_code,
                event.event_key,
                event.correlation_id,
                event.operation,
                TENTATIVAS_MAX,
            )
            self._registrar_falha(event.event_key)
            return

    def _esperar_ou_desistir(self, tentativa: int) -> bool:
        """Dorme o backoff da próxima tentativa; `False` quando não há mais.

        Args:
            tentativa: Índice 0-based da tentativa que acabou de falhar.

        Returns:
            True se ainda cabe outra tentativa (já esperou o backoff).
        """
        if tentativa >= TENTATIVAS_MAX - 1:
            return False
        self._sleep(BACKOFF_SEGUNDOS[tentativa])
        return True

    # ── circuit breaker ──────────────────────────────────────────────────────
    # Não há half-open explícito: expirada a janela, o próximo evento é uma tentativa
    # real; se falhar, `falhas` já está em 5 e o circuito reabre na hora. Mesma
    # simplificação do quali (`api_app_usage_client.py:96-98`), e suficiente para o
    # objetivo — que é não pagar RTT com o api-app fora, não recuperar eventos.

    def _circuito_aberto(self) -> bool:
        """True enquanto a janela de indisponibilidade não expirou."""
        return self._monotonic() < self._aberto_ate

    def _registrar_sucesso(self) -> None:
        """2xx zera o contador e fecha o circuito."""
        self._falhas_consecutivas = 0
        self._aberto_ate = 0.0

    def _registrar_falha(self, event_key: str) -> None:
        """Contabiliza a falha e abre o circuito ao atingir o limite."""
        self._falhas_consecutivas += 1
        if self._falhas_consecutivas >= FALHAS_PARA_ABRIR:
            self._aberto_ate = self._monotonic() + JANELA_ABERTO_SEGUNDOS
            logger.error(
                "usage_circuit_open falhas=%d janela_s=%.0f event_key=%s",
                self._falhas_consecutivas,
                JANELA_ABERTO_SEGUNDOS,
                event_key,
            )

    # ── ciclo de vida ────────────────────────────────────────────────────────

    def close(self, timeout: float = 3.0) -> None:
        """Drena o que der, encerra a thread e fecha o cliente. Idempotente.

        O teto de tempo é o que torna isto compatível com SIGTERM no Fargate, e a
        contrapartida está registrada: a cauda da fila pode não sair. O `finally`
        fecha o `httpx.Client` de todo jeito — deixar socket aberto num processo que
        está morrendo é pior que abortar um POST em voo (que a thread daemon absorve
        no `except` do laço).
        """
        try:
            self._encerrando.set()
            self._thread.join(timeout=timeout)
            if self._thread.is_alive():
                logger.warning(
                    "usage_close_incompleto pendentes=%d timeout_s=%.1f — eventos "
                    "não publicados neste shutdown",
                    self._fila.qsize(),
                    timeout,
                )
        finally:
            try:
                self._client.close()
            except Exception:  # noqa: BLE001
                logger.warning("usage_client_close_falhou", exc_info=True)


# ── singleton do processo ─────────────────────────────────────────────────────
# O breaker só protege se o estado for COMPARTILHADO: um sink por sessão reiniciaria o
# contador de falhas a cada geração e o circuito nunca abriria. A fila e a conexão
# HTTP viajam junto, pelo mesmo motivo.

_sink_singleton: Optional[UsageSink] = None
# Serializa init/close. `get_usage_sink` NÃO pega o lock: ele é chamado em toda
# resposta do provedor, e um lock ali seria contenção entre as worker threads do motor
# para ler uma referência que muda duas vezes na vida do processo.
_sink_lock = threading.Lock()


def init_usage_sink(base_url: str, **kwargs) -> UsageSink:
    """Sobe o sink do processo. Chamado UMA vez, no `lifespan` do `main.py`.

    Args:
        base_url: URL base do api-app (`config.API_APP_INTERNAL_URL`).
        **kwargs: Repassados ao construtor (`timeout`, `maxsize`, `sleep`, `monotonic`).

    Returns:
        O sink do processo. Um init com sink já de pé fecha o anterior — senão a
        thread órfã seguiria despachando para a URL antiga.
    """
    global _sink_singleton
    with _sink_lock:
        if _sink_singleton is not None:
            _sink_singleton.close()
        _sink_singleton = UsageSink(base_url, **kwargs)
        return _sink_singleton


def get_usage_sink() -> Optional[UsageSink]:
    """O sink do processo, ou `None` quando ele não foi construído.

    `None` é o predicado de "não medir" em TODA a feature, e `_emit_usage` sai antes de
    qualquer custo quando o vê — inclusive antes de cobrar escopo no strict mode.

    ⚠ O que `None` significa MUDOU. Enquanto existiu `CREW_LLM_USAGE_ENABLED`, era o
    estado esperado de um ambiente que optou por não medir. A coleta não tem mais chave
    de desligar, então num processo de serviço `None` só acontece quando o
    `init_usage_sink` do `lifespan` falhou — e o `main.py` logou `llm_usage=falhou`.
    Fora do serviço (testes de unidade, scripts que importam `llm.provider` sem subir o
    app) segue sendo o estado normal: ninguém chamou `init`.
    """
    return _sink_singleton


def close_usage_sink(timeout: float = 3.0) -> None:
    """Fecha o sink do processo. Idempotente; chamado no shutdown."""
    global _sink_singleton
    with _sink_lock:
        if _sink_singleton is not None:
            _sink_singleton.close(timeout=timeout)
            _sink_singleton = None
