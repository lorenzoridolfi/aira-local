"""Exporta o logs.md de uma sessão da v2, com a DESCRIÇÃO de cada etapa.

Roda fora do serviço (o `GET .../logs.md` não existe no api-ai-squad — ver
`src/v2/routes/knowledge.py`, cabeçalho). Faz duas coisas:

  1. `audit_render.render_markdown` — o relatório que o motor já sabe montar:
     prompt efetivo (system + user), saída crua, slices/métodos, modelo, tempo,
     consumo, veredito do gate.
  2. injeta, sob cada `### Fase N — Nome`, um bloco de DESCRIÇÃO derivado da
     RECEITA (nada inventado): o que a etapa faz, com que mecânica, que insumo
     recebe, o que ela tem de devolver e sob que teto.

Uso: python export_logs.py <session_id> [slug-do-time]
"""

from __future__ import annotations

import os
import re
import sys

APP = "/Users/user/Projetos/Aira/Plataform/apps/api-ai-squad"
sys.path.insert(0, os.path.join(APP, "src"))
os.chdir(APP)

from v2.engine import audit, audit_render, loader  # noqa: E402

# ── Descrição derivada da receita ───────────────────────────────────────────

_PRIMITIVAS = {
    "frame-challenge": "enquadramento: o desafio do cliente é reescrito como problema de trabalho",
    "parallel-inquiry": "inquérito em paralelo: cada lente investiga o mesmo material pelo próprio ângulo, sem ver as outras",
    "parallel-diverge": "divergência em paralelo: cada lente gera opções sem negociar com as demais",
    "converge-cluster": "convergência por agrupamento: o material disperso vira grupos nomeados",
    "converge-decision-matrix": "convergência por matriz: os candidatos são pontuados critério a critério",
    "anonymous-peer-review": "revisão cega entre pares",
    "synthesis": "síntese: o acumulado das fases vira a leitura executiva",
}

_CONSOLIDATE = {
    "record": "o orquestrador escreve só um cabeçalho curto e as contribuições entram NA ÍNTEGRA, verbatim",
    "none": "SEM chamada de orquestrador — o artefato é a contribuição do agente, como ele a escreveu",
    "transpose": "o corpo é reagrupado em código, por unidade (o orquestrador só escreve o cabeçalho)",
    "synthesize": "o orquestrador transpõe as contribuições num registro novo",
}


def _lista(v) -> str:
    return ", ".join(f"`{x}`" for x in v) if v else "—"


def _valor(v) -> str:
    """Um valor de campo da receita como texto legível (lista vira `a`, `b`)."""
    if isinstance(v, (list, tuple)):
        return _lista(v)
    return str(v)


def _por_papel(v, papeis: dict[str, str] | None = None) -> str:
    """Campo que aceita valor único ou dict papel -> valor."""
    if isinstance(v, dict):
        return "; ".join(
            f"**{(papeis or {}).get(k, k)}** {_valor(x)}" for k, x in v.items()
        )
    return _valor(v)


def _insumo(f) -> list[str]:
    partes = []
    if f.inject_prior:
        partes.append(f"registros das fases {_lista(f.inject_prior)}")
    else:
        partes.append("os registros de TODAS as fases anteriores")
    if f.inject_direct:
        partes.append(f"os {f.inject_direct} artefatos mais recentes inteiros (os demais em resumo)")
    partes.append(
        "o registro verbatim da fase anterior" if f.inject_record
        else "só o cabeçalho consolidado da fase anterior"
    )
    if f.inject_dossier is None:
        partes.append("o dossiê que o card de cada agente declara (sem teto da fase)")
    elif f.inject_dossier == 0:
        partes.append("**sem dossiê**")
    else:
        partes.append(f"até {f.inject_dossier} slices de dossiê por lente")
    if f.inject_methods is not None:
        partes.append(
            "**sem métodos**" if f.inject_methods == 0
            else f"até {f.inject_methods} cards de método"
        )
    if f.inject_lens:
        partes.append(f"recorte de lente própria para {_lista(f.inject_lens)}")
    return partes


def _saida(f, papeis: dict[str, str]) -> list[str]:
    out = []
    if f.per_unit:
        rot = _por_papel(f.unit_label, papeis) if f.unit_label else ""
        alvo = f"unidade (a unidade aqui é {rot})" if rot else "unidade"
        out.append(f"campos por {alvo} — {_por_papel(f.per_unit, papeis)}")
    if f.phase_level:
        out.append(f"campos no nível da fase — {_lista(f.phase_level)}")
    if f.units is not None:
        origem = (
            "HERDADAS da fase anterior (a etapa cobre as que já existem)"
            if f.units_from == "prior" else "criadas por esta etapa"
        )
        out.append(f"espaço para {_por_papel(f.units, papeis)} unidades, {origem}")
    return out


