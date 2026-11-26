"""Exporta os pares (id, setup_correlation_id) antes do drop da coluna (RN-011).

⚠️ **PASSO OPERACIONAL OBRIGATÓRIO, POR AMBIENTE, ANTES DE APLICAR A MIGRATION
`p6i7d8e9f0a1`.** Depois do drop este arquivo é a ÚNICA cópia do vínculo entre o
custo do roteiro e o da pesquisa das entrevistas antigas: o `correlation_id` dos
eventos `quali_questionnaire` já gravados é o `setup_id`, e nada no ledger o liga
ao `entrevista_id` uma vez que a coluna sai. O `downgrade` recria a coluna, mas
não os dados.

Guarde o artefato FORA do repositório.

Uso:
    DATABASE_URL=postgresql://... python scripts/export_setup_correlation_pairs.py
    DATABASE_URL=postgresql://... python scripts/export_setup_correlation_pairs.py --saida pares-prod.json

Checklist da task T11:
    [ ] exportado em dev
    [ ] exportado em homolog
    [ ] exportado em prod
    [ ] front confirmado em produção (RN-014)
    [ ] migration aplicada
"""

from __future__ import annotations

import argparse
import json
import os
import sys

import psycopg2
from psycopg2.extras import RealDictCursor

CONSULTA = """
    SELECT id, setup_correlation_id
    FROM personas.entrevistas
    WHERE setup_correlation_id IS NOT NULL
    ORDER BY criado_em
"""


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--saida",
        default="setup_correlation_pairs.json",
        help="arquivo de destino (default: setup_correlation_pairs.json)",
    )
    args = parser.parse_args()

    url = os.getenv("DATABASE_URL")
    if not url:
        print("defina DATABASE_URL apontando para o ambiente a exportar", file=sys.stderr)
        return 2

    with psycopg2.connect(url) as conn, conn.cursor(cursor_factory=RealDictCursor) as cur:
        cur.execute(CONSULTA)
        pares = [dict(row) for row in cur.fetchall()]

    with open(args.saida, "w", encoding="utf-8") as f:
        json.dump(pares, f, ensure_ascii=False, indent=2)

    print(f"{len(pares)} pares exportados para {args.saida}")
    if not pares:
        # Zero pares é resultado legítimo (ambiente sem pesquisa criada pelo
        # fluxo antigo), mas merece um olhar antes de seguir para o drop.
        print("AVISO: nenhum par encontrado — confirme que é o banco certo.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
