"""Motor psicográfico v3 (portado): pipeline de geração de personas via LLMClient."""

from personas_sinteticas_quali.application.geracao.camada_psicografica import CamadaPsicografica
from personas_sinteticas_quali.application.geracao.gerador_personas import (
    GeradorPersonas,
    PersonaCountError,
)
from personas_sinteticas_quali.ports import LLMClient

__all__ = ["CamadaPsicografica", "GeradorPersonas", "PersonaCountError", "make_camada"]


def make_camada(llm: LLMClient) -> CamadaPsicografica:
    """Fábrica da CamadaPsicografica a partir de um LLMClient (ex-make_camada)."""
    return CamadaPsicografica(llm)
