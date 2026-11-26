"""Decisão D2 — a receita é absorvida pelo squad.

No `ai_crew` não existe entidade `recipe`: `backbone`, `readout_template`, `roles[]` e
`phases[]` passam a ser campos do squad. Duas consequências, ambas tratadas aqui:

**Duplicação.** Uma receita pode alimentar vários squads (`crisis-committee` alimenta 4),
e cada um recebe uma CÓPIA. A receita deixa de ser fonte única, então a única defesa
contra as cópias divergirem é compará-las — `recipe_origin` guarda de onde vieram e
`_sem_divergencia` cobra que sejam iguais.

**Órfãs.** Receita que nenhum manifesto aponta não teria onde morar. Vira um squad
`origin='recipe-template'`, com elenco vazio, criado EM MEMÓRIA — nada é escrito em
`crew_data/`, que é fonte de outro motor.
"""

from __future__ import annotations

from ai_crew.entities import AiCrewBundle, SquadDoc
from corpus.entities import CorpusError, ManifestDoc, RecipeDoc, RecipePhaseDoc, RecipeRoleDoc

# Campos que a receita empresta ao squad. Divergir em qualquer um deles entre duas cópias
# da MESMA receita é defeito — a cópia deixou de refletir a origem.
CAMPOS_DA_RECEITA = ("backbone", "readout_template")


def absorb(bundle: AiCrewBundle) -> AiCrewBundle:
    """Devolve o bundle com `squads` preenchido: os manifestos + os templates órfãos."""
    g = bundle.graph
    receitas = {r.slug: r for r in g.recipes}
    papeis = _por_receita(g.recipe_roles)
    fases = _por_receita(g.recipe_phases)

    squads = [
        _absorver(m, receitas, papeis, fases, bundle.origem_por_slug.get(m.slug, "squads"))
        for m in g.manifests
    ]
    squads.extend(_templates(receitas, papeis, fases, {m.recipe_slug for m in g.manifests}))
    _sem_divergencia(squads)

    bundle.squads = squads
    return bundle


def _por_receita(itens):
    agrupado = {}
    for i in itens:
        agrupado.setdefault(i.recipe_slug, []).append(i)
    for lista in agrupado.values():
        lista.sort(key=lambda x: x.ordinal)
    return agrupado


def _absorver(
    manifesto: ManifestDoc,
    receitas: dict[str, RecipeDoc],
    papeis: dict[str, list[RecipeRoleDoc]],
    fases: dict[str, list[RecipePhaseDoc]],
    origin: str,
) -> SquadDoc:
    receita = receitas.get(manifesto.recipe_slug)
    if receita is None:
        # O `CorpusGraph.validate` já cobre isto; a guarda existe para o caso de a
        # absorção ser chamada com um grafo montado à mão (testes, ingestão parcial).
        raise CorpusError(
            f"manifesto '{manifesto.slug}' aponta a receita '{manifesto.recipe_slug}', "
            "que não existe no corpus.",
            origin=manifesto.source_path,
        )
    return SquadDoc(
        **manifesto.model_dump(),
        origin=origin,
        backbone=receita.backbone,
        readout_template=receita.readout_template,
        recipe_origin=receita.slug,
        roles=papeis.get(receita.slug, []),
        phases=fases.get(receita.slug, []),
    )


def _templates(
    receitas: dict[str, RecipeDoc],
    papeis: dict[str, list[RecipeRoleDoc]],
    fases: dict[str, list[RecipePhaseDoc]],
    usadas: set[str],
) -> list[SquadDoc]:
    """Um squad sintético por receita sem manifesto — senão ela some do modelo.

    `slug`/`name` vêm da receita, e `source_path`/`content_hash` também: o template NÃO é
    um arquivo, é uma projeção do arquivo da receita. Guardar a procedência dela é o que
    permite ao versionamento detectar que a receita mudou.
    """
    return [
        SquadDoc(
            slug=r.slug,
            name=r.name,
            recipe_slug=r.slug,
            description="",
            source_path=r.source_path,
            content_hash=r.content_hash,
            origin="recipe-template",
            backbone=r.backbone,
            readout_template=r.readout_template,
            recipe_origin=r.slug,
            roles=papeis.get(r.slug, []),
            phases=fases.get(r.slug, []),
        )
        for slug, r in sorted(receitas.items())
        if slug not in usadas
    ]


def _sem_divergencia(squads: list[SquadDoc]) -> None:
    """Duas cópias da mesma receita têm de carregar o mesmo payload.

    Com a receita absorvida, nada mais garante isso — não há linha única para conferir.
    A divergência é o ÚNICO sinal que sobra de que uma cópia foi editada à mão.
    """
    por_receita: dict[str, SquadDoc] = {}
    for s in squads:
        if s.recipe_origin is None:
            continue
        primeiro = por_receita.setdefault(s.recipe_origin, s)
        if primeiro is s:
            continue
        difs = [c for c in CAMPOS_DA_RECEITA if getattr(primeiro, c) != getattr(s, c)]
        if len(primeiro.roles) != len(s.roles):
            difs.append("roles")
        if len(primeiro.phases) != len(s.phases):
            difs.append("phases")
        if difs:
            raise CorpusError(
                f"squads '{primeiro.slug}' e '{s.slug}' absorveram a MESMA receita "
                f"('{s.recipe_origin}') mas divergem em: {', '.join(difs)}. Com a receita "
                "absorvida não há fonte única para conferir — a divergência é o defeito.",
                origin=s.source_path,
            )
