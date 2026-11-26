"""
Rotas de sessão — assíncronas: o POST cria a sessão e roda o pipeline numa
thread; o progresso sai por SSE em /sessions/{id}/stream conforme cada fase
completa. GET devolve o estado consolidado (persistido em Postgres/RDS).

⚠ Fronteira async: `store.*` agora é assíncrono. As rotas que só tocam o store são
`async def` + `await`. Os contextos SÍNCRONOS — o worker `_run_session` (thread daemon)
e as rotas de stream/chat (gerador SSE / chamada LLM bloqueante) — falam com o banco
pela ponte `db.db_call(store.*)`, que marshala a corrotina para o loop do app.
"""

import json
import logging
import threading
import time
import uuid
from queue import Empty

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict

import config
import db
import run_trace
import session_live
import store
import corpus_source
import stream_ticket
from tenant import get_resolved_tenant_id
from engine import loader
from engine.models import PhaseArtifact, SessionResult
from corpus_contract import CorpusNotFound
from engine.runner import CrewRunner
from events import broker

router = APIRouter()
log = logging.getLogger(__name__)


class _ConcurrencyGate:
    """Teto de sessões simultâneas. try_acquire() NÃO bloqueia: devolve False
    quando o limite foi atingido (o chamador responde 429). release() ao terminar."""

    def __init__(self, limit: int):
        self._sem = threading.BoundedSemaphore(limit)

    def try_acquire(self) -> bool:
        return self._sem.acquire(blocking=False)

    def release(self) -> None:
        self._sem.release()


# Em memória, por processo (o motor roda single-process; ver slide de escala pra
# multi-instância: aí o teto vira fila/worker pool externo).
_session_gate = _ConcurrencyGate(config.MAX_CONCURRENT_SESSIONS)

# Janela mínima entre dois heartbeats de progresso, em segundos.
#
# Constante de código, e não env, de propósito: este serviço é "nada default" — toda env
# é obrigatória, vive no Secret Manager e tem teste de paridade de provisionamento. Uma
# env nova custaria secret + infra + paridade para um throttle de UI. Precedente ao lado:
# `db.CONNECT_TIMEOUT_S`, `db.BOOT_RETRY_ATTEMPTS`.
PROGRESS_HEARTBEAT_S = 10.0

# Texto de `detail` das 404 de sessão — e do payload `error` do SSE `ended`, que usa o
# MESMO texto de propósito. É contrato com o front, que pode estar comparando a string:
# a constante existe para que os 8 pontos não divirjam por edição de um só.
SESSAO_NAO_ENCONTRADA = "sessão não encontrada"


class CreateSession(BaseModel):
    # Campo desconhecido é REJEITADO (422), não ignorado. É isto que faz um cliente que
    # ainda mande `models` receber um erro em vez de ter o override descartado em
    # silêncio — e impede que a escolha de modelo volte por acidente.
    model_config = ConfigDict(extra="forbid")

    challenge: str
    # Sem default: um POST sem `squad` rodava um time que ninguém escolheu — e, com ele,
    # a receita daquele time (a receita não é escolha à parte: vem do manifesto do squad,
    # onde `recipe` é campo obrigatório).
    squad: str
    # ⚠ O campo `models` (override de provider/modelo por fase) foi REMOVIDO. Ele não só
    # revelava a config: DAVA CONTROLE — qualquer cliente escolhia qual LLM rodaria a
    # sessão. E era um oráculo mesmo sem ler resposta nenhuma: bastava mandar specs e
    # comparar 200 × 422 para mapear o que está configurado atrás. Quem roda cada fase é
    # decisão do OPERADOR, por env.
    # HITL opt-in. ⚠ DV-1: é o único default que sobrou no contrato, mantido de propósito
    # para não quebrar a criação de sessões autônomas pela UI, que hoje só envia o campo
    # quando ligado. Fecha quando o cliente passar a enviá-lo sempre.
    hitl: bool = False
    # Idempotência opt-in: o cliente manda uma chave estável do pedido (ex.:
    # "squad::desafio"). Se já existe sessão VIVA (running/awaiting) com a mesma
    # chave, o POST devolve essa sessão em vez de criar outra. Fecha o vazamento
    # de sessões duplicadas quando a página recarrega com o fetch em voo (o
    # servidor processa, a resposta nunca chega e o cliente reposta).
    client_key: str | None = None


