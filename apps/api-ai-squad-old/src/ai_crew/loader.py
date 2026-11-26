"""Carrega o corpus para o `ai_crew` — as DUAS gavetas de manifesto.

`corpus.parser.load_corpus` recebe **um** `squads_dir` e é usada pelo ingestor do schema
`crew` e por vários testes. Em vez de mudar a assinatura dela (e arrastar os dois), este
módulo a chama para tudo que é comum e acrescenta a segunda gaveta por fora, marcando a
procedência de cada manifesto.

O que `squads-inprogress/` significa aqui: procedência, não estado de publicação. O
`status` `draft`/`published` mora na tabela de versão — ver a decisão D5 da spec.
"""

from __future__ import annotations

import os

from ai_crew.entities import AiCrewBundle, SquadOrigin
from corpus.entities import CorpusError
from corpus.parser import load_corpus, parse_manifest

# Pasta → procedência. A ordem importa: `squads/` primeiro, porque é a gaveta publicada
# e um slug repetido entre as duas é erro (o mesmo squad em dois estados).
GAVETAS: tuple[tuple[str, SquadOrigin], ...] = (
    ("squads", "squads"),
    ("squads-inprogress", "squads-inprogress"),
)


def _manifestos_da_gaveta(pasta: str, app_root: str):
    """Todos os `.yaml`/`.yml` de uma gaveta, já parseados. Pasta ausente devolve vazio."""
    if not os.path.isdir(pasta):
        return []
    nomes = sorted(f for f in os.listdir(pasta) if f.endswith((".yaml", ".yml")))
    return [parse_manifest(os.path.join(pasta, n), root=app_root) for n in nomes]


def load_ai_crew(skill_dir: str, squads_dir: str, inprogress_dir: str | None = None) -> AiCrewBundle:
    """Grafo do corpus + os manifestos das duas gavetas, com `origin` em cada um.

    `squads_dir` é a gaveta publicada (`crew_data/squads/`); `inprogress_dir` é a gaveta
    de rascunho. A segunda é OPCIONAL: uma distribuição só do motor pode não trazê-la, e
    ausência de rascunho não é erro.

    A absorção da receita NÃO acontece aqui — é `ai_crew.absorb`. Este módulo só lê.
    """
    grafo = load_corpus(skill_dir, squads_dir)

    app_root = os.path.dirname(os.path.dirname(os.path.abspath(squads_dir)))
    origem_por_slug: dict[str, SquadOrigin] = {m.slug: "squads" for m in grafo.manifests}

    if inprogress_dir:
        for manifesto, membros in _manifestos_da_gaveta(inprogress_dir, app_root):
            if manifesto.slug in origem_por_slug:
                raise CorpusError(
                    f"manifesto '{manifesto.slug}' existe nas DUAS gavetas "
                    f"({squads_dir} e {inprogress_dir}). O mesmo squad não pode estar "
                    "publicado e em rascunho ao mesmo tempo — a ingestão não tem como "
                    "decidir qual vale.",
                    origin=manifesto.source_path,
                )
            origem_por_slug[manifesto.slug] = "squads-inprogress"
            grafo.manifests.append(manifesto)
            grafo.manifest_members.extend(membros)

    # Revalida com a segunda gaveta dentro: os manifestos novos referenciam receitas,
    # papéis e agentes que precisam existir tanto quanto os da primeira.
    grafo.validate()
    _sem_agente_repetido(grafo)

    return AiCrewBundle(graph=grafo, squads=[], members=list(grafo.manifest_members),
                        origem_por_slug=origem_por_slug)


def _sem_agente_repetido(grafo) -> None:
    """A chave de `squad_expert` é `(squad_version, expert)`, não `(squad, papel)`.

    O papel se repete de propósito (`crisis-committee` declara um só, `panelist`, e seus
    squads bindam de 3 a 6 membros nele) — por isso `ManifestMemberDoc` se identifica por
    `(manifesto, ordinal)`. O AGENTE, porém, não repete em nenhum dos manifestos do
    corpus, e a PK conta com isso. Se um dia repetir, falha aqui e não com uma linha
    sobrescrita em silêncio.
    """
    vistos: dict[tuple[str, str], int] = {}
    for m in grafo.manifest_members:
        chave = (m.manifest_slug, m.agent_slug)
        if chave in vistos:
            raise CorpusError(
                f"manifesto '{m.manifest_slug}' lista o agente '{m.agent_slug}' duas "
                f"vezes (ordinais {vistos[chave]} e {m.ordinal}). A chave de "
                "`squad_expert` é (versão do squad, expert): a segunda linha seria "
                "perdida.",
                origin=m.manifest_slug,
            )
        vistos[chave] = m.ordinal
