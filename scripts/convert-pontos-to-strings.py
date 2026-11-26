"""
Converte `pontos: [{ titulo, descricao }, ...]` para `pontos: ["titulo", ...]`
nos mocks de persona. Descarta a `descricao` (não usada mais na UI).

Rodar: python scripts/convert-pontos-to-strings.py <arquivo.ts> [...]
"""

from __future__ import annotations

import re
import sys
from pathlib import Path


# Captura: `pontos: [<corpo>\n<indent>],`
# O fechamento é ancorado em `\n      ],` (6 espaços + `],`) — formato consistente nos mocks.
PONTOS_BLOCK = re.compile(
    r"(?P<indent>[ \t]*)pontos:\s*\[(?P<body>.*?)\n(?P<close_indent>[ \t]*)\](?P<trailing>,?)",
    re.DOTALL,
)

# Dentro do body, todos os titulo: "..." (single ou multi-line dict, tanto faz).
TITULO_RE = re.compile(r'titulo:\s*"((?:[^"\\]|\\.)*)"')


def transform(text: str) -> tuple[str, int]:
    count = 0

    def replace(m: re.Match[str]) -> str:
        nonlocal count
        indent = m.group("indent")
        body = m.group("body")
        trailing = m.group("trailing")
        titulos = TITULO_RE.findall(body)
        if not titulos:
            return m.group(0)
        count += 1
        items = ", ".join(f'"{t}"' for t in titulos)
        return f"{indent}pontos: [{items}]{trailing}"

    return PONTOS_BLOCK.sub(replace, text), count


def main(paths: list[str]) -> int:
    total = 0
    for raw in paths:
        path = Path(raw)
        text = path.read_text(encoding="utf-8")
        new_text, count = transform(text)
        if new_text != text:
            path.write_text(new_text, encoding="utf-8")
            print(f"  {path}: {count} blocos convertidos")
            total += count
        else:
            print(f"  {path}: nenhum bloco encontrado (skip)")
    print(f"\nTotal: {total} blocos convertidos em {len(paths)} arquivo(s)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
