"""Primitivas de parse do corpus (`src/corpus/parser.py`) — T2.

A divergência central em relação ao `engine/loader.py` é o fail-loud. O loader:

- `_split_frontmatter` devolve `({}, texto)` quando não há frontmatter;
- `list_squads` engole manifesto inválido com `except Exception: continue`.

Aqui, tudo isso levanta `CorpusError` nomeando o arquivo. Os testes abaixo fixam
exatamente essa diferença, além do formato das tabelas de prosa (`## Seus instrumentos`,
`## Seus dossiês`), de onde sai o grafo agente→método/dossiê.
"""

from __future__ import annotations

import hashlib

import pytest

from corpus.entities import CorpusError
from corpus.parser import content_hash, first_heading, parse_table, split_frontmatter

ORIGIN = "crew_data/library/agents/exemplo.md"


# ── split_frontmatter ───────────────────────────────────────────────────────


def test_split_frontmatter_separa_meta_e_corpo():
    meta, body = split_frontmatter(
        "---\nname: x\narchetype: expert\n---\n\n# Título\n\nCorpo.", origin=ORIGIN
    )
    assert meta == {"name": "x", "archetype": "expert"}
    assert body.startswith("# Título")


def test_split_frontmatter_sem_frontmatter_levanta():
    """O loader devolveria ({}, texto) e seguiria — divergência deliberada."""
    with pytest.raises(CorpusError) as exc:
        split_frontmatter("# Só o corpo\n\nsem frontmatter", origin=ORIGIN)
    assert exc.value.origin == ORIGIN
    assert "frontmatter" in str(exc.value)


def test_split_frontmatter_delimitador_nao_fechado_levanta():
    with pytest.raises(CorpusError):
        split_frontmatter("---\nname: x\n\n# Corpo sem fechar", origin=ORIGIN)


def test_split_frontmatter_yaml_invalido_levanta():
    with pytest.raises(CorpusError) as exc:
        split_frontmatter("---\nname: [x\n---\n\n# Corpo", origin=ORIGIN)
    assert "YAML" in str(exc.value)


def test_split_frontmatter_vazio_levanta():
    """`---\\n---` produz meta None: documento sem metadado nenhum não é aceitável."""
    with pytest.raises(CorpusError):
        split_frontmatter("---\n---\n\n# Corpo", origin=ORIGIN)


def test_split_frontmatter_preserva_tres_tracos_no_corpo():
    """Separador horizontal no markdown não pode truncar o corpo."""
    _, body = split_frontmatter(
        "---\nname: x\n---\n\n# T\n\nAntes\n\n---\n\nDepois", origin=ORIGIN
    )
    assert "Antes" in body and "Depois" in body


# ── parse_table ─────────────────────────────────────────────────────────────

INSTRUMENTOS = """# Agente

## Sua lente

Texto qualquer.

## Seus instrumentos

| Método | Para que serve | Modos |
| --- | --- | --- |
| `market-sizing` | Estimar tamanho de oportunidade | inquiry, convergence |
| `brainstorming` | Gerar variações de modelo | divergence |

## Seus dossiês

| Dossiê | Arquivo(s) | Para que serve |
| --- | --- | --- |
| `setor-financeiro` | `comportamento-pme.md` | Base factual do segmento PME |
| `setor-financeiro` | `tendencias-economicas.md`, `tendencias-sociais-demograficas.md` | Forças macro |
"""


def test_parse_table_extrai_linhas_da_secao_certa():
    linhas = parse_table(
        INSTRUMENTOS, "Seus instrumentos", columns=("slug", "purpose", "modes"), origin=ORIGIN
    )
    assert [l["slug"] for l in linhas] == ["market-sizing", "brainstorming"]
    assert linhas[0]["purpose"] == "Estimar tamanho de oportunidade"
    assert linhas[0]["modes"] == "inquiry, convergence"


