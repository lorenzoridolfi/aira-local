"""``JinjaTemplateRenderer`` (DLV-02): render parity with the legacy v2 and the env options.

The goldens (``goldens/``) come from ``scripts/legacy_render_goldens.py``: each of the 7 legacy
readouts rendered with its own ``context.json`` by the legacy v2 Jinja environment. Here the
SAME templates are loaded as ``ai_crew`` rows into the fake catalog (the bundle the DB adapter
builds, same ``index_templates``) and rendered by the v4 adapter.
"""

import json
from pathlib import Path
from typing import Any

import pytest

from app.modules.orchestration.domain.readout_bundle import ReadoutBundle
from app.modules.orchestration.infrastructure.render.jinja_renderer import JinjaTemplateRenderer
from tests.fakes.deliverable_catalog import InMemoryDeliverableCatalog

GOLDENS = Path(__file__).parent / "goldens"
ARTIFACTS: list[dict[str, Any]] = json.loads(
    (GOLDENS / "artifacts.json").read_text(encoding="utf-8")
)
READOUTS = sorted(a["path"] for a in ARTIFACTS if a["category"] == "readout")
TENANT = "tenant-a"


def _catalog() -> InMemoryDeliverableCatalog:
    catalog = InMemoryDeliverableCatalog()
    for row in ARTIFACTS:
        catalog.add_artifact(
            row["path"], row["html"], category=row["category"], context_schema=row["context_schema"]
        )
    return catalog


def test_the_seven_legacy_readouts_are_covered() -> None:
    assert len(READOUTS) == 7
    assert {a["path"].rsplit("/", 1)[-1] for a in ARTIFACTS if a["category"] == "partial"} == {
        "_readout.html",
        "_readout-base.css",
    }


@pytest.mark.parametrize("path", READOUTS, ids=lambda p: p.rsplit("/", 1)[-1])
async def test_render_matches_the_legacy_golden(path: str) -> None:
    catalog = _catalog()
    catalog.add_squad(1, readout_path=path, recipe="receita")
    bundle = await catalog.load(1, tenant_id=TENANT)
    assert bundle is not None

    html = JinjaTemplateRenderer().render(bundle, bundle.context_example)

    name = path.rsplit("/", 1)[-1].removesuffix(".html")
    assert html == (GOLDENS / f"{name}.expected.html").read_text(encoding="utf-8")


def _bundle(entry: str, **templates: str) -> ReadoutBundle:
    return ReadoutBundle(entry=entry, templates={entry: "", **templates})


def test_autoescape_is_on() -> None:
    bundle = _bundle("t.html", **{"t.html": "<p>{{ desafio }}</p>"})
    html = JinjaTemplateRenderer().render(bundle, {"desafio": "<script>x</script> P&L"})
    assert html == "<p>&lt;script&gt;x&lt;/script&gt; P&amp;L</p>"


def test_missing_values_chain_without_error() -> None:
    bundle = _bundle("t.html", **{"t.html": "[{{ a.b.c }}]{% for x in a.lista %}x{% endfor %}"})
    assert JinjaTemplateRenderer().render(bundle, {}) == "[]"


def test_partials_resolve_by_basename_and_filters_are_registered() -> None:
    bundle = ReadoutBundle(
        entry="readout.html",
        templates={
            "readout.html": (
                '{% import "_m.html" as m %}{{ m.f(t | clean_refs) }}'
                "|{% for i, c in crit | committee_order %}{{ i }}{% endfor %}"
            ),
            "lib/_m.html": "{% macro f(x) %}<{{ x }}>{% endmacro %}",
            "_m.html": "{% macro f(x) %}<{{ x }}>{% endmacro %}",
        },
    )
    html = JinjaTemplateRenderer().render(
        bundle,
        {
            "t": "Mercado [fonte: setor/a.md] grande",
            "crit": [{"nome": "Setorial"}, {"nome": "Cliente"}],
        },
    )
    assert html == "<Mercado grande>|10"


def test_unknown_template_raises() -> None:
    with pytest.raises(Exception, match=r"nada\.html"):
        JinjaTemplateRenderer().render(ReadoutBundle(entry="nada.html", templates={}), {})
