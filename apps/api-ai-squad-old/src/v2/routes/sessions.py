"""
Rotas v2 de sessão — o motor portado do `aira-demo-febraban` sobre a infraestrutura da v1.

TRÊS rotas nasceram aqui (spec `squad-endpoints-v2`, RF-1/2/3):

    POST /squad/v2/sessions                     cria e dispara a sessão no motor do demo
    POST /squad/v2/sessions/{id}/stream/ticket  emite o ticket do SSE
    GET  /squad/v2/sessions/{id}/stream         acompanha ao vivo

E uma QUARTA entrou por spec própria (`squad-v2-cancelar-sessao`, RF-1):

    POST /squad/v2/sessions/{id}/cancel         interrompe a sessão em execução

Tudo o mais — ler, listar, renomear, excluir, conversar, trocar o modo — continua nas rotas
da v1, SEM alteração, porque a v2 grava nas MESMAS tabelas (`sessions`, `artifacts`, `chat`).
É essa decisão que faz tão poucas rotas bastarem: o que precisa ser versionado é onde a
sessão NASCE (lá se escolhe o motor), como ela é ACOMPANHADA (o canal ao vivo) e como ela é
PARADA — porque a marca de cancelamento é lida pelo runner do motor que está rodando, e a
da v2 não alcançaria uma thread da v1.

⚠ Acrescentar uma quinta exige spec, e `tests/v2/test_boot.py::ROTAS_V2` é o contrato que
falha primeiro quando alguém tenta sem.

⚠ O QUE ESTE MÓDULO NÃO TEM, e é de propósito:

  · store próprio      → usa `store.py` da v1 (importado, não alterado)
  · broker próprio     → usa `events.broker` da v1, o que torna os dois streams
                          intercambiáveis: o da v1 entrega uma sessão da v2 e vice-versa
  · registro vivo      → usa `session_live` da v1
  · teto próprio       → usa `_session_gate` da v1, para que
                          `CREW_MAX_CONCURRENT_SESSIONS` continue sendo o teto do PROCESSO
  · ticket próprio     → usa `stream_ticket` da v1 (mesmo segredo, mesmo Redis)
  · provider de LLM    → usa `llm/provider.py` da v1, que recebeu as capacidades do motor
                          do demo (tool-use, json_schema, erro terminal) como superconjunto
  · tabela própria     → nenhuma. Zero DDL.

⚠ Fronteira async, idêntica à da v1: a rota de criação é `async def` e fala com o store por
`await`; o worker (thread daemon) e o gerador SSE (síncrono, iterado numa thread do pool)
falam pela ponte `db.db_call`. Chamar `db_call` de dentro do loop é deadlock, e `src/db.py`
levanta antes de travar — mas o certo é não chegar lá.

⚠ DESVIOS DELIBERADOS do código do demo (spec §5):
  · o stream EXIGE ticket (o demo abre sem auth; aqui o ALB publica `/squad/*`)
  · sem campo `models` no contrato (o cliente não escolhe a LLM)
  · sem `hitl`: a v2 roda autônoma, porque o `approve` é rota da v1 e relançaria o motor
    da v1 na retomada
"""

from __future__ import annotations

import json
import logging
import threading
import uuid
from queue import Empty

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict

# ── Infraestrutura da v1: importada, NUNCA alterada ──────────────────────────
import db
import session_live
import store
import stream_ticket
from engine.models import PhaseArtifact, SessionResult
from events import broker
from routes.sessions import _session_gate
from tenant import get_current_user_id, get_resolved_tenant_id

from llm.provider import ProviderUnavailable
from llm.usage import user_id_do_sub

# ── Motor da v2 ──────────────────────────────────────────────────────────────
from v2 import config
from v2.engine import cancel, loader
from v2.engine.models import PhaseArtifact as PhaseArtifactV2
from v2.engine.runner import CrewRunner

router = APIRouter()
log = logging.getLogger(__name__)

# Mesmo texto da v1 (`routes/sessions.py`): é contrato com o front, que compara a string.
SESSAO_NAO_ENCONTRADA = "sessão não encontrada"