class ApproveGate(BaseModel):
    """Confirmação de um gate. `adjustment` = texto de ajuste (ex.: critérios
    editados); `winner` = vencedora escolhida no gate de decisão. Ambos opcionais:
    aprovar sem nada = seguir com o que o time produziu."""
    adjustment: str | None = None
    winner: str | None = None


def _run_session(
    sid: str,
    squad_slug: str,
    challenge: str,
    resume: bool = False,
    tenant_id: str = "",
) -> None:
    """Executa o pipeline numa thread; persiste e publica cada fase.

    Com `resume=True`, retoma de onde uma sessão pausou num gate: reconstrói as
    fases já feitas + os ajustes do usuário do store e segue da fase seguinte."""
    # Sem override por sessão: o runner usa o provider/modelo que o OPERADOR configurou
    # (`get_llm_provider`/`get_synth_provider`, ambos fail-loud no boot). O parâmetro
    # `models`, que deixava o CLIENTE escolher, saiu junto com o campo do contrato.
    runner = CrewRunner()

    # HITL dinâmico: o modo é relido a cada gate do registro EM MEMÓRIA, então trocar o
    # modo com a sessão rodando (PATCH /hitl) vale a partir do próximo gate elegível —
    # sem reiniciar a thread e sem um `db_call` por gate. Quem cria a entrada é a rota
    # (ver `session_live`), o que fecha a corrida entre o PATCH e a subida da thread.
    gate_pause = lambda phase: bool(phase.gate) and session_live.get_hitl(sid, default=False)  # noqa: E731

    # TUDO que a run lê do banco, numa travessia só. Antes eram de 8 a 14 ao longo da
    # execução (medido nos seis times do catálogo: manifesto, receita, um agente e um
    # dossiê por membro, rubrica, template do readout, modo HITL por gate), mais 2 na
    # retomada — cada uma marshalando uma corrotina para o loop do app e bloqueando esta
    # thread.
    # (a travessia `db_call` acontece DENTRO do loader — daqui é chamada síncrona comum)
    bundle = loader.load_run_bundle(squad_slug, sid=sid, resume=resume)

    # Histórico de execução: uma linha JSON no log ao final, com o tempo de cada fase e
    # de cada chamada de LLM. Emitido nos QUATRO desfechos (done, pausa em gate, erro
    # tratado e exceção) pelo `finally` lá embaixo. Note que a retomada de um gate roda
    # nesta mesma função numa thread NOVA: ela produz o SEU registro, com resume=true —
    # uma sessão com gate rende 2+ traces, correlacionáveis por session_id.
    # Snapshot do modo no início da run: decide a condução das fases de gate (roteiro
    # interativo × variante auto). Diferente do `gate_pause` (que re-lê a cada gate), a
    # fase já gerada não muda de condução; a retomada pós-approve passa por aqui de novo
    # e re-lê o modo fresco. Uma leitura só, compartilhada com o histórico.
    interactive = session_live.get_hitl(sid, default=False)
    trace = run_trace.RunTrace(
        session_id=sid,
        squad_slug=squad_slug,
        resume=resume,
        interactive=interactive,
        resumed_from_phases=len(bundle.done_artifacts),
        tenant_id=tenant_id,
    )
    outcome = "error"
    trace_error: str | None = None

    def on_phase(a: PhaseArtifact) -> None:
        db.db_call(store.add_artifact(sid, a))
        broker.publish(sid, {"type": "phase", "data": a.model_dump()})

    def on_plan(plan: dict) -> None:
        # Roteiro da sessão. Vai para o registro vivo TAMBÉM, porque quem conecta o
        # stream depois do início precisa dele no catch-up.
        session_live.set_plan(sid, plan)
        broker.publish(sid, {"type": "plan", "data": plan})

    # Instante da última publicação de progresso — de transição OU de heartbeat. O
    # heartbeat é "não houve novidade há N segundos", então uma transição de fase conta
    # como novidade e reinicia a janela. Sem isto, o primeiro delta logo após um
    # `running` publicaria um `generating` redundante com o evento que acabou de sair.
    ultimo_progresso = [0.0]

    def on_progress(progress: dict) -> None:
        ultimo_progresso[0] = time.monotonic()
        session_live.set_progress(sid, progress)
        broker.publish(sid, {"type": "progress", "data": progress})

    def on_token(phase_id: str, kind: str, delta: str) -> None:
        # O DELTA NÃO SAI DAQUI. Era publicado como evento `token` e virava texto picado
        # na tela: fora de ordem no spawn paralelo, sem markdown, e sem dizer quanto
        # falta. O texto continua saindo inteiro, no `phase`, quando a fase conclui.
        #
        # O que o delta ainda serve: provar que o modelo está gerando AGORA. Um timer
        # provaria só que a thread está viva. Daí o heartbeat — o progresso corrente
        # reemitido, sem conteúdo, no máximo uma vez a cada PROGRESS_HEARTBEAT_S.
        agora = time.monotonic()
        if agora - ultimo_progresso[0] < PROGRESS_HEARTBEAT_S:
            return
        atual = (session_live.snapshot(sid) or {}).get("progress")
        if not atual:
            return  # sem fase corrente não há estado a reforçar
        ultimo_progresso[0] = agora
        broker.publish(sid, {"type": "progress", "data": {**atual, "activity": "generating"}})

    degraded = panel_ok = panel_total = None
    try:
        result = runner.run(
            bundle=bundle, challenge=challenge, session_id=sid,
            on_phase=on_phase, on_token=on_token, gate_pause=gate_pause,
            on_plan=on_plan, on_progress=on_progress,
            trace=trace,
            interactive=interactive,
        )
        # Pausou num gate: persiste 'awaiting' + o gate, avisa o stream e retorna.
        # O entregável NÃO é construído aqui (só ao concluir). A vaga é liberada no
        # finally — uma sessão parada não segura slot enquanto o usuário decide.
        if result.status == "paused" and result.paused_gate is not None:
            db.db_call(store.set_gate(sid, result.paused_gate.kind, result.paused_gate.phase_id))
            db.db_call(store.set_status(sid, "awaiting"))
            broker.publish(sid, {"type": "gate", "data": result.paused_gate.model_dump()})
            log.info("[session %s] aguardando gate '%s'", sid, result.paused_gate.kind)
            outcome = "paused"
            return  # o `finally` ainda emite o histórico deste segmento
        db.db_call(store.set_readout(sid, result.readout))
        ended = {
            "status": "done",
            "readout": result.readout,
            "readout_format": result.readout_format,
        }
        if result.deliverable is not None:
            d = result.deliverable
            db.db_call(store.set_deliverable(
                sid, result.readout_format, d.degraded, d.panel_ok, d.panel_total, d.data
            ))
            ended.update(
                degraded=d.degraded, panel_ok=d.panel_ok, panel_total=d.panel_total, data=d.data
            )
            degraded, panel_ok, panel_total = d.degraded, d.panel_ok, d.panel_total
        db.db_call(store.set_status(sid, "done"))
        broker.publish(sid, {"type": "ended", "data": ended})
        log.info("[session %s] done: %d artefatos", sid, len(result.artifacts))
        outcome = "done"
    except Exception as exc:  # noqa: BLE001 — fail-loud no lab
        log.exception("[session %s] falhou", sid)
        db.db_call(store.set_status(sid, "error", str(exc)))
        broker.publish(sid, {"type": "ended", "data": {"status": "error", "error": str(exc)}})
        trace_error = str(exc)
    finally:
        # Libera a vaga do teto de concorrência (sempre: done ou erro). Vem ANTES da
        # emissão do histórico: a vaga é recurso do produto, o trace é medição.
        _session_gate.release()
        # E encerra o registro vivo — inclusive na pausa em gate, que retorna no meio da
        # função. A retomada recria a entrada com o modo fresco do banco.
        session_live.end(sid)
        try:
            trace.finish(
                outcome, degraded=degraded, panel_ok=panel_ok, panel_total=panel_total,
                models_effective=_effective_models(), error=trace_error,
            )
        except Exception:  # noqa: BLE001 — histórico não pode ser a última coisa a quebrar
            log.warning("[session %s] falha ao emitir o histórico de execução", sid, exc_info=True)


