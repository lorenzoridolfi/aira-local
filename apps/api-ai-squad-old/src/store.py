"""
Persistência de sessões + artefatos de fase + chat em PostgreSQL/RDS (schema
default `crew`), via SQLAlchemy ORM async (asyncpg).

Substitui a versão SQLite (`sqlite3`, síncrona). A superfície pública é a MESMA — os
mesmos nomes e argumentos — mas cada função virou `async def`. Quem chama:
- rotas `async def` → `await store.*` (no event loop do app);
- worker em thread daemon e gerador SSE síncrono → `db.db_call(store.*)` (ponte).

O schema é criado/versionado pelo **Alembic** (`alembic upgrade head`), fora do boot —
NÃO há mais `create_all`/`ALTER TABLE` aqui (o antigo `init_db()` deixou de existir).

Blindagem contra cancelamento (conexão asyncpg vazada em stream abortado) fica
centralizada em `db.read`/`db.write` (`asyncio.shield`).

⚠ ESCOPO POR TENANT — a convenção mais importante deste arquivo
──────────────────────────────────────────────────────────────
As funções alcançáveis por rota HTTP exigem `tenant_id` e filtram por ele. As do WORKER
(thread daemon) e do gerador SSE **não** — e não é esquecimento:

| Chamador | Autorizado por | Tem tenant? |
|---|---|---|
| rotas de sessão (v1 e v2) | header do gateway, via `tenant.get_resolved_tenant_id` | **sim** |
| gerador SSE (`stream_session`) | **ticket** de uso único, emitido por rota já escopada | não |
| worker em thread (`_run_session`, watchdog) | já autorizado na admissão | não |

Exigir tenant no caminho do SSE quebraria o stream (o `EventSource` não manda header);
usar a versão sem tenant nas rotas não isolaria nada. Por isso `get_session` se divide, e
**o nome curto ficou com a versão SEGURA**: um call site novo que esqueça o tenant recebe
`TypeError` na hora, em vez de vazar em silêncio. O inverso — nome curto na insegura — é
exatamente como o bug volta.

NÃO recebem tenant, de propósito (lado do worker, por `sid`, já autorizado): `set_status`,
`set_readout`, `set_deliverable`, `set_gate`, `clear_gate`, `add_adjustment`, `add_artifact`,
`add_chat`, `get_hitl`, `fetch_adjustments`, `fetch_session`, `reconcile_interrupted`.
Nenhuma delas é alcançável por HTTP sem passar por uma rota já escopada.
"""

from __future__ import annotations

import json
from datetime import datetime
from typing import Optional

from sqlalchemy import delete, func, select, update

import db
from engine.models import Deliverable, PausedGate, PhaseArtifact, SessionResult
from models import ArtifactORM, ChatORM, SessionORM


def _now_iso() -> str:
    return datetime.now().isoformat(timespec="seconds")


async def reconcile_interrupted() -> int:
    """Sessões 'running' no boot são necessariamente órfãs: o worker (thread daemon)
    morreu junto com o processo anterior. Marca como erro pra o histórico não mostrar
    'em andamento' fantasma. Retorna quantas foram reconciliadas."""
    async def _op(s):
        result = await s.execute(
            update(SessionORM)
            .where(SessionORM.status == "running")
            .values(status="error", error="sessão interrompida (motor reiniciado)")
        )
        return result.rowcount

    return await db.write(_op)


