"""Retrato único do catálogo de triagem: cruza o catálogo de exibição (hub,
`store_catalog`) com o catálogo executável (corpus, `store_corpus`) — o mesmo retrato
alimenta o prompt do Dispatcher e a projeção da decisão (paridade com o `CatalogView`
do `api-ai-squad-legacy`, onde catálogo do prompt e nomes de exibição vêm da MESMA
leitura).

Não altera `store_catalog`/`store_corpus`: só compõe os dicts que essas funções já
devolvem hoje. Nenhuma migration, nenhum ORM, nenhum shape de store novo — ver a
Restrição dura em `.specs/features/triage-suggest-v2-dispatcher/spec.md`.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass

import store_catalog
import corpus_source

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class TriageTeam:
    """Uma linha do retrato — o que o prompt do Dispatcher e a projeção da decisão
    compartilham. `mission`/`name` sempre resolvidos (fallback do corpus, depois
    string vazia); `recipe` vem sempre do manifesto."""

    squad_id: str
    engine_slug: str
    name: str
    mission: str
    recipe: str


async def build_catalog() -> list[TriageTeam]:
    """Times elegíveis para a triagem, na ordem devolvida pelo hub.

    Fora do universo: squad sem `engineSlug` (sem receita no motor) e squad cujo
    `engineSlug` não tem manifesto correspondente no corpus (sugeri-lo produziria um
    Executar que falha depois — `log.warning` nomeia o órfão). `engineSlug` repetido
    entre dois squads: mantém o PRIMEIRO na ordem do hub — `ordinal` não está no
    payload de `list_squads`, mas a ordem da lista já é o retrato dele."""
    squads = await store_catalog.list_squads("live")
    manifestos = {m["slug"]: m for m in await corpus_source.list_squads()}

    out: list[TriageTeam] = []
    vistos: dict[str, str] = {}  # engineSlug → squadId já aceito
    for squad in squads:
        engine_slug = (squad.get("engineSlug") or "").strip()
        if not engine_slug:
            continue
        squad_id = squad["id"]
        if engine_slug in vistos:
            log.warning(
                "[triage_catalog] engineSlug duplicado descartado: squadId=%r "
                "engineSlug=%r (mantido: squadId=%r)",
                squad_id, engine_slug, vistos[engine_slug],
            )
            continue
        manifesto = manifestos.get(engine_slug)
        if manifesto is None:
            log.warning(
                "[triage_catalog] engineSlug sem manifesto no corpus, descartado: "
                "squadId=%r engineSlug=%r",
                squad_id, engine_slug,
            )
            continue
        vistos[engine_slug] = squad_id
        name = (squad.get("name") or "").strip() or (manifesto.get("name") or "").strip()
        mission = (
            (squad.get("mission") or "").strip()
            or (manifesto.get("description") or "").strip()
        )
        out.append(
            TriageTeam(
                squad_id=squad_id,
                engine_slug=engine_slug,
                name=name,
                mission=mission,
                recipe=manifesto["recipe"],
            )
        )
    return out
