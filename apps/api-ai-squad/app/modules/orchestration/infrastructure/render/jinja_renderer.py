"""``TemplateRenderer`` over Jinja (DLV-02).

The environment is the legacy one: v1 ``engine/deliverable.py:141-150`` (``DictLoader`` over
the bundle's templates) with the options of the v2 ``_jinja_env`` (D:128-146), the reference
behavior: ``ChainableUndefined`` and ``autoescape=True``, no ``trim_blocks``/``lstrip_blocks``,
and the filters ``clean_refs`` and ``committee_order``, pure functions of the domain.

``autoescape`` stays on because the context carries LLM text and the user's challenge into
HTML; no readout uses ``|safe`` (legacy note at D:134-140).
"""

from collections.abc import Mapping
from typing import Any

from jinja2 import ChainableUndefined, DictLoader, Environment

from app.modules.orchestration.domain.deliverable.filtros import clean_refs, committee_order
from app.modules.orchestration.domain.readout_bundle import ReadoutBundle


def readout_environment(templates: Mapping[str, str]) -> Environment:
    """The Jinja environment of one bundle (legacy v1 ``_jinja_env``)."""
    env = Environment(
        loader=DictLoader(dict(templates)),
        undefined=ChainableUndefined,
        autoescape=True,
    )
    env.filters["clean_refs"] = clean_refs
    env.filters["committee_order"] = committee_order
    return env


class JinjaTemplateRenderer:
    """Renders ``bundle.entry`` with the context as template variables
    (``env.get_template(entry).render(**context)``, legacy ``_renderizar``)."""

    def render(self, bundle: ReadoutBundle, context: Mapping[str, Any]) -> str:
        template = readout_environment(bundle.templates).get_template(bundle.entry)
        return template.render(**context)


__all__ = ["JinjaTemplateRenderer", "readout_environment"]
