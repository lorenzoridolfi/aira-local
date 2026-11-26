"""
Loader — fachada SÍNCRONA do corpus para o motor.

O corpus deixou de ser arquivo: receita, agentes, manifesto, dossiês e métodos vêm das
tabelas `crew_*` (`src/store_corpus.py`). Este módulo existe porque o runner roda numa
THREAD daemon, fora do event loop do app, e o pool asyncpg é preso a esse loop — daí a
travessia obrigatória por `db.db_call`.

⚠ NÃO CHAME `load_run_bundle` DE DENTRO DE UMA ROTA `async`. No modo banco, `db_call`
marshala a corrotina para o loop e BLOQUEIA esperando; a partir do próprio loop, isso é
deadlock permanente. (No modo arquivo funcionaria — e é justamente por isso que o erro
passaria despercebido em dev e apareceria em produção.) Contexto async chama
`corpus_source.*` com `await`, que é a porta com o mesmo despacho de origem.

DUAS DIMENSÕES governam este módulo, e é fácil confundi-las: ONDE o chamador roda (thread
× loop, resolvido por `db_call`) e DE ONDE o corpus vem (`CREW_CORPUS_SOURCE`: as tabelas
`crew_*` ou os arquivos de `crew_data/` + `crew_data/squads/`).

⚠ UMA TRAVESSIA POR RUN. Havia uma função por entidade, chamada pelo runner ao longo
da execução: manifesto, receita, um agente por membro, um dossiê por membro, rubrica e
template do readout. Medido nos seis times do catálogo: de 8 a 14 `db_call` por sessão
(média 10,5), mais 2 na retomada de gate — cada uma marshalando uma corrotina para o
loop, abrindo sessão asyncpg e bloqueando a thread do worker. Tudo para dados que não
mudam durante a sessão.

`load_run_bundle` é o substituto, e é o ÚNICO acesso a banco do motor: uma travessia,
uma sessão, um `RunBundle` imutável que o runner consome do começo ao fim. Leitura nova
que o motor precise passa a ser campo do bundle — nunca um `db_call` novo no meio do
laço de fases.
"""

from __future__ import annotations

import logging

import config
import corpus_files
import db
import store
import store_corpus
from corpus_contract import CorpusNotFound
from engine.models import Agent, RunBundle

logger = logging.getLogger(__name__)


# ── Partes do prefetch ──────────────────────────────────────────────────────
#
# ⚠️ TODAS recebem a sessão `s` — nenhuma abre a sua. É o que mantém a travessia única
# que este módulo existe para garantir; um helper que abrisse sessão transformaria 1
# `db_call` em N, e `tests/test_run_session_db_once.py` está aqui por causa disso.


async def _agentes_do_manifesto(s, squad) -> dict[str, Agent]:
    """Os agentes de um manifesto, com as duas políticas de falha que o motor já tinha.

    Membros: FAIL-LOUD — agente morto levanta `CorpusNotFound`. Corpus fora de sincronia,
    e um agente sem persona produz entregável em branco sem avisar ninguém.

    Synthesizer: FAIL-SOFT, preservando o que o runner fazia (engolia com warning e
    mandava a fase para o orquestrador). Ele é campo de topo do manifesto e só algumas
    fases o bindam — derrubar a sessão inteira por causa dele seria endurecer um caminho
    que ninguém pediu para endurecer.

    O mesmo agente pode ocupar vários papéis (`panelist` ×3), daí o dedup: sem ele o
    bundle repetiria a consulta por papel."""
    agents: dict[str, Agent] = {}
    for m in squad.members:
        if m.agent not in agents:
            agents[m.agent] = await store_corpus.fetch_agent(s, m.agent)

    if squad.synthesizer and squad.synthesizer not in agents:
        try:
            agents[squad.synthesizer] = await store_corpus.fetch_agent(s, squad.synthesizer)
        except CorpusNotFound as exc:
            logger.warning(
                "synthesizer '%s' indisponível: %s; as fases que o bindam vão para "
                "o orquestrador", squad.synthesizer, exc,
            )
    return agents


async def _dossies_por_agente(s, squad) -> dict[str, str]:
    """Dossiê é do AGENTE (grounding-protocol: cada um lê só o seu), então a chave é o
    slug do agente — é assim que o `_spawn` o procura."""
    dossiers: dict[str, str] = {}
    for m in squad.members:
        if m.dossier and m.agent not in dossiers:
            partes = await store_corpus.fetch_dossier_parts(s, m.dossier)
            dossiers[m.agent] = cap_dossier(partes)
    return dossiers


async def _estado_da_retomada(s, sid: str, *, resume: bool) -> tuple[list, dict[str, str]]:
    """Fases já concluídas + ajustes do facilitador. Só a RETOMADA consulta a sessão:
    uma run nova não tem o que retomar, e a consulta seria uma por sessão criada."""
    if not resume:
        return [], {}
    previa = await store.fetch_session(s, sid)
    done_artifacts = list(previa.artifacts) if previa else []
    return done_artifacts, await store.fetch_adjustments(s, sid)