async def create_session(
    sid: str,
    squad: str,
    recipe: str,
    challenge: str,
    tenant_id: str,
    hitl: bool = False,
    squad_slug: str = "",
    client_key: Optional[str] = None,
    # Modelos que rodaram (config do operador). AUDITORIA: fica no banco, não sai na
    # resposta de `GET /sessions/{id}`.
    models_effective: Optional[dict] = None,
) -> None:
    """Grava a sessão nova, carimbada com o tenant do chamador.

    `tenant_id` é POSICIONAL E OBRIGATÓRIO, antes dos parâmetros com default: é o que
    garante que uma criação nova não compile sem dizer de quem é a sessão. O
    `server_default` da coluna existe para o backfill das linhas antigas (C-2), não para
    ser o caminho normal de escrita.
    """
    # O `async` aqui é CONTRATO, não descuido: `_op` é passado a `db.write`, cuja
    # assinatura é `Callable[[AsyncSession], Awaitable[T]]`. O corpo não tem `await`
    # porque `s.add(...)` é síncrono — o commit é do `db.write`. Tirar o `async`
    # (o que a mensagem da regra sugere) quebra o call site; e reescrever `db.write`
    # para aceitar callable síncrono mexeria no `asyncio.shield` que protege TODO
    # acesso ao banco contra cancelamento de SSE — vazamento de conexão que já foi
    # bug real neste serviço.
    async def _op(s):  # NOSONAR
        s.add(
            SessionORM(
                id=sid,
                squad=squad,
                recipe=recipe,
                challenge=challenge,
                status="running",
                error=None,
                readout="",
                created=_now_iso(),
                hitl=1 if hitl else 0,
                squad_slug=squad_slug,
                tenant_id=tenant_id,
                # `models` (override do cliente) não é mais gravado: o campo saiu do
                # contrato. A coluna continua na tabela pelas sessões antigas.
                models_effective=(
                    json.dumps(models_effective, ensure_ascii=False) if models_effective else None
                ),
                client_key=client_key,
            )
        )

    await db.write(_op)


async def find_alive_by_client_key(client_key: str, tenant_id: str) -> Optional[dict]:
    """Sessão VIVA (running/awaiting) mais recente com esta chave de idempotência,
    DENTRO do tenant. Sessões terminadas (done/error) não contam — repetir a chave depois
    delas cria sessão nova de propósito (o usuário pediu para rodar de novo).

    ⚠ O `tenant_id` aqui fecha o único vetor ATIVO de vazamento da feature (SQTEN-09): não
    depende de o atacante conhecer id nenhum. O front monta a chave como
    `"${squad}::${challenge}"` (`squad-engine.ts:658`), então dois clientes que rodem o
    MESMO time com o MESMO texto de desafio produzem `client_key` idêntico — e, sem este
    predicado, o segundo recebia a sessão do primeiro, com o desafio dele dentro.
    """
    async def _op(s):
        row = (
            await s.execute(
                select(SessionORM.id, SessionORM.status)
                .where(
                    SessionORM.client_key == client_key,
                    SessionORM.tenant_id == tenant_id,
                    SessionORM.status.in_(("running", "awaiting")),
                )
                .order_by(SessionORM.created.desc())
                .limit(1)
            )
        ).first()
        return {"id": row.id, "status": row.status} if row else None

    return await db.read(_op)


async def get_resume_info(sid: str, tenant_id: str) -> Optional[dict]:
    """Dados para relançar o pipeline numa retomada: slug do squad e desafio. None se a
    sessão não existe **ou não é do tenant** — a rota traduz os dois casos em 404.

    Não devolve mais `models`: o override por sessão saiu do contrato, e a retomada de
    uma sessão ANTIGA que tenha o campo gravado passa a rodar na config do operador —
    deliberado, para não reanimar uma escolha de modelo feita por um cliente."""
    async def _op(s):
        row = (
            await s.execute(
                select(SessionORM.squad_slug, SessionORM.challenge)
                .where(SessionORM.id == sid, SessionORM.tenant_id == tenant_id)
            )
        ).first()
        if row is None:
            return None
        return {"squad_slug": row.squad_slug or "", "challenge": row.challenge}

    return await db.read(_op)


async def set_status(sid: str, status: str, error: Optional[str] = None) -> None:
    async def _op(s):
        await s.execute(
            update(SessionORM).where(SessionORM.id == sid).values(status=status, error=error)
        )

    await db.write(_op)


async def set_gate(sid: str, kind: str, phase_id: str) -> None:
    """Marca o gate pendente da sessão (parear com set_status(sid, 'awaiting'))."""
    async def _op(s):
        await s.execute(
            update(SessionORM).where(SessionORM.id == sid).values(gate_kind=kind, gate_phase_id=phase_id)
        )

    await db.write(_op)


async def clear_gate(sid: str) -> None:
    """Limpa o gate pendente (na aprovação, antes de retomar)."""
    async def _op(s):
        await s.execute(
            update(SessionORM).where(SessionORM.id == sid).values(gate_kind=None, gate_phase_id=None)
        )

    await db.write(_op)


