"""Quem referencia uma identidade — o 409 do arquivamento da v3.

"Em uso" é P-5 de `.specs/features/squad-v3-crud-ai-crew/context.md`: a VERSÃO VIGENTE de
uma identidade NÃO ARQUIVADA aponta para ela. Versão antiga não conta — pela regra
"qualquer versão", um agente que saiu de um squad há cinco versões ficaria preso no
acervo para sempre.

Os referenciadores são procurados em TODOS os donos, não só no acervo compartilhado. Um
squad que um cliente montou no Estúdio escalando um agente da MJV também quebraria se o
agente saísse; quem arquiva (um `mjv-admin`) precisa saber.

| alvo    | referenciador (versão vigente)                                          |
|---------|-------------------------------------------------------------------------|
| expert  | `squad_expert` · `squad_version.synthesizer_fallback_expert_id`         |
| method  | `expert_method` · `squad_method`                                        |
| dossier | `expert_dossier` · `expert_dossier_slice` (via fatia) · `squad_expert`  |
| squad   | nada — nenhuma tabela do `ai_crew` aponta para squad                    |
"""

from __future__ import annotations

from sqlalchemy import text

from ai_crew.leitura import S, vigente

# Versão vigente de cada identidade ativa, de qualquer dono: `(slug, name, vid)`.
_VIGENTES = {
    ent: (
        f"SELECT i.slug, v.name, v.id AS vid{extra} FROM {S}.{ent} i {vigente(ent)} "
        "WHERE i.archived_at IS NULL"
    )
    for ent, extra in (("squad", ", v.synthesizer_fallback_expert_id AS fallback"), ("expert", ""))
}

_CONSULTAS: dict[str, list[tuple[str, str]]] = {
    "expert": [
        ("squad", f"""
            SELECT DISTINCT r.slug, r.name FROM ({_VIGENTES['squad']}) r
              JOIN {S}.squad_expert se ON se.squad_version_id = r.vid
             WHERE se.expert_id = :id"""),
        ("squad", f"""
            SELECT r.slug, r.name FROM ({_VIGENTES['squad']}) r WHERE r.fallback = :id"""),
    ],
    "method": [
        ("expert", f"""
            SELECT DISTINCT r.slug, r.name FROM ({_VIGENTES['expert']}) r
              JOIN {S}.expert_method em ON em.expert_version_id = r.vid
             WHERE em.method_id = :id"""),
        ("squad", f"""
            SELECT DISTINCT r.slug, r.name FROM ({_VIGENTES['squad']}) r
              JOIN {S}.squad_method sm ON sm.squad_version_id = r.vid
             WHERE sm.method_id = :id"""),
    ],
    "dossier": [
        ("expert", f"""
            SELECT DISTINCT r.slug, r.name FROM ({_VIGENTES['expert']}) r
              JOIN {S}.expert_dossier ed ON ed.expert_version_id = r.vid
             WHERE ed.dossier_id = :id"""),
        ("expert", f"""
            SELECT DISTINCT r.slug, r.name FROM ({_VIGENTES['expert']}) r
              JOIN {S}.expert_dossier_slice eds ON eds.expert_version_id = r.vid
              JOIN {S}.dossier_slice ds ON ds.id = eds.dossier_slice_id
             WHERE ds.dossier_id = :id"""),
        ("squad", f"""
            SELECT DISTINCT r.slug, r.name FROM ({_VIGENTES['squad']}) r
              JOIN {S}.squad_expert se ON se.squad_version_id = r.vid
             WHERE se.dossier_id = :id"""),
    ],
    "squad": [],
}


def quem_usa(conn, entidade: str, ident_id: int) -> list[dict]:
    """`[{entidade, slug, name}]` de quem referencia, sem repetição, em ordem estável."""
    if entidade not in _CONSULTAS:
        raise ValueError(f"entidade desconhecida: {entidade!r}")
    achados: dict[tuple[str, str], dict] = {}
    for referenciador, sql in _CONSULTAS[entidade]:
        for slug, name in conn.execute(text(sql), {"id": ident_id}):
            achados.setdefault(
                (referenciador, slug), {"entidade": referenciador, "slug": slug, "name": name}
            )
    return [achados[k] for k in sorted(achados)]
