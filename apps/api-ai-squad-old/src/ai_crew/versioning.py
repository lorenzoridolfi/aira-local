"""Decisão D5 — o plano de versão, e a publicação.

`plan()` é PURO: recebe os alvos e o estado atual como argumentos, não abre conexão. Isso
existe para que a tabela de decisão abaixo seja testável célula a célula, sem Postgres.

A tabela de decisão, uma linha por documento:

| estado no banco          | `content_hash` | ação                                   |
| ------------------------ | -------------- | -------------------------------------- |
| identidade não existe    | —              | cria identidade + `v1` (status da regra)|
| tem publicada corrente   | igual          | **nada** (INV-12)                      |
| tem publicada corrente   | diferente      | cria `vN+1` `draft`                    |
| tem rascunho             | igual ao dele  | **nada**                               |
| tem rascunho             | diferente      | atualiza o rascunho no lugar (INV-08)  |
| identidade existe, sumiu | —              | **nada** — preserva (premissa 7)       |

A última linha é o que separa este ingestor do de `crew`: lá o banco é ESPELHO e o que
sumiu da fonte é apagado; aqui `published` é imutável e a identidade sobrevive.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal

Acao = Literal["criar_identidade", "criar_rascunho", "atualizar_rascunho", "inalterado"]
Status = Literal["draft", "published"]


@dataclass(frozen=True)
class Alvo:
    """Um documento do corpus pronto para virar versão.

    `chave` é a chave NATURAL da identidade (slug, ou `(dossier, filename)` serializado).
    `status_inicial` só vale quando a identidade ainda não existe: da segunda versão em
    diante toda mudança é rascunho, sempre.
    """

    entidade: str
    chave: str
    content_hash: str
    status_inicial: Status = "published"


@dataclass(frozen=True)
class EstadoIdentidade:
    """O que o banco já tem para uma identidade."""

    identidade_id: int
    max_version: int
    published_hash: str | None = None
    draft_version_id: int | None = None
    draft_hash: str | None = None


@dataclass(frozen=True)
class Decisao:
    alvo: Alvo
    acao: Acao
    version: int
    status: Status
    # Preenchido só em `atualizar_rascunho`: a linha de versão a reescrever.
    version_id: int | None = None


@dataclass
class VersionPlan:
    decisoes: list[Decisao] = field(default_factory=list)

    def por_acao(self, acao: Acao) -> list[Decisao]:
        return [d for d in self.decisoes if d.acao == acao]

    def resumo(self) -> dict[str, int]:
        r: dict[str, int] = {}
        for d in self.decisoes:
            r[d.acao] = r.get(d.acao, 0) + 1
        return r


def plan(alvos: list[Alvo], estado: dict[tuple[str, str], EstadoIdentidade]) -> VersionPlan:
    """Decide, alvo a alvo, o que fazer. Não escreve nada."""
    plano = VersionPlan()
    for alvo in alvos:
        atual = estado.get((alvo.entidade, alvo.chave))

        if atual is None:
            plano.decisoes.append(
                Decisao(alvo, "criar_identidade", version=1, status=alvo.status_inicial)
            )
            continue

        if atual.draft_version_id is not None:
            # INV-08 proíbe um segundo rascunho: a mudança reescreve o que já existe.
            acao = "inalterado" if atual.draft_hash == alvo.content_hash else "atualizar_rascunho"
            plano.decisoes.append(
                Decisao(
                    alvo,
                    acao,
                    version=atual.max_version,
                    status="draft",
                    version_id=atual.draft_version_id,
                )
            )
            continue

        if atual.published_hash == alvo.content_hash:
            plano.decisoes.append(
                Decisao(alvo, "inalterado", version=atual.max_version, status="published")
            )
            continue

        plano.decisoes.append(
            Decisao(alvo, "criar_rascunho", version=atual.max_version + 1, status="draft")
        )

    # Identidade cujo arquivo sumiu não aparece em `alvos` e, por isso, não gera decisão
    # nenhuma — é exatamente o comportamento de preservação da premissa 7. A ausência
    # aqui é deliberada, não esquecimento.
    return plano


def publish(conn, schema: str, entidade: str, chave_slug: str) -> int:
    """Promove o rascunho de uma identidade a publicada. Devolve o id da versão.

    Uma transação, três efeitos: `status`, `published_at` e o ponteiro da identidade. A
    publicada ANTERIOR permanece na tabela, intocada — o histórico é a pilha de
    publicadas, não um status extra.

    O publish gate (INV-11) é do chamador: esta função é a mecânica, `validators` é a
    política. Separadas porque a política consulta o grafo inteiro e a mecânica não.
    """
    from sqlalchemy import text

    from ai_crew.models import AiCrewBase  # noqa: F401 — garante a metadata carregada

    ident, versao, fk = _FAMILIA[entidade]
    linha = conn.execute(
        text(
            f"SELECT i.id AS ident_id, v.id AS version_id FROM {schema}.{ident} i "
            f"JOIN {schema}.{versao} v ON v.{fk} = i.id AND v.status = 'draft' "
            "WHERE i.slug = :s"
        ),
        {"s": chave_slug},
    ).one_or_none()
    if linha is None:
        raise ValueError(
            f"{entidade} '{chave_slug}' não tem rascunho para publicar — só há rascunho "
            "quando o corpus mudou desde a última publicação."
        )

    conn.execute(
        text(
            f"UPDATE {schema}.{versao} SET status = 'published', published_at = now() "
            "WHERE id = :v"
        ),
        {"v": linha.version_id},
    )
    conn.execute(
        text(f"UPDATE {schema}.{ident} SET published_version_id = :v WHERE id = :i"),
        {"v": linha.version_id, "i": linha.ident_id},
    )
    return linha.version_id


# Só as entidades com `slug` como chave natural — as outras (fatia de dossiê, artefato)
# não são publicadas isoladamente hoje, e inventar a chamada seria API especulativa.
_FAMILIA = {
    "expert": ("expert", "expert_version", "expert_id"),
    "method": ("method", "method_version", "method_id"),
    "dossier": ("dossier", "dossier_version", "dossier_id"),
    "squad": ("squad", "squad_version", "squad_id"),
}