async def get_hitl(sid: str) -> bool:
    """Sessão interativa (pediu gates)? Usado na retomada para reativar o pause."""
    async def _op(s):
        row = (await s.execute(select(SessionORM.hitl).where(SessionORM.id == sid))).first()
        return bool(row.hitl) if row is not None else False

    return await db.read(_op)


async def set_hitl(sid: str, value: bool, tenant_id: str) -> bool:
    """Troca o modo da sessão ao vivo (auto↔manual). O runner re-lê get_hitl a cada
    gate, então a mudança vale a partir do próximo gate elegível.

    Passou a devolver `bool` (era `None`): `False` quando nenhuma linha casou — sessão
    inexistente OU de outro tenant. É o que a rota traduz em 404, e o que evita que ela
    precise de uma leitura extra só para descobrir isso."""
    async def _op(s):
        result = await s.execute(
            update(SessionORM)
            .where(SessionORM.id == sid, SessionORM.tenant_id == tenant_id)
            .values(hitl=1 if value else 0)
        )
        return result.rowcount > 0

    return await db.write(_op)


async def add_adjustment(sid: str, phase_id: str, text: str) -> None:
    """Acumula o ajuste do usuário para uma fase (merge no JSON {phase_id: texto})."""
    async def _op(s):
        row = (
            await s.execute(select(SessionORM.gate_adjustments).where(SessionORM.id == sid))
        ).first()
        current = json.loads(row.gate_adjustments) if row and row.gate_adjustments else {}
        current[str(phase_id)] = text
        await s.execute(
            update(SessionORM)
            .where(SessionORM.id == sid)
            .values(gate_adjustments=json.dumps(current, ensure_ascii=False))
        )

    await db.write(_op)


async def fetch_adjustments(s, sid: str) -> dict[str, str]:
    """Idem `get_adjustments`, na sessão RECEBIDA (ver ⚠ dos fetchers em `store_corpus`)."""
    row = (
        await s.execute(select(SessionORM.gate_adjustments).where(SessionORM.id == sid))
    ).first()
    return json.loads(row.gate_adjustments) if row and row.gate_adjustments else {}


async def get_adjustments(sid: str) -> dict[str, str]:
    """Ajustes do usuário por fase (vazio quando não houve)."""
    return await db.read(lambda s: fetch_adjustments(s, sid))


async def set_readout(sid: str, readout: str) -> None:
    async def _op(s):
        await s.execute(update(SessionORM).where(SessionORM.id == sid).values(readout=readout))

    await db.write(_op)


async def set_deliverable(
    sid: str,
    fmt: str,
    degraded: bool,
    panel_ok: int,
    panel_total: int,
    data: Optional[dict] = None,
) -> None:
    async def _op(s):
        await s.execute(
            update(SessionORM)
            .where(SessionORM.id == sid)
            .values(
                readout_format=fmt,
                degraded=1 if degraded else 0,
                panel_ok=panel_ok,
                panel_total=panel_total,
                deliverable_data=json.dumps(data, ensure_ascii=False) if data is not None else None,
            )
        )

    await db.write(_op)


async def rename_session(sid: str, challenge: str, tenant_id: str) -> bool:
    """Renomeia o desafio de uma sessão. True se a sessão existia **no tenant**."""
    async def _op(s):
        result = await s.execute(
            update(SessionORM)
            .where(SessionORM.id == sid, SessionORM.tenant_id == tenant_id)
            .values(challenge=challenge)
        )
        return result.rowcount > 0

    return await db.write(_op)


async def delete_session(sid: str, tenant_id: str) -> bool:
    """Apaga a sessão e tudo que pende dela (artefatos + chat). True se existia no tenant.

    ⚠ Os `DELETE` de `artifacts`/`chat` são CONDICIONADOS ao da sessão. Escritos soltos —
    como eram, por `session_id` — um pedido de outro tenant recebia `False` (a sessão não
    casou) e ainda assim levava os artefatos e o chat da sessão alheia junto: um 404 que
    apaga. `artifacts` e `chat` não têm `tenant_id` próprio de propósito (o escopo é o da
    sessão), então é aqui que a condição tem de existir.
    """
    async def _op(s):
        result = await s.execute(
            delete(SessionORM).where(
                SessionORM.id == sid, SessionORM.tenant_id == tenant_id
            )
        )
        if result.rowcount == 0:
            return False
        await s.execute(delete(ArtifactORM).where(ArtifactORM.session_id == sid))
        await s.execute(delete(ChatORM).where(ChatORM.session_id == sid))
        return True

    return await db.write(_op)