# Fase sintética da cauda. A v1 tem DUAS (verificação + entregável) porque lá o
# quality-gate é fase própria do runner. No motor do demo ele roda DENTRO do
# `build_deliverable` (`v2/engine/runner.py`, "O quality-gate roda DENTRO do build"), então
# a cauda tem UMA entrada só. Anunciar duas deixaria a barra da UI parada em ~90% até o
# `ended`; anunciar zero a faria bater 100% com a sessão ainda trabalhando.
PHASE_DELIVERABLE = "__deliverable__"

# Estados em que a sessão ACABOU — o SSE encerra o cliente em vez de seguir em keepalive.
# Constante e não literal repetido porque os DOIS pontos de saída do gerador (o catch-up,
# para quem chega no meio, e o watchdog do laço ao vivo) têm de concordar: `interrupted`
# só no primeiro deixaria pendurado para sempre quem reconectasse numa sessão cancelada,
# já que o `ended` da fila só alcança quem já estava conectado.
STATUS_TERMINAIS = ("done", "error", "interrupted")


class CreateSessionV2(BaseModel):
    # Campo desconhecido é REJEITADO (422), não ignorado — mesma disciplina da v1. É o que
    # faz um cliente que ainda mande `models` (ou `hitl`) receber erro em vez de ter o
    # pedido descartado em silêncio.
    model_config = ConfigDict(extra="forbid")

    challenge: str
    # Sem default: um POST sem `squad` rodaria um time que ninguém escolheu.
    squad: str
    # Idempotência opt-in: chave estável do pedido (ex.: "squad::desafio"). Sessão VIVA com
    # a mesma chave devolve a existente em vez de criar outra — fecha o vazamento de
    # sessões duplicadas quando a página recarrega com o fetch em voo.
    client_key: str | None = None
    # ⚠ SEM `models`: quem roda cada fase é decisão do OPERADOR, por env. O campo não só
    # revelava a config, dava controle — e era oráculo mesmo sem ler resposta (200 × 422).
    # ⚠ SEM `hitl`: ver o cabeçalho do módulo.


def _modelos_efetivos() -> dict[str, str]:
    """O par (fases, síntese) que vai rodar — o que o OPERADOR configurou.

    Gravado na sessão para permitir provar, mais tarde, qual modelo produziu um entregável.
    É registro de AUDITORIA: fica no banco e no log, e a rota `GET` da v1 já o exclui da
    resposta (`response_model_exclude`)."""
    return {
        "geral": f"{config.LLM_PROVIDER}:{config.active_model()}",
        "synth": f"{config.SYNTH_PROVIDER}:{config.SYNTH_MODEL}",
    }


def _trilhos_da_receita(squad_slug: str) -> dict[str, str]:
    """`{phase_id: artifact}` da receita — o nome do TRILHO de cada fase (`04-refinamento`).

    Existe porque `_para_v1` descarta `artifact` na ida ao banco (não há coluna, RN-5) e a
    RETOMADA precisa dele de volta. O dado não se perdeu: ele é da RECEITA, não da execução
    — determinístico por `phase_id` —, então reconstruir sai mais barato que um DDL."""
    squad = loader.load_squad(squad_slug)
    recipe = loader.load_recipe(squad.recipe)
    return {f.id: (f.artifact or "") for f in recipe.phases}


def _para_v2(a: PhaseArtifact, trilhos: dict[str, str]) -> PhaseArtifactV2:
    """Artefato lido do banco → o tipo que o motor do demo consome numa retomada.

    ⚠ O `artifact` NÃO pode voltar vazio. `_corpus_do_grounding` monta os cabeçalhos do
    corpus com `a.artifact or a.phase_id`, e a rubrica `readout-workshop` cobra que cada
    afirmação-chave tenha origem num artefato `NN-*.md`: com o trilho vazio o juiz responde
    "Não avaliado", que CONTA COMO REPROVAÇÃO. Sem esta reconstrução o entregável da
    retomada nasceria degradado pela retomada, não pelo conteúdo.

    `contributions` fica vazio, e é perda aceita: nada o lê na retomada (o `prior` usa
    `phase_id`/`name`/`text`, e o entregável não o toca). O rastro de auditoria daquela
    execução é que não volta."""
    return PhaseArtifactV2(
        phase_id=a.phase_id,
        name=a.name,
        primitive=a.primitive,
        text=a.text,
        contributors=list(a.contributors),
        contributors_ok=a.contributors_ok,
        contributors_total=a.contributors_total,
        phase_ok=a.phase_ok,
        artifact=trilhos.get(a.phase_id, ""),
    )


