"""Composição dos perfis da biblioteca (spec `library-perfis-do-crew-data`).

`GET /squad/catalog/profiles` precisa do agente do CORPUS (nome, descrição, arquétipo,
métodos vinculados — via `corpus_source`, respeitando `CREW_CORPUS_SOURCE`) mesclado com
os campos de VITRINE que só existem na tabela `crew.experts` (avatar, traços, tom do
avatar de fallback — via `store_catalog`, o mesmo seed que alimenta `GET
/squad/catalog/experts`, que esta rota NÃO substitui).

Por que a composição vive aqui e não em `store_catalog.py` ou em `routes/catalog.py`: o
primeiro só conhece a vitrine, e colocar ali a leitura do corpus criaria uma dependência
circular com a origem escolhida por env; o segundo é HTTP puro. Este módulo é a única
camada que enxerga as duas fontes.
"""

from __future__ import annotations

import logging
from typing import Optional

import config
import corpus_source
import store_catalog
from corpus_contract import AgentProfile

logger = logging.getLogger(__name__)

# Ícone por método vinculado (`SkillIconKey` do front). Mapa EXPLÍCITO, não derivado de
# `catalog_seed.py` em runtime — o seed é a fonte que esta feature está tirando do
# caminho da biblioteca, e uma dependência viva o manteria vivo para sempre só por causa
# deste mapa. As 36 entradas abaixo são a tradução, feita uma vez, do que o seed já usava
# para o mesmo método (por MAIORIA quando o slug aparecia com ícones diferentes em
# experts distintos — 4 dos 36 tinham mais de um valor). As últimas 6 (marcadas) não
# tinham entrada nenhuma no seed.
METHOD_ICONS: dict[str, str] = {
    "abstraction-laddering": "patterns",
    "actors-map": "stakeholders",
    "affinity-diagram": "organize",  # novo — agrupa material bruto
    "analogies-metaphors": "provocation",
    "backcasting": "scenarios",  # novo — parte de um futuro e volta
    "balancing-feedback-loop": "patterns",  # novo — par do reinforcing-feedback-loop
    "brainstorming": "brainstorm",
    "business-model-canvas": "market",
    "causes-diagram": "analysis",
    "competitive-landscape": "competitive",
    "concept-card": "concept",
    "customer-experience-map": "observation",
    "decision-matrix": "scoring",
    "design-fiction": "vision",  # novo — artefato de futuro especulativo
    "empathy-map": "empathy",
    "experience-map": "observation",  # novo — irmão do customer-experience-map
    "fast-idea-generator": "lateral",
    "fishbone-diagram": "risk",
    "frame-challenge": "reframe",
    "futures-wheel": "vision",
    "guiding-criteria": "checklist",
    "how-might-we": "hmw",
    "iceberg-model": "analysis",
    "issue-tree": "analysis",
    "market-sizing": "market",
    "people-connections-map": "interdependence",
    "problem-definition": "hmw",
    "prototype-testing-plan": "prototype",
    "readout-crisis": "synthesis",     # rubrica, como readout-workshop
    "readout-workshop": "synthesis",
    "reframing": "reframe",
    "regulatory-landscape": "compliance",
    "reinforcing-feedback-loop": "patterns",
    "risk-matrix": "risk",
    "scenario-planning": "scenarios",
    "sensorial-brainstorming": "brainstorm",  # novo — variação do brainstorming
    "stakeholders-map": "stakeholders",
    "steep-pestel": "context",
    "swot-analysis": "analysis",
    "target-group": "empathy",
    "tech-radar": "tech",
    "technology-impact-assessment": "tech",
    "wwwwwh": "interview",
}

# Ícone de fallback para método que o corpus ganhar sem entrada aqui — nunca quebra o
# render, só fica genérico até alguém curar a entrada.
_ICONE_PADRAO = "analysis"


def method_icon(slug: str) -> str:
    """Ícone do método `slug`, ou o padrão quando o corpus tem um método sem entrada
    neste mapa (corpus cresceu, mapa ainda não foi atualizado)."""
    icone = METHOD_ICONS.get(slug)
    if icone is None:
        logger.warning("catalog_profiles: método '%s' sem ícone mapeado — usando padrão", slug)
        return _ICONE_PADRAO
    return icone


# ── Composição com a vitrine ─────────────────────────────────────────────────

# Rótulo de apresentação por arquétipo — usado como `role` quando o perfil não está na
# vitrine (os 5 agentes do corpus sem entrada em `crew.experts`). NUNCA cai em string
# vazia: `SkillView` (front) monta prosa com `expert.role.toLowerCase()`.
_ROTULO_ARQUETIPO = {
    "expert": "Especialista",
    "thinking-lens": "Lente de pensamento",
    "stakeholder": "Stakeholder",
    "evaluator": "Avaliador",
    "synthesizer": "Sintetizador",
}

