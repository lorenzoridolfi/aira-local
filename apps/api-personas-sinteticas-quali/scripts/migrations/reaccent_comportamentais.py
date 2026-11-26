"""Migração one-off: re-acentua nome/valor dos atributos comportamentais.

Personas antigas têm `dados.atributos_comportamentais[].nome` derivado da chave
snake_case (sem acento) e `valor` às vezes sem acento. Este script coleta as
strings DISTINTAS, pede ao LLM a forma acentuada (mantendo as MESMAS palavras) e
reescreve o `dados` no banco.

Guarda anti-alucinação: só aceita a sugestão quando, removidos acento/caixa/"_",
o texto é idêntico ao original (`mesmo_texto`). Se o LLM trocar a palavra, a
sugestão é descartada e o original é mantido.

Uso (a partir de apps/api-personas-sinteticas-quali, com o .venv e o ambiente/VPN
do app configurados — DATABASE_URL do RDS dev + credenciais LLM):

    .venv/bin/python scripts/migrations/reaccent_comportamentais.py --dry-run
    .venv/bin/python scripts/migrations/reaccent_comportamentais.py --apply

`--dry-run` (padrão) lista o mapa de re-acentuação e quantas personas mudariam,
sem gravar. `--apply` grava em transação. Idempotente: rodar de novo sobre dado
já acentuado não altera nada.
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from pathlib import Path
from typing import List

from pydantic import BaseModel, Field
from sqlalchemy import select

# Bootstrap do pacote (`src` no path) p/ rodar como arquivo solto.
_SRC = Path(__file__).resolve().parents[2] / "src"
if str(_SRC) not in sys.path:
    sys.path.insert(0, str(_SRC))

from personas_sinteticas_quali.adapters.llm.openai_client import get_llm_client  # noqa: E402
from personas_sinteticas_quali.adapters.persistence.database import (  # noqa: E402
    build_engine,
)
from personas_sinteticas_quali.adapters.persistence.mappers import _dumps  # noqa: E402
from personas_sinteticas_quali.adapters.persistence.models import Persona  # noqa: E402
from personas_sinteticas_quali.config import get_settings  # noqa: E402
from personas_sinteticas_quali.domain.persona_dados import (  # noqa: E402
    mesmo_texto,
    remapear_comportamentais,
    safe_json_load,
)
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker  # noqa: E402

_BATCH = 40


class _ItemReacent(BaseModel):
    original: str = Field(..., description="O texto exatamente como recebido.")
    acentuado: str = Field(..., description="O mesmo texto com acentuação e capitalização corretas do português.")


class _LoteReacent(BaseModel):
    itens: List[_ItemReacent]


def _coletar_distintos(dados: dict) -> set[str]:
    out: set[str] = set()
    comp = (dados or {}).get("atributos_comportamentais")
    if isinstance(comp, list):
        for a in comp:
            if isinstance(a, dict):
                for campo in ("nome", "valor"):
                    v = a.get(campo)
                    if isinstance(v, str) and v.strip():
                        out.add(v)
    return out


async def _reacentuar_lote(llm, textos: List[str]) -> dict[str, str]:
    """Chama o LLM p/ um lote e devolve {original: acentuado} só p/ os que passam
    na guarda `mesmo_texto`. Falha do lote → mapa vazio (mantém originais)."""
    system = (
        "Você corrige a acentuação do português brasileiro. Para cada texto, "
        "devolva a MESMA sequência de palavras, apenas com os acentos e a "
        "capitalização corretos. NUNCA traduza, troque, adicione ou remova "
        "palavras. Se já estiver correto, repita igual."
    )
    user = "Corrija a acentuação destes textos:\n" + "\n".join(f"- {t}" for t in textos)
    try:
        res = await llm.structured(
            messages=[
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            response_model=_LoteReacent,
            temperature=0.0,
        )
    except Exception as e:  # noqa: BLE001
        print(f"  ⚠️  lote falhou ({e}); mantendo originais deste lote")
        return {}

    mapa: dict[str, str] = {}
    for item in res.itens:
        if item.original in textos and mesmo_texto(item.original, item.acentuado):
            if item.acentuado != item.original:
                mapa[item.original] = item.acentuado
        elif item.original in textos:
            print(f"  ✋ descartado (palavra mudou): {item.original!r} → {item.acentuado!r}")
    return mapa


async def _run(apply: bool) -> int:
    settings = get_settings()
    engine = build_engine()
    Session: async_sessionmaker[AsyncSession] = async_sessionmaker(
        engine, expire_on_commit=False
    )
    llm = get_llm_client(settings, temperature=0.0)

    async with Session() as session:
        rows = (await session.execute(select(Persona))).scalars().all()
        print(f"Personas carregadas: {len(rows)}")

        # 1) Coleta strings distintas de todas as personas.
        distintos: set[str] = set()
        parsed: dict[str, dict] = {}
        for row in rows:
            dados = safe_json_load(row.dados) or {}
            parsed[row.id] = dados
            distintos |= _coletar_distintos(dados)
        print(f"Strings comportamentais distintas: {len(distintos)}")

        # 2) Re-acentua em lotes (dedupe → custo baixo).
        mapa: dict[str, str] = {}
        distintos_list = sorted(distintos)
        for i in range(0, len(distintos_list), _BATCH):
            lote = distintos_list[i : i + _BATCH]
            mapa.update(await _reacentuar_lote(llm, lote))
        print(f"Strings que receberão acento: {len(mapa)}")
        for orig, ac in sorted(mapa.items()):
            print(f"  • {orig!r} → {ac!r}")

        if not mapa:
            print("Nada a fazer.")
            return 0

        # 3) Aplica por persona.
        afetadas = 0
        for row in rows:
            dados = parsed[row.id]
            comp = dados.get("atributos_comportamentais")
            novos, mudou = remapear_comportamentais(comp, mapa)
            if mudou:
                afetadas += 1
                if apply:
                    dados["atributos_comportamentais"] = novos
                    row.dados = _dumps(dados)

        print(f"Personas afetadas: {afetadas}")
        if apply:
            await session.commit()
            print("✅ Gravado.")
        else:
            print("🔍 dry-run — nada gravado. Rode com --apply para persistir.")

    await engine.dispose()
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description="Re-acentua atributos comportamentais das personas.")
    ap.add_argument("--apply", action="store_true", help="Grava as mudanças (padrão: dry-run).")
    args = ap.parse_args()
    return asyncio.run(_run(apply=args.apply))


if __name__ == "__main__":
    raise SystemExit(main())
