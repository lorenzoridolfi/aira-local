"""
Seleção de método por card — o BLOCO 2 do spawn-protocol, que faltava inteiro.

O `engine/protocols/spawn-protocol.md` do skill monta o prompt de spawn em nove
blocos; o runtime implementava quatro. O BLOCO 2 é o repertório de métodos: o
agente declara técnicas em `## Seus instrumentos` (18 dos 23 cards declaram, de
2 a 11 cada), os 44 cards vivem em `library/knowledge/methods/`, e nada disso
chegava ao agente. O clusterizador entrava na fase de convergência sem o
`affinity-diagram` que ele mesmo declara; a lente setorial divergia sem o
`brainstorming`. Revisão do designer, 2026-08-05.

Diferença deliberada em relação ao skill: no Claude Code o agente TEM ferramenta
de leitura e escolhe o método sozinho a partir da lista. Aqui não há ferramenta,
o spawn é uma chamada única — então o motor pré-injeta os elegíveis. O filtro
que preserva a intenção do protocolo é o `mode` da primitiva: um método só entra
na fase cujo modo o card declara (coluna Modos), e é isso que impede o agente de
receber o repertório inteiro em toda fase.
"""

from __future__ import annotations

import os
import re
from dataclasses import dataclass, field

from v2 import config

_HEADING = re.compile(r"^##\s+Seus\s+instrumentos", re.IGNORECASE)
_NEXT_HEADING = re.compile(r"^##\s+")
_BACKTICK = re.compile(r"`([^`]+)`")


@dataclass(frozen=True)
class MethodRef:
    """Um método declarado pelo card: slug, para que serve e em que modos vale."""

    slug: str
    purpose: str = ""
    modes: tuple[str, ...] = ()

    def eligible(self, mode: str) -> bool:
        """Sem coluna Modos no card = vale em qualquer fase (fail-open: o card é
        do designer, e omissão não deve silenciar o método). Sem modo conhecido
        na fase, idem — quem corta aí é o cap."""
        if not self.modes or not mode:
            return True
        return mode.strip().lower() in self.modes


def _section(persona: str) -> list[str]:
    out: list[str] = []
    on = False
    for line in (persona or "").splitlines():
        if _HEADING.match(line):
            on = True
            continue
        if on and _NEXT_HEADING.match(line):
            break
        if on:
            out.append(line)
    return out


def parse_declared(persona: str) -> list[MethodRef]:
    """Métodos declarados pelo card, na ordem do card, deduplicados.

    Mesma regra do dossiê: só linha de TABELA conta. Prosa nunca é declaração —
    os cards trazem rodapés e notas que, parseados, injetariam método
    inexistente e recriariam a alucinação que a régua de fonte pune.
    Formato: | `slug` | para que serve | modo, modo |
    """
    out: list[MethodRef] = []
    seen: set[str] = set()
    for line in _section(persona):
        s = line.strip()
        if not s.startswith("|"):
            continue
        cells = [c.strip() for c in s.strip("|").split("|")]
        if len(cells) < 2:
            continue
        slugs = _BACKTICK.findall(cells[0])
        if not slugs:
            continue  # cabeçalho ('Método | Para que serve | Modos') ou separadora
        modes: tuple[str, ...] = ()
        if len(cells) >= 3:
            modes = tuple(
                m.strip().lower() for m in cells[2].split(",") if m.strip()
            )
        for slug in slugs:
            if slug in seen:
                continue
            seen.add(slug)
            out.append(MethodRef(slug=slug, purpose=cells[1], modes=modes))
    return out


@dataclass
class MethodInjection:
    """O que o agente REALMENTE recebeu de repertório, e o que ficou de fora."""

    text: str = ""
    declared: list[MethodRef] = field(default_factory=list)
    eligible: list[MethodRef] = field(default_factory=list)
    injected: list[MethodRef] = field(default_factory=list)
    dropped_by_cap: list[MethodRef] = field(default_factory=list)
    missing: list[MethodRef] = field(default_factory=list)
    chars: int = 0

    @property
    def slugs(self) -> list[str]:
        return [m.slug for m in self.injected]


def _methods_dir() -> str:
    return os.path.join(config.CREW_SKILL_DIR, "library", "knowledge", "methods")


# O frontmatter do card é metadado do LOADER, não do modelo: `name` repete o
# `### {slug}` que o motor acabou de escrever, `type`/`kind`/`visual-artifact`/
# `sources` não mudam comportamento nenhum, e `modes` já foi consumido no filtro
# que decidiu injetar este card. Medido no acervo: 44 de 44 cards têm
# frontmatter, somando 4.999 tokens — 15,8% de todo o repertório de métodos.
_FRONTMATTER = re.compile(r"\A---\r?\n.*?\r?\n---\r?\n", re.S)


def _read(path: str) -> str:
    """O corpo do card, sem o frontmatter.

    Vale para os DOIS caminhos, que passam por aqui: a pré-injeção (`resolve`) e
    o catálogo de ferramenta (`read_card` → toolbox). A rubrica do quality-gate
    NÃO passa por aqui — `runner._load_rubric` abre o arquivo direto —, então o
    parser de severidade continua vendo o arquivo inteiro.
    """
    try:
        with open(path, encoding="utf-8") as f:
            return _FRONTMATTER.sub("", f.read()).strip()
    except OSError:
        return ""


