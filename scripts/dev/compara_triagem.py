#!/usr/bin/env python3
"""Roda o MESMO desafio nas duas rotas de triagem do `api-ai-squad-old`
(`POST /squad/triage/suggest` v1 e `POST /squad/triage/suggest/v2`) e imprime as duas
decisões lado a lado — para comparar o ranking da v1 contra o guardrail da v2 antes de
migrar o front (spec `.specs/features/triage-suggest-v2-dispatcher/`, TRIAGE2-17).

Só stdlib (urllib): sem dependência nova para um script de comparação pontual.

Uso:
  python scripts/dev/compara_triagem.py "reduzir o churn de assinantes"
  python scripts/dev/compara_triagem.py "desafio" --base-url http://localhost:5803
"""

from __future__ import annotations

import argparse
import json
import urllib.error
import urllib.request

_DEFAULT_BASE_URL = "http://localhost:5803"  # porta do dev local (README.md do serviço)


def _post(base_url: str, path: str, body: dict) -> tuple[int, dict | str]:
    req = urllib.request.Request(
        f"{base_url}{path}",
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        payload = exc.read().decode("utf-8")
        try:
            return exc.code, json.loads(payload)
        except json.JSONDecodeError:
            return exc.code, payload


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("challenge", help="O desafio a submeter às duas rotas")
    parser.add_argument("--base-url", default=_DEFAULT_BASE_URL)
    args = parser.parse_args()

    print(f"Desafio: {args.challenge}\n")

    status_v1, body_v1 = _post(args.base_url, "/squad/triage/suggest", {"challenge": args.challenge})
    print(f"── v1 (ranking) — {status_v1} ──")
    print(json.dumps(body_v1, ensure_ascii=False, indent=2))

    print()

    status_v2, body_v2 = _post(args.base_url, "/squad/triage/suggest/v2", {"challenge": args.challenge})
    print(f"── v2 (guardrail) — {status_v2} ──")
    print(json.dumps(body_v2, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
