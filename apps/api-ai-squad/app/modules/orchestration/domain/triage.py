"""Triage narration templates: the lines the web prints while it triages a challenge (TRI-01).

The texts of the legacy seed (``apps/api-ai-squad/alembic/catalog_seed.py:TRIAGE_SCRIPT``,
copied, never imported). ``ai_crew`` has no source for them and nothing ever edited them, so
they are product copy and live here as a constant. ``{prompt}`` and ``{squad}`` are
placeholders the front fills in.
"""

from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class TriageScript:
    analysis: tuple[str, ...]
    match: tuple[str, ...]
    finalize: tuple[str, ...]
    checkpoint: str


TRIAGE_SCRIPT = TriageScript(
    analysis=(
        'Interpretando o desafio: "{prompt}"',
        "Identificando disciplinas e contexto envolvidos…",
        "Mapeando o desafio para o catálogo de especialidades…",
    ),
    match=(
        "Avaliando os squads do catálogo…",
        "Cruzando especialidades com o desafio…",
        "Squad selecionado: {squad}.",
    ),
    finalize=(
        "Registrando o briefing da tarefa…",
        "Distribuindo o briefing para os experts ativos…",
        "Organizando a fila de entregáveis…",
        "Abrindo o canvas de acompanhamento…",
    ),
    checkpoint=(
        'Pelo que entendi, o desafio é: "{prompt}". '
        "Posso seguir com essa leitura para selecionar o squad?"
    ),
)