def _effective_models() -> dict[str, str]:
    """O par (fases, síntese) que vai rodar — o que o OPERADOR configurou.

    Gravado na sessão para permitir, mais tarde, provar qual modelo produziu um
    entregável. É registro de AUDITORIA: fica no banco e no log, e não sai na resposta
    de `GET /sessions/{id}` (ver o `response_model_exclude` da rota).

    Antes recebia o override da sessão. `_validate_models`, que resolvia cada spec do
    cliente na admissão, saiu junto: sem campo `models` no contrato não há spec para
    validar — e era aquele 200 × 422 que revelava a config mesmo sem nenhum campo de
    resposta citando provider ou modelo."""
    return {
        "geral": f"{config.LLM_PROVIDER}:{config.active_model()}",
        "synth": f"{config.SYNTH_PROVIDER}:{config.SYNTH_MODEL}",
    }


@router.post("/sessions")
async def create_session(
    body: CreateSession,
    tenant_id: str = Depends(get_resolved_tenant_id),
):
    if not body.challenge.strip():
        raise HTTPException(status_code=422, detail="challenge vazio")
    try:
        # `await` direto no store: esta rota roda NO event loop, e `engine.loader`
        # atravessa `db.db_call`, que daqui seria deadlock permanente.
        squad = await corpus_source.load_squad(body.squad)
    except CorpusNotFound:
        raise HTTPException(status_code=404, detail=f"time '{body.squad}' não encontrado")

    # Idempotência: mesma chave com sessão viva → devolve a existente (o worker
    # dela segue rodando; nenhuma vaga nova é consumida).
    if body.client_key:
        # Escopado por tenant: a chave é `"${squad}::${challenge}"` montada no front, então
        # dois clientes com o mesmo desafio colidem — e sem o tenant o segundo receberia a
        # sessão do primeiro (SQTEN-09).
        prior = await store.find_alive_by_client_key(body.client_key, tenant_id)
        if prior:
            log.info("[session %s] reutilizada via client_key (status=%s)", prior["id"], prior["status"])
            return {"session_id": prior["id"], "status": prior["status"], "reused": True}

    # Teto de sessões simultâneas: não estoura a máquina nem o rate limit do
    # provider. Cheio → 429 (o cliente tenta de novo em instantes).
    if not _session_gate.try_acquire():
        raise HTTPException(
            status_code=429,
            detail=(
                f"Limite de {config.MAX_CONCURRENT_SESSIONS} sessões simultâneas atingido. "
                "Tente novamente em instantes."
            ),
        )
    sid = uuid.uuid4().hex[:12]
    try:
        await store.create_session(
            sid, squad.name, squad.recipe, body.challenge.strip(), tenant_id,
            hitl=body.hitl, squad_slug=body.squad,
            client_key=body.client_key,
            models_effective=_effective_models(),
        )
        # Registro vivo ANTES da thread: é a rota que conhece o modo pedido, e é isso que
        # fecha a corrida com o `PATCH /hitl`. Se quem registrasse fosse o worker,
        # existiria uma janela entre ele ler o modo e registrá-lo em que um PATCH seria
        # aceito, gravado no banco e depois sobrescrito pelo valor velho.
        session_live.start(sid, hitl=body.hitl)
        threading.Thread(
            target=_run_session,
            # O tenant viaja como ARGUMENTO para a thread: ela não tem `Request`, e a
            # decisão de borda já foi tomada. É só para o registro de execução — a
            # autorização aconteceu antes de a thread existir.
            args=(sid, body.squad, body.challenge.strip(), False, tenant_id),
            daemon=True,
        ).start()
    except Exception:
        _session_gate.release()  # falhou antes do worker rodar: devolve a vaga
        session_live.end(sid)    # e não deixa registro órfão de uma thread que não subiu
        raise
    log.info("[session %s] iniciada (squad=%s, hitl=%s)", sid, body.squad, body.hitl)
    return {"session_id": sid, "status": "running"}


