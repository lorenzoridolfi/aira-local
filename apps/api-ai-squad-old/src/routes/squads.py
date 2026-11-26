"""Catálogo de times do CORPUS (tabelas `crew_*`), para a triagem/seleção.

Rotas `async def` chamando `corpus_source` (a porta assíncrona do corpus) — NÃO
`engine.loader`. O loader atravessa `db.db_call`, que a partir do event loop é deadlock
permanente. A porta é também quem decide a ORIGEM (`CREW_CORPUS_SOURCE`): importar
`store_corpus` direto daqui ignoraria a flag em silêncio.
"""

from fastapi import APIRouter, HTTPException

import corpus_source
from corpus_contract import CorpusNotFound

router = APIRouter()


@router.get("/squads")
async def list_squads():
    """Catálogo de times disponíveis (para a triagem/seleção escolher)."""
    return await corpus_source.list_squads()


@router.get("/squads/{slug}")
async def get_squad(slug: str):
    """Detalhe de um time + as fases da receita (para a UI montar o seletor de
    modelo por fase)."""
    try:
        squad = await corpus_source.load_squad(slug)
        recipe = await corpus_source.load_recipe(squad.recipe)
    except CorpusNotFound:
        raise HTTPException(status_code=404, detail=f"time '{slug}' não encontrado")
    return {
        "slug": slug,
        "name": squad.name,
        "recipe": squad.recipe,
        "phases": [
            {"id": p.id, "name": p.name or p.primitive, "primitive": p.primitive}
            for p in recipe.phases
        ],
    }


# `GET /models` foi REMOVIDO. Listava os providers e modelos configurados para alimentar
# o seletor da lab UI — e, como `/squad/*` é publicado pelo ALB sem auth, publicava na
# internet qual LLM a plataforma usa. O cliente não escolhe mais modelo (o campo `models`
# do POST /sessions saiu junto), então o catálogo não tinha nem consumidor legítimo.
# Quem roda cada fase é decisão do OPERADOR, por env, e aparece só no log de boot.
#
# Pela mesma razão o payload destas duas rotas é FECHADO. `crew_agents.model` e
# `persona` estão a um `.model_dump()` de distância agora que o corpus é banco, e
# nenhuma das duas rotas os toca. Não adicione campo aqui sem revisar
# `tests/test_nao_vaza_llm.py`.
