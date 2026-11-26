#!/usr/bin/env python
"""Ingestor do corpus VERSIONADO: `crew_data/` → schema `ai_crew`.

⚠ NÃO é o `ingest_crew_data.py`. Aquele mantém o schema `crew` como **espelho** da fonte
e APAGA o que sumiu do filesystem. Aqui a semântica é outra: versão publicada é imutável
(INV-10) e a identidade sobrevive ao arquivo (premissa 7 da spec). Nada é apagado — o que
sumiu simplesmente para de gerar versão nova.

O que cada execução faz:

1. lê o corpus com o parser de `src/corpus/` (intocado) e as DUAS gavetas de manifesto;
2. absorve a receita dentro de cada squad (D2) e projeta as receitas órfãs em templates;
3. compara `content_hash` com o que está no banco e decide (ver `versioning.plan`);
4. aplica tudo em UMA transação e roda as invariantes antes do commit.

Engine SÍNCRONA (psycopg2), não o `db.py`: é um CLI sem event loop, e a ponte `db_call`
do `db.py` exige o `APP_LOOP` do ASGI vivo. Mesmo precedente do `alembic/env.py`.

Uso:
    .venv/bin/python scripts/ingest_ai_crew.py [--dry-run]
                     [--skill-dir PATH] [--squads-dir PATH] [--inprogress-dir PATH]

⚠ `import config` é fail-loud: sem `AWS_SECRET_ARN`/`AWS_SECRET_NAME` o script nem sobe.
Para um banco descartável local, exporte antes as mesmas envs do `_TEST_ENV` do
`conftest.py` — em especial `AI_CREW_DB_SCHEMA` — mais a `DATABASE_URL` do alvo.
"""

from __future__ import annotations

import argparse
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "src"))

from sqlalchemy import create_engine  # noqa: E402

from ai_crew import validators  # noqa: E402
from ai_crew.absorb import absorb  # noqa: E402
from ai_crew.loader import load_ai_crew  # noqa: E402
from ai_crew.models import SCHEMA  # noqa: E402
from ai_crew.versioning import plan  # noqa: E402

# ⚠ A MECÂNICA DE ESCRITA SAIU DAQUI (23/09/2026) para `src/ai_crew/writer.py`.
#
# Não foi arrumação: `scripts/` não está no `pythonpath` (`pytest.ini` declara
# `pythonpath = src alembic`), então uma rota HTTP não conseguia importar nada daqui — e
# o Estúdio precisa gravar squad pelo painel. Duplicar teria feito as duas cópias
# divergirem na primeira mudança de schema, e é ESTE CLI que popula o banco hoje.
#
# O que este arquivo é, agora: os argumentos, a engine e a ordem das etapas. O que ele
# NÃO é mais: quem sabe transformar documento em linha.
from ai_crew.writer import aplicar, estado_atual, montar_alvos  # noqa: E402


def build_engine():
    from config import get_settings

    return create_engine(get_settings().sync_database_url)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--dry-run", action="store_true", help="planeja e não grava nada")
    ap.add_argument("--skill-dir", default=os.environ.get("CREW_SKILL_DIR", "crew_data"))
    ap.add_argument("--squads-dir", default="crew_data/squads")
    ap.add_argument("--inprogress-dir", default="crew_data/squads-inprogress")
    args = ap.parse_args(argv)

    bundle = absorb(load_ai_crew(args.skill_dir, args.squads_dir, args.inprogress_dir))
    print(f"corpus: {bundle.counts()}")

    engine = build_engine()
    with engine.begin() as conn:
        plano = plan(montar_alvos(bundle), estado_atual(conn))
        print(f"plano: {plano.resumo()}")
        if args.dry_run:
            conn.rollback()
            return 0
        totais = aplicar(conn, bundle, plano)
        print(f"aplicado: {totais}")
        problemas = validators.check(conn, SCHEMA)
        if problemas:
            for p in problemas:
                print(f"  ✗ {p}", file=sys.stderr)
            raise SystemExit(f"{len(problemas)} violação(ões) de invariante — nada foi gravado.")
    print("ok")
    return 0


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