def _para_v1(a) -> PhaseArtifact:
    """Artefato do motor do demo → o tipo que o store da v1 grava.

    Os 8 campos que a v1 guarda existem nos dois modelos, com o mesmo nome e o mesmo tipo.
    `a.contributions` (contribuições cruas por agente) e `a.artifact` (nome do trilho) NÃO
    têm coluna de destino e são descartados — é a regressão aceita de gravar nas tabelas
    existentes (spec RN-5)."""
    return PhaseArtifact(
        phase_id=a.phase_id,
        name=a.name,
        primitive=a.primitive,
        text=a.text,
        contributors=a.contributors,
        contributors_ok=a.contributors_ok,
        contributors_total=a.contributors_total,
        phase_ok=a.phase_ok,
    )


def _montar_plano(sid: str, squad_slug: str, done_ids: set[str] | None = None) -> dict:
    """O roteiro da sessão: as fases da receita + a cauda que de fato vai rodar.

    O motor do demo não tem `on_plan`/`on_progress` — o roteiro é derivado AQUI, da MESMA
    receita que o motor vai carregar. Derivar de outra fonte é como a barra passa a mentir.

    `done_ids` = fases já concluídas numa execução anterior (RETOMADA). Elas nascem `done`,
    e não `pending`: o runner as PULA, então nunca chega um `on_phase` que as fecharia, e a
    barra ficaria parada nas primeiras posições até o fim da sessão — mostrando como "por
    fazer" justamente o trabalho que a retomada existe para preservar.

    ⚠ Só nome, ordem e estado. Nada de provider, modelo ou contagem de token: este payload
    vai para um SSE que o ALB publica sem autenticação."""
    feitas = done_ids or set()
    squad = loader.load_squad(squad_slug)
    recipe = loader.load_recipe(squad.recipe)
    fases = [
        {
            "phase_id": f.id,
            "name": f.name or f.primitive,
            "index": i,
            "status": "done" if f.id in feitas else "pending",
        }
        for i, f in enumerate(recipe.phases, start=1)
    ]
    if recipe.readout_template:
        fases.append({
            "phase_id": PHASE_DELIVERABLE, "name": "Entregável",
            "index": len(fases) + 1, "status": "pending",
        })
    return {"session_id": sid, "total": len(fases), "phases": fases}


def _publicar_progresso(sid: str, plano: dict, fase: dict, status: str) -> None:
    fase["status"] = status
    progresso = {
        "phase_id": fase["phase_id"], "name": fase["name"], "index": fase["index"],
        "total": plano["total"], "status": status,
    }
    session_live.set_progress(sid, progresso)
    broker.publish(sid, {"type": "progress", "data": progresso})


def _avancar_progresso(sid: str, plano: dict, phase_id: str) -> None:
    """Fecha a fase que acabou de chegar e abre a seguinte.

    O motor do demo só avisa quando uma fase CONCLUI, então a transição é derivada: a que
    chegou vira `done`, a próxima `pending` vira `running`. Fase fora do roteiro é ignorada
    em silêncio — o plano é derivado e não pode divergir a ponto de quebrar a sessão."""
    fases = plano["phases"]
    atual = next((f for f in fases if f["phase_id"] == phase_id), None)
    if atual is None:
        return
    _publicar_progresso(sid, plano, atual, "done")
    seguinte = next((f for f in fases if f["status"] == "pending"), None)
    if seguinte is not None:
        _publicar_progresso(sid, plano, seguinte, "running")


