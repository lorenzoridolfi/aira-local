"""Gera a camada de ACERVO do vault (40-acervo/ e canvas/gerados/) a partir do corpus real.

Usa o MESMO parser que o motor usa para ingerir o corpus (`corpus.parser.load_corpus`),
que devolve o grafo já validado por `corpus.graph.CorpusGraph.validate()`. Nada aqui
reimplementa leitura de YAML ou de tabela de prosa: se o motor aceita, o vault mostra;
se o motor rejeita, o gerador falha antes de escrever uma nota sequer.

Como rodar (da raiz do app, com a venv dele):

    cd apps/api-ai-squad
    PYTHONPATH=src .venv/Scripts/python.exe ../../.tasks/obsidian-vault/_scripts/gerar-acervo.py

Tudo em 40-acervo/ e canvas/gerados/ é APAGADO e reescrito a cada rodada. Não edite
esses arquivos à mão — edite o corpus, ou este script.
"""

from __future__ import annotations

import json
import os
import shutil
import sys
from collections import defaultdict
from datetime import date

# ── Caminhos ─────────────────────────────────────────────────────────────────

AQUI = os.path.dirname(os.path.abspath(__file__))
VAULT = os.path.normpath(os.path.join(AQUI, ".."))
REPO = os.path.normpath(os.path.join(VAULT, "..", ".."))
APP = os.path.join(REPO, "apps", "api-ai-squad")
CREW_DATA = os.path.join(APP, "crew_data")
SQUADS_DIR = os.path.join(CREW_DATA, "squads")

ACERVO = os.path.join(VAULT, "40-acervo")
CANVAS_GERADOS = os.path.join(VAULT, "canvas", "gerados")

sys.path.insert(0, os.path.join(APP, "src"))
from corpus.parser import load_corpus  # noqa: E402

HOJE = date.today().isoformat()

# ── Vocabulário convergido ───────────────────────────────────────────────────
# Espelha `apps/web/src/features/aira-squad/studio/compose/primitives.ts` (FAMILY_LABEL) e
# `v2/engine/models.py` (PRIMITIVE_FAMILY). A tela fala a família; o slug é endereço.

FAMILIA = {
    "parallel-inquiry": "fanout",
    "parallel-diverge": "fanout",
    "anonymous-peer-review": "fanout",
    "frame-challenge": "fanout",
    "synthesis": "converge",
    "converge-cluster": "converge",
    "converge-decision-matrix": "converge",
    "round-robin": "rounds",
}
FAMILIA_LABEL = {
    "elicit": "Escutar você",
    "fanout": "Em paralelo, sem se ver",
    "converge": "Convergir",
    "rounds": "Em turnos",
    "pipeline": "Em cadeia",
    "consult": "Consultar um só",
}
ARCHETYPE_LABEL = {
    "expert": "Especialista de domínio",
    "thinking-lens": "Pensador",
    "stakeholder": "Stakeholder",
    "evaluator": "Avaliador",
    "synthesizer": "Sintetizador",
}
MODO_LABEL = {
    "opening": "abertura",
    "inquiry": "análise",
    "divergence": "divergência",
    "convergence": "convergência",
    "critique": "crítica",
    "synthesis": "síntese",
    "sequence": "sequência",
    "verification": "verificação",
}
# Espelha `apps/web/src/features/aira-squad/lib/readout.ts` (KIND_BY_RECIPE) e os
# componentes de `components/*Readout.tsx`. O front prefere o JSON (`deliverable.data`)
# ao HTML do template: quando reconhece a forma, monta o React nativo; o HTML é fallback.
# Template fora deste mapa cairia no `<iframe srcDoc>`.
NATIVO_DO_FRONT = {
    "readout-opportunity-committee.html": ("opportunity", "OpportunityCommitteeReadout"),
    "readout-ideation-workshop.html": ("ideation", "IdeationReadout"),
    "readout-crisis-committee.html": ("crisis", "CrisisCommitteeReadout"),
    "readout-concept-ideation-sprint.html": ("concept-sprint", "ConceptIdeationReadout"),
}

CONSOLIDAR_LABEL = {
    "synthesize": "sintetiza (o orquestrador reescreve num registro novo)",
    "record": "registra (cabeçalho curto + contribuições na íntegra)",
    "transpose": "transpõe (reagrupa por unidade, em código, sem modelo)",
    "none": "nenhuma (o artefato é a contribuição do agente, como escrita)",
}


def familia(slug: str) -> str:
    s = (slug or "").strip().lower()
    if s in FAMILIA_LABEL:
        return s
    return FAMILIA.get(s, "")


def forma_label(slug: str) -> str:
    f = familia(slug)
    return FAMILIA_LABEL[f] if f else f"`{slug}`"


# ── Envelhecimento ───────────────────────────────────────────────────────────


def hash_dos_arquivos(raiz: str) -> str:
    """sha256 de (caminho relativo, conteúdo) de todo arquivo sob `raiz`, em ordem.

    Puro-python de propósito: `validar-vault.py` recalcula isto SEM a venv do motor, e é
    assim que "acervo desatualizado" vira erro em vez de surpresa. Duplicado lá; manter
    os dois iguais.
    """
    import hashlib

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


# ── Utilidades de escrita ────────────────────────────────────────────────────


def limpar(pasta: str) -> None:
    if os.path.isdir(pasta):
        shutil.rmtree(pasta)
    os.makedirs(pasta, exist_ok=True)


def escrever(rel: str, texto: str) -> None:
    caminho = os.path.join(VAULT, rel)
    os.makedirs(os.path.dirname(caminho), exist_ok=True)
    with open(caminho, "w", encoding="utf-8", newline="\n") as f:
        f.write(texto.rstrip() + "\n")


def fm(**campos) -> str:
    """Frontmatter YAML. Listas viram `[a, b]`; None é omitido; str é citada."""
    linhas = ["---"]
    for k, v in campos.items():
        if v is None or v == "" or v == []:
            continue
        if isinstance(v, bool):
            linhas.append(f"{k}: {'true' if v else 'false'}")
        elif isinstance(v, (int, float)):
            linhas.append(f"{k}: {v}")
        elif isinstance(v, list):
            itens = ", ".join(json.dumps(str(x), ensure_ascii=False) for x in v)
            linhas.append(f"{k}: [{itens}]")
        else:
            linhas.append(f"{k}: {json.dumps(str(v), ensure_ascii=False)}")
    linhas.append("---")
    return "\n".join(linhas) + "\n"


def aviso_gerado(origem: str) -> str:
    return (
        f"> [!info] Gerado em {HOJE} por `_scripts/gerar-acervo.py` a partir de `{origem}`.\n"
        f"> Não edite esta nota — edite a fonte e regenere.\n\n"
    )


def link(nota: str, rotulo: str | None = None) -> str:
    return f"[[{nota}|{rotulo}]]" if rotulo and rotulo != nota else f"[[{nota}]]"


def celula(v) -> str:
    """Escapa `|` e quebras para caber numa célula de tabela markdown."""
    s = "" if v is None else str(v)
    return s.replace("|", "\\|").replace("\n", " ").strip()


def resumo(texto: str, n: int = 240) -> str:
    t = " ".join((texto or "").split())
    return t if len(t) <= n else t[: n - 1].rstrip() + "…"


def blocos_da_fase(readout_block) -> list[str]:
    """Os caminhos que `blocos_do_entregavel` cita — string, lista ou as chaves e valores
    de um mapa (`{orchestrator: brief.como_podemos}` cita `brief.como_podemos`)."""
    if readout_block is None:
        return []
    if isinstance(readout_block, str):
        return [readout_block]
    if isinstance(readout_block, list):
        return [b for b in readout_block if isinstance(b, str)]
    if isinstance(readout_block, dict):
        out: list[str] = []
        for k, val in readout_block.items():
            if isinstance(val, str):
                out.append(val)
            elif isinstance(val, list):
                out.extend(x for x in val if isinstance(x, str))
            elif isinstance(k, str):
                out.append(k)
        return out
    return []


def nome_nota_fase(squad_slug: str, fase_slug: str) -> str:
    return f"{squad_slug}--{fase_slug}"


def nome_nota_recorte(dossie: str, slice_: str) -> str:
    return f"{dossie}--{slice_}"


