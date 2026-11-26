"""Leitura do acervo COMPARTILHADO para a v3 (`/squad/v3`).

Tudo aqui olha só `tenant_id IS NULL` (D-4 de `.specs/features/squad-v3-crud-ai-crew`):
os squads que um cliente grava pelo Estúdio não aparecem na v3. A resolução por tenant
continua sendo de `scoping`, que é de outro caminho.

**A versão que vale** é a de `scoping.versao_efetiva`: a publicada corrente
(`published_version_id`), senão a de maior `version` — o rascunho da carga, no caso dos
squads `squads-inprogress`. O `JOIN LATERAL` abaixo é a MESMA ordenação, escrita em SQL
para servir uma lista inteira numa consulta só.

⚠ Nenhum `SELECT` daqui lê `model` nem `quality_gate_judge_model`. Não é filtrar depois:
é não trazer. Uma coluna que não sai do banco não tem como vazar numa resposta.

As arestas saem por SLUG, na forma do corpo de escrita (`v3/schemas.py`): a ficha é o
corpo mais metadados.
"""

from __future__ import annotations

import json

from sqlalchemy import text

from ai_crew.models import SCHEMA

S = SCHEMA

# O nome da tabela entra em f-string de SQL: esta tupla é a allowlist.
ENTIDADES: tuple[str, ...] = ("squad", "expert", "method", "dossier")

#: Colunas da versão que compõem a ficha — e, com as arestas, o corpo de escrita.
CAMPOS: dict[str, tuple[str, ...]] = {
    # `avatar_url`, `group_label` e `traits` entram aqui desde `b4d7f2e6c318`, e é ISTO
    # que faz a escrita funcionar de graça: `escrita.gravar` monta as colunas do INSERT a
    # partir desta tupla. `model` continua fora, de propósito — é identificador de LLM.
    "expert": (
        "name", "archetype", "description", "persona", "tensions", "uses_methods",
        "uses_dossiers", "uses_datasets", "default_knowledge",
        "avatar_url", "group_label", "traits",
    ),
    "method": ("name", "kind", "description", "sources", "modes", "body"),
    "dossier": ("name", "description", "sources", "index_body"),
    "squad": (
        "name", "description", "language", "orchestrator_title", "context", "posture",
        "backbone", "recipe_origin", "quality_gate_enabled", "objective_goal",
        "objective_decision", "objective_truth", "context_strategic",
    ),
}

#: Colunas de `dossier_slice_version` (mais o `filename` da identidade) no corpo do dossiê.
CAMPOS_DA_FATIA: tuple[str, ...] = ("filename", "slice", "sources", "body", "ordinal")

_RESUMO_EXTRA: dict[str, str] = {
    # O crachá entra no RESUMO, não só na ficha: sem isso o card da lista precisaria de
    # uma chamada por agente só para saber avatar, grupo e traços.
    "expert": "v.archetype, v.avatar_url, v.group_label, v.traits",
    "method": "v.kind",
    "dossier": f"(SELECT count(*) FROM {S}.dossier_slice ds WHERE ds.dossier_id = i.id) AS slices_count",
    "squad": (
        "v.origin, "
        f"(SELECT count(*) FROM {S}.squad_expert se WHERE se.squad_version_id = v.id) AS members_count"
    ),
}


def _tabela(entidade: str) -> str:
    if entidade not in ENTIDADES:
        raise ValueError(f"entidade desconhecida: {entidade!r}")
    return entidade


def vigente(entidade: str, alias_ident: str = "i", alias_versao: str = "v") -> str:
    """`JOIN LATERAL` da versão vigente de cada identidade (mesma ordem de `versao_efetiva`)."""
    t = _tabela(entidade)
    i, v = alias_ident, alias_versao
    return (
        f"JOIN LATERAL (SELECT * FROM {S}.{t}_version x WHERE x.{t}_id = {i}.id "
        f"ORDER BY (x.id = {i}.published_version_id) DESC, x.version DESC LIMIT 1) {v} ON true"
    )


def listar(conn, entidade: str) -> list[dict]:
    t = _tabela(entidade)
    linhas = conn.execute(
        text(
            f"""
            SELECT i.slug, v.name, v.description, v.version, v.status,
                   v.created_at AS updated_at, {_RESUMO_EXTRA[t]}
              FROM {S}.{t} i
              {vigente(t)}
             WHERE i.tenant_id IS NULL AND i.archived_at IS NULL
             ORDER BY i.slug
            """
        )
    ).mappings()
    return [dict(linha) for linha in linhas]