def _run_session_v2(
    sid: str,
    squad_slug: str,
    challenge: str,
    tenant_id: str,
    *,
    user_id: str | None = None,
    done_artifacts: list[PhaseArtifactV2] | None = None,
) -> None:
    """Executa o pipeline do motor do demo numa thread; persiste e publica cada fase.

    Espelha o `_run_session` da v1 (`src/routes/sessions.py`), inclusive a ordem do
    `finally`: a vaga de concorrência é liberada ANTES de encerrar o registro vivo, porque
    a vaga é recurso do produto.

    `done_artifacts` = RETOMADA (`squad-v2-retomar-sessao`, RF-5): as fases já concluídas
    numa execução anterior, lidas do banco. O runner as semeia no resultado, reconstrói o
    `prior` com elas e pula suas fases no laço — então `on_phase` só dispara para as fases
    NOVAS, e nenhum artefato é regravado (RN-1).

    Sem retomada de gate: `gate_pause=None` (spec RN-4). Uma sessão da v2 que pausasse
    ficaria `awaiting` para sempre — o `approve` é rota da v1 e relançaria o motor da v1.

    `tenant_id` é OBRIGATÓRIO e posicional, e a única razão é essa: o worker não tem como
    resolver o tenant sozinho — quem o resolve é o `Depends(get_resolved_tenant_id)` da
    rota, e antes desta feature a rota o gravava na sessão e o DESCARTAVA. Um default
    silencioso aqui produziria exatamente o defeito que a feature existe para fechar: uma
    sessão que roda inteira e cujo custo não tem dono. `done_artifacts` passou a ser
    keyword-only no mesmo movimento, para que um argumento novo não possa cair na posição
    do tenant por engano.

    `user_id` é o autor da execução no ledger (RN-037), e a assimetria com o `tenant_id`
    é deliberada: ele é **keyword-only com default**, não posicional obrigatório. As duas
    razões são o que cada ausência custa. Sem tenant, o evento é DESCARTADO antes do POST
    (RN-015) — a sessão roda e o custo desaparece, que é o defeito que a feature fecha.
    Sem `user_id`, o evento é publicado e atribuído ao cliente; só não diz quem, dentro
    dele, disparou. Degradar não é perder, e um parâmetro obrigatório a mais aqui só
    obrigaria os sete call sites de teste a carregar um valor que não testam.
    """
    runner = CrewRunner(tenant_id=tenant_id, user_id=user_id)
    feitas = list(done_artifacts or [])

    plano = _montar_plano(sid, squad_slug, {a.phase_id for a in feitas})
    session_live.set_plan(sid, plano)
    broker.publish(sid, {"type": "plan", "data": plano})
    # A primeira PENDENTE, não a primeira do roteiro: numa retomada as iniciais já estão
    # `done`, e abrir a fase 1 como `running` faria a barra andar para trás.
    proxima = next((f for f in plano["phases"] if f["status"] == "pending"), None)
    if proxima is not None:
        _publicar_progresso(sid, plano, proxima, "running")

    def on_phase(a) -> None:
        v1a = _para_v1(a)
        db.db_call(store.add_artifact(sid, v1a))
        broker.publish(sid, {"type": "phase", "data": v1a.model_dump()})
        _avancar_progresso(sid, plano, a.phase_id)

    try:
        result = runner.run(
            squad_slug=squad_slug,
            challenge=challenge,
            session_id=sid,
            on_phase=on_phase,
            # RETOMADA: as fases do banco entram semeadas e são puladas no laço.
            done_artifacts=feitas,
            # ⚠ `on_token` fica DESLIGADO. O gerador abaixo tem o branch do evento `token`,
            # mas o cliente do web não tem mais o handler (foi removido de propósito: virava
            # texto picado, fora de ordem no spawn paralelo). Ligar o produtor hoje seria
            # tráfego que o browser descarta, atravessando o gateway.
            on_token=None,
            # ⚠ Modo autônomo (spec RN-4).
            gate_pause=None,
            # Cancelamento cooperativo: o runner RE-LÊ a marca a cada fase e antes de cada
            # membro, então o POST /cancel vale em segundos sem matar a thread de fora
            # (`squad-v2-cancelar-sessao`, RF-2/RN-1). O callable lê o registro no momento
            # da checagem — passar `cancel.is_requested(sid)` avaliado aqui congelaria um
            # `False` no início da sessão.
            should_cancel=lambda: cancel.is_requested(sid),
            interactive=False,
        )
        db.db_call(store.set_readout(sid, result.readout))
        ended = {
            "status": "done",
            "readout": result.readout,
            "readout_format": result.readout_format,
        }
        if result.deliverable is not None:
            d = result.deliverable
            db.db_call(store.set_deliverable(
                sid, result.readout_format, d.degraded, d.panel_ok, d.panel_total, d.data,
            ))
            # `degraded_reason` e `missing_slots` do demo ficam de fora: não há coluna, e
            # criar uma seria DDL (spec RN-5). O SINAL de degradação sobrevive; o MOTIVO não.
            ended.update(
                degraded=d.degraded, panel_ok=d.panel_ok, panel_total=d.panel_total, data=d.data
            )
        db.db_call(store.set_status(sid, "done"))
        broker.publish(sid, {"type": "ended", "data": ended})
        log.info("[session %s] (v2) done: %d artefatos", sid, len(result.artifacts))
    except cancel.SessionCancelled:
        # Interrupção PEDIDA pelo usuário: não é erro, e é por isso que vem antes dos dois
        # except abaixo — capturada pelo genérico, a sessão terminaria como 'error' e o
        # card ofereceria reexecutar um fracasso que nunca houve.
        #
        # As fases já concluídas seguem persistidas (o `on_phase` as gravou à medida que
        # saíram). O que não existe é entregável: ele só é construído ao concluir a receita
        # inteira, então não há `set_readout` nem `set_deliverable` neste caminho.
        db.db_call(store.set_status(sid, "interrupted", "sessão interrompida pelo usuário"))
        broker.publish(sid, {"type": "ended", "data": {"status": "interrupted"}})
        log.info("[session %s] (v2) interrompida pelo usuário", sid)
    except ProviderUnavailable as exc:
        # ANTES do except genérico, para trocar o erro cru do SDK por um motivo que o
        # operador entenda sem abrir log: quem olha a tela não tem como saber que
        # "429 insufficient_quota" quer dizer "acabou o crédito". As fases concluídas antes
        # da falha seguem persistidas; o que não existe é entregável, e é melhor não existir
        # do que existir vazio.
        motivo = (
            "o provedor de LLM parou de responder no meio da sessão (sem crédito, chave "
            "inválida ou conta suspensa). Nenhum entregável foi gerado, as fases concluídas "
            f"antes da falha estão salvas. Detalhe técnico: {exc}"
        )
        log.error("[session %s] (v2) provider indisponível: %s", sid, exc)
        db.db_call(store.set_status(sid, "error", motivo))
        broker.publish(sid, {"type": "ended", "data": {"status": "error", "error": motivo}})
    # Fail-loud no log, fail-soft para o cliente.
    except Exception as exc:  # noqa: BLE001
        log.exception("[session %s] (v2) falhou", sid)
        db.db_call(store.set_status(sid, "error", str(exc)))
        broker.publish(sid, {"type": "ended", "data": {"status": "error", "error": str(exc)}})
    finally:
        # Apaga a marca ANTES de devolver a vaga, e em QUALQUER desfecho: uma marca que
        # sobrevivesse ao fim da sessão faria o mesmo `sid` nascer cancelado se voltasse a
        # rodar. Devolver a vaga também vale para a sessão interrompida — liberar a vaga
        # presa é metade do motivo de existir o cancelamento.
        cancel.clear(sid)
        _session_gate.release()
        session_live.end(sid)


