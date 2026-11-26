"""Schemas de structured output das sínteses de entrevista (usados pelo LLM).

Portados verbatim de `schemas.py` do serviço original. Consumidos pelo
SinteseService (T21) via `LLMClient.structured` e como shape de saída HTTP.
"""

from __future__ import annotations

from typing import List, Literal, Optional

from pydantic import BaseModel, Field


class SinteseGeralNumero(BaseModel):
    valor: str
    rotulo: str
    icone: Optional[Literal["clock", "users", "percent", "currency", "chart", "check"]] = None


class SinteseGeralCitacao(BaseModel):
    texto: str
    persona_id: str


class SinteseGeralHighlight(BaseModel):
    texto: str
    bloco_origem: Optional[str] = None


class SinteseGeralOut(BaseModel):
    resposta_objetivo: str
    highlights: List[SinteseGeralHighlight]
    divergencias: Optional[List[str]] = None
    citacao_destaque: Optional[SinteseGeralCitacao] = None
    numeros: Optional[List[SinteseGeralNumero]] = None


class CitacaoBloco(BaseModel):
    texto: str
    persona_id: str


class SinteseBlocoOut(BaseModel):
    sintese: str
    destaques: List[CitacaoBloco] = Field(default_factory=list)
