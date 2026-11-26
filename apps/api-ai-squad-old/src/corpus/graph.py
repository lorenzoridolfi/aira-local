"""Grafo do corpus: o agregado das 14 coleções + a validação referencial.

O corpus É um grafo — agente→método, agente→dossiê, agente↔agente, receita→papel,
manifesto→papel→agente, método→artefato — e hoje nada verifica esses vínculos. Um
`agent:` com slug inexistente num manifesto só estoura no meio da sessão, depois de
gastar LLM; `loader.list_squads` sequer reporta (engole com `except Exception: continue`
e omite o time do catálogo).

`validate()` acumula TODAS as violações antes de levantar. Reportar só a primeira
transformaria a ingestão de um corpus quebrado numa sequência de tentativas.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from corpus.entities import (
    AgentDoc,
    AgentDossierBinding,
    AgentMethodBinding,
    AgentTension,
    CorpusError,
    DossierDoc,
    DossierSliceDoc,
    ManifestDoc,
    ManifestMemberDoc,
    MethodDoc,
    RecipeDoc,
    RecipePhaseDoc,
    RecipeRoleDoc,
    VisualArtifactDoc,
)

# Chaves que aparecem em `participants`/`tasks` sem serem papéis declarados:
# `all` (todos os membros), `orchestrator` e `orchestrator_auto` (o facilitador, que não
# é um socket da receita). `orchestrator_auto` está em 2 receitas do corpus.
ROLE_ALLOWLIST = frozenset({"all", "orchestrator", "orchestrator_auto"})


# Rótulo do diretório dos manifestos nas MENSAGENS de erro do validador. Só o membro do
# manifesto não carrega `source_path` próprio (ele é linha de um YAML, não arquivo), então
# o caminho é reconstruído aqui — e uma constante evita que a próxima mudança de pasta
# deixe a mensagem apontando para um lugar que não existe mais, como aconteceu quando os
# manifestos saíram de `data/squads/` para dentro do corpus.
_MANIFESTOS_DIR = "crew_data/squads/"

# Prefixos de lookup no corpus, pelo mesmo motivo do `_MANIFESTOS_DIR` acima. Não são
# texto de UI: uma barra final a menos não quebra import — faz a entidade sumir do grafo
# EM SILÊNCIO. A barra final faz parte do valor.
_AGENTES_DIR = "library/agents/"
_DOSSIES_DIR = "library/knowledge/dossiers/"
_RECEITAS_DIR = "engine/session-recipes/"


@dataclass(frozen=True)
class _Universos:
    """Os conjuntos de slugs válidos, calculados uma vez por `validate()`.

    Existe para que as partes da validação recebam UM parâmetro em vez de oito, sem
    recalcular os conjuntos em cada parte — o que transformaria a validação em O(n) por
    seção sobre as mesmas listas."""

    agentes: set[str]
    metodos: set[str]
    dossies: set[str]
    receitas: set[str]
    artefatos: set[str]
    manifestos: set[str]
    sockets: set[tuple[str, str]]
    papeis_por_receita: dict[str, set[str]]


def _exige_em(v: list[str]):
    """Devolve o `exige` que acumula em `v`.

    A referência é conferida contra o universo e, quando não existe, vira UMA linha de
    violação. `None` passa: campo opcional ausente não é referência quebrada.

    ⚠️ O formato da mensagem é contrato de diagnóstico e está fixado em
    `tests/test_corpus_graph.py`. Era uma closure dentro de `validate`; virou fábrica
    para que as partes extraídas continuem produzindo texto idêntico, de um lugar só."""

    def exige(valor, universo, *, origin, field_name, alvo):
        if valor is not None and valor not in universo:
            v.append(f"{origin}: {field_name} → '{valor}' não existe em {alvo}")

    return exige


@dataclass
class CorpusGraph:
    """Todas as entidades do corpus, mais o oráculo do `methods/INDEX.md`."""

    agents: list[AgentDoc]
    agent_methods: list[AgentMethodBinding]
    agent_dossiers: list[AgentDossierBinding]
    agent_tensions: list[AgentTension]
    methods: list[MethodDoc]
    dossiers: list[DossierDoc]
    dossier_slices: list[DossierSliceDoc]
    recipes: list[RecipeDoc]
    recipe_roles: list[RecipeRoleDoc]
    recipe_phases: list[RecipePhaseDoc]
    visual_artifacts: list[VisualArtifactDoc]
    manifests: list[ManifestDoc]
    manifest_members: list[ManifestMemberDoc]
    # slug → {kind, visual_artifact, modes} lido de `methods/INDEX.md`. O índice é a fonte
    # única consultada em runtime pelo designer de entregáveis; divergir do card é bug.
    method_index: dict[str, dict] = field(default_factory=dict)

    # ── Índices auxiliares ──────────────────────────────────────────────────

    def counts(self) -> dict[str, int]:
        """Totais por coleção — alimenta o relatório do ingestor."""
        return {
            "agents": len(self.agents),
            "agent_methods": len(self.agent_methods),
            "agent_dossiers": len(self.agent_dossiers),
            "agent_tensions": len(self.agent_tensions),
            "methods": len(self.methods),
            "dossiers": len(self.dossiers),
            "dossier_slices": len(self.dossier_slices),
            "recipes": len(self.recipes),
            "recipe_roles": len(self.recipe_roles),
            "recipe_phases": len(self.recipe_phases),
            "visual_artifacts": len(self.visual_artifacts),
            "manifests": len(self.manifests),
            "manifest_members": len(self.manifest_members),
        }

    # ── Validação ───────────────────────────────────────────────────────────

    def _universos(self) -> _Universos:
        """Os conjuntos contra os quais toda referência é conferida."""
        papeis_por_receita: dict[str, set[str]] = {}
        for p in self.recipe_roles:
            papeis_por_receita.setdefault(p.recipe_slug, set()).add(p.role_id)
        return _Universos(
            agentes={a.slug for a in self.agents},
            metodos={m.slug for m in self.methods},
            dossies={d.slug for d in self.dossiers},
            receitas={r.slug for r in self.recipes},
            artefatos={v.path for v in self.visual_artifacts},
            manifestos={m.slug for m in self.manifests},
            sockets={(p.recipe_slug, p.role_id) for p in self.recipe_roles},
            papeis_por_receita=papeis_por_receita,
        )

    def validate(self) -> None:
        """Levanta `CorpusError` com TODAS as violações de referência, ou não faz nada.

        ⚠️ Acumular todas e levantar UMA vez é a propriedade que dá valor a esta função —
        reportar só a primeira transformaria a ingestão de um corpus quebrado numa
        sequência de tentativas. Nenhuma das partes abaixo pode virar early-return.

        ⚠️ O TEXTO de cada violação é contrato de diagnóstico de quem edita `crew_data/`,
        e `tests/test_corpus_graph.py` casa esse texto. As partes foram extraídas sem
        tocar em uma vírgula das mensagens."""
        u = self._universos()
        v: list[str] = []
        self._violacoes_de_agentes(v, u)
        self._violacoes_de_metodos_e_receitas(v, u)
        self._violacoes_de_papeis_e_fases(v, u)
        self._violacoes_de_manifestos(v, u)
        v.extend(self._violacoes_do_index())

        if v:
            raise CorpusError(
                f"{len(v)} violação(ões) de integridade referencial:\n  - "
                + "\n  - ".join(v),
                origin="crew_data",
            )

    def _violacoes_de_agentes(self, v: list[str], u: _Universos) -> None:
        """Agentes e seus bindings: instrumentos, dossiês e tensões — mais as slices
        órfãs, que apontam para um dossiê que não existe."""
        agentes, metodos, dossies = u.agentes, u.metodos, u.dossies
        exige = _exige_em(v)

        for b in self.agent_methods:
            exige(b.agent_slug, agentes, origin=f"library/agents/{b.agent_slug}.md",
                  field_name="agente do instrumento", alvo=_AGENTES_DIR)
            exige(b.method_slug, metodos, origin=f"library/agents/{b.agent_slug}.md",
                  field_name=f"instrumento[{b.ordinal}]", alvo="library/knowledge/methods/")
        for b in self.agent_dossiers:
            exige(b.agent_slug, agentes, origin=f"library/agents/{b.agent_slug}.md",
                  field_name="agente do dossiê", alvo=_AGENTES_DIR)
            exige(b.dossier_slug, dossies, origin=f"library/agents/{b.agent_slug}.md",
                  field_name=f"dossiê[{b.ordinal}]", alvo=_DOSSIES_DIR)
        for t in self.agent_tensions:
            exige(t.agent_slug, agentes, origin=f"library/agents/{t.agent_slug}.md",
                  field_name="agente da tensão", alvo=_AGENTES_DIR)
            exige(t.tension_slug, agentes, origin=f"library/agents/{t.agent_slug}.md",
                  field_name=f"tensions[{t.ordinal}]", alvo=_AGENTES_DIR)

        # Slices órfãs.
        for s in self.dossier_slices:
            exige(s.dossier_slug, dossies, origin=f"library/knowledge/dossiers/{s.dossier_slug}/{s.filename}",
                  field_name="dossier", alvo=_DOSSIES_DIR)

    def _violacoes_de_metodos_e_receitas(self, v: list[str], u: _Universos) -> None:
        """Métodos e receitas → artefatos visuais."""
        artefatos = u.artefatos
        exige = _exige_em(v)

        for m in self.methods:
            exige(m.visual_artifact_path, artefatos, origin=m.source_path,
                  field_name="visual-artifact", alvo="library/visual-artifacts/")
        for r in self.recipes:
            exige(r.readout_template, artefatos, origin=r.source_path,
                  field_name="readout-template", alvo="library/visual-artifacts/")

    def _violacoes_de_papeis_e_fases(self, v: list[str], u: _Universos) -> None:
        """Papéis e fases órfãos + allowlist de participantes/tarefas."""
        receitas, papeis_por_receita = u.receitas, u.papeis_por_receita
        exige = _exige_em(v)

        for p in self.recipe_roles:
            exige(p.recipe_slug, receitas, origin=f"engine/session-recipes/{p.recipe_slug}.md",
                  field_name=f"roles[{p.ordinal}].recipe", alvo=_RECEITAS_DIR)
        for f in self.recipe_phases:
            origin = f"engine/session-recipes/{f.recipe_slug}.md"
            exige(f.recipe_slug, receitas, origin=origin,
                  field_name=f"phases[{f.phase_id}].recipe", alvo=_RECEITAS_DIR)
            conhecidos = papeis_por_receita.get(f.recipe_slug, set()) | ROLE_ALLOWLIST
            for quem in f.participants:
                if quem not in conhecidos:
                    v.append(
                        f"{origin}: phases[{f.phase_id}].participants → '{quem}' não é papel "
                        f"da receita nem está na allowlist {sorted(ROLE_ALLOWLIST)}"
                    )
            for quem in f.tasks:
                if quem not in conhecidos:
                    v.append(
                        f"{origin}: phases[{f.phase_id}].tasks → '{quem}' não é papel da "
                        f"receita nem está na allowlist {sorted(ROLE_ALLOWLIST)}"
                    )

    def _violacoes_de_manifestos(self, v: list[str], u: _Universos) -> None:
        """Manifestos e seus membros: receita, synthesizer, rubrica, agente, dossiê — e o
        `role`, que precisa ser um socket declarado pela receita."""
        agentes, metodos, dossies = u.agentes, u.metodos, u.dossies
        receitas, manifestos, sockets = u.receitas, u.manifestos, u.sockets
        exige = _exige_em(v)

        for m in self.manifests:
            exige(m.recipe_slug, receitas, origin=m.source_path,
                  field_name="recipe", alvo=_RECEITAS_DIR)
            exige(m.synthesizer_agent, agentes, origin=m.source_path,
                  field_name="synthesizer", alvo=_AGENTES_DIR)
            exige(m.quality_gate_rubric, metodos, origin=m.source_path,
                  field_name="quality_gate.rubric", alvo="library/knowledge/methods/")

        for mem in self.manifest_members:
            origin = f"{_MANIFESTOS_DIR}{mem.manifest_slug}.yaml"
            exige(mem.manifest_slug, manifestos, origin=origin,
                  field_name=f"members[{mem.ordinal}].manifest", alvo=_MANIFESTOS_DIR)
            exige(mem.agent_slug, agentes, origin=origin,
                  field_name=f"members[{mem.ordinal}].agent", alvo=_AGENTES_DIR)
            exige(mem.dossier_slug, dossies, origin=origin,
                  field_name=f"members[{mem.ordinal}].dossier", alvo=_DOSSIES_DIR)
            if (mem.recipe_slug, mem.role) not in sockets:
                v.append(
                    f"{origin}: members[{mem.ordinal}].role → '{mem.role}' não é papel da "
                    f"receita '{mem.recipe_slug}'"
                )

    def _violacoes_do_index(self) -> list[str]:
        """`methods/INDEX.md` × cards: o índice é a fonte única lida em runtime, e uma
        divergência silenciosa faz o designer de entregáveis buscar o template errado."""
        origin = "library/knowledge/methods/INDEX.md"
        v: list[str] = []
        for m in self.methods:
            linha = self.method_index.get(m.slug)
            if linha is None:
                v.append(f"{origin}: método '{m.slug}' tem card mas não está no índice")
                continue
            do_card = m.visual_artifact_path or "none"
            if linha.get("visual_artifact") != do_card:
                v.append(
                    f"{origin}: '{m.slug}'.visual-artifact diverge — índice diz "
                    f"'{linha.get('visual_artifact')}', card diz '{do_card}'"
                )
            if sorted(linha.get("modes") or []) != sorted(m.modes):
                v.append(
                    f"{origin}: '{m.slug}'.modes diverge — índice diz "
                    f"{linha.get('modes')}, card diz {m.modes}"
                )
        cards = {m.slug for m in self.methods}
        for slug in sorted(set(self.method_index) - cards):
            v.append(f"{origin}: linha '{slug}' não tem card em library/knowledge/methods/")
        return v