async def add_artifact(sid: str, a: PhaseArtifact) -> None:
    async def _op(s):
        n = (
            await s.execute(
                select(func.count()).select_from(ArtifactORM).where(ArtifactORM.session_id == sid)
            )
        ).scalar_one()
        s.add(
            ArtifactORM(
                session_id=sid,
                ordinal=n,
                phase_id=a.phase_id,
                name=a.name,
                primitive=a.primitive,
                text=a.text,
                contributors=json.dumps(a.contributors, ensure_ascii=False),
                contributors_ok=a.contributors_ok,
                contributors_total=a.contributors_total,
                phase_ok=1 if a.phase_ok else 0,
            )
        )

    await db.write(_op)


def _artefatos_de(arts) -> list[PhaseArtifact]:
    """Linhas de `crew_artifacts` → artefatos de fase, na ordem em que foram gravadas."""
    return [
        PhaseArtifact(
            phase_id=a.phase_id,
            name=a.name,
            primitive=a.primitive,
            text=a.text,
            contributors=json.loads(a.contributors) if a.contributors else [],
            # Campos de degradação (persistidos para a retomada reconstruir o painel).
            contributors_ok=a.contributors_ok or 0,
            contributors_total=a.contributors_total or 0,
            phase_ok=bool(a.phase_ok),
        )
        for a in arts
    ]


def _gate_de(row) -> Optional[PausedGate]:
    """Gate pendente: só faz sentido quando a sessão está parada (`awaiting`)."""
    if row.status == "awaiting" and row.gate_kind:
        return PausedGate(kind=row.gate_kind, phase_id=row.gate_phase_id or "")
    return None


def _deliverable_de(row, fmt: str) -> Optional[Deliverable]:
    """O entregável estruturado só existe quando o readout é HTML; em markdown a sessão
    caiu no fallback e não há painel para reconstruir."""
    if fmt != "html":
        return None
    return Deliverable(
        html=row.readout or "",
        degraded=bool(row.degraded),
        panel_ok=row.panel_ok or 0,
        panel_total=row.panel_total or 0,
        data=json.loads(row.deliverable_data) if row.deliverable_data else None,
    )


async def fetch_session(s, sid: str, tenant_id: Optional[str] = None) -> Optional[SessionResult]:
    """Idem `get_session`, na sessão RECEBIDA.

    `tenant_id=None` significa SEM ESCOPO — é o caminho do worker (`engine/loader.py`, que
    monta a prévia da retomada numa thread sem `Request`). Quem chega por HTTP passa por
    `get_session`, que sempre informa o tenant. A comparação é feita sobre a linha já
    carregada em vez de um `WHERE` para preservar o `s.get` (busca por PK, que aproveita o
    identity map da sessão) — o resultado é o mesmo, numa consulta só.
    """
    row = await s.get(SessionORM, sid)
    if row is None or (tenant_id is not None and row.tenant_id != tenant_id):
        return None
    arts = (
        await s.execute(
            select(ArtifactORM)
            .where(ArtifactORM.session_id == sid)
            .order_by(ArtifactORM.ordinal)
        )
    ).scalars().all()

    fmt = row.readout_format or "markdown"
    return SessionResult(
        session_id=row.id,
        squad=row.squad,
        recipe=row.recipe,
        challenge=row.challenge,
        status=row.status,
        error=row.error,
        paused_gate=_gate_de(row),
        artifacts=_artefatos_de(arts),
        readout=row.readout or "",
        readout_format=fmt,
        deliverable=_deliverable_de(row, fmt),
        models_effective=(
            json.loads(row.models_effective) if row.models_effective else None
        ),
    )


async def get_session(sid: str, tenant_id: str) -> Optional[SessionResult]:
    """A sessão, SE for do tenant. `None` para inexistente e para alheia — indistinguíveis
    de propósito: a rota responde 404 nos dois casos, e não 403, para que a resposta não
    confirme a existência de sessão de outro cliente (o que permitiria enumerar ids)."""
    return await db.read(lambda s: fetch_session(s, sid, tenant_id))


