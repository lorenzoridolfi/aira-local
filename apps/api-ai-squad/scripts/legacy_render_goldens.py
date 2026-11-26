"""Golden fixtures of the legacy v2 READOUT RENDER (wave 2, W4), rendered by the real code.

Each of the 7 legacy readouts (``crew_data/library/visual-artifacts/readout-*.html``) is
rendered with its own ``readout-*.context.json`` through the legacy v2 Jinja environment
(``v2.engine.deliverable._jinja_env``: ``FileSystemLoader`` over the folder,
``ChainableUndefined``, ``autoescape`` and the ``clean_refs`` / ``committee_order`` filters),
exactly as ``_renderizar`` does: ``env.get_template(name).render(**context)``.

Run it with the LEGACY app's interpreter, from the repository root::

    apps/api-ai-squad-old/.venv/bin/python apps/api-ai-squad/scripts/legacy_render_goldens.py

An optional argument overrides the output directory. The default is
``apps/api-ai-squad/tests/unit/orchestration/infrastructure/render/goldens``, which is
deleted and rewritten on every run. It holds:

- ``artifacts.json``: the readouts and the partials shaped as the ``ai_crew`` rows the v4 reads
  (``visual_artifact.path`` / ``category`` and the published ``visual_artifact_version.html`` /
  ``context_schema``, as the legacy corpus parser ingests them: ``_`` prefix → ``partial``,
  ``readout-`` prefix → ``readout``, the ``.context.json`` text kept verbatim);
- ``<readout>.expected.html``: the legacy HTML, byte for byte.

Only templates are read; nothing reaches an LLM or a database.
"""

from __future__ import annotations

import importlib
import json
import shutil
import sys
from pathlib import Path
from typing import Any

REPO = Path(__file__).resolve().parents[3]
LEGACY_SRC = REPO / "apps" / "api-ai-squad-old" / "src"
LEGACY_ROOT = REPO / "apps" / "api-ai-squad-old" / "crew_data"
FOLDER = LEGACY_ROOT / "library" / "visual-artifacts"
DEFAULT_OUT = (
    REPO
    / "apps"
    / "api-ai-squad"
    / "tests"
    / "unit"
    / "orchestration"
    / "infrastructure"
    / "render"
    / "goldens"
)


def _category(name: str) -> str | None:
    """Legacy ``corpus.parser.parse_visual_artifacts`` convention (method visuals skipped)."""
    if name.startswith("_"):
        return "partial"
    if name.startswith("readout-"):
        return "readout"
    return None


def main(out: Path) -> None:
    sys.path.insert(0, str(LEGACY_SRC))
    deliverable: Any = importlib.import_module("v2.engine.deliverable")
    env = deliverable._jinja_env(str(FOLDER))

    rows: list[dict[str, Any]] = []
    expected: dict[str, str] = {}
    for path in sorted(FOLDER.iterdir()):
        if path.suffix not in (".html", ".css"):
            continue
        category = _category(path.name)
        if category is None:
            continue
        context_file = path.with_name(path.stem + ".context.json")
        context_schema = context_file.read_text(encoding="utf-8") if context_file.exists() else None
        rows.append(
            {
                "path": path.relative_to(LEGACY_ROOT).as_posix(),
                "category": category,
                "html": path.read_text(encoding="utf-8"),
                "context_schema": context_schema,
            }
        )
        if category == "readout":
            if context_schema is None:
                raise SystemExit(f"readout without context.json: {path.name}")
            context = json.loads(context_schema)
            expected[path.stem] = env.get_template(path.name).render(**context)

    if len(expected) != 7:
        raise SystemExit(f"expected 7 readouts, found {len(expected)}")
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    (out / "artifacts.json").write_text(
        json.dumps(rows, ensure_ascii=False, indent=1) + "\n", encoding="utf-8"
    )
    for name, html in expected.items():
        (out / f"{name}.expected.html").write_text(html, encoding="utf-8")
    print(f"{len(rows)} artifacts, {len(expected)} readouts → {out}")


if __name__ == "__main__":
    main(Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_OUT)