@router.post("/sessions")
async def create_session_v2(
    body: CreateSessionV2,
    tenant_id: str = Depends(get_resolved_tenant_id),
    sub: str = Depends(get_current_user_id),
):
    """Cria a sessão e dispara o motor do demo numa thread.

    Contrato idêntico ao `POST /squad/sessions` da v1, com as mesmas guardas na mesma ordem.
    A sessão nasce nas tabelas de sempre, então todas as rotas de leitura da v1 já a servem.

    ⚠ E é por isso que o escopo de tenant tinha de vir para cá junto: uma sessão criada pela
    v2 SEM carimbo cairia no tenant de dev e apareceria na biblioteca de quem estivesse
    naquele balde. A tabela compartilhada é a força do desenho e seria o furo dele."""
    if not body.challenge.strip():
        raise HTTPException(status_code=422, detail="challenge vazio")

    # O loader do demo é SÍNCRONO e de arquivo (não de banco), então chamá-lo daqui não
    # passa por `db_call` — é o que torna esta rota mais simples que a da v1, que precisa do
    # `corpus_source.load_squad` assíncrono.
    try:
        squad = loader.load_squad(body.squad)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail=f"time '{body.squad}' não encontrado")

    if body.client_key:
        # Escopado, como na v1: a chave vem do front como `"${squad}::${challenge}"`, e sem
        # o tenant um cliente receberia a sessão viva de outro por colisão (SQTEN-09).
        prior = await store.find_alive_by_client_key(body.client_key, tenant_id)
        if prior:
            log.info(
                "[session %s] (v2) reutilizada via client_key (status=%s)",
                prior["id"], prior["status"],
            )
            return {"session_id": prior["id"], "status": prior["status"], "reused": True}

    # Teto de sessões simultâneas — o MESMO da v1 (ver cabeçalho). Cheio → 429.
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
            hitl=False,                      # spec RN-4
            squad_slug=body.squad,
            client_key=body.client_key,
            models_effective=_modelos_efetivos(),
        )
        # Registro vivo ANTES da thread, como na v1: é a rota que conhece o estado pedido.
        session_live.start(sid, hitl=False)
        threading.Thread(
            target=_run_session_v2,
            args=(sid, body.squad, body.challenge.strip(), tenant_id),
            # `user_id` por kwarg, e não como 5º posicional: a ordem dos quatro
            # primeiros é afirmada em teste (`test_create_mantem_a_ordem_dos_tres_
            # primeiros_argumentos`) exatamente para que um argumento novo não desloque
            # o `challenge` para a posição do `squad_slug`.
            kwargs={"user_id": user_id_do_sub(sub)},
            daemon=True,
        ).start()
    except Exception:
        _session_gate.release()  # falhou antes do worker rodar: devolve a vaga
        session_live.end(sid)    # e não deixa registro órfão de uma thread que não subiu
        raise
    log.info("[session %s] (v2) iniciada (squad=%s)", sid, body.squad)
    return {"session_id": sid, "status": "running"}