def test_parse_table_para_na_proxima_secao():
    """Sem o corte em `## `, os dossiês vazariam para dentro dos instrumentos."""
    linhas = parse_table(
        INSTRUMENTOS, "Seus instrumentos", columns=("slug", "purpose", "modes"), origin=ORIGIN
    )
    assert len(linhas) == 2


def test_parse_table_preserva_linha_repetida_do_mesmo_slug():
    """4 agentes repetem o mesmo dossiê; deduplicar perderia o propósito por agrupamento."""
    linhas = parse_table(
        INSTRUMENTOS, "Seus dossiês", columns=("slug", "files", "purpose"), origin=ORIGIN
    )
    assert [l["slug"] for l in linhas] == ["setor-financeiro", "setor-financeiro"]
    assert linhas[1]["purpose"] == "Forças macro"


def test_parse_table_secao_sem_linha_de_dado_devolve_vazio():
    """5 agentes stakeholder têm a seção com cabeçalho e nenhuma linha — ausência legítima."""
    texto = "# A\n\n## Seus instrumentos\n\n| Método | Para que serve | Modos |\n| --- | --- | --- |\n\n## Outra\n"
    assert parse_table(texto, "Seus instrumentos", columns=("slug", "purpose", "modes"), origin=ORIGIN) == []


def test_parse_table_secao_ausente_levanta():
    with pytest.raises(CorpusError) as exc:
        parse_table("# A\n\nsem seções\n", "Seus instrumentos", columns=("slug",), origin=ORIGIN)
    assert "Seus instrumentos" in str(exc.value)


def test_parse_table_secao_ausente_opcional_devolve_vazio():
    assert parse_table("# A\n", "Seus dossiês", columns=("slug",), origin=ORIGIN, required=False) == []


def test_parse_table_primeira_celula_sem_crase_levanta():
    """O slug é a chave do binding: sem crase não há como distinguir de prosa."""
    texto = "# A\n\n## Seus instrumentos\n\n| Método | Para que serve |\n| --- | --- |\n| market-sizing | Estimar |\n"
    with pytest.raises(CorpusError) as exc:
        parse_table(texto, "Seus instrumentos", columns=("slug", "purpose"), origin=ORIGIN)
    assert "crase" in str(exc.value).lower() or "slug" in str(exc.value).lower()


def test_parse_table_numero_de_colunas_divergente_levanta():
    texto = "# A\n\n## S\n\n| A | B | C |\n| --- | --- | --- |\n| `x` | só duas |\n"
    with pytest.raises(CorpusError):
        parse_table(texto, "S", columns=("slug", "b", "c"), origin=ORIGIN)


def test_parse_table_ultima_secao_do_arquivo():
    """Seção sem `## ` seguinte precisa ir até o fim do texto."""
    texto = "# A\n\n## Seus instrumentos\n\n| M | P |\n| --- | --- |\n| `x` | y |\n"
    linhas = parse_table(texto, "Seus instrumentos", columns=("slug", "purpose"), origin=ORIGIN)
    assert linhas == [{"slug": "x", "purpose": "y"}]


# ── first_heading ───────────────────────────────────────────────────────────


def test_first_heading_devolve_titulo():
    assert first_heading("\n\n# Analista de Mercado\n\ntexto") == "Analista de Mercado"


def test_first_heading_ignora_subtitulo():
    assert first_heading("## Subtítulo\n\n# Título\n") == "Título"


def test_first_heading_sem_titulo_devolve_vazio():
    assert first_heading("só texto\n") == ""


# ── content_hash ────────────────────────────────────────────────────────────


def test_content_hash_e_sha256_do_arquivo(tmp_path):
    p = tmp_path / "a.md"
    p.write_text("conteúdo", encoding="utf-8")
    assert content_hash(str(p)) == hashlib.sha256("conteúdo".encode()).hexdigest()


def test_content_hash_muda_com_o_conteudo(tmp_path):
    p = tmp_path / "a.md"
    p.write_text("um", encoding="utf-8")
    antes = content_hash(str(p))
    p.write_text("outro", encoding="utf-8")
    assert content_hash(str(p)) != antes