@router.post("/sessions/{sid}/approve")
async def approve_gate(
    sid: str,
    body: ApproveGate,
    tenant_id: str = Depends(get_resolved_tenant_id),
):
    """Confirma um gate HITL e retoma o pipeline da fase seguinte. Idempotente só
    não é: só vale quando a sessão está 'awaiting'. Reacquire a vaga de concorrência
    (cheio → 429); grava o ajuste no gate pendente e relança em modo resume.

    ⚠ ORDEM QUE IMPORTA: o gate de tenant (o 404 abaixo) sai ANTES do `try_acquire()`.
    Invertido, um pedido de outro tenant consumiria uma das poucas vagas simultâneas do
    serviço para depois ser recusado — um jeito de derrubar a capacidade do motor sem ter
    acesso a nada. É o mesmo princípio que já vale para o 422 do `POST /sessions`."""
    s = await store.get_session(sid, tenant_id)
    if s is None:
        raise HTTPException(status_code=404, detail=SESSAO_NAO_ENCONTRADA)
    if s.status != "awaiting" or s.paused_gate is None:
        raise HTTPException(status_code=409, detail="sessão não está aguardando confirmação")

    # Reacquire a vaga liberada na pausa. Cheio → 429 (o estado segue 'awaiting').
    if not _session_gate.try_acquire():
        raise HTTPException(
            status_code=429,
            detail=(
                f"Limite de {config.MAX_CONCURRENT_SESSIONS} sessões simultâneas atingido. "
                "Tente novamente em instantes."
            ),
        )
    try:
        phase_id = s.paused_gate.phase_id
        parts: list[str] = []
        if body.winner and body.winner.strip():
            parts.append(f"Vencedora confirmada pelo facilitador: {body.winner.strip()}.")
        if body.adjustment and body.adjustment.strip():
            parts.append(body.adjustment.strip())
        if parts:
            await store.add_adjustment(sid, phase_id, "\n".join(parts))
        await store.clear_gate(sid)
        await store.set_status(sid, "running")
        info = await store.get_resume_info(sid, tenant_id) or {}
        # A retomada roda numa thread NOVA: recria o registro vivo, com o modo lido aqui
        # (contexto async, `await` direto — `db_call` daqui seria deadlock).
        session_live.start(sid, hitl=await store.get_hitl(sid))
        threading.Thread(
            target=_run_session,
            args=(sid, info.get("squad_slug", ""), info.get("challenge", s.challenge)),
            kwargs={"resume": True, "tenant_id": tenant_id},
            daemon=True,
        ).start()
    except Exception:
        _session_gate.release()  # falhou antes do worker rodar: devolve a vaga
        session_live.end(sid)
        raise
    log.info("[session %s] gate aprovado, retomando", sid)
    return {"session_id": sid, "status": "running"}