def nome_nota_artefato(path: str) -> str:
    return os.path.basename(path)


# ── Canvas (formato JSON Canvas do Obsidian) ─────────────────────────────────


class Canvas:
    W, H = 300, 110

    def __init__(self) -> None:
        self.nodes: list[dict] = []
        self.edges: list[dict] = []
        self._n = 0

    def _id(self) -> str:
        self._n += 1
        return f"n{self._n:04d}"

    def file(self, rel: str, x: int, y: int, w: int | None = None, h: int | None = None, color: str | None = None) -> str:
        i = self._id()
        d = {"id": i, "type": "file", "file": rel.replace("\\", "/"), "x": x, "y": y, "width": w or self.W, "height": h or self.H}
        if color:
            d["color"] = color
        self.nodes.append(d)
        return i

    def text(self, texto: str, x: int, y: int, w: int = 300, h: int = 90, color: str | None = None) -> str:
        i = self._id()
        d = {"id": i, "type": "text", "text": texto, "x": x, "y": y, "width": w, "height": h}
        if color:
            d["color"] = color
        self.nodes.append(d)
        return i

    def group(self, label: str, x: int, y: int, w: int, h: int, color: str | None = None) -> str:
        i = self._id()
        d = {"id": i, "type": "group", "label": label, "x": x, "y": y, "width": w, "height": h}
        if color:
            d["color"] = color
        self.nodes.append(d)
        return i

    def edge(self, a: str, b: str, label: str = "", from_side: str = "right", to_side: str = "left", color: str | None = None) -> None:
        d = {"id": self._id(), "fromNode": a, "fromSide": from_side, "toNode": b, "toSide": to_side}
        if label:
            d["label"] = label
        if color:
            d["color"] = color
        self.edges.append(d)

    def salvar(self, rel: str) -> None:
        escrever(rel, json.dumps({"nodes": self.nodes, "edges": self.edges}, ensure_ascii=False, indent=1))


# Cores do canvas: 1 vermelho · 2 laranja · 3 amarelo · 4 verde · 5 ciano · 6 roxo
COR = {"squad": "6", "fase": "5", "agente": "4", "metodo": "3", "dossie": "2", "artefato": "1", "recorte": "2"}


# ── Geração ──────────────────────────────────────────────────────────────────