def _cap(text: str, max_chars: int) -> str:
    if len(text) <= max_chars:
        return text
    return text[:max_chars].rstrip() + "\n[…]"


# BLOCO 9 do spawn-protocol: a declaração de qual método o agente REALMENTE
# aplicou. Sem ela o log mostra o que foi entregue (ou aberto), nunca o que foi
# usado — e "recebeu o card" não é evidência de "executou a técnica".
# Teto por `S5852` — ver o mesmo padrão em dossier.py.
_USADO_RE = re.compile(
    r"^\s{0,20}m[ée]todo-usado\s{0,20}:\s{0,20}(.{1,400}?)\s{0,20}$",
    re.IGNORECASE | re.MULTILINE,
)
_DECLARACAO = (
    "Ao final do output, numa linha isolada: 'método-usado: <slug>' (ou "
    "'método-usado: nenhum' se nenhum ajudou)."
)


def parse_used(text: str) -> list[str]:
    """Os slugs que o agente declarou ter usado, na ordem, deduplicados.

    Aceita mais de um por linha (vírgula) e ignora 'nenhum' — declarar que nada
    ajudou é informação, mas não é um método usado.
    """
    out: list[str] = []
    for m in _USADO_RE.finditer(text or ""):
        # Vírgula é o separador pedido, mas o corpus real também traz '+', ';' e
        # ' e ' ("actors-map + business-model-canvas", medido na sessão
        # 10e75d2247c4). Parsear só a vírgula contaria dois métodos como um slug
        # inexistente, que é pior do que não contar.
        for parte in re.split(r"[,;+]|\se\s", m.group(1).replace("`", "")):
            slug = parte.strip().strip(".").lower()
            if slug and slug != "nenhum" and slug not in out:
                out.append(slug)
    return out


def read_card(slug: str, *, file_cap: int | None = None) -> str:
    """O bloco de UM método, pronto para ir ao modelo (mesmo cap por arquivo da
    pré-injeção). Vazio = método declarado que não existe no acervo. Público
    para o caminho de ferramenta (engine/toolbox.py), que abre sob demanda."""
    body = _read(os.path.join(_methods_dir(), f"{slug}.md"))
    if not body:
        return ""
    cap = config.METHOD_FILE_MAX_CHARS if file_cap is None else file_cap
    return _cap(f"### {slug}\n{body}", cap)


def _header(injected: list[MethodRef], mode: str) -> str:
    """Cabeçalho do bloco: diz que o repertório é ESTE, que a escolha é do
    agente entre os que vieram, e cobra a declaração do BLOCO 9."""
    linhas = "\n".join(f"- {m.slug}: {m.purpose}" if m.purpose else f"- {m.slug}" for m in injected)
    escopo = f" para o modo desta fase ({mode})" if mode else ""
    return (
        f"Seu repertório de métodos{escopo}. Escolha o que melhor serve à tarefa "
        "(pode ser mais de um) e EXECUTE-O de fato, não o descreva:\n"
        f"{linhas}\n"
        f"{_DECLARACAO}\n"
    )


def resolve(
    persona: str,
    mode: str = "",
    *,
    enabled: bool | None = None,
    file_cap: int | None = None,
    agent_cap: int | None = None,
    limit: int | None = None,
) -> MethodInjection:
    """Resolve o repertório de UM agente para UMA fase. Fail-soft: nunca levanta.

    Ordem: declaração do card → filtro pelo `mode` da primitiva → leitura do
    card do método → cap por arquivo e cap total (o texto-tentativa inteiro é
    medido, como no dossiê, para o que sai nunca passar do teto).
    """
    if enabled is None:
        enabled = config.METHODS_MODE != "off"
    declared = parse_declared(persona)
    if not enabled or not declared:
        return MethodInjection(declared=declared)

    file_cap = config.METHOD_FILE_MAX_CHARS if file_cap is None else file_cap
    agent_cap = config.METHOD_AGENT_MAX_CHARS if agent_cap is None else agent_cap

    eligible = [m for m in declared if m.eligible(mode)]
    # `limit` = política da FASE (RecipePhase.inject_methods). 0 já saiu acima
    # por `enabled`; aqui é o recorte das N primeiras da ordem do card.
    if limit is not None:
        eligible = eligible[:limit]
    root = _methods_dir()
    injected: list[MethodRef] = []
    dropped: list[MethodRef] = []
    missing: list[MethodRef] = []
    corpos: list[str] = []

    for m in eligible:
        body = _read(os.path.join(root, f"{m.slug}.md"))
        if not body:
            missing.append(m)
            continue
        bloco = _cap(f"### {m.slug}\n{body}", file_cap)
        trial_injected = injected + [m]
        trial_text = _header(trial_injected, mode) + "\n" + "\n\n".join(corpos + [bloco])
        if len(trial_text) > agent_cap:
            dropped.append(m)
            continue
        injected = trial_injected
        corpos.append(bloco)

    text = (_header(injected, mode) + "\n" + "\n\n".join(corpos)) if corpos else ""
    return MethodInjection(
        text=text,
        declared=declared,
        eligible=eligible,
        injected=injected,
        dropped_by_cap=dropped,
        missing=missing,
        chars=len(text),
    )