@router.post("/sessions/{sid}/rerun")
async def rerun_session_v2(
    sid: str,
    tenant_id: str = Depends(get_resolved_tenant_id),
    sub: str = Depends(get_current_user_id),
):
    """Retoma uma sessão que parou sem entregável (`squad-v2-retomar-sessao`, RF-1).

    MESMA sessão, mesmo id: o entregável nasce em cima do que já rodou. O motor recebe as
    fases concluídas em `done_artifacts`, pula essas fases e roda só a cauda que falta —
    o oposto do "rodar novamente" anterior, que abria outra sessão e refazia tudo,
    descartando justamente o trabalho que o cancelamento preservou.

    Vale para `interrupted` E `error` (RF-2): nos dois o que sobrou no banco é o mesmo, e
    um erro de provedor no meio da execução é o caso em que refazer tudo custa mais caro
    sem razão. Qualquer outro status → 409: retomar uma sessão `done` sobrescreveria um
    entregável pronto, e uma `running` já tem thread — a segunda duplicaria o trabalho e
    as duas gravariam por cima uma da outra.

    404 fora do tenant, pela MESMA razão do `cancel` e do `approve`: sessão de outro balde
    tem de ser indistinguível de inexistente, senão a rota vira oráculo de ids.

    Sem `client_key`: a idempotência da criação existe para o reload que dispara dois
    POSTs de uma sessão que ainda não tem id. Aqui o id é o próprio argumento, e a guarda
    contra o clique duplo é o 409 de `running`."""
    s = await store.get_session(sid, tenant_id)
    if s is None:
        raise HTTPException(status_code=404, detail=SESSAO_NAO_ENCONTRADA)
    if s.status not in ("interrupted", "error"):
        raise HTTPException(
            status_code=409, detail="sessão não está interrompida nem com erro"
        )

    info = await store.get_resume_info(sid, tenant_id) or {}
    squad_slug = info.get("squad_slug", "")
    if not squad_slug:
        # Sessão sem slug não tem como ser retomada: `load_squad` abre o manifesto POR
        # SLUG. Vale 409 e não 500 — é estado da sessão, não falha do serviço.
        raise HTTPException(status_code=409, detail="sessão não registrou o time")
    try:
        trilhos = _trilhos_da_receita(squad_slug)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail=f"time '{squad_slug}' não encontrado")

    feitas = [_para_v2(a, trilhos) for a in s.artifacts]

    if not _session_gate.try_acquire():
        raise HTTPException(
            status_code=429,
            detail=(
                f"Limite de {config.MAX_CONCURRENT_SESSIONS} sessões simultâneas atingido. "
                "Tente novamente em instantes."
            ),
        )
    try:
        # `set_status(..., "running")` grava `error=None`: a retomada de uma sessão com
        # erro limpa o motivo antigo junto. Deixá-lo faria o card mostrar a falha de uma
        # execução que já não é a corrente.
        await store.set_status(sid, "running")
        # A marca de cancelamento de uma parada ANTERIOR não pode sobreviver até aqui: se
        # sobrevivesse, a sessão retomada morreria no primeiro checkpoint. O `finally` do
        # worker já limpa, e esta linha é o cinto — o custo é um `set.discard`.
        cancel.clear(sid)
        session_live.start(sid, hitl=False)
        threading.Thread(
            target=_run_session_v2,
            # ⚠ O tenant vem do `Depends` da ROTA, não da sessão persistida. A rota já
            # barrou sessão de outro balde com 404 acima (`store.get_session(sid,
            # tenant_id)`), então o `Depends` é a fonte correta — e é a que não depende de
            # dado gravado estar íntegro.
            args=(sid, squad_slug, info.get("challenge", s.challenge), tenant_id),
            # O autor é quem pediu a RETOMADA, não quem criou a sessão original: o custo
            # das fases que rodam agora é desta requisição. Mesma disciplina do tenant,
            # que também vem do `Depends` e não do dado persistido.
            kwargs={"done_artifacts": feitas, "user_id": user_id_do_sub(sub)},
            daemon=True,
        ).start()
    except Exception:
        _session_gate.release()  # falhou antes do worker rodar: devolve a vaga
        session_live.end(sid)
        raise
    log.info("[session %s] (v2) retomada de %d fases", sid, len(feitas))
    return {"session_id": sid, "status": "running", "resumed_from_phases": len(feitas)}