def identidade(conn, entidade: str, slug: str, *, travar: bool = False):
    """A linha da identidade compartilhada deste slug (ativa OU arquivada), ou `None`.

    `travar=True` põe `FOR UPDATE`: é o que serializa dois `PUT` do mesmo slug — o
    segundo espera o commit do primeiro e enxerga a versão que ele criou.
    """
    t = _tabela(entidade)
    trava = " FOR UPDATE" if travar else ""
    return conn.execute(
        text(
            f"SELECT id, archived_at, published_version_id FROM {S}.{t} "
            f"WHERE slug = :s AND tenant_id IS NULL{trava}"
        ),
        {"s": slug},
    ).one_or_none()


def ids_ativos(conn, entidade: str, slugs) -> dict[str, int]:
    """slug → id das identidades compartilhadas ATIVAS entre `slugs`. As outras faltam."""
    t = _tabela(entidade)
    slugs = sorted(set(slugs))
    if not slugs:
        return {}
    linhas = conn.execute(
        text(
            f"SELECT slug, id FROM {S}.{t} "
            "WHERE tenant_id IS NULL AND archived_at IS NULL AND slug = ANY(:s)"
        ),
        {"s": slugs},
    ).all()
    return dict(linhas)


def _json(valor):
    """JSONB pode chegar como `str` conforme o driver; a ficha quer o objeto."""
    return json.loads(valor) if isinstance(valor, str) else valor


#: As arestas do squad como colunas da PRÓPRIA consulta da ficha. Eram 6 consultas em
#: série; pela VPN cada ida-e-volta ao RDS custa ~165ms e a busca em si, 0,11ms — a ficha
#: levava 1,8–3,2s só de rede (medido em 26/09, `.specs/features/squad-v3-ficha-uma-consulta`).
#: As ordens são as mesmas das consultas separadas: a ficha também alimenta o
#: "inalterado" de `escrita.gravar`, que compara por igualdade.
_ARESTAS_DO_SQUAD = f"""
    , v.origin,
    (SELECT coalesce(json_agg(json_build_object(
                'role_id', r.role_id, 'archetype', r.archetype, 'hint', r.hint,
                'min_count', r.min_count, 'max_count', r.max_count, 'ordinal', r.ordinal)
              ORDER BY r.ordinal, r.role_id), '[]')
       FROM {S}.squad_role r WHERE r.squad_version_id = v.id) AS roles,
    (SELECT coalesce(json_agg(json_build_object(
                'phase_id', f.phase_id, 'name', f.name, 'primitive', f.primitive,
                'participants', f.participants, 'tasks', f.tasks, 'rounds', f.rounds,
                'slots', f.slots, 'artifact', f.artifact, 'variant', f.variant,
                'gate', f.gate, 'hitl', f.hitl, 'ordinal', f.ordinal, 'task', f.task,
                'budget', f.budget, 'consolidate', f.consolidate, 'writer', f.writer)
              ORDER BY f.ordinal, f.phase_id), '[]')
       FROM {S}.squad_phase f WHERE f.squad_version_id = v.id) AS phases,
    (SELECT coalesce(json_agg(json_build_object(
                'agent_slug', e.slug, 'role_id', se.role_id, 'dossier_slug', d.slug,
                'ordinal', se.ordinal)
              ORDER BY se.ordinal, e.slug), '[]')
       FROM {S}.squad_expert se JOIN {S}.expert e ON e.id = se.expert_id
       LEFT JOIN {S}.dossier d ON d.id = se.dossier_id
      WHERE se.squad_version_id = v.id) AS members,
    (SELECT m.slug FROM {S}.squad_method sm JOIN {S}.method m ON m.id = sm.method_id
      WHERE sm.squad_version_id = v.id ORDER BY m.slug LIMIT 1) AS quality_gate_rubric,
    (SELECT va.path FROM {S}.squad_visual_artifact sva
       JOIN {S}.visual_artifact va ON va.id = sva.visual_artifact_id
      WHERE sva.squad_version_id = v.id ORDER BY va.path LIMIT 1) AS readout_template,
    (SELECT fe.slug FROM {S}.expert fe WHERE fe.id = v.synthesizer_fallback_expert_id)
        AS synthesizer_fallback_agent_slug
"""