@router.get(
    "/sessions/{sid}",
    response_model=SessionResult,
    # `models_effective` continua PERSISTIDO (é o registro de auditoria de qual modelo
    # produziu o entregável) mas não sai na resposta: era por aqui que qualquer cliente
    # de uma sessão lia `{"geral": "azure:gpt-5.4"}`. Auditoria se faz no banco e no log,
    # não no corpo de uma rota que o ALB publica sem auth.
    response_model_exclude={"models_effective"},
)
async def get_session(sid: str, tenant_id: str = Depends(get_resolved_tenant_id)):
    # 404 (e não 403) para sessão de outro tenant: um 403 confirmaria que o id existe, e
    # com isso a rota viraria um oráculo de enumeração. Mesma escolha do personas
    # (`entrevista_service.py:57-59`).
    s = await store.get_session(sid, tenant_id)
    if s is None:
        raise HTTPException(status_code=404, detail=SESSAO_NAO_ENCONTRADA)
    return s


@router.get("/sessions")
async def list_sessions(tenant_id: str = Depends(get_resolved_tenant_id)):
    return await store.list_sessions(tenant_id)


class RenameSession(BaseModel):
    challenge: str


@router.patch("/sessions/{sid}")
async def rename_session(
    sid: str,
    body: RenameSession,
    tenant_id: str = Depends(get_resolved_tenant_id),
):
    """Renomeia o desafio de uma sessão (edição pelo card de atividade)."""
    challenge = body.challenge.strip()
    if not challenge:
        raise HTTPException(status_code=422, detail="challenge vazio")
    if not await store.rename_session(sid, challenge, tenant_id):
        raise HTTPException(status_code=404, detail=SESSAO_NAO_ENCONTRADA)
    return {"session_id": sid, "challenge": challenge}