def main() -> None:
    g = load_corpus(CREW_DATA, SQUADS_DIR)
    contagens = g.counts()

    limpar(ACERVO)
    limpar(CANVAS_GERADOS)

    agente = {a.slug: a for a in g.agents}
    metodo = {m.slug: m for m in g.methods}
    dossie = {d.slug: d for d in g.dossiers}
    artefato = {v.path: v for v in g.visual_artifacts}
    squad = {s.slug: s for s in g.squads}
    modulo_doc = {m.slug: m for m in g.modulos}
    # `readout-x.layout.json` ao lado de cada template: quais módulos compõem a forma.
    layout_de: dict[str, dict] = {}
    for v in g.visual_artifacts:
        if v.category != "readout":
            continue
        caminho_layout = os.path.join(CREW_DATA, *v.path.replace(".html", ".layout.json").split("/"))
        if os.path.exists(caminho_layout):
            with open(caminho_layout, encoding="utf-8") as f:
                layout_de[v.path] = json.load(f)
    usado_em: dict[str, list] = defaultdict(list)
    for path, layout in layout_de.items():
        for slug_m in layout.get("modulos", []):
            usado_em[slug_m].append(path)
        # Os componentes dos slides (21/09) ficam fora de `modulos`, e ainda assim
        # são "usados" pelo template: sem isto a nota do bloco diria "ninguém".
        for slide in (layout.get("apresentacao") or {}).get("slides", []):
            for slug_m in slide.get("modulos", []):
                if path not in usado_em[slug_m]:
                    usado_em[slug_m].append(path)

    fases_por_squad: dict[str, list] = defaultdict(list)
    for p in g.squad_phases:
        fases_por_squad[p.squad_slug].append(p)
    for lst in fases_por_squad.values():
        lst.sort(key=lambda p: p.ordinal)

    elenco_por_squad: dict[str, list] = defaultdict(list)
    for m in g.squad_members:
        elenco_por_squad[m.squad_slug].append(m)
    for lst in elenco_por_squad.values():
        lst.sort(key=lambda m: m.ordinal)

    metodos_do_agente: dict[str, list] = defaultdict(list)
    for b in g.agent_methods:
        metodos_do_agente[b.agent_slug].append(b)
    dossies_do_agente: dict[str, list] = defaultdict(list)
    for b in g.agent_dossiers:
        dossies_do_agente[b.agent_slug].append(b)
    tensoes_do_agente: dict[str, list] = defaultdict(list)
    for t in g.agent_tensions:
        tensoes_do_agente[t.agent_slug].append(t.tension_slug)

    agentes_do_metodo: dict[str, list] = defaultdict(list)
    for b in g.agent_methods:
        agentes_do_metodo[b.method_slug].append(b)
    agentes_do_dossie: dict[str, list] = defaultdict(list)
    for b in g.agent_dossiers:
        agentes_do_dossie[b.dossier_slug].append(b)

    recortes_do_dossie: dict[str, list] = defaultdict(list)
    for s in g.dossier_slices:
        recortes_do_dossie[s.dossier_slug].append(s)
    for lst in recortes_do_dossie.values():
        lst.sort(key=lambda s: s.ordinal)
    recorte_por_arquivo = {(s.dossier_slug, s.filename): s for s in g.dossier_slices}

    # ── a chain de herança dos módulos: quem gera, quem traz, quem escolhe, quem alimenta
    geradores_do_modulo: dict[str, list[str]] = defaultdict(list)
    for m in g.methods:
        for x in m.gera:
            geradores_do_modulo[x].append(m.slug)

    def caminhos_do_modulo(m) -> list[str]:
        """Os caminhos do contrato que o módulo possui: `decisao.matriz` quando a seção é
        um mapa com subchaves, `conceitos` quando é a seção inteira."""
        secoes = [k for k in m.contrato if not k.startswith("_")]
        sub = [
            f"{k}.{sk}" for k, v in m.contrato.items()
            if not k.startswith("_") and isinstance(v, dict) for sk in v
        ]
        return sub or secoes

    def modulos_do_bloco(bloco: str, escolhidos: list[str]) -> list[str]:
        """Os módulos ESCOLHIDOS cujo contrato possui o caminho que o bloco nomeia. Um bloco
        que é slug de módulo resolve nele mesmo; `conceitos[].score` resolve pela raiz."""
        if bloco in modulo_doc:
            return [bloco]
        raiz = bloco.split("[")[0]
        achados: list[str] = []
        for slug in escolhidos:
            m = modulo_doc.get(slug)
            if not m:
                continue
            for cam in caminhos_do_modulo(m):
                if cam == raiz or cam.startswith(raiz + ".") or raiz.startswith(cam + "."):
                    achados.append(slug)
                    break
        return achados

    def quem_traz(s_) -> dict[str, list[tuple[str, str]]]:
        """módulo → [(agente, método)] para o elenco do squad mais o sintetizador."""
        mesa = [m.agent for m in elenco_por_squad[s_.slug]]
        if s_.synthesizer and s_.synthesizer not in mesa:
            mesa.append(s_.synthesizer)
        traz: dict[str, list[tuple[str, str]]] = defaultdict(list)
        for a in mesa:
            for b in metodos_do_agente[a]:
                for x in (metodo[b.method_slug].gera if b.method_slug in metodo else []):
                    if (a, b.method_slug) not in traz[x]:
                        traz[x].append((a, b.method_slug))
        return traz

    escolhido_por: dict[str, list[str]] = defaultdict(list)
    alimentado_por: dict[str, list[tuple[str, str]]] = defaultdict(list)
    for s_ in g.squads:
        for x in s_.deliverable_modules:
            escolhido_por[x].append(s_.slug)
        for p_ in fases_por_squad[s_.slug]:
            for bloco in blocos_da_fase(p_.readout_block):
                for x in modulos_do_bloco(bloco, list(s_.deliverable_modules)):
                    if (s_.slug, p_.slug) not in alimentado_por[x]:
                        alimentado_por[x].append((s_.slug, p_.slug))

    ORIGEM_LABEL = {"metodo": "método", "orquestrador": "orquestrador", "sistema": "sistema"}

    # inversos: onde cada agente senta / sintetiza / participa
    senta_em: dict[str, list] = defaultdict(list)
    for m in g.squad_members:
        senta_em[m.agent].append(m)
    sintetiza_em: dict[str, list] = defaultdict(list)
    for s in g.squads:
        if s.synthesizer:
            sintetiza_em[s.synthesizer].append(s.slug)

    def participantes_resolvidos(p) -> list[str]:
        out: list[str] = []
        elenco = [m.agent for m in elenco_por_squad[p.squad_slug]]
        for x in p.participants:
            if x == "todos":
                out.extend(elenco)
            elif x == "sintetizador":
                s = squad[p.squad_slug].synthesizer
                if s:
                    out.append(s)
            else:
                out.append(x)
        # preserva ordem, remove duplicata
        vis, res = set(), []
        for a in out:
            if a not in vis:
                vis.add(a)
                res.append(a)
        return res

    participa_de: dict[str, list] = defaultdict(list)
    for p in g.squad_phases:
        for a in participantes_resolvidos(p):
            participa_de[a].append(p)

    rubrica_de: dict[str, list] = defaultdict(list)
    template_de: dict[str, list] = defaultdict(list)
    for s in g.squads:
        r = (s.verification or {}).get("rubrica")
        if r:
            rubrica_de[r].append(s.slug)
        if s.deliverable_template:
            template_de[s.deliverable_template].append(s.slug)
    artefato_de_metodo: dict[str, list] = defaultdict(list)
    for m in g.methods:
        if m.visual_artifact_path:
            artefato_de_metodo[m.visual_artifact_path].append(m.slug)

    # ── squads ───────────────────────────────────────────────────────────────
    for s in g.squads:
        fases = fases_por_squad[s.slug]
        elenco = elenco_por_squad[s.slug]
        ver = s.verification or {}
        linhas = [
            fm(
                tipo="squad",
                tags=["acervo/squad", f"ciclo/{s.lifecycle}"],
                aliases=[s.name],
                slug=s.slug,
                ciclo_de_vida=s.lifecycle,
                estado_de_validacao=s.validation_state,
                ambito=s.scope,
                idioma=s.language,
                fases=len(fases),
                assentos=len(elenco),
                fonte=s.source_path,
            ),
            f"# {s.name}\n\n",
            aviso_gerado(s.source_path),
            f"**Squad** `{s.slug}` · {link('squad', 'o que é um squad')} · ciclo de vida **{s.lifecycle}**"
            + (f" · estado de validação **{s.validation_state}**" if s.validation_state else "")
            + (f" · âmbito **{s.scope}**" if s.scope else "")
            + (f" · copiado de `{s.copied_from}`" if s.copied_from else "")
            + "\n",
        ]
        if s.description:
            linhas.append(f"> {s.description.strip()}\n\n")

        linhas.append("## Processo\n\n")
        linhas.append("```mermaid\nflowchart LR\n")
        for i, p in enumerate(fases):
            fam = familia(p.primitive)
            forma = FAMILIA_LABEL.get(fam, p.primitive)
            linhas.append(f'  f{i}["{i + 1}. {p.name}<br/><i>{forma}</i>"]\n')
        for i in range(len(fases) - 1):
            linhas.append(f"  f{i} --> f{i + 1}\n")
        linhas.append("```\n\n")
        linhas.append("| # | Fase | Forma de interação | Quem participa | Pausa | Consolidação | Artefato |\n|---|---|---|---|---|---|---|\n")
        for i, p in enumerate(fases):
            quem = ", ".join(link(a, agente[a].name if a in agente else a) for a in participantes_resolvidos(p)) or "só o orquestrador"
            pausa = "**Manual** (intervenção humana)" if p.participation == "gate" else "Auto"
            linhas.append(
                f"| {i + 1} | {link(nome_nota_fase(s.slug, p.slug), p.name)} | {forma_label(p.primitive)} | {quem} | {pausa} | {p.consolidate} | `{p.artifact or ''}` |\n"
            )

        linhas.append("\n## Elenco\n")
        linhas.append(f"Orquestrador: **{s.orchestrator_title}**" + (f" · sintetizador: {link(s.synthesizer, agente[s.synthesizer].name)}" if s.synthesizer and s.synthesizer in agente else "") + "\n\n")
        linhas.append("| Assento | Especialista | Tipo | Dossiê | Motor | Sustentação |\n|---|---|---|---|---|---|\n")
        for m in elenco:
            a = agente.get(m.agent)
            linhas.append(
                f"| {m.ordinal + 1} | {link(m.agent, a.name if a else m.agent)} | {ARCHETYPE_LABEL.get(a.archetype, a.archetype) if a else ''} | "
                f"{link(m.dossier) if m.dossier else '—'} | `{m.model}` |" if m.model else
                f"| {m.ordinal + 1} | {link(m.agent, a.name if a else m.agent)} | {ARCHETYPE_LABEL.get(a.archetype, a.archetype) if a else ''} | "
                f"{link(m.dossier) if m.dossier else '—'} | — |"
            )
            linhas[-1] += f" {m.sustain or '—'} |\n"

        linhas.append("\n## Entregável e verificação\n")
        if s.deliverable_template:
            linhas.append(f"- Template do entregável: {link(nome_nota_artefato(s.deliverable_template))}\n")
        else:
            linhas.append("- Template do entregável: — (cai no markdown)\n")
        escolhidos = list(s.deliverable_modules)
        if escolhidos:
            traz = quem_traz(s)
            layout_mods = list((layout_de.get(s.deliverable_template) or {}).get("modulos", []))
            linhas.append(
                f"- Módulos escolhidos (`entregavel.modulos`): **{len(escolhidos)}**"
                + (" · a lista do layout da forma" if escolhidos == layout_mods else " · difere do layout da forma")
                + f" · {link('modulo', 'o que é um módulo')}\n"
            )
            nao_escolhidos = sorted(x for x in traz if x not in escolhidos)
            if nao_escolhidos:
                linhas.append("- O elenco traz e o squad NÃO escolheu: " + ", ".join(link(f"modulo--{x}", modulo_doc[x].nome) if x in modulo_doc else f"`{x}`" for x in nao_escolhidos) + "\n")
            linhas.append("\n| # | Módulo | Origem | Chega pelo | Fase que o alimenta (`blocos_do_entregavel`) |\n|---|---|---|---|---|\n")
            for i, x in enumerate(escolhidos):
                md = modulo_doc.get(x)
                if md is None:
                    linhas.append(f"| {i + 1} | `{x}` | ? | — | — |\n")
                    continue
                if md.origem == "metodo":
                    chega = "; ".join(
                        f"{link(a, agente[a].name if a in agente else a)} · {link(me, metodo[me].name if me in metodo else me)}"
                        for a, me in traz.get(x, [])
                    ) or "**ninguém do elenco** (inalcançável)"
                elif md.origem == "orquestrador":
                    chega = "a síntese do orquestrador"
                else:
                    chega = "a mecânica da fase ou do motor, sem repertório" + (" · modos " + ", ".join(f"`{x}`" for x in md.modes) if md.modes else "")
                fases_x = [f for sq, f in alimentado_por.get(x, []) if sq == s.slug]
                fase_txt = ", ".join(link(nome_nota_fase(s.slug, f), next((q.name for q in fases if q.slug == f), f)) for f in fases_x) or "— (ninguém declara; o mapa medido responde)"
                linhas.append(f"| {i + 1} | {link(f'modulo--{x}', md.nome)} | {ORIGEM_LABEL.get(md.origem, md.origem)} | {chega} | {fase_txt} |\n")
            linhas.append("\n")
        if ver:
            rub = ver.get("rubrica")
            linhas.append(
                f"- Verificação: **{'ativa' if ver.get('ativa') else 'desligada'}**"
                + (f" · rubrica {link(rub)}" if rub else " · sem rubrica (6 dimensões canônicas)")
                + f" · amostras {ver.get('amostras', 1)} · ancoragem {'sim' if ver.get('ancoragem', True) else 'não'}"
                + (f" · juiz `{ver.get('juiz')}`" if ver.get("juiz") else " · juiz herda o provider da síntese")
                + "\n"
            )
        else:
            linhas.append("- Verificação: bloco ausente (sem gate — o motor pula o passo)\n")

        linhas.append("\n## Contexto\n")
        if s.context_common:
            linhas.append(f"**Comum** (vai a todos):\n\n> {resumo(s.context_common, 600)}\n\n")
        if s.context_strategic:
            linhas.append(f"**Estratégico** (só o orquestrador):\n\n> {resumo(s.context_strategic, 600)}\n\n")
        if s.posture:
            linhas.append("**Postura** (sempre ativa no orquestrador):\n\n")
            for it in s.posture:
                linhas.append(f"- {resumo(it, 300)}\n")

        linhas.append(f"\n## Ver também\n\n- Canvas desta chain: [[canvas/gerados/squad--{s.slug}.canvas|squad--{s.slug}]]\n- {link('01-autoria', 'A chain de autoria')} · {link('chaves-do-squad', 'As chaves do squad')}\n")
        escrever(f"40-acervo/squads/{s.slug}.md", "".join(linhas))

        # canvas por squad
        c = Canvas()
        x0, y0 = 0, 0
        n_sq = c.file(f"40-acervo/squads/{s.slug}.md", x0, y0, 360, 120, COR["squad"])
        gx = 460
        c.group("Processo", gx - 30, y0 - 60, max(1, len(fases)) * 340 + 40, 260, COR["fase"])
        ids_fase = []
        for i, p in enumerate(fases):
            nid = c.file(f"40-acervo/fases/{nome_nota_fase(s.slug, p.slug)}.md", gx + i * 340, y0, 300, 120, COR["fase"])
            ids_fase.append(nid)
            if i == 0:
                c.edge(n_sq, nid, "processo")
            else:
                c.edge(ids_fase[i - 1], nid)
        gy = 320
        c.group("Elenco", gx - 30, gy - 60, max(1, len(elenco)) * 340 + 40, 260, COR["agente"])
        ids_ag = {}
        for i, m in enumerate(elenco):
            nid = c.file(f"40-acervo/agentes/{m.agent}.md", gx + i * 340, gy, 300, 120, COR["agente"])
            ids_ag[m.agent] = nid
            c.edge(n_sq, nid, f"assento {m.ordinal + 1}", "bottom", "top")
        if s.synthesizer and s.synthesizer not in ids_ag:
            nid = c.file(f"40-acervo/agentes/{s.synthesizer}.md", gx + len(elenco) * 340, gy, 300, 120, COR["agente"])
            ids_ag[s.synthesizer] = nid
            c.edge(n_sq, nid, "sintetizador", "bottom", "top")
        for i, p in enumerate(fases):
            for a in participantes_resolvidos(p):
                if a in ids_ag:
                    c.edge(ids_fase[i], ids_ag[a], "", "bottom", "top", COR["fase"])
        gy2 = 640
        ids_extra = []
        if s.deliverable_template:
            nid = c.file(f"40-acervo/artefatos/{nome_nota_artefato(s.deliverable_template)}.md", x0, gy2, 360, 110, COR["artefato"])
            c.edge(n_sq, nid, "entregável", "bottom", "top")
            ids_extra.append(nid)
        rub = (s.verification or {}).get("rubrica")
        if rub and rub in metodo:
            nid = c.file(f"40-acervo/metodos/{rub}.md", x0, gy2 + 160, 360, 110, COR["metodo"])
            c.edge(n_sq, nid, "verificação · rubrica", "bottom", "top")
        for m in elenco:
            if m.dossier and m.dossier in dossie and m.agent in ids_ag:
                nid = c.file(f"40-acervo/dossies/{m.dossier}.md", gx + list(ids_ag).index(m.agent) * 340, gy2, 300, 110, COR["dossie"])
                c.edge(ids_ag[m.agent], nid, "dossiê", "bottom", "top")
        escolhidos = [x for x in s.deliverable_modules if x in modulo_doc]
        if escolhidos and ids_extra:
            gy3 = gy2 + 320
            c.group("Entregável · módulos escolhidos (entregavel.modulos)", gx - 30, gy3 - 60, len(escolhidos) * 340 + 40, 240, COR["artefato"])
            ids_mod = {}
            for i, x in enumerate(escolhidos):
                nid = c.file(f"40-acervo/modulos/modulo--{x}.md", gx + i * 340, gy3, 300, 100, COR["artefato"])
                ids_mod[x] = nid
                if i == 0:
                    c.edge(ids_extra[0], nid, "compõe, nesta ordem", "right", "left", COR["artefato"])
                else:
                    c.edge(ids_mod[escolhidos[i - 1]], nid, "", "right", "left", COR["artefato"])
            for i, p in enumerate(fases):
                for bloco in blocos_da_fase(p.readout_block):
                    for x in modulos_do_bloco(bloco, escolhidos):
                        c.edge(ids_fase[i], ids_mod[x], bloco, "bottom", "top", COR["fase"])
        c.salvar(f"canvas/gerados/squad--{s.slug}.canvas")

    # ── fases ────────────────────────────────────────────────────────────────
    for s in g.squads:
        fases = fases_por_squad[s.slug]
        for i, p in enumerate(fases):
            fam = familia(p.primitive)
            ant = fases[i - 1] if i > 0 else None
            prox = fases[i + 1] if i + 1 < len(fases) else None
            quem = participantes_resolvidos(p)
            linhas = [
                fm(
                    tipo="fase",
                    tags=["acervo/fase", f"forma/{fam or 'desconhecida'}"],
                    aliases=[f"{s.name} · {p.name}"],
                    squad=s.slug,
                    ordinal=p.ordinal + 1,
                    primitiva=p.primitive,
                    forma_de_interacao=fam,
                    participacao=p.participation,
                    consolidar=p.consolidate,
                    artefato=p.artifact,
                    fonte=p.source_path,
                ),
                f"# {p.name}\n\n",
                aviso_gerado(p.source_path),
                f"Fase **{i + 1} de {len(fases)}** do squad {link(s.slug, s.name)} · {link('fase', 'o que é uma fase')}\n\n",
                f"{'← ' + link(nome_nota_fase(s.slug, ant.slug), ant.name) if ant else '(primeira fase)'} · "
                f"{link(nome_nota_fase(s.slug, prox.slug), prox.name) + ' →' if prox else '(última fase)'}\n\n",
                "## Forma de interação\n\n",
                f"**{forma_label(p.primitive)}** — família `{fam or '?'}`, slug `{p.primitive}` · {link('forma-de-interacao', 'sobre as formas')}\n\n",
            ]
            if p.variant:
                linhas.append(f"Variante da fase: `{p.variant}`\n\n")
            if p.rounds:
                linhas.append("Rodadas: " + " → ".join(f"`{r}`" for r in p.rounds) + "\n\n")

            linhas.append("## Quem participa\n\n")
            linhas.append(f"Declarado: {', '.join(f'`{x}`' for x in p.participants) or '— (fase do orquestrador)'}\n\n")
            if quem:
                linhas.append("Resolvido para o elenco de hoje:\n\n")
                for a in quem:
                    linhas.append(f"- {link(a, agente[a].name if a in agente else a)}\n")
                linhas.append("\n")
            pausa = "**Manual** — a sessão para depois desta fase e espera você" if p.participation == "gate" else "**Auto** — segue para a próxima"
            linhas.append(f"Pausa: {pausa}" + (f" · checkpoint `{p.checkpoint}`" if p.checkpoint else "") + "\n\n")

            linhas.append("## Tarefa\n\n")
            if p.task:
                linhas.append(f"**Da fase** (vale para quem estiver na mesa):\n\n> {p.task.strip()}\n\n")
            else:
                linhas.append("_Sem `tarefa:` da fase — o motor cai no `tarefa_por_especialista` e depois no genérico da forma._\n\n")
            if p.tasks:
                linhas.append("**Por especialista** (nuance; vence quando existe):\n\n")
                for k, v in p.tasks.items():
                    rot = link(k, agente[k].name) if k in agente else f"`{k}`"
                    linhas.append(f"- {rot}: {resumo(v, 500)}\n")
                linhas.append("\n")

            linhas.append("## Leitura (o que entra no prompt)\n\n")
            linhas.append(f"{link('04-injecao', 'A chain de injeção')} explica o tri-estado de cada chave.\n\n")
            if p.injection:
                linhas.append("| Chave | Valor | Leitura |\n|---|---|---|\n")
                sem = {
                    "dossie": "ausente = todo o dossiê do card · false = nada · N = os N primeiros arquivos",
                    "metodos": "ausente = todos os métodos do card · false = nada · N = os N primeiros",
                    "registro": "ausente/false = só o cabeçalho consolidado · true = cabeçalho + registro na íntegra",
                    "direto": "quantos artefatos recentes entram INTEIROS (os anteriores vão em resumo)",
                    "anterior": "só estas fases compõem o insumo (ausente = todas)",
                    "lente": "estes participantes recebem só a própria lente (true = todos)",
                }
                for k, v in p.injection.items():
                    linhas.append(f"| `{k}` | `{json.dumps(v, ensure_ascii=False)}` | {sem.get(k, '')} |\n")
                linhas.append("\n")
            else:
                linhas.append("_Bloco `leitura:` ausente — tudo o que o card do agente declara entra._\n\n")

            linhas.append("## Contrato (o que fecha a fase)\n\n")
            if p.contract or p.units or p.unit_label or p.units_from or p.budget_words:
                if p.units is not None:
                    linhas.append(f"- Unidades: `{json.dumps(p.units, ensure_ascii=False)}`" + (f" · herdadas de `{p.units_from}`" if p.units_from else " · a fase cria as suas") + "\n")
                if p.unit_label:
                    linhas.append(f"- Rótulo da unidade: `{json.dumps(p.unit_label, ensure_ascii=False)}`\n")
                if p.budget_words:
                    linhas.append(f"- Orçamento: {p.budget_words} palavras (sobrepõe o da forma)\n")
                for k, v in (p.contract or {}).items():
                    if k == "por_unidade":
                        linhas.append(f"- Por unidade: `{json.dumps(v, ensure_ascii=False)}`\n")
                    elif k == "nivel_da_fase":
                        linhas.append(f"- Nível da fase (só o orquestrador escreve): `{json.dumps(v, ensure_ascii=False)}`\n")
                    elif k == "notas":
                        linhas.append("- Notas por campo:\n")
                        for kk, vv in (v or {}).items():
                            linhas.append(f"  - `{kk}`: {resumo(vv, 200)}\n")
                    elif k == "exemplo":
                        linhas.append("- Exemplo colado no contrato:\n\n")
                        if isinstance(v, dict):
                            for kk, vv in v.items():
                                linhas.append(f"  **{kk}**\n\n  ```\n  " + str(vv).strip().replace("\n", "\n  ") + "\n  ```\n\n")
                        else:
                            linhas.append("  ```\n  " + str(v).strip().replace("\n", "\n  ") + "\n  ```\n\n")
                linhas.append("\n")
            else:
                linhas.append("_Sem contrato declarado._\n\n")

            linhas.append("## Saída\n\n")
            linhas.append(f"- Consolidação: **{p.consolidate}** — {CONSOLIDAR_LABEL.get(p.consolidate, '')}\n")
            if p.artifact:
                linhas.append(f"- Artefato (o trilho): `{p.artifact}`\n")
            if p.readout_block:
                linhas.append(f"- Blocos do entregável que esta fase alimenta: `{json.dumps(p.readout_block, ensure_ascii=False)}`\n")
                escolhidos_s = list(s.deliverable_modules)
                for bloco in blocos_da_fase(p.readout_block):
                    mods = modulos_do_bloco(bloco, escolhidos_s)
                    linhas.append(
                        f"  - `{bloco}` → "
                        + (", ".join(link(f"modulo--{x}", modulo_doc[x].nome) for x in mods) if mods else "nenhum módulo escolhido possui este caminho")
                        + "\n"
                    )
            if p.slots:
                linhas.append(f"- Slots: `{json.dumps(p.slots, ensure_ascii=False)}`\n")
            if p.copied_from:
                linhas.append(f"- Linhagem: copiada de `{p.copied_from}`\n")
            if p.rationale:
                linhas.append("\n## Justificativas por campo\n\n")
                for k, v in p.rationale.items():
                    linhas.append(f"- `{k}`: {v}\n")
            escrever(f"40-acervo/fases/{nome_nota_fase(s.slug, p.slug)}.md", "".join(linhas))

    # ── agentes ──────────────────────────────────────────────────────────────
    for a in g.agents:
        ms = sorted(metodos_do_agente[a.slug], key=lambda b: b.ordinal)
        ds = sorted(dossies_do_agente[a.slug], key=lambda b: b.ordinal)
        ts = tensoes_do_agente[a.slug]
        linhas = [
            fm(
                tipo="agente",
                tags=["acervo/agente", f"tipo/{a.archetype}"],
                aliases=[a.name],
                slug=a.slug,
                archetype=a.archetype,
                metodos=len(ms),
                dossies=len(ds),
                tensoes=len(ts),
                fonte=a.source_path,
            ),
            f"# {a.name}\n\n",
            aviso_gerado(a.source_path),
            f"**Agente** `{a.slug}` · tipo **{ARCHETYPE_LABEL.get(a.archetype, a.archetype)}** (`{a.archetype}`) · {link('agente', 'o que é um agente')}\n",
        ]
        if a.model:
            linhas.append(f"· motor padrão do card `{a.model}` (o assento pode sobrepor)\n")
        linhas.append("\n")
        if a.description:
            linhas.append(f"> {a.description.strip()}\n\n")
        linhas.append("A lente e a persona vivem no corpo do card — abra a fonte. Elas viram o system prompt do spawn e não são copiadas para cá.\n\n")

        linhas.append("## Repertório\n\n")
        linhas.append(f"{link('02-repertorio', 'A chain de repertório')}\n\n")
        linhas.append(f"### Métodos ({len(ms)})\n\n")
        if ms:
            linhas.append("| # | Método | Para quê | Modos |\n|---|---|---|---|\n")
            for b in ms:
                modos = ", ".join(MODO_LABEL.get(m, m) for m in b.modes)
                linhas.append(f"| {b.ordinal + 1} | {link(b.method_slug, metodo[b.method_slug].name if b.method_slug in metodo else b.method_slug)} | {celula(b.purpose)} | {modos} |\n")
        else:
            linhas.append("_Sem métodos (`methods: false` no card — ausência legítima nos stakeholders)._\n")
        linhas.append(f"\n### Dossiês ({len(ds)} linhas)\n\n")
        if ds:
            linhas.append("| # | Dossiê | Recortes | Para quê |\n|---|---|---|---|\n")
            for b in ds:
                recs = []
                for f_ in b.files:
                    sl = recorte_por_arquivo.get((b.dossier_slug, f_))
                    recs.append(link(nome_nota_recorte(b.dossier_slug, sl.slice), sl.slice) if sl else f"`{f_}`")
                linhas.append(f"| {b.ordinal + 1} | {link(b.dossier_slug)} | {', '.join(recs) or '(todos)'} | {celula(b.purpose)} |\n")
        else:
            linhas.append("_Sem dossiês._\n")

        linhas.append(f"\n## Tensões ({len(ts)})\n\n")
        if ts:
            for t in ts:
                linhas.append(f"- ↔ {link(t, agente[t].name if t in agente else t)}\n")
        else:
            linhas.append("_Nenhuma declarada._\n")

        linhas.append("\n## Onde senta\n\n")
        if senta_em[a.slug]:
            linhas.append("| Squad | Assento | Dossiê | Motor | Sustentação |\n|---|---|---|---|---|\n")
            for m in senta_em[a.slug]:
                linhas.append(f"| {link(m.squad_slug, squad[m.squad_slug].name)} | {m.ordinal + 1} | {link(m.dossier) if m.dossier else '—'} | {('`' + m.model + '`') if m.model else '—'} | {m.sustain or '—'} |\n")
        else:
            linhas.append("_Em nenhum elenco hoje._\n")
        if sintetiza_em[a.slug]:
            linhas.append("\nSintetizador de: " + ", ".join(link(x, squad[x].name) for x in sintetiza_em[a.slug]) + "\n")
        if participa_de[a.slug]:
            linhas.append("\n## Fases em que participa\n\n")
            for p in sorted(participa_de[a.slug], key=lambda p: (p.squad_slug, p.ordinal)):
                linhas.append(f"- {link(nome_nota_fase(p.squad_slug, p.slug), p.name)} ({squad[p.squad_slug].name}) — {forma_label(p.primitive)}\n")
        escrever(f"40-acervo/agentes/{a.slug}.md", "".join(linhas))

    # ── métodos ──────────────────────────────────────────────────────────────
    for m in g.methods:
        usos = sorted(agentes_do_metodo[m.slug], key=lambda b: b.agent_slug)
        idx = g.method_index.get(m.slug, {})
        linhas = [
            fm(
                tipo="metodo",
                tags=["acervo/metodo", f"kind/{m.kind}"] + [f"modo/{x}" for x in m.modes],
                aliases=[m.name] if m.name != m.slug else None,
                slug=m.slug,
                kind=m.kind,
                modos=m.modes,
                usado_por=len(usos),
                fonte=m.source_path,
            ),
            f"# {m.name}\n\n",
            aviso_gerado(m.source_path),
            f"**Método** `{m.slug}` · kind **{m.kind}** · modos: {', '.join(MODO_LABEL.get(x, x) for x in m.modes) or '—'} · {link('metodo', 'o que é um método')}\n\n",
        ]
        if m.description:
            linhas.append(f"> {m.description.strip()}\n\n")
        if m.visual_artifact_path:
            linhas.append(f"Artefato visual: {link(nome_nota_artefato(m.visual_artifact_path))}\n\n")
        if idx and (idx.get("kind") != m.kind or sorted(idx.get("modes", [])) != sorted(m.modes)):
            linhas.append(f"> [!warning] O `methods/INDEX.md` diverge do card: índice diz `{idx}`.\n\n")
        if m.sources:
            # `citacao()` e não `{x}`: desde 21/09 a fonte é `Fonte`, e o f-string cru
            # imprimiria o repr do modelo (`ref='…' localizador=None …`).
            linhas.append("Fontes:\n\n" + "".join(f"- {x.citacao()}\n" for x in m.sources) + "\n")
        if m.gera:
            linhas.append(
                "## Gera (componentes do entregável)\n\n"
                + "".join(
                    f"- {link(f'modulo--{x}', modulo_doc[x].nome) if x in modulo_doc else f'`{x}`'}\n"
                    for x in m.gera
                )
                + "\n"
            )
        if m.validacao_humana:
            # `validacao-humana:` (23/09): o método pede o usuário; o Estúdio sugere o HITL.
            linhas.append(
                "## Validação humana\n\n"
                f"**{m.validacao_humana.grau}** · {m.validacao_humana.motivo or '_sem motivo_'}\n\n"
            )
        linhas.append(f"## Usado por ({len(usos)})\n\n")
        if usos:
            linhas.append("| Agente | Para quê | Modos |\n|---|---|---|\n")
            for b in usos:
                linhas.append(f"| {link(b.agent_slug, agente[b.agent_slug].name)} | {celula(b.purpose)} | {', '.join(MODO_LABEL.get(x, x) for x in b.modes)} |\n")
        else:
            linhas.append("_Nenhum agente o declara no repertório._\n")
        if rubrica_de[m.slug]:
            linhas.append("\nRubrica de verificação de: " + ", ".join(link(x, squad[x].name) for x in rubrica_de[m.slug]) + "\n")
        if m.body:
            linhas.append("\n## Card\n\n" + m.body.strip() + "\n")
        escrever(f"40-acervo/metodos/{m.slug}.md", "".join(linhas))

    # ── dossiês e recortes ───────────────────────────────────────────────────
    for d in g.dossiers:
        recs = recortes_do_dossie[d.slug]
        usos = agentes_do_dossie[d.slug]
        linhas = [
            fm(tipo="dossie", tags=["acervo/dossie"], aliases=[d.name] if d.name != d.slug else None, slug=d.slug, recortes=len(recs), fonte=d.source_path),
            f"# {d.name}\n\n",
            aviso_gerado(d.source_path),
            f"**Dossiê** `{d.slug}` · {len(recs)} recortes · {link('dossie', 'o que é um dossiê')}\n\n",
        ]
        if d.description:
            linhas.append(f"> {d.description.strip()}\n\n")
        linhas.append("## Recortes\n\n")
        for sl in recs:
            linhas.append(f"{sl.ordinal + 1}. {link(nome_nota_recorte(d.slug, sl.slice), sl.slice)} — `{sl.filename}`\n")
        linhas.append(f"\n## Usado por ({len({b.agent_slug for b in usos})} agentes)\n\n")
        for b in sorted(usos, key=lambda b: (b.agent_slug, b.ordinal)):
            linhas.append(f"- {link(b.agent_slug, agente[b.agent_slug].name)} — {celula(b.purpose)}" + (f" · arquivos: {', '.join('`' + x + '`' for x in b.files)}" if b.files else "") + "\n")
        linhas.append("\nAncorado como dossiê de assento em: " + (", ".join(f"{link(m.squad_slug, squad[m.squad_slug].name)} ({link(m.agent, agente[m.agent].name)})" for m in g.squad_members if m.dossier == d.slug) or "—") + "\n")
        if d.index_body:
            linhas.append("\n## INDEX\n\n" + d.index_body.strip() + "\n")
        escrever(f"40-acervo/dossies/{d.slug}.md", "".join(linhas))

        for sl in recs:
            leitores = [b for b in usos if sl.filename in b.files]
            linhas = [
                fm(tipo="recorte", tags=["acervo/recorte"], dossie=d.slug, slice=sl.slice, arquivo=sl.filename, ordinal=sl.ordinal + 1),
                f"# {sl.slice}\n\n",
                aviso_gerado(f"{d.source_path} / {sl.filename}"),
                f"**Recorte** do dossiê {link(d.slug, d.name)} · arquivo `{sl.filename}` · {link('recorte', 'o que é um recorte')}\n\n",
            ]
            if sl.sources:
                linhas.append(
                    "Fontes:\n\n" + "".join(f"- {x.citacao()}\n" for x in sl.sources) + "\n"
                )
            linhas.append("## Lido por\n\n")
            if leitores:
                for b in leitores:
                    linhas.append(f"- {link(b.agent_slug, agente[b.agent_slug].name)} — {celula(b.purpose)}\n")
            else:
                linhas.append("_Nenhum agente aponta este arquivo explicitamente (entra quando a linha do repertório não lista arquivos)._\n")
            if sl.body:
                linhas.append("\n## Conteúdo\n\n" + sl.body.strip() + "\n")
            escrever(f"40-acervo/recortes/{nome_nota_recorte(d.slug, sl.slice)}.md", "".join(linhas))

    # ── artefatos visuais ────────────────────────────────────────────────────
    for v in g.visual_artifacts:
        nome = nome_nota_artefato(v.path)
        linhas = [
            fm(tipo="artefato", tags=["acervo/artefato", f"categoria/{v.category}"], path=v.path, categoria=v.category, tem_contrato_json=bool(v.context_schema), fonte=v.source_path),
            f"# {nome}\n\n",
            aviso_gerado(v.source_path),
            f"**Artefato visual** `{v.path}` · categoria **{v.category}** · {link('entregavel', 'o que é um entregável')}\n\n",
        ]
        if v.category == "readout":
            usos_t = template_de[v.path]
            nat = NATIVO_DO_FRONT.get(nome)
            linhas.append("Template do entregável de: " + (", ".join(link(x, squad[x].name) for x in usos_t) or "**ninguém** — órfão da geração Receita") + "\n\n")
            linhas.append(("Tem contrato JSON (`.context.json`) — a síntese é estruturada contra ele, e é esse JSON (`Deliverable.data`) que o front lê.\n\n" if v.context_schema else "Sem contrato JSON.\n\n"))
            if nat:
                linhas.append(f"No front: forma `{nat[0]}` → layout `{nat[1]}` sobre o registro de {link('modulo', 'módulos')}. O HTML deste template é gerado a cada sessão e **não aparece na tela** — é fallback (`<iframe srcDoc>`) para sessão antiga ou forma desconhecida.\n")
            else:
                linhas.append("No front: **sem layout nativo** — uma sessão com este template cairia no `<iframe srcDoc>` do HTML.\n")
            layout = layout_de.get(v.path)
            if layout:
                linhas.append("\n## Layout (`" + os.path.basename(v.path).replace(".html", ".layout.json") + "`)\n\n")
                linhas.append("O exemplo da síntese é MONTADO destes módulos, nesta ordem (`deliverable._exemplo_montado`); o `.context.json` é o gêmeo conferido.\n\n")
                for aba in layout.get("abas", []):
                    itens = []
                    for it in aba.get("modulos", []):
                        grupo = it if isinstance(it, list) else [it]
                        rotulos = " · ".join(link(f"modulo--{x}", modulo_doc[x].nome) if x in modulo_doc else x for x in grupo)
                        itens.append(f"({rotulos})" if isinstance(it, list) else rotulos)
                    linhas.append(f"- **{aba.get('rotulo')}**: " + " → ".join(itens) + "\n")
                cab = layout.get("cabecalho")
                if cab:
                    linhas.append(f"- cabeçalho: {link(f"modulo--{cab}", modulo_doc[cab].nome) if cab in modulo_doc else cab}\n")
                slides = (layout.get("apresentacao") or {}).get("slides", [])
                if slides:
                    linhas.append("\n## Apresentação (`apresentacao.slides`, 21/09)\n\n")
                    linhas.append("Os slides da apresentação do entregável, gerada sob demanda (`estruturar_apresentacao`). Um slide é um CONJUNTO de componentes, como uma aba: o bloco de apresentação (o texto adaptado, que só existe no slide) mais os módulos deste template que ele reaproveita. Os blocos ficam fora de `modulos` porque o exemplo do documento fatia toda chave de topo em fragmento da síntese. Ver " + link("entregavel", "entregável") + ".\n\n")
                    for slide in slides:
                        itens = " → ".join(
                            link(f"modulo--{x}", modulo_doc[x].nome) if x in modulo_doc else x
                            for x in slide.get("modulos", [])
                        )
                        linhas.append(f"- **{slide.get('rotulo')}**: {itens}\n")
            if not usos_t and not nat:
                linhas.append("\n> [!warning] Órfão dos dois lados: nenhum squad o referencia e o front não o reconhece. Candidato a `_arquivo/`, ou a nascer de novo com squad + componente.\n")
        elif v.category == "method":
            linhas.append("Artefato de: " + ", ".join(link(x, metodo[x].name) for x in artefato_de_metodo[v.path]) + "\n")
        else:
            linhas.append("Partial do Jinja — compartilhado pelos readouts.\n")
        linhas.append(f"\nTamanho do HTML: {len(v.html)} chars.\n")
        escrever(f"40-acervo/artefatos/{nome}.md", "".join(linhas))

    # ── módulos do entregável ────────────────────────────────────────────────
    for m in g.modulos:
        secoes = [k for k in m.contrato if not k.startswith("_")]
        subchaves = [
            f"{k}.{sk}" for k, v in m.contrato.items()
            if not k.startswith("_") and isinstance(v, dict) for sk in v
        ]
        linhas = [
            fm(tipo="modulo", tags=["acervo/modulo", f"origem/{m.origem}"], slug=m.slug, componente=m.componente, origem=m.origem, modes=m.modes, requer=m.requer, fonte=m.source_path),
            f"# {m.nome}\n\n",
            aviso_gerado(m.source_path),
            f"**Módulo do entregável** `{m.slug}` · origem **{ORIGEM_LABEL.get(m.origem, m.origem)}** · {link('modulo', 'o que é um módulo')}\n\n",
            (m.descricao + "\n\n") if m.descricao else "",
            "| | |\n|---|---|\n",
            f"| componente (registro do front) | `{m.componente}` |\n",
            f"| modos em que o dado nasce | {', '.join(f'`{x}`' for x in m.modes) or '—'} |\n",
            f"| requer | {', '.join(link(f"modulo--{x}", modulo_doc[x].nome) for x in m.requer if x in modulo_doc) or '—'} |\n",
            f"| contrato | {', '.join(f'`{x}`' for x in (subchaves or secoes)) or 'vazio (segunda leitura ou dado do sistema)'} |\n",
            "| em uso por | " + (", ".join(link(nome_nota_artefato(x)) for x in usado_em[m.slug]) or "**ninguém**") + " |\n",
        ]
        regras = [r for r in m.contrato.get("_regras", []) if isinstance(r, dict)]
        if regras:
            linhas.append("| regras declaradas | " + ", ".join(
                f"`{r.get('regra')}` em `{r.get('caminho')}`" + (f" (dente {r['dente']})" if r.get('dente') else " (aviso)")
                for r in regras
            ) + " |\n")
        if m.reconcilia:
            linhas.append("| reconcilia (em Python) | " + ", ".join(f"`{x}`" for x in m.reconcilia) + " |\n")
        if escolhido_por.get(m.slug):
            linhas.append("| escolhido por (`entregavel.modulos`) | " + ", ".join(link(x, squad[x].name) for x in escolhido_por[m.slug]) + " |\n")
        if alimentado_por.get(m.slug):
            linhas.append("| alimentado por (`blocos_do_entregavel`) | " + ", ".join(link(nome_nota_fase(sq, f), f"{squad[sq].name} · {f}") for sq, f in alimentado_por[m.slug]) + " |\n")
        dependentes = [o.slug for o in g.modulos if m.slug in o.requer]
        if dependentes:
            linhas.append("| requerido por | " + ", ".join(link(f"modulo--{x}", modulo_doc[x].nome) for x in dependentes) + " |\n")
        if m.origem == "metodo":
            geradores = [x.slug for x in g.methods if m.slug in x.gera]
            linhas.append("| gerado por (`gera:` do método) | " + (", ".join(link(x, metodo[x].name) for x in geradores) or "**nenhum método** — inalcançável para qualquer squad") + " |\n")
        if m.contrato:
            linhas.append("\n## Contrato\n\n```json\n" + json.dumps(m.contrato, ensure_ascii=False, indent=2) + "\n```\n")
        escrever(f"40-acervo/modulos/modulo--{m.slug}.md", "".join(linhas))

    # ── canvas do repertório completo ────────────────────────────────────────
    c = Canvas()
    col_ag, col_me, col_re = 0, 900, 1800
    c.group("Agentes", col_ag - 40, -80, 420, len(g.agents) * 140 + 100, COR["agente"])
    c.group("Métodos", col_me - 40, -80, 420, len(g.methods) * 140 + 100, COR["metodo"])
    c.group("Recortes de dossiê", col_re - 40, -80, 420, len(g.dossier_slices) * 140 + 100, COR["recorte"])
    id_ag = {a.slug: c.file(f"40-acervo/agentes/{a.slug}.md", col_ag, i * 140, 340, 100, COR["agente"]) for i, a in enumerate(sorted(g.agents, key=lambda a: (a.archetype, a.slug)))}
    id_me = {m.slug: c.file(f"40-acervo/metodos/{m.slug}.md", col_me, i * 140, 340, 100, COR["metodo"]) for i, m in enumerate(sorted(g.methods, key=lambda m: (m.modes[0] if m.modes else "", m.slug)))}
    id_re = {(s.dossier_slug, s.filename): c.file(f"40-acervo/recortes/{nome_nota_recorte(s.dossier_slug, s.slice)}.md", col_re, i * 140, 340, 100, COR["recorte"]) for i, s in enumerate(g.dossier_slices)}
    for b in g.agent_methods:
        if b.agent_slug in id_ag and b.method_slug in id_me:
            c.edge(id_ag[b.agent_slug], id_me[b.method_slug], "", "right", "left", COR["metodo"])
    for b in g.agent_dossiers:
        for f_ in b.files:
            k = (b.dossier_slug, f_)
            if b.agent_slug in id_ag and k in id_re:
                c.edge(id_ag[b.agent_slug], id_re[k], "", "right", "left", COR["recorte"])
    for t in g.agent_tensions:
        if t.agent_slug in id_ag and t.tension_slug in id_ag and t.agent_slug < t.tension_slug:
            c.edge(id_ag[t.agent_slug], id_ag[t.tension_slug], "tensão", "left", "left", COR["artefato"])
    c.salvar("canvas/gerados/repertorio-completo.canvas")

    # ── canvas do acervo inteiro (squads × agentes) ──────────────────────────
    c = Canvas()
    c.group("Squads", -40, -80, 420, len(g.squads) * 160 + 100, COR["squad"])
    c.group("Agentes", 860, -80, 420, len(g.agents) * 140 + 100, COR["agente"])
    id_sq = {s.slug: c.file(f"40-acervo/squads/{s.slug}.md", 0, i * 160, 340, 110, COR["squad"]) for i, s in enumerate(g.squads)}
    id_ag = {a.slug: c.file(f"40-acervo/agentes/{a.slug}.md", 900, i * 140, 340, 100, COR["agente"]) for i, a in enumerate(sorted(g.agents, key=lambda a: (a.archetype, a.slug)))}
    for m in g.squad_members:
        c.edge(id_sq[m.squad_slug], id_ag[m.agent], "", "right", "left", COR["squad"])
    for s in g.squads:
        if s.synthesizer in id_ag:
            c.edge(id_sq[s.slug], id_ag[s.synthesizer], "sintetiza", "right", "left", COR["fase"])
    c.salvar("canvas/gerados/squads-x-agentes.canvas")

    # ── índice ───────────────────────────────────────────────────────────────
    por_tipo = defaultdict(list)
    for a in g.agents:
        por_tipo[a.archetype].append(a)
    linhas = [
        fm(tipo="indice", tags=["acervo"]),
        "# Acervo — o que existe montado hoje\n\n",
        aviso_gerado("crew_data/"),
        "Contagens do parser (`CorpusGraph.counts()`):\n\n",
        "| Coleção | Quantos |\n|---|---|\n",
    ]
    rot = {
        "squads": "squads", "squad_phases": "fases", "squad_members": "assentos (elenco)", "agents": "agentes",
        "agent_methods": "linhas de repertório: agente → método", "agent_dossiers": "linhas de repertório: agente → recorte(s) de dossiê", "agent_tensions": "tensões agente↔agente",
        "methods": "métodos", "dossiers": "dossiês (= domínios; cada um é uma PASTA)", "dossier_slices": "recortes (= os documentos dentro dos dossiês)", "visual_artifacts": "artefatos visuais",
        "modulos": "módulos do entregável",
    }
    for k, v in contagens.items():
        linhas.append(f"| {rot.get(k, k)} | {v} |\n")
    linhas.append(
        "\n> [!note] Por que \"dossiês\" é um número pequeno\n"
        "> Para o parser, o PRD e a tela, **dossiê é o domínio** (a pasta `library/knowledge/dossiers/<slug>/`) e "
        "**recorte é o documento** (cada `.md` dentro dela; na tela, \"documento\"). Quando um agente \"tem vários dossiês\", "
        "ele tem várias **linhas** na tabela `## Seus dossiês`, cada uma apontando para recortes — quase sempre do mesmo domínio. "
        "O número sobe quando nascer uma segunda pasta (telecom, seguros…), não quando entram mais arquivos.\n"
    )

    linhas.append("\n## Squads\n\n| Squad | Ciclo | Fases | Assentos | Verificação |\n|---|---|---|---|---|\n")
    for s in g.squads:
        ver = s.verification or {}
        linhas.append(f"| {link(s.slug, s.name)} | {s.lifecycle} | {len(fases_por_squad[s.slug])} | {len(elenco_por_squad[s.slug])} | {'ativa · ' + (ver.get('rubrica') or 'sem rubrica') if ver.get('ativa') else ('desligada' if ver else 'ausente')} |\n")

    linhas.append("\n## Agentes por tipo\n\n")
    for arq in ["expert", "thinking-lens", "stakeholder", "evaluator", "synthesizer"]:
        if por_tipo[arq]:
            linhas.append(f"### {ARCHETYPE_LABEL[arq]} (`{arq}`) — {len(por_tipo[arq])}\n\n")
            for a in sorted(por_tipo[arq], key=lambda a: a.slug):
                linhas.append(f"- {link(a.slug, a.name)} — {len(metodos_do_agente[a.slug])} métodos · {len(dossies_do_agente[a.slug])} linhas de dossiê · senta em {len(senta_em[a.slug])}\n")
            linhas.append("\n")

    linhas.append("## Métodos por modo\n\n")
    por_modo = defaultdict(list)
    for m in g.methods:
        for x in (m.modes or ["(sem modo)"]):
            por_modo[x].append(m)
    for modo in sorted(por_modo):
        linhas.append(f"### {MODO_LABEL.get(modo, modo)} — {len(por_modo[modo])}\n\n")
        for m in sorted(por_modo[modo], key=lambda m: m.slug):
            linhas.append(f"- {link(m.slug, m.name)} ({m.kind}) — usado por {len(agentes_do_metodo[m.slug])}\n")
        linhas.append("\n")

    linhas.append("## Dossiês\n\n")
    for d in g.dossiers:
        linhas.append(f"- {link(d.slug, d.name)} — {len(recortes_do_dossie[d.slug])} recortes · {len({b.agent_slug for b in agentes_do_dossie[d.slug]})} agentes\n")

    linhas.append("\n## Artefatos visuais\n\n")
    linhas.append("O front prefere o JSON (`deliverable.data`) ao HTML: para os templates com componente nativo, o HTML é gerado e não aparece na tela. Ver [[entregavel#Quem vê o HTML — quase ninguém]].\n\n")
    linhas.append("| Artefato | Categoria | Squads (N1) | No front |\n|---|---|---|---|\n")
    for v in g.visual_artifacts:
        nome_v = nome_nota_artefato(v.path)
        if v.category == "readout":
            usos_t = ", ".join(link(x, squad[x].name) for x in template_de[v.path]) or "**ninguém**"
            nat = NATIVO_DO_FRONT.get(nome_v)
            front = f"`{nat[1]}` (nativo)" if nat else "só `<iframe>` — sem componente"
        else:
            usos_t, front = "—", "partial do Jinja"
        linhas.append(f"| {link(nome_v)} | {v.category} | {usos_t} | {front} |\n")

    if g.modulos:
        linhas.append("\n## Módulos do entregável\n\n")
        linhas.append("Um módulo é contrato + componente; o squad compõe o entregável escolhendo entre os que herdou. Ver [[modulo]].\n\n")
        linhas.append("| Módulo | Origem | Modos | Requer | Em uso por |\n|---|---|---|---|---|\n")
        for m in g.modulos:
            linhas.append(f"| {link(f'modulo--{m.slug}', m.nome)} | {m.origem} | {', '.join(m.modes) or '—'} | {', '.join(link(f"modulo--{x}", modulo_doc[x].nome) for x in m.requer if x in modulo_doc) or '—'} | {', '.join(link(nome_nota_artefato(x)) for x in usado_em[m.slug]) or '**ninguém**'} |\n")

    linhas.append("\n## Formas de interação em uso\n\n| Slug | Família | Rótulo | Fases |\n|---|---|---|---|\n")
    uso = defaultdict(int)
    for p in g.squad_phases:
        uso[p.primitive] += 1
    for slug_, n in sorted(uso.items(), key=lambda kv: -kv[1]):
        linhas.append(f"| `{slug_}` | `{familia(slug_)}` | {forma_label(slug_)} | {n} |\n")

    linhas.append("\n## Canvas gerados\n\n")
    linhas.append("- [[canvas/gerados/squads-x-agentes.canvas|squads × agentes]]\n- [[canvas/gerados/repertorio-completo.canvas|repertório completo]]\n")
    for s in g.squads:
        linhas.append(f"- [[canvas/gerados/squad--{s.slug}.canvas|squad · {s.name}]]\n")
    escrever("40-acervo/_indice.md", "".join(linhas))

    # ── resumo em JSON para quem quiser cruzar ───────────────────────────────
    # `arquivos_hash` é o que `validar-vault.py` recalcula (sem venv) para acusar acervo
    # desatualizado; `corpus_hash` é o do motor (`graph.corpus_hash`), só para cruzar
    # com `crew_corpus_revisions` quando alguém precisar.
    from corpus.graph import corpus_hash

    escrever(
        "40-acervo/_contagens.json",
        json.dumps(
            {
                "gerado_em": HOJE,
                "arquivos_hash": hash_dos_arquivos(CREW_DATA),
                "corpus_hash": corpus_hash(g),
                **contagens,
            },
            ensure_ascii=False,
            indent=2,
        ),
    )

    print(f"ok — {sum(contagens.values())} entidades → {ACERVO}")
    for k, v in contagens.items():
        print(f"  {k:18} {v}")


if __name__ == "__main__":
    main()
