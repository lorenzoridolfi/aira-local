"""Leitura dos PARTICIPANTES do Squad Studio: agentes e personas, por escopo.

Lê a view `v_participants` (migration `c5e8a1f4d7b2`) e devolve itens na forma de
`v3/schemas.Participante`. Spec, decisões e riscos em
`.specs/features/squad-studio-participants/` (D-3, design B3).

**O recorte mora aqui, e não na view**, porque depende de quem chama:

    escopo "tudo"   todas as linhas da view (agentes compartilhados, de todos os tenants, e
                    personas de todos os tenants). Só `mjv-admin` sem cliente chega aqui.
    escopo T        agentes compartilhados + os de T, e as personas de T. Se T tem agente
                    com o MESMO slug de um compartilhado, sai só o de T.

A precedência do tenant é a de `scoping.resolver` — `ORDER BY (tenant_id IS NOT NULL) DESC` —,
aplicada à lista inteira por `DISTINCT ON (slug)`. No escopo "tudo" não há precedência: dois
tenants com o mesmo slug aparecem os dois, e é o `ref` que os distingue.

A ORDEM e os campos derivados (`ref`, `tags`, `idade` como número) são Python, e não SQL: são
regra de apresentação, testável sem banco (`tests/test_ai_crew_participantes.py`).
"""

from __future__ import annotations

import re
from typing import TYPE_CHECKING, Optional

from sqlalchemy import text

from ai_crew.models import SCHEMA

if TYPE_CHECKING:
    from tenant import EscopoDeLeitura

S = SCHEMA

KINDS: tuple[str, ...] = ("agent", "persona")

_AGENTES_DO_TENANT = f"""
    SELECT * FROM (
        SELECT DISTINCT ON (slug) *
          FROM {S}.v_participants
         WHERE kind = 'agent' AND (tenant_id IS NULL OR tenant_id = :t)
         ORDER BY slug, (tenant_id IS NOT NULL) DESC
    ) a
"""
_PERSONAS_DO_TENANT = f"SELECT * FROM {S}.v_participants WHERE kind = 'persona' AND tenant_id = :t"

#: Idade só vira número quando o texto É um número inteiro. `"35 anos"`, `"trinta"` e `"35.5"`
#: viram `None`: o card mostra menos, mas não mostra uma idade inventada.
_IDADE = re.compile(r"\d{1,3}")


def listar(conn, escopo: "EscopoDeLeitura", kind: Optional[str] = None) -> list[dict]:
    """Os participantes visíveis no `escopo`, já na forma de `v3/schemas.Participante`.

    `kind` restringe a um tipo (`"agent"` ou `"persona"`); `None` traz os dois.
    """
    if kind is not None and kind not in KINDS:
        raise ValueError(f"kind desconhecido: {kind!r}")
    kinds = KINDS if kind is None else (kind,)

    if escopo.todos:
        linhas = conn.execute(
            text(f"SELECT * FROM {S}.v_participants WHERE kind = ANY(:k)"), {"k": list(kinds)}
        ).mappings()
    else:
        partes = []
        if "agent" in kinds:
            partes.append(_AGENTES_DO_TENANT)
        if "persona" in kinds:
            partes.append(_PERSONAS_DO_TENANT)
        linhas = conn.execute(
            text(" UNION ALL ".join(partes)), {"t": escopo.tenant_id}
        ).mappings()

    return ordenar([item_da_linha(linha) for linha in linhas])


def item_da_linha(linha) -> dict:
    """Uma linha da view → um item de `Participante`."""
    kind = linha["kind"]
    comum = {
        "kind": kind,
        "ref": f"{kind}:{linha['ref_id']}",
        "name": linha["name"] or "",
        "description": linha["description"],
        "avatar_url": linha["avatar_url"],
        "tenant_id": linha["tenant_id"],
    }
    if kind == "agent":
        rotulo = linha["group_label"]
        return {
            **comum,
            "slug": linha["slug"],
            "archetype": linha["archetype"],
            "group": {"id": None, "label": rotulo, "description": None} if rotulo else None,
            "tags": list(linha["traits"] or []),
        }
    idade = idade_de(linha["idade"])
    return {
        **comum,
        "id": linha["ref_id"],
        "group": {
            "id": linha["group_id"],
            "label": linha["group_label"],
            "description": linha["group_description"],
        },
        "demographics": {
            "idade": idade,
            "genero": linha["genero"],
            "profissao": linha["profissao"],
            "cidade": linha["cidade"],
        },
        "tags": tags_da_persona(idade, linha["profissao"], linha["cidade"]),
    }


def idade_de(valor: Optional[str]) -> Optional[int]:
    if valor is None:
        return None
    texto = str(valor).strip()
    return int(texto) if _IDADE.fullmatch(texto) else None


def tags_da_persona(
    idade: Optional[int], profissao: Optional[str], cidade: Optional[str]
) -> list[str]:
    candidatas = [f"{idade} anos" if idade is not None else None, profissao, cidade]
    return [t for t in (c.strip() if isinstance(c, str) else c for c in candidatas) if t]


def ordenar(itens: list[dict]) -> list[dict]:
    """Agentes antes de personas; dentro de cada tipo por nome, e `ref` desempata (ordem estável)."""
    return sorted(itens, key=lambda i: (i["kind"] != "agent", i["name"].casefold(), i["ref"]))