@router.post("/sessions/{sid}/cancel")
async def cancel_session_v2(sid: str, tenant_id: str = Depends(get_resolved_tenant_id)):
    """Interrompe uma sessão em execução (`squad-v2-cancelar-sessao`, RF-1).

    NÃO mata a thread. Ela é daemon, e matá-la de fora exigiria derrubar o processo — que
    levaria junto as OUTRAS sessões, inclusive as de outros tenants. Esta rota só MARCA; o
    runner checa a marca nos seus pontos de parada (entre fases e antes de cada membro) e
    levanta `SessionCancelled`, tipicamente em segundos.

    As fases já concluídas ficam no histórico e a sessão termina como `interrupted`. Não há
    entregável: ele só é construído ao concluir a receita inteira.

    404 fora do tenant, pela MESMA razão do `approve` e do `hitl` da v1: sessão de outro
    balde tem de ser indistinguível de inexistente, senão a rota vira oráculo de ids. 409
    quando não está `running` — cancelar o que já terminou não pode passar por 200, ou o
    cliente conclui que interrompeu algo. Idempotente enquanto roda: `cancel.request` é um
    `set.add`, então o segundo POST responde 200 igual ao primeiro."""
    s = await store.get_session(sid, tenant_id)
    if s is None:
        raise HTTPException(status_code=404, detail=SESSAO_NAO_ENCONTRADA)
    if s.status != "running":
        raise HTTPException(status_code=409, detail="sessão não está em execução")
    cancel.request(sid)
    log.info("[session %s] (v2) cancelamento pedido", sid)
    return {"session_id": sid, "status": "cancelling"}


@router.post("/sessions/{sid}/stream/ticket")
async def mint_stream_ticket_v2(
    sid: str,
    tenant_id: str = Depends(get_resolved_tenant_id),
):
    """Passo 1 do SSE autenticado: emite um ticket de curta duração para abrir o stream de
    `sid`. Vai por `fetch` (Bearer) — o gateway exige JWT nesta rota; só o `/stream` puro é
    isento. 404 se a sessão não existe.

    O módulo é o da v1: mesmo segredo, mesmo TTL, mesmo uso único no Redis. Como o claim
    carrega o `sid` (e não o prefixo da rota), um ticket serve aos dois streams — coerente
    com o broker compartilhado, e não é brecha: quem tem o ticket já tinha JWT para emiti-lo.

    Com o escopo de tenant, a frase acima ganha uma condição a mais: quem tem o ticket já
    tinha JWT **e** era do tenant da sessão, porque é aqui que a emissão é barrada."""
    if await store.get_session(sid, tenant_id) is None:
        raise HTTPException(status_code=404, detail=SESSAO_NAO_ENCONTRADA)
    return stream_ticket.emitir(sid)