class PatchHitl(BaseModel):
    hitl: bool


@router.patch("/sessions/{sid}/hitl")
async def patch_hitl(
    sid: str,
    body: PatchHitl,
    tenant_id: str = Depends(get_resolved_tenant_id),
):
    """Troca o modo auto/manual de uma sessão ao vivo. NÃO reinicia a thread: o worker
    relê o modo a cada gate, então a mudança vale a partir do próximo gate elegível.
    Sessão parada num gate segue aguardando o approve mesmo se virar auto (MVP).

    Grava nos DOIS lugares: no banco (fonte para a próxima retomada, que recria o
    registro) e no registro vivo (fonte para a thread que já está rodando). Gravar só no
    banco faria o PATCH não ter efeito nenhum na sessão em curso."""
    # `set_hitl` já devolve False para sessão inexistente OU de outro tenant — uma escrita
    # condicional, sem leitura extra antes. O `session_live.set_hitl` (registro em memória
    # da thread viva) só é tocado DEPOIS de a escrita no banco confirmar que a sessão é
    # deste tenant: invertido, um pedido alheio mudaria o modo da thread de outro cliente
    # e o 404 sairia com o efeito colateral já feito.
    if not await store.set_hitl(sid, body.hitl, tenant_id):
        raise HTTPException(status_code=404, detail=SESSAO_NAO_ENCONTRADA)
    session_live.set_hitl(sid, body.hitl)
    log.info("[session %s] modo trocado ao vivo: hitl=%s", sid, body.hitl)
    return {"session_id": sid, "hitl": body.hitl}


@router.delete("/sessions/{sid}")
async def delete_session(sid: str, tenant_id: str = Depends(get_resolved_tenant_id)):
    """Exclui a sessão e seus artefatos/chat (exclusão pelo card de atividade)."""
    if not await store.delete_session(sid, tenant_id):
        raise HTTPException(status_code=404, detail=SESSAO_NAO_ENCONTRADA)
    return {"deleted": sid}


@router.post("/sessions/{sid}/stream/ticket")
async def mint_stream_ticket(sid: str, tenant_id: str = Depends(get_resolved_tenant_id)):
    """Passo 1 do SSE autenticado: emite um ticket de curta duração para abrir o
    stream de `sid`. Vai por `fetch` (Bearer) — o gateway exige JWT nesta rota (só o
    `/stream` puro é isento). 404 se a sessão não existe **ou é de outro tenant**.

    É AQUI que o escopo do stream é decidido: o `/stream` em si não exige header (o
    `EventSource` não manda nenhum) e confia no ticket, que só nasce nesta rota, já
    escopada, e cujo claim é por `sid`."""
    s = await store.get_session(sid, tenant_id)
    if s is None:
        raise HTTPException(status_code=404, detail=SESSAO_NAO_ENCONTRADA)
    return stream_ticket.emitir(sid)


def _sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


def _ended_payload(s: SessionResult) -> dict:
    """O corpo do evento `ended`.

    Existe porque o encerramento acontece em DOIS pontos — a sessão já terminada no
    catch-up e o watchdog do laço — e os dois têm de dizer exatamente a mesma coisa. Os
    campos de degradação são o que impede a UI de tratar entregável parcial como pleno."""
    ended = {
        "status": s.status,
        "readout": s.readout,
        "error": s.error,
        "readout_format": s.readout_format,
    }
    if s.deliverable is not None:
        ended.update(
            degraded=s.deliverable.degraded,
            panel_ok=s.deliverable.panel_ok,
            panel_total=s.deliverable.panel_total,
            data=s.deliverable.data,
        )
    return ended


