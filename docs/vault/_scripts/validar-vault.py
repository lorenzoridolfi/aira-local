"""Confere a integridade do vault: todo `[[wikilink]]` resolve, nenhum basename é ambíguo,
todo nó `file` de canvas aponta para arquivo existente, nenhuma aresta é órfã — e o
acervo gerado corresponde ao `crew_data/` de agora (hash dos arquivos).

    python .tasks/obsidian-vault/_scripts/validar-vault.py

Sai com código 1 se houver qualquer quebra — serve de gate antes de commitar, e é o que
o hook `aira-arquitetura-guard.mjs sync` roda depois de cada escrita no motor. Não
precisa da venv do motor: o hash é puro-python (o mesmo de `gerar-acervo.py`).
"""

from __future__ import annotations

import glob
import hashlib
import io
import json
import os
import re
import sys

AQUI = os.path.dirname(os.path.abspath(__file__))
VAULT = os.path.normpath(os.path.join(AQUI, ".."))
REPO = os.path.normpath(os.path.join(VAULT, "..", ".."))
# O acervo gerado é um retrato do corpus de arquivos do motor antigo (ver README, "O acervo gerado").
# A v4 lê o acervo do banco (ai_crew); por isso a idade do retrato é aviso, não erro.
CREW_DATA = os.path.join(REPO, "apps", "api-ai-squad-old", "crew_data")


def hash_dos_arquivos(raiz: str) -> str:
    """Cópia fiel do de `gerar-acervo.py` — manter os dois iguais."""
    h = hashlib.sha256()
    for pasta, subpastas, arquivos in os.walk(raiz):
        subpastas.sort()
        subpastas[:] = [d for d in subpastas if d != "__pycache__"]
        for nome in sorted(arquivos):
            caminho = os.path.join(pasta, nome)
            rel = os.path.relpath(caminho, raiz).replace(os.sep, "/")
            h.update(rel.encode("utf-8"))
            h.update(b"\0")
            with open(caminho, "rb") as f:
                h.update(f.read())
            h.update(b"\0")
    return h.hexdigest()


def acervo_desatualizado() -> str:
    """'' se o acervo bate com o corpus de agora; senão, a explicação."""
    p = os.path.join(VAULT, "40-acervo", "_contagens.json")
    if not os.path.exists(p):
        return "40-acervo/_contagens.json não existe — o acervo nunca foi gerado"
    try:
        gravado = json.load(io.open(p, encoding="utf-8")).get("arquivos_hash", "")
    except Exception as e:  # noqa: BLE001
        return f"_contagens.json ilegível: {e}"
    if not gravado:
        return "_contagens.json sem `arquivos_hash` — regenere com o gerador atual"
    if not os.path.isdir(CREW_DATA):
        return f"crew_data não encontrado em {CREW_DATA}"
    atual = hash_dos_arquivos(CREW_DATA)
    if atual != gravado:
        return f"crew_data mudou desde a geração (gravado {gravado[:12]}…, agora {atual[:12]}…) — regenere"
    return ""

# O alias pode vir como `|` ou, dentro de tabela markdown, como `\|` (pipe escapado —
# sintaxe correta do Obsidian). O alvo termina em `]`, `|`, `#` ou `\`.
RX = re.compile(r"\[\[([^\]|#\\]+)(?:#[^\]|\\]*)?(?:\\?\|[^\]]*)?\]\]")


def main() -> int:
    notas: dict[str, list[str]] = {}
    paths: set[str] = set()
    for root, _, files in os.walk(VAULT):
        if ".obsidian" in root:
            continue
        for f in files:
            rel = os.path.relpath(os.path.join(root, f), VAULT).replace(os.sep, "/")
            paths.add(rel)
            if f.endswith(".md"):
                notas.setdefault(f[:-3], []).append(rel)
            elif f.endswith(".canvas"):
                notas.setdefault(f[:-7], []).append(rel)

    quebrados: dict[str, list[str]] = {}
    total = 0
    for root, _, files in os.walk(VAULT):
        if ".obsidian" in root:
            continue
        for f in files:
            if not f.endswith(".md"):
                continue
            p = os.path.join(root, f)
            txt = io.open(p, encoding="utf-8").read()
            # ignora blocos de código (mermaid, yaml) — [[ ]] lá não é link
            txt = re.sub(r"```.*?```", "", txt, flags=re.S)
            # e código inline — `[[wikilink]]` citado em prosa não é link
            txt = re.sub(r"`[^`\n]*`", "", txt)
            for m in RX.finditer(txt):
                alvo = m.group(1).strip()
                total += 1
                base = alvo.split("/")[-1]
                for suf in (".canvas", ".md"):
                    if base.endswith(suf):
                        base = base[: -len(suf)]
                if base not in notas and alvo not in paths:
                    quebrados.setdefault(alvo, []).append(os.path.relpath(p, VAULT).replace(os.sep, "/"))

    # .md e .canvas de mesmo nome não colidem: [[x]] resolve para o .md e o canvas
    # exige [[x.canvas]] — só dois .md com o mesmo basename são ambíguos.
    ambiguos = {k: [p for p in v if p.endswith(".md")] for k, v in notas.items()}
    ambiguos = {k: v for k, v in ambiguos.items() if len(v) > 1}

    print(f"wikilinks: {total} no total · {len(quebrados)} alvos quebrados · {len(ambiguos)} basenames ambíguos")
    for k, v in sorted(quebrados.items()):
        print(f"  QUEBRADO [[{k}]] em {len(v)}: {v[:3]}")
    for k, v in sorted(ambiguos.items()):
        print(f"  AMBÍGUO {k}: {v}")

    ct = cq = orfas = 0
    for c in glob.glob(os.path.join(VAULT, "canvas", "**", "*.canvas"), recursive=True):
        d = json.load(io.open(c, encoding="utf-8"))
        ids = {n["id"] for n in d["nodes"]}
        for n in d["nodes"]:
            if n["type"] == "file":
                ct += 1
                if not os.path.exists(os.path.join(VAULT, n["file"])):
                    cq += 1
                    print(f"  CANVAS nó sem arquivo: {os.path.relpath(c, VAULT)} → {n['file']}")
        for e in d["edges"]:
            if e["fromNode"] not in ids or e["toNode"] not in ids:
                orfas += 1
                print(f"  CANVAS aresta órfã: {os.path.relpath(c, VAULT)} {e['id']}")
    print(f"canvas: {ct} nós-arquivo · {cq} sem arquivo · {orfas} arestas órfãs")

    md = sum(1 for p in paths if p.endswith(".md"))
    cv = sum(1 for p in paths if p.endswith(".canvas"))
    print(f"vault: {md} notas · {cv} canvas")

    velho = acervo_desatualizado()
    print(f"acervo: {'aviso: retrato que não bate com o corpus de agora (' + velho + ')' if velho else 'em dia com crew_data/'}")
    return 1 if (quebrados or ambiguos or cq or orfas) else 0


if __name__ == "__main__":
    sys.exit(main())