# Tons do avatar de fallback (paleta do front, `ExpertTone`). Públicos porque
# `catalog_squads` semeia o avatar do orquestrador com a MESMA regra — duplicar a
# semente faria a mesma entidade ganhar avatares diferentes em telas diferentes.
TONES = ("blue", "violet", "teal", "amber", "indigo", "rose")


def hash_slug(slug: str) -> int:
    """Hash estável por ponto de código — a mesma técnica de `hashString` em
    `LibraryView.tsx`, usada lá para semear o avatar de fallback (DiceBear) de experts
    criados pelo usuário. Aqui semeia `sexo`/`tone` dos perfis sem vitrine, para o
    fallback ser determinístico por slug, não aleatório a cada resposta."""
    h = 0
    for ch in slug:
        h = (h * 31 + ord(ch)) & 0xFFFFFFFF
    return h


def _to_expert_dict(perfil: AgentProfile, vitrine: Optional[dict]) -> dict:
    """`AgentProfile` (+ vitrine, quando existe) → o `Expert` camelCase do front."""
    archetype = perfil.archetype
    if archetype not in _ROTULO_ARQUETIPO:
        logger.warning(
            "catalog_profiles: agente '%s' com archetype desconhecido '%s' — tratado "
            "como expert", perfil.slug, archetype,
        )
        archetype = "expert"

    seed = hash_slug(perfil.slug)
    v = vitrine or {}
    return {
        "id": perfil.slug,
        "name": perfil.name,
        "role": v.get("role") or _ROTULO_ARQUETIPO[archetype],
        "description": perfil.description,
        "traits": v.get("traits") or [],
        "kind": "stakeholder" if archetype == "stakeholder" else "expert",
        "archetype": archetype,
        **({"group": v["group"]} if v.get("group") is not None else {}),
        **({"avatarUrl": v["avatarUrl"]} if v.get("avatarUrl") is not None else {}),
        **({"recipeRole": v["recipeRole"]} if v.get("recipeRole") is not None else {}),
        **({"knowledgeIds": v["knowledgeIds"]} if v.get("knowledgeIds") else {}),
        "sexo": v.get("sexo") or ("Feminino" if seed % 2 == 0 else "Masculino"),
        "idade": v.get("idade") or 35,
        "tone": v.get("tone") or TONES[seed % len(TONES)],
        "skills": [
            {
                "id": m.slug,
                "name": m.name,
                "description": m.purpose,
                "icon": method_icon(m.slug),
                "files": [],
                "folders": [],
            }
            for m in perfil.methods
        ],
    }


async def list_profiles() -> list[dict]:
    """Perfis da biblioteca: agentes do CORPUS mesclados com os campos de VITRINE que
    só existem em `crew.experts` (spec `library-perfis-do-crew-data`).

    A leitura do corpus propaga qualquer erro — é a fonte de verdade desta rota, e
    `routes._guard.guard` converte falha de conexão em 503.

    ⚠ Em `CREW_CORPUS_SOURCE=files` a vitrine NÃO é consultada — nem uma vez. A flag
    significa "os dados vêm da pasta", e um serviço que ainda abre conexão para "completar"
    o retrato não está no modo que declarou: em dev ele exige Postgres para uma rota que
    deveria rodar só com o disco, e cada tentativa custa um round-trip (~1s medido contra o
    RDS remoto). O preço é explícito e aceito: os perfis saem sem `role`/`traits`/`group`/
    `avatarUrl` da vitrine — nenhum deles vem do corpus. `role` cai no rótulo do arquétipo
    (`_ROTULO_ARQUETIPO`), que nunca é vazio, e o avatar no DiceBear determinístico.

    Isto SUBSTITUI a concessão anterior (tentar e degradar no `except`), que só se revelava
    quando o banco caía. Em `db`, corpus e vitrine moram no MESMO banco: se um caiu, o outro
    caiu, e o erro propaga igual ao do corpus.
    """
    perfis = await corpus_source.list_agent_profiles()

    if config.CORPUS_SOURCE == "files":
        logger.debug("catalog_profiles: modo files — vitrine (crew.experts) não é consultada")
        vitrine: dict[str, dict] = {}
    else:
        vitrine = {e["id"]: e for e in await store_catalog.list_experts()}

    return [_to_expert_dict(p, vitrine.get(p.slug)) for p in perfis]