def _catchup(sid: str, s: SessionResult, sent: set[str]):
    """Recuperação para quem chega no meio (F5, deep-link, token rotacionado).

    Ordem importa: o PROGRESSO vem antes das fases porque o cliente precisa do roteiro
    para ter onde encaixar o texto que vem a seguir. O progresso sai do registro em
    memória — não é persistido, por decisão —, então uma sessão encerrada (ou um processo
    reiniciado) simplesmente não tem isto, e o catch-up segue como era antes.

    `sent` é populado aqui: é o que impede a mesma fase de sair duas vezes quando ela
    também chegar pela fila."""
    vivo = session_live.snapshot(sid) or {}
    if vivo.get("plan"):
        yield _sse("plan", vivo["plan"])
    if vivo.get("progress"):
        yield _sse("progress", vivo["progress"])
    for a in s.artifacts:
        sent.add(a.phase_id)
        yield _sse("phase", a.model_dump())


# Tipos que o laço ao vivo repassa ao cliente. Evento de tipo desconhecido é IGNORADO em
# silêncio — nunca repassado às cegas: o que sai daqui é contrato com o `EventSource`.
_TIPOS_AO_VIVO = ("phase", "plan", "progress", "gate", "ended")


def _frame_ao_vivo(ev: dict, sent: set[str]) -> str | None:
    """Traduz um evento da fila em frame SSE. `None` = não emitir (fase repetida ou
    tipo desconhecido)."""
    tipo = ev["type"]
    if tipo not in _TIPOS_AO_VIVO:
        return None
    if tipo == "phase":
        pid = ev["data"]["phase_id"]
        if pid in sent:
            return None
        sent.add(pid)
    return _sse(tipo, ev["data"])


def _ao_vivo(q, sid: str, sent: set[str]):
    """Laço ao vivo: repassa eventos da fila até o `ended`.

    O `Empty` do timeout é o gatilho do WATCHDOG: se o worker terminou sem que o `ended`
    chegasse pela fila (ex.: morreu logo após persistir o status), o encerramento sai do
    store em vez de o cliente ficar em keepalive para sempre."""
    while True:
        try:
            ev = q.get(timeout=1.0)
        except Empty:
            # Sem escopo, e correto: este laço roda DENTRO de um stream já autorizado pelo
            # ticket (claim por `sid`) e não tem `Request` de onde resolver tenant.
            s2 = db.db_call(store.get_session_sem_escopo(sid))
            if s2 is not None and s2.status in ("done", "error"):
                yield _sse("ended", _ended_payload(s2))
                return
            yield ": keepalive\n\n"
            continue
        frame = _frame_ao_vivo(ev, sent)
        if frame is not None:
            yield frame
        if ev["type"] == "ended":
            return