def ficha(conn, entidade: str, slug: str) -> dict | None:
    """A ficha da identidade compartilhada ATIVA: campos da versão vigente + arestas."""
    t = _tabela(entidade)
    colunas = ", ".join(f"v.{c}" for c in CAMPOS[t])
    linha = conn.execute(
        text(
            f"""
            SELECT i.id AS ident_id, v.id AS version_id, i.slug, {colunas},
                   v.version, v.status, v.created_at AS updated_at, v.published_at
                   {_ARESTAS_DO_SQUAD if t == "squad" else ""}
              FROM {S}.{t} i
              {vigente(t)}
             WHERE i.slug = :s AND i.tenant_id IS NULL AND i.archived_at IS NULL
            """
        ),
        {"s": slug},
    ).mappings().one_or_none()
    if linha is None:
        return None

    dados = dict(linha)
    vid = dados["version_id"]
    if t == "expert":
        dados.update(_arestas_do_agente(conn, vid))
    elif t == "method":
        dados["visual_artifact_path"] = conn.execute(
            text(
                f"SELECT va.path FROM {S}.method_visual_artifact mva "
                f"JOIN {S}.visual_artifact va ON va.id = mva.visual_artifact_id "
                "WHERE mva.method_version_id = :v ORDER BY va.path LIMIT 1"
            ),
            {"v": vid},
        ).scalar_one_or_none()
    elif t == "dossier":
        dados["slices"] = [
            {k: f[k] for k in CAMPOS_DA_FATIA} for f in fatias_do_dossie(conn, dados["ident_id"])
        ]
    else:
        dados["roles"] = _json(dados["roles"])
        dados["members"] = _json(dados["members"])
        dados["phases"] = [
            {**f, "tasks": f["tasks"] or {}, "slots": f["slots"] or {}}
            for f in _json(dados["phases"])
        ]
    return dados


def _arestas_do_agente(conn, vid: int) -> dict:
    metodos = conn.execute(
        text(
            f"SELECT m.slug AS method_slug, em.purpose, em.modes, em.ordinal "
            f"FROM {S}.expert_method em JOIN {S}.method m ON m.id = em.method_id "
            "WHERE em.expert_version_id = :v ORDER BY em.ordinal, m.slug"
        ),
        {"v": vid},
    ).mappings()

    # O dossiê entra por `expert_dossier` (o grupo) e cada fatia por
    # `expert_dossier_slice`. A união dos dois é o que o corpo chama de `dossiers[]`.
    dossies: dict[str, list[dict]] = {}
    for (slug,) in conn.execute(
        text(
            f"SELECT d.slug FROM {S}.expert_dossier ed JOIN {S}.dossier d ON d.id = ed.dossier_id "
            "WHERE ed.expert_version_id = :v"
        ),
        {"v": vid},
    ):
        dossies.setdefault(slug, [])
    for slug, filename, purpose in conn.execute(
        text(
            f"SELECT d.slug, ds.filename, eds.purpose FROM {S}.expert_dossier_slice eds "
            f"JOIN {S}.dossier_slice ds ON ds.id = eds.dossier_slice_id "
            f"JOIN {S}.dossier d ON d.id = ds.dossier_id "
            "WHERE eds.expert_version_id = :v"
        ),
        {"v": vid},
    ):
        dossies.setdefault(slug, []).append({"filename": filename, "purpose": purpose})

    return {
        "methods": [dict(m) for m in metodos],
        "dossiers": [
            {"dossier_slug": slug, "slices": sorted(fatias, key=lambda f: f["filename"])}
            for slug, fatias in sorted(dossies.items())
        ],
    }


def fatias_do_dossie(conn, dossier_id: int) -> list[dict]:
    linhas = conn.execute(
        text(
            f"""
            SELECT s.id AS slice_id, s.filename, v.slice, v.sources, v.body, v.ordinal,
                   v.id AS version_id, v.version, v.status
              FROM {S}.dossier_slice s
              JOIN LATERAL (SELECT * FROM {S}.dossier_slice_version x
                             WHERE x.dossier_slice_id = s.id
                             ORDER BY (x.id = s.published_version_id) DESC, x.version DESC
                             LIMIT 1) v ON true
             WHERE s.dossier_id = :d
             ORDER BY v.ordinal, s.filename
            """
        ),
        {"d": dossier_id},
    ).mappings()
    return [dict(linha) for linha in linhas]

