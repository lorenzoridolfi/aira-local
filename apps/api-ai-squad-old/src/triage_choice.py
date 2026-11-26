"""Processo de decisão do Dispatcher, replicado do `api-ai-squad-legacy` para a v2 da
triagem (`routes/triage_v2.py`).

`build_triage_prompt` é cópia verbatim de
`api-ai-squad-legacy/src/domain/dispatch/triage.py::build_triage_prompt` — inclusive o
guardrail em prosa ("nunca escolha um vencedor sozinho quando mais de um se encaixa").
O schema estruturado (`TriageMatchesModel`) espelha
`api-ai-squad-legacy/src/domain/dispatch/matches.py::TriageMatches`, com `team` no lugar
de um id de squad: aqui `team` É o `engineSlug` (o identificador que a linha do catálogo
usa no prompt).
"""

from __future__ import annotations

import logging

from pydantic import BaseModel, Field

from triage_catalog import TriageTeam

log = logging.getLogger(__name__)


def build_triage_prompt(intake: str, catalog: list[TriageTeam]) -> str:
    """Texto idêntico ao `build_triage_prompt` do legacy — só a fonte do catálogo
    muda (times do `api-ai-squad`, chave `engine_slug`, no lugar de
    `TeamCatalogEntry.team`/`para_que` do `teams/INDEX.md`)."""
    catalog_text = "\n".join(
        f"- {team.engine_slug}: {team.mission} (receita: {team.recipe})" for team in catalog
    )
    return (
        "Você é o Dispatcher: compare o pedido do usuário contra o catálogo de "
        "times e aponte QUAIS times poderiam atender esse pedido. Pode ser mais "
        "de um — nunca escolha um vencedor sozinho quando mais de um se encaixa, "
        "o usuário decide em caso de ambiguidade. Se nenhum time do catálogo "
        "servir, devolva uma lista vazia.\n\n"
        f"Catálogo de times:\n{catalog_text}\n\n"
        f"Pedido do usuário:\n{intake}"
    )


# ── Saída estruturada da LLM ─────────────────────────────────────────────────


class TriageCandidateModel(BaseModel):
    team: str
    reason: str


class TriageMatchesModel(BaseModel):
    """Lista vazia quando nenhum time do catálogo serve — resposta válida, não erro."""

    candidates: list[TriageCandidateModel] = Field(default_factory=list)


# ── Guardrail de escolha (réplica de `domain/dispatch/choice.py` do legacy) ──

_AMBIGUOUS_PROMPT = (
    "O desafio proposto combina com mais de um time. "
    "Escolha um time para trabalhar nele."
)
_NO_MATCH_PROMPT = (
    "Nenhum time parece combinar com o desafio automaticamente. "
    "Escolha um time da lista ou solicite a criação"
)


def validar(
    matches: TriageMatchesModel, catalog: list[TriageTeam]
) -> list[tuple[TriageTeam, str]]:
    """Escolhas cruas da LLM → pares (time, razão) válidos, na ordem em que a LLM
    devolveu. Descarta `team` fora do catálogo (`log.warning`) e deduplica
    preservando a primeira ocorrência — roda ANTES do guardrail, para que um id
    alucinado nunca vire candidato (cai no caso "0 candidatos", não em erro)."""
    indice = {team.engine_slug: team for team in catalog}
    vistos: set[str] = set()
    out: list[tuple[TriageTeam, str]] = []
    for candidate in matches.candidates:
        slug = (candidate.team or "").strip()
        team = indice.get(slug)
        if team is None:
            log.warning("[triage_choice] id fora do catálogo descartado: %r", slug)
            continue
        if slug in vistos:
            continue
        vistos.add(slug)
        out.append((team, (candidate.reason or "").strip()))
    return out


def _team_dict(team: TriageTeam) -> dict:
    return {"squadId": team.squad_id, "engineSlug": team.engine_slug, "name": team.name}


def resolve(validated: list[tuple[TriageTeam, str]], catalog: list[TriageTeam]) -> dict:
    """O guardrail dos três casos (réplica de `resolve_choice` do legacy):

    - 1 candidato válido → `{"selected": {...}}`, roteia direto, sem `options`.
    - 2+ candidatos → `{"prompt", "options"}` com TODOS os candidatos e a razão de
      cada um — nunca resolve sozinho, mesmo que um pareça melhor.
    - 0 candidatos → `{"prompt", "options"}` com o CATÁLOGO INTEIRO, na ordem em
      que `build_catalog` devolveu; `reason` é a missão do time (não há razão da
      LLM para justificar)."""
    if len(validated) == 1:
        team, _reason = validated[0]
        return {"selected": _team_dict(team)}
    if len(validated) > 1:
        return {
            "prompt": _AMBIGUOUS_PROMPT,
            "options": [
                {**_team_dict(team), "reason": reason} for team, reason in validated
            ],
        }
    return {
        "prompt": _NO_MATCH_PROMPT,
        "options": [{**_team_dict(team), "reason": team.mission} for team in catalog],
    }
