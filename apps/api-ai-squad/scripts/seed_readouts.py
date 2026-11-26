"""Local-only seed: the deliverable templates (``readout-*.html``) and partials in ``ai_crew``.

Usage: ``python -m scripts.seed_readouts [--dir PATH]`` (reads the same environment as the API).

The v4 builds the deliverable from a ``visual_artifact`` of ``category='readout'`` (its
published ``html`` plus the ``context_schema`` contract) and every ``category='partial'``
(DLV-02), and the Studio's PUT refuses a ``readout_template`` the table does not have. A local
database starts with none — the corpus ingest lives in the legacy engine and needs its own
config. This loads them from the legacy corpus folder with the same rules as its parser
(``api-ai-squad-old/src/corpus/parser.py``): ``_*`` (.html/.css) is a partial, ``readout-*``
is a readout and must have its sibling ``.context.json``; ``path`` is relative to
``crew_data`` (``library/visual-artifacts/readout-x.html``), the identity the Studio sends.

Idempotent: an existing ``path`` is left as is (published versions are immutable).
"""

import argparse
import asyncio
import hashlib
import logging
import sys
from dataclasses import dataclass
from pathlib import Path

from sqlalchemy import text

from app.bootstrap.settings import Settings
from app.shared.infrastructure.db.engine import DatabaseConfig, create_engine

logger = logging.getLogger("seed_readouts")

LOCAL_ENV = "local"
ROOT = Path(__file__).resolve().parents[2] / "api-ai-squad-old" / "crew_data"
FOLDER = ROOT / "library" / "visual-artifacts"
RENDERABLE = (".html", ".css")


class SeedRefusedError(Exception):
    pass


@dataclass(frozen=True, slots=True)
class Artifact:
    path: str
    filename: str
    category: str
    html: str
    context_schema: str | None
    content_hash: str


def collect(folder: Path, root: Path) -> list[Artifact]:
    """The partials and readouts of ``folder`` (methods' visual artifacts are not loaded)."""
    out: list[Artifact] = []
    for file in sorted(p for p in folder.iterdir() if p.suffix in RENDERABLE):
        if file.name.startswith("_"):
            category = "partial"
        elif file.name.startswith("readout-") and file.suffix == ".html":
            category = "readout"
        else:
            continue
        contract_file = file.with_name(f"{file.stem}.context.json")
        contract = contract_file.read_text(encoding="utf-8") if contract_file.exists() else None
        if category == "readout" and contract is None:
            raise SeedRefusedError(f"readout {file.name!r} without its sibling .context.json")
        raw = file.read_bytes()
        out.append(
            Artifact(
                path=file.relative_to(root).as_posix(),
                filename=file.name,
                category=category,
                html=raw.decode("utf-8"),
                context_schema=contract,
                content_hash=hashlib.sha256(raw).hexdigest(),
            )
        )
    return out


async def seed(settings: Settings, folder: Path, root: Path) -> tuple[int, int]:
    if settings.env != LOCAL_ENV:
        raise SeedRefusedError(f"seed_readouts only runs with ENV={LOCAL_ENV}")
    if settings.database_url is None:
        raise SeedRefusedError("DATABASE_URL is required")
    artifacts = collect(folder, root)
    engine = create_engine(DatabaseConfig(url=settings.database_url.get_secret_value()))
    created = 0
    try:
        async with engine.begin() as conn:
            for art in artifacts:
                exists = await conn.scalar(
                    text("SELECT 1 FROM ai_crew.visual_artifact WHERE path = :p"), {"p": art.path}
                )
                if exists:
                    continue
                identity = await conn.scalar(
                    text(
                        "INSERT INTO ai_crew.visual_artifact (path, category) "
                        "VALUES (:p, :c) RETURNING id"
                    ),
                    {"p": art.path, "c": art.category},
                )
                version = await conn.scalar(
                    text(
                        "INSERT INTO ai_crew.visual_artifact_version (visual_artifact_id, "
                        "filename, html, context_schema, source_path, version, status, "
                        "content_hash, published_at) VALUES (:i, :f, :h, :s, :p, 1, "
                        "'published', :x, now()) RETURNING id"
                    ),
                    {
                        "i": identity,
                        "f": art.filename,
                        "h": art.html,
                        "s": art.context_schema,
                        "p": art.path,
                        "x": art.content_hash,
                    },
                )
                await conn.execute(
                    text(
                        "UPDATE ai_crew.visual_artifact SET published_version_id = :v WHERE id = :i"
                    ),
                    {"v": version, "i": identity},
                )
                created += 1
    finally:
        await engine.dispose()
    return created, len(artifacts)


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dir", type=Path, default=FOLDER, help="the visual-artifacts folder")
    parser.add_argument("--root", type=Path, default=ROOT, help="what ``path`` is relative to")
    args = parser.parse_args(argv)
    try:
        created, total = asyncio.run(seed(Settings(), args.dir, args.root))
    except SeedRefusedError as error:
        logger.error("seed refused: %s", error)
        return 2
    logger.info("visual artifacts: %d created, %d already present", created, total - created)
    return 0


if __name__ == "__main__":
    sys.exit(main())
