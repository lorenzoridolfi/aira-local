"""The phase record the deliverable reads (legacy ``PhaseArtifact`` / ``PhaseContribution``).

Legacy ``apps/api-ai-squad/src/v2/engine/models.py:311-346``. The application builds it from
the run steps (plan + ``PHASE`` artifact content + raw ``LENS`` contributions, W5/IN-03).
"""

from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class PhaseContributionRecord:
    """One raw contribution of a lens to a phase, before consolidation."""

    agent_name: str
    role: str
    text: str
    agent_slug: str = ""
    ok: bool = True


@dataclass(frozen=True, slots=True)
class PhaseRecord:
    """A closed phase as the deliverable sees it."""

    phase_id: str
    name: str
    primitive: str
    #: The consolidated markdown of the phase.
    text: str
    contributors_ok: int = 0
    contributors_total: int = 0
    phase_ok: bool = True
    contributions: tuple[PhaseContributionRecord, ...] = ()
    #: The ``artifact`` (trail name, e.g. ``04-refinamento``); empty → ``phase_id`` labels it.
    artifact: str = ""