@router.get("/sessions/{sid}/stream")
def stream_session(sid: str, ticket: str = ""):
    # ⚠ ROTA DELIBERADAMENTE SEM `get_resolved_tenant_id`, e não é lacuna: o `EventSource`
    # do navegador não envia header NENHUM (nem Authorization, nem x-user-sub), então exigir
    # identidade aqui simplesmente quebraria o stream. Quem autoriza é o TICKET, emitido só
    # por `POST /sessions/{sid}/stream/ticket` — que passa pelo gate de tenant — de uso único
    # e com o `sid` no claim. O ticket de uma sessão não abre o stream de outra.
    #
    # Auth por ticket: o EventSource não envia Authorization, então o gateway isenta
    # este path de JWT e a barreira vira o ticket na query (validado ANTES de abrir o
    # stream). Inválido/expirado/reutilizado/sid divergente → 401.
    try:
        stream_ticket.validar(ticket, sid)
    except stream_ticket.TicketInvalido:
        raise HTTPException(status_code=401, detail="ticket inválido ou expirado")

    # Rota SÍNCRONA de propósito: o gerador SSE abaixo é síncrono (Starlette o itera
    # numa thread do pool) e usa `queue.Queue.get` bloqueante. Os reads do store vão
    # pela ponte `db.db_call` (marshala para o loop do app; a corrotina roda até o
    # fim, então o abort do cliente não a cancela no meio — sem vazar conexão asyncpg).
    def gen():
        q = broker.subscribe(sid)  # assina ANTES de ler o store (não perde evento)
        sent: set[str] = set()
        try:
            s = db.db_call(store.get_session_sem_escopo(sid))
            if s is None:
                yield _sse("ended", {"status": "error", "error": SESSAO_NAO_ENCONTRADA})
                return

            yield from _catchup(sid, s, sent)

            if s.status in ("done", "error"):
                yield _sse("ended", _ended_payload(s))
                return

            # Parada num gate: emite o gate e SEGUE aberto (não retorna) — a
            # aprovação relança a sessão e os próximos eventos chegam neste stream.
            if s.status == "awaiting" and s.paused_gate is not None:
                yield _sse("gate", s.paused_gate.model_dump())

            yield from _ao_vivo(q, sid, sent)
        finally:
            broker.unsubscribe(sid, q)

    return StreamingResponse(gen(), media_type="text/event-stream")


class ChatMessage(BaseModel):
    question: str


@router.post("/sessions/{sid}/chat")
def chat(
    sid: str,
    body: ChatMessage,
    tenant_id: str = Depends(get_resolved_tenant_id),
):
    # Rota SÍNCRONA de propósito: `CrewRunner().answer()` faz chamada LLM bloqueante
    # (não pode rodar no event loop). Roda no threadpool; os acessos ao store vão
    # pela ponte `db.db_call`.
    #
    # ⚠ A dependency é `async` numa rota `def`, e isso FUNCIONA: o FastAPI resolve as
    # dependencies no event loop e só então despacha o handler para o threadpool. A
    # resolução do tenant não passa por `db_call`, então não há como bater na guarda
    # anti-deadlock de `db.py:206-216` (que é o que aconteceria se um `db_call` fosse
    # chamado de dentro do próprio loop). Afirmado em `test_routes_sessions_tenant.py`.
    s = db.db_call(store.get_session(sid, tenant_id))
    if s is None:
        raise HTTPException(status_code=404, detail=SESSAO_NAO_ENCONTRADA)
    q = body.question.strip()
    if not q:
        raise HTTPException(status_code=422, detail="pergunta vazia")
    # Contexto do chat = markdown das fases (NÃO o readout, que agora é HTML do
    # entregável e poluiria o prompt). Fallback no readout só se não há artefatos.
    context = "\n\n".join(f"## {a.name}\n{a.text}" for a in s.artifacts) or s.readout
    history = "\n".join(
        f"{m['role']}: {m['text']}" for m in db.db_call(store.get_chat(sid, tenant_id)) or []
    )
    answer = CrewRunner().answer(
        challenge=s.challenge, context=context, question=q, history=history
    )
    db.db_call(store.add_chat(sid, "user", q))
    db.db_call(store.add_chat(sid, "assistant", answer))
    return {"answer": answer}


@router.get("/sessions/{sid}/chat")
async def session_chat_history(
    sid: str,
    tenant_id: str = Depends(get_resolved_tenant_id),
):
    """Histórico de chat da sessão. 404 quando ela não existe ou é de outro tenant.

    ⚠ Esta rota NÃO CHECAVA NADA até esta feature: devolvia o chat de qualquer `sid`, de
    qualquer cliente, sem sequer verificar se a sessão existia. `[]` era a resposta tanto
    para "sem conversa" quanto para "não é sua" — é por isso que `store.get_chat` passou a
    distinguir `None` de `[]`."""
    mensagens = await store.get_chat(sid, tenant_id)
    if mensagens is None:
        raise HTTPException(status_code=404, detail=SESSAO_NAO_ENCONTRADA)
    return mensagens