def _sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


def _ended_payload(s: SessionResult) -> dict:
    """O corpo do evento `ended` a partir do estado persistido.

    Existe porque o encerramento acontece em DOIS pontos — a sessão já terminada no catch-up
    e o watchdog do laço — e os dois têm de dizer exatamente a mesma coisa. Os campos de
    degradação são o que impede a UI de tratar entregável parcial como pleno."""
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

    Ordem importa, e é a mesma da v1: o ROTEIRO vem antes das fases porque o cliente precisa
    dele para ter onde encaixar o texto que vem a seguir. Plano e progresso saem do registro
    em memória — não são persistidos, por decisão —, então uma sessão encerrada (ou um
    processo reiniciado) simplesmente não os tem, e o catch-up segue com as fases.

    `sent` é populado aqui: é o que impede a mesma fase de sair duas vezes quando ela também
    chegar pela fila."""
    vivo = session_live.snapshot(sid) or {}
    if vivo.get("plan"):
        yield _sse("plan", vivo["plan"])
    if vivo.get("progress"):
        yield _sse("progress", vivo["progress"])
    for a in s.artifacts:
        sent.add(a.phase_id)
        yield _sse("phase", a.model_dump())


# Tipos que o laço ao vivo repassa. Evento de tipo desconhecido é IGNORADO em silêncio —
# nunca repassado às cegas: o que sai daqui é contrato com o `EventSource`.
#
# `token` está na lista e HOJE NÃO TEM PRODUTOR (ver `on_token=None` no worker). É o gancho
# que justifica a v2 ter stream próprio: ligá-lo é uma linha no worker mais o handler no
# cliente, sem tocar no gerador da v1, que serve produção.
_TIPOS_AO_VIVO = ("phase", "plan", "progress", "token", "gate", "ended")


def _frame_ao_vivo(ev: dict, sent: set[str]) -> str | None:
    """Traduz um evento da fila em frame SSE. `None` = não emitir (fase repetida ou tipo
    desconhecido)."""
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
            # Sem escopo, como na v1: o laço roda dentro de um stream já autorizado pelo
            # ticket (claim por `sid`) e não tem `Request` de onde resolver tenant.
            s2 = db.db_call(store.get_session_sem_escopo(sid))
            if s2 is not None and s2.status in STATUS_TERMINAIS:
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
def stream_session_v2(sid: str, ticket: str = ""):
    """Acompanhamento ao vivo da sessão da v2.

    ⚠ DESVIO DELIBERADO do demo, que abre este endpoint sem autenticação: o `EventSource`
    não envia `Authorization`, então o gateway isenta este path de JWT e a barreira vira o
    ticket na query, validado ANTES de abrir o stream. Inválido/expirado/reutilizado/sid
    divergente → 401.

    ⚠ SEM `get_resolved_tenant_id`, igual à v1 e pelo mesmo motivo: o `EventSource` não manda
    header nenhum. O escopo de tenant desta sessão foi decidido na emissão do ticket.

    Rota SÍNCRONA de propósito: o gerador abaixo é síncrono (Starlette o itera numa thread
    do pool) e usa `queue.Queue.get` bloqueante. Os reads do store vão pela ponte
    `db.db_call` — a corrotina roda até o fim, então o abort do cliente não a cancela no
    meio (sem vazar conexão asyncpg)."""
    try:
        stream_ticket.validar(ticket, sid)
    except stream_ticket.TicketInvalido:
        raise HTTPException(status_code=401, detail="ticket inválido ou expirado")

    def gen():
        q = broker.subscribe(sid)  # assina ANTES de ler o store (não perde evento)
        sent: set[str] = set()
        try:
            s = db.db_call(store.get_session_sem_escopo(sid))
            if s is None:
                yield _sse("ended", {"status": "error", "error": SESSAO_NAO_ENCONTRADA})
                return

            yield from _catchup(sid, s, sent)

            if s.status in STATUS_TERMINAIS:
                yield _sse("ended", _ended_payload(s))
                return

            yield from _ao_vivo(q, sid, sent)
        finally:
            broker.unsubscribe(sid, q)

    return StreamingResponse(gen(), media_type="text/event-stream")