# ── O prefetch da run ───────────────────────────────────────────────────────


def cap_dossier(partes: list[str]) -> str:
    """Junta as partes do dossiê aplicando os dois cortes: por parte
    (`DOSSIER_FILE_MAX_CHARS`) e no total (`DOSSIER_MAX_CHARS`).

    O corte é política do MOTOR (a janela do modelo é dele), não do corpus — por isso
    mora aqui. Os limites são lidos na CHAMADA, não no import: é o que permite ao teste
    apertá-los sem recarregar o módulo.
    """
    capadas = [_cap_dossier(p, config.DOSSIER_FILE_MAX_CHARS) for p in partes]
    return _cap_dossier("\n\n".join(capadas), config.DOSSIER_MAX_CHARS)


def _do_arquivo() -> bool:
    """Origem ativa, lida A CADA CHAMADA e não capturada no import. Em produção o valor é
    imutável (o módulo `config` é importado uma vez); por chamada, o teste alterna a
    origem com um `monkeypatch` de uma linha."""
    return config.CORPUS_SOURCE == "files"


def _run_bundle_de_arquivo(squad_slug: str, *, sid: str, resume: bool) -> RunBundle:
    """O mesmo `RunBundle`, montado dos ARQUIVOS (`CREW_CORPUS_SOURCE=files`).

    Espelha a montagem do banco campo a campo — mesma dedup de agente repetido, mesmo
    fail-soft do `synthesizer`, mesmo cap de dossiê. A diferença é só a origem do byte.

    ⚠ A RETOMADA CONTINUA INDO AO BANCO. `done_artifacts` e `adjustments` são estado da
    SESSÃO, não corpus: a flag não os alcança. Numa run nova o modo arquivo não abre
    conexão nenhuma; numa retomada, abre uma — e só para ler a sessão.
    """
    done_artifacts = []
    adjustments: dict[str, str] = {}
    if resume:

        async def _sessao(s):
            previa = await store.fetch_session(s, sid)
            return (
                list(previa.artifacts) if previa else [],
                await store.fetch_adjustments(s, sid),
            )

        done_artifacts, adjustments = db.db_call(db.read(_sessao))

    return corpus_files.run_bundle_from_files(
        squad_slug,
        cap=cap_dossier,
        done_artifacts=done_artifacts,
        adjustments=adjustments,
    )


def load_run_bundle(squad_slug: str, *, sid: str, resume: bool) -> RunBundle:
    """TUDO que a run precisa, numa travessia e numa sessão — quando a origem é o banco.

    Com `CREW_CORPUS_SOURCE=files` o corpus vem do disco e não há travessia nenhuma
    (fora a da retomada, que é estado de sessão). Ver `_run_bundle_de_arquivo`.

    Ordem: manifesto → receita → agentes → dossiês → rubrica → template → (retomada)
    artefatos + ajustes. As duas primeiras são dependência real (a receita e os membros
    saem do manifesto); o resto é sequencial só porque compartilha a sessão.

    Fail-loud onde o motor já era fail-loud: membro com agente ou dossiê morto LEVANTA
    `CorpusNotFound`. É corpus fora de sincronia, e um agente sem persona ou sem âncora
    factual produz entregável em branco sem avisar ninguém. A exceção é o `synthesizer`
    (ver abaixo), que segue fail-soft como era no runner.
    """

    if _do_arquivo():
        return _run_bundle_de_arquivo(squad_slug, sid=sid, resume=resume)

    async def _op(s):
        squad = await store_corpus.fetch_squad(s, squad_slug)
        recipe = await store_corpus.fetch_recipe(s, squad.recipe)
        agents = await _agentes_do_manifesto(s, squad)
        dossiers = await _dossies_por_agente(s, squad)

        rubric = await store_corpus.fetch_rubric(
            s, squad.quality_gate.rubric if squad.quality_gate else None
        )

        visual = None
        if recipe.readout_template:
            visual = await store_corpus.fetch_visual_bundle(s, recipe.readout_template)

        done_artifacts, adjustments = await _estado_da_retomada(s, sid, resume=resume)

        return RunBundle(
            squad=squad,
            recipe=recipe,
            agents=agents,
            dossiers=dossiers,
            rubric=rubric,
            visual=visual,
            done_artifacts=done_artifacts,
            adjustments=adjustments,
        )

    return db.db_call(db.read(_op))


def _cap_dossier(text: str, max_chars: int) -> str:
    """Trunca pelo fim, marcando o corte."""
    text = text or ""
    if len(text) <= max_chars:
        return text
    return text[:max_chars].rstrip() + "\n_(…dossiê truncado p/ caber na janela do modelo)_"
