"""Transições atômicas do serviço, sem chamadas externas dentro das transações."""

import json
from typing import Any, Literal
from uuid import UUID

import asyncpg

from pesquisa_web.fixtures.schemas import (
    DroppedClaim,
    EvidenceItem,
    Issue,
    ResearchRun,
    Stage2Output,
    Stage4Output,
)


class ContractError(ValueError):
    """Pedido ou resultado incompatível com o contrato."""


class RetryableError(RuntimeError):
    """Operação que pode ser entregue novamente."""


class DefinitiveError(RuntimeError):
    """Falha que não pode provocar uma nova tentativa da tarefa."""


class Repository:
    """Persistência com bloqueio do pedido antes da pergunta."""

    def __init__(self, connection: asyncpg.Connection) -> None:
        """Recebe uma conexão com o papel restrito da Lambda."""
        self.connection = connection

    async def request(self, request_id: UUID, *, lock: bool = False) -> asyncpg.Record:
        """Lê um pedido existente, opcionalmente dentro da transação de escrita."""
        sql = "SELECT * FROM web_search.requests WHERE id=$1"
        row = await self.connection.fetchrow(
            sql + (" FOR UPDATE" if lock else ""), request_id,
        )
        if row is None:
            raise ContractError("RequestNotFound")
        return row

    async def execution(self, request_id: UUID, arn: str) -> None:
        """Registra o ARN determinístico uma única vez."""
        await self.connection.execute(
            """UPDATE web_search.requests SET execution_arn=$2, updated_at=now()
               WHERE id=$1 AND execution_arn IS NULL""",
            request_id, arn,
        )

    async def begin_prepare(self, request_id: UUID) -> asyncpg.Record:
        """Reserva a preparação ou recupera a adaptação já confirmada."""
        async with self.connection.transaction():
            row = await self.request(request_id, lock=True)
            if row["status"] == "QUEUED":
                await self.connection.execute(
                    """UPDATE web_search.requests SET status='PREPARING',
                       updated_at=now() WHERE id=$1""", request_id,
                )
            elif row["status"] not in ("PREPARING", "RESEARCHING"):
                raise ContractError("PrepareInvalidState")
            return row

    async def finish_prepare(self, request_id: UUID, stage2: Stage2Output) -> Stage2Output:
        """Persiste a adaptação e as perguntas em uma única transação."""
        if not stage2.questions:
            raise ContractError("NoQuestions")
        async with self.connection.transaction():
            row = await self.request(request_id, lock=True)
            if row["status"] == "RESEARCHING":
                return Stage2Output.model_validate_json(row["stage2"])
            if row["status"] != "PREPARING":
                raise ContractError("PrepareInvalidState")
            await self.connection.executemany(
                """INSERT INTO web_search.question_runs
                   (request_id,question_id,position) VALUES ($1,$2,$3)""",
                [(request_id, q.id, pos) for pos, q in enumerate(stage2.questions, 1)],
            )
            await self.connection.execute(
                """UPDATE web_search.requests SET status='RESEARCHING',stage2=$2,
                   questions_total=$3,updated_at=now() WHERE id=$1""",
                request_id, stage2.model_dump_json(), len(stage2.questions),
            )
            return stage2

    async def acquire(
        self, request_id: UUID, question_id: str, owner: str, lease_seconds: int,
    ) -> tuple[asyncpg.Record, asyncpg.Record | None]:
        """Aplica precedência de falha, reentrega e aquisição de lease."""
        async with self.connection.transaction():
            row = await self.request(request_id, lock=True)
            if row["status"] == "FAILED":
                return row, None
            question = await self.connection.fetchrow(
                """SELECT * FROM web_search.question_runs
                   WHERE request_id=$1 AND question_id=$2 FOR UPDATE""",
                request_id, question_id,
            )
            if question is None:
                raise ContractError("QuestionNotFound")
            if question["status"] == "COMPLETED" and row["status"] in (
                "RESEARCHING", "FINALIZING", "COMPLETED",
            ):
                return row, question
            if row["status"] != "RESEARCHING" or question["status"] not in (
                "PENDING", "RUNNING",
            ):
                raise ContractError("ResearchInvalidState")
            leased = await self.connection.fetchrow(
                """UPDATE web_search.question_runs SET status='RUNNING',
                   lease_owner=$3, lease_expires_at=now()+$4*interval '1 second',
                   attempt_count=attempt_count+1
                   WHERE request_id=$1 AND question_id=$2 AND
                     (lease_expires_at IS NULL OR lease_expires_at<=now())
                   RETURNING *""",
                request_id, question_id, owner, lease_seconds,
            )
            if leased is None:
                raise RetryableError("LeaseBusy")
            return row, leased

    async def finish_question(
        self, request_id: UUID, question_id: str, owner: str,
        *, run: ResearchRun | None = None, evidence: list[EvidenceItem] | None = None,
        duration_ms: float | None = None, error: dict[str, Any] | None = None,
    ) -> asyncpg.Record:
        """Confirma resultado ou falha definitiva somente sob o lease vigente."""
        async with self.connection.transaction():
            row = await self.request(request_id, lock=True)
            if row["status"] == "FAILED":
                return row
            if row["status"] != "RESEARCHING":
                raise ContractError("ResearchStateChanged")
            changed = await self.connection.fetchval(
                """UPDATE web_search.question_runs SET status=$4,
                   research_run=$5, evidence=$6,duration_ms=$7,error=$8,
                   lease_owner=NULL, lease_expires_at=NULL
                   WHERE request_id=$1 AND question_id=$2 AND status='RUNNING'
                     AND lease_owner=$3 AND lease_expires_at>now()
                   RETURNING position""",
                request_id, question_id, owner,
                "FAILED" if error is not None else "COMPLETED",
                run.model_dump_json() if run is not None else None,
                json.dumps([item.model_dump(mode="json") for item in evidence])
                if evidence is not None else None,
                duration_ms, json.dumps(error) if error is not None else None,
            )
            if changed is None:
                raise RetryableError("LeaseLost")
            if error is not None:
                await self._fail_locked(request_id, error)
            else:
                await self.connection.execute(
                    """UPDATE web_search.requests SET questions_done=questions_done+1,
                       updated_at=now() WHERE id=$1""", request_id,
                )
            return await self.request(request_id)

    async def begin_finalize(
        self, request_id: UUID,
    ) -> tuple[asyncpg.Record, list[asyncpg.Record]]:
        """Reserva a finalização e lê resultados em ordem de posição."""
        async with self.connection.transaction():
            row = await self.request(request_id, lock=True)
            if row["status"] == "COMPLETED":
                return row, []
            if row["status"] not in ("RESEARCHING", "FINALIZING"):
                raise ContractError("FinalizeInvalidState")
            if row["questions_done"] != row["questions_total"]:
                raise ContractError("IncompleteResearch")
            questions = await self.connection.fetch(
                """SELECT * FROM web_search.question_runs WHERE request_id=$1
                   AND status='COMPLETED' ORDER BY position""", request_id,
            )
            if len(questions) != row["questions_total"]:
                raise ContractError("IncompleteResearch")
            await self.connection.execute(
                """UPDATE web_search.requests SET status='FINALIZING',
                   updated_at=now() WHERE id=$1""", request_id,
            )
            return row, questions

    async def finish_finalize(
        self, request_id: UUID, result: Stage4Output,
        quality_status: Literal["partial", "completed"],
        quality_issues: dict[str, list[Issue] | list[DroppedClaim]],
    ) -> None:
        """Confirma o resultado e sua qualidade somente se uma falha não venceu.

        Args:
            request_id: Identidade do pedido.
            result: Relatório produzido pelo motor.
            quality_status: Qualidade apurada pelo motor.
            quality_issues: Avisos e descartes separados.
        """
        async with self.connection.transaction():
            row = await self.request(request_id, lock=True)
            if row["status"] == "COMPLETED":
                return
            if row["status"] != "FINALIZING":
                raise ContractError("FinalizeInvalidState")
            await self.connection.execute(
                """UPDATE web_search.requests SET status='COMPLETED',result=$2,quality_status=$3,quality_issues=$4,
                    finished_at=now(),updated_at=now() WHERE id=$1""",
                request_id, result.model_dump_json(), quality_status,
                json.dumps({
                    "issues": [item.model_dump(mode="json") for item in quality_issues["issues"]],
                    "drops": [item.model_dump(mode="json") for item in quality_issues["drops"]],
                }),
            )

    async def _fail_locked(self, request_id: UUID, error: dict[str, Any]) -> None:
        """Grava a primeira causa, com o pedido já bloqueado."""
        await self.connection.execute(
            """UPDATE web_search.requests SET status='FAILED',error=$2,
               finished_at=now(),updated_at=now() WHERE id=$1
               AND status NOT IN ('COMPLETED','FAILED')""",
            request_id, json.dumps(error),
        )

    async def fail(self, request_id: UUID, error: dict[str, Any]) -> asyncpg.Record:
        """Marca uma falha preservando qualquer estado terminal existente."""
        async with self.connection.transaction():
            await self.request(request_id, lock=True)
            await self._fail_locked(request_id, error)
            return await self.request(request_id)