def _descricao_da_fase(f, papeis: dict[str, str]) -> list[str]:
    """O bloco de descrição de UMA etapa, derivado da receita."""
    quem = (
        ", ".join(papeis.get(p, p) for p in f.participants)
        if f.participants else "só o orquestrador (nenhuma lente é acionada)"
    )
    linhas = [
        f"> **O que esta etapa faz** — {f.name or f.primitive}",
        ">",
        f"> {_PRIMITIVAS.get(f.primitive, 'mecânica ' + f.primitive)}.",
        ">",
        f"> - **Quem trabalha:** {quem}",
        f"> - **Mecânica:** primitiva `{f.primitive}` — "
        f"{_CONSOLIDATE.get(f.consolidate, f.consolidate)}",
        f"> - **Insumo do prompt:** {'; '.join(_insumo(f))}",
    ]
    saida = _saida(f, papeis)
    if saida:
        linhas.append(f"> - **Saída exigida:** {'; '.join(saida)}")
    if f.budget_words:
        linhas.append(f"> - **Teto:** {f.budget_words} palavras")
    if f.artifact:
        linhas.append(f"> - **Trilho (artefato da fase):** `{f.artifact}.md`")
    if f.gate:
        linhas.append(f"> - **Checkpoint HITL:** `{f.gate}` (a v2 roda autônoma: não pausa)")
    for papel, tarefa in (f.tasks or {}).items():
        nome = "Orquestrador" if papel == "orchestrator" else papeis.get(papel, papel)
        linhas.append(f"> - **Tarefa de {nome}:** {tarefa}")
    linhas.append("")
    return linhas


# ── Descrições das etapas que NÃO são fases da receita ──────────────────────

_DESC_SECOES = {
    "## Fases — disparos individuais": [
        "> Cada bloco abaixo é UMA chamada à LLM: o prompt literal que entrou",
        "> (`system` = a persona/lente e as regras; `user` = a tarefa e o material)",
        "> e a saída crua que voltou. As fases seguem a ordem da receita; dentro de",
        "> cada uma vêm primeiro as lentes (em paralelo) e por último a consolidação",
        "> do orquestrador, quando a fase a tem.",
        "",
    ],
    "## Estruturação do entregável — prompts": [
        "> **O que esta etapa faz**",
        ">",
        "> Depois da última fase, o texto das fases é convertido no JSON do",
        "> entregável. Não é uma chamada só: o contrato é quebrado em FRAGMENTOS",
        "> (conceitos, decisão, brief, riscos, recomendação, bastidores e os",
        "> escalares de topo — `titulo` e `contexto_uma_linha`), e cada fragmento",
        "> é uma chamada com um prior FOCADO nas fases que o alimentam",
        "> (`_SECTION_SOURCES`, em `engine/deliverable.py`). É aqui que o TÍTULO do",
        "> entregável é escrito.",
        "",
    ],
    "## Quality gate": [
        "> **O que esta etapa faz**",
        ">",
        "> Um juiz independente lê o entregável contra a rubrica declarada no",
        "> manifesto do time (`quality_gate.rubric`) e devolve um veredito por",
        "> dimensão. Reprovando, o motor dispara um ciclo de REPARO sobre os",
        "> fragmentos apontados e reavalia.",
        "",
    ],
}

_H3_FASE = re.compile(r"^### Fase ([^\s—]+)(?: — .*)?$")


def enriquecer(md: str, slug: str) -> str:
    recipe = loader.load_recipe(slug)
    squad = loader.load_squad(slug)
    papeis = {m.role: loader.load_agent(m.agent).name for m in squad.members}
    fases = {f.id: f for f in recipe.phases}

    out: list[str] = []
    for linha in md.splitlines():
        out.append(linha)
        if linha in _DESC_SECOES:
            out.append("")
            out += _DESC_SECOES[linha]
            continue
        m = _H3_FASE.match(linha)
        if m and m.group(1) in fases:
            out.append("")
            out += _descricao_da_fase(fases[m.group(1)], papeis)
    return "\n".join(out) + "\n"


def main() -> None:
    sid = sys.argv[1]
    slug = sys.argv[2] if len(sys.argv) > 2 else "opportunity-committee"
    eventos = audit.read(sid)
    if not eventos:
        raise SystemExit(f"sem eventos capturados para {sid} em {audit.log_path(sid)}")
    md = enriquecer(audit_render.render_markdown(sid, eventos), slug)
    destino = audit.md_path(sid)
    with open(destino, "w", encoding="utf-8") as f:
        f.write(md)
    print(f"{destino}  ({len(eventos)} eventos, {len(md):,} chars)".replace(",", "."))


if __name__ == "__main__":
    main()
