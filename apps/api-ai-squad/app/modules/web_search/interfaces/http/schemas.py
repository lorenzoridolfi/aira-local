"""HTTP contracts for submitting and consulting Web Search jobs."""

from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class Context(BaseModel):
    """Optional textual context of the research."""

    model_config = ConfigDict(extra="forbid", strict=True)
    cliente: str | None = None
    lente: str | None = None
    fase: str | None = None
    texto: str | None = None


class SearchPolicy(BaseModel):
    """Optional site policy passed intact to the motor."""

    model_config = ConfigDict(extra="forbid", strict=True)
    sites: list[str] | None = None
    dominios: list[str] | None = None
    buscar_apenas_nos_sites_listados: bool | None = None


class Submission(BaseModel):
    """Validate structure, not the research content."""

    model_config = ConfigDict(extra="forbid", strict=True)
    contexto: Context
    perguntas: dict[str, str] = Field(min_length=1)
    hipoteses: dict[str, str] | None = None
    busca_web: SearchPolicy | None = None


class Accepted(BaseModel):
    """Acknowledgement of committed and dispatched work."""

    request_id: UUID
    status: str


class Progress(BaseModel):
    """Persisted question progress."""

    total: int | None
    done: int


class RequestError(BaseModel):
    """Client-visible error projection."""

    code: str
    message: str
    stage: str
    question_id: str | None


class RequestStatus(BaseModel):
    """Status response without the report."""

    request_id: UUID
    status: str
    progress: Progress
    quality_status: str | None
    created_at: datetime
    finished_at: datetime | None
    error: RequestError | None


class Result(BaseModel):
    """Completed research, including partial quality."""

    request_id: UUID
    quality_status: str | None
    quality_issues: dict[str, Any] | None
    result: dict[str, Any]