async def get_session_sem_escopo(sid: str) -> Optional[SessionResult]:
    """A sessão por `sid`, SEM verificar tenant.

    ⚠ NÃO AUTORIZA. Só para contexto JÁ autorizado por outro meio:

    - o gerador SSE (`GET /sessions/{sid}/stream`, v1 e v2), autorizado pelo TICKET de uso
      único — que só é emitido por uma rota que passou pelo gate de tenant, e cujo claim
      é por `sid`;
    - o worker em thread (`_run_session` e o watchdog `_ao_vivo`), autorizado na admissão.

    Nenhum caminho novo deve usar esta função. Se você está numa rota com `Request`, o que
    você quer é `get_session(sid, tenant_id)`.
    """
    return await db.read(lambda s: fetch_session(s, sid))


async def list_sessions(tenant_id: str) -> list[dict]:
    """A biblioteca de sessões DO TENANT, em `created DESC` (ordenação preservada).

    O `tenant_id` NÃO entra na resposta: vive no `WHERE`.

    ⚠ `squad` e `squad_slug` são coisas diferentes e o par precisa sair junto. `squad` é o
    NOME DE EXIBIÇÃO (`squad.name` do YAML, gravado assim na criação) — serve para mostrar
    e filtrar, e não resolve nada no motor. Quem identifica o time é o `squad_slug`, que é
    o que `POST /sessions` aceita e o que `loader.load_squad()` abre como arquivo.

    Devolver só o nome fazia o "rodar novamente" do card mandar "Comitê de Oportunidades"
    onde se espera `opportunity-committee`, e o motor respondia 404 — sem que nada no
    caminho tivesse tipo errado, porque os dois são `str`.

    `or ""` porque a coluna é nullable no modelo. Na prática os dois caminhos de criação
    (v1 e v2) sempre a preenchem, e a coluna nasceu com a tabela — não há legado sem
    slug —, mas o contrato com o front é de campo presente, não de campo talvez."""
    async def _op(s):
        rows = (
            await s.execute(
                select(
                    SessionORM.id,
                    SessionORM.squad,
                    SessionORM.squad_slug,
                    SessionORM.recipe,
                    SessionORM.challenge,
                    SessionORM.status,
                    SessionORM.created,
                )
                .where(SessionORM.tenant_id == tenant_id)
                .order_by(SessionORM.created.desc())
            )
        ).all()
        return [
            {
                "id": r.id,
                "squad": r.squad,
                "squad_slug": r.squad_slug or "",
                "recipe": r.recipe,
                "challenge": r.challenge,
                "status": r.status,
                "created": r.created,
            }
            for r in rows
        ]

    return await db.read(_op)


async def add_chat(sid: str, role: str, text: str) -> None:
    async def _op(s):
        n = (
            await s.execute(
                select(func.count()).select_from(ChatORM).where(ChatORM.session_id == sid)
            )
        ).scalar_one()
        s.add(ChatORM(session_id=sid, ordinal=n, role=role, text=text))

    await db.write(_op)


async def get_chat(sid: str, tenant_id: str) -> Optional[list[dict]]:
    """O histórico de chat da sessão, SE ela for do tenant.

    ⚠ Devolve `None` (e não `[]`) quando a sessão não existe ou é de outro tenant — os dois
    casos que a rota traduz em 404. A distinção importa: `[]` é uma resposta LEGÍTIMA (a
    sessão existe e ninguém conversou ainda), e confundir as duas faria a rota responder 200
    com lista vazia para a sessão de outro cliente — ou 404 para uma sessão própria sem
    conversa. `GET /sessions/{sid}/chat` é a rota que HOJE não checa nada.

    `chat` não tem `tenant_id` próprio (o escopo é o da sessão, ver §componente 3 do
    design), então o predicado vive na subconsulta em `sessions`.
    """
    async def _op(s):
        dono = (
            await s.execute(
                select(SessionORM.id).where(
                    SessionORM.id == sid, SessionORM.tenant_id == tenant_id
                )
            )
        ).first()
        if dono is None:
            return None
        rows = (
            await s.execute(
                select(ChatORM.role, ChatORM.text)
                .where(ChatORM.session_id == sid)
                .order_by(ChatORM.ordinal)
            )
        ).all()
        return [{"role": r.role, "text": r.text} for r in rows]

    return await db.read(_op)
