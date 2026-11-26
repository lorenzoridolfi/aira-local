"""Parser do corpus: filesystem → entidades.

Portado de `engine/loader.py` e **endurecido**. O loader é fail-soft de propósito (o motor
prefere degradar a derrubar uma sessão): `_split_frontmatter` devolve `{}` quando não há
frontmatter, `load_dossier` devolve `""` para pasta ausente, `list_squads` engole manifesto
inválido com `except Exception: continue`.

Para a ingestão isso é inaceitável — um documento mal formado que entra "vazio" no banco é
pior que uma ingestão que falha. Por isso as funções foram COPIADAS e não importadas:
importá-las traria junto a leniência.

Um detalhe do corpus que obriga a parsear prosa: `methods:` e `dossiers:` no frontmatter do
agente são BOOLEANOS. A lista real de instrumentos e dossiês vive em tabelas markdown do
corpo (`## Seus instrumentos`, `## Seus dossiês`). Sem `parse_table` não existe o grafo
agente→método (100 arestas) nem agente→dossiê (11 linhas).
"""

from __future__ import annotations

import hashlib
import os
import re

import yaml
from pydantic import ValidationError

from corpus.entities import (
    AgentDoc,
    AgentDossierBinding,
    AgentMethodBinding,
    AgentTension,
    CorpusError,
    DossierDoc,
    DossierSliceDoc,
    ManifestDoc,
    ManifestMemberDoc,
    MethodDoc,
    RecipeDoc,
    RecipePhaseDoc,
    RecipeRoleDoc,
    VisualArtifactDoc,
)

# Nome do arquivo de índice de uma pasta do corpus. Aparece nos dois papéis: é o que se
# ABRE para ler o índice, e é o que se EXCLUI ao varrer os `.md` da pasta — se os dois
# lados divergirem, o índice entra na varredura como se fosse conteúdo.
_INDEX_FILENAME = "INDEX.md"

# Primeira célula de uma linha de tabela de binding: o slug entre crases.
_SLUG_CELL = re.compile(r"^`([^`]+)`$")

# Slugs citados dentro de uma célula (ex.: a coluna "Arquivo(s)" dos dossiês).
_BACKTICKED = re.compile(r"`([^`]+)`")


def content_hash(path: str) -> str:
    """SHA-256 hex do arquivo — procedência e detecção de drift banco × filesystem."""
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for bloco in iter(lambda: f.read(65536), b""):
            h.update(bloco)
    return h.hexdigest()


def split_frontmatter(text: str, *, origin: str) -> tuple[dict, str]:
    """Separa o frontmatter YAML (entre `---`) do corpo em prosa.

    Diferente de `engine.loader._split_frontmatter`, levanta em vez de devolver `{}`.
    """
    if not text.lstrip().startswith("---"):
        raise CorpusError("frontmatter ausente (documento não começa com '---')", origin=origin)

    partes = text.split("---", 2)
    if len(partes) < 3:
        raise CorpusError("frontmatter não fechado (falta o '---' de encerramento)", origin=origin)

    try:
        meta = yaml.safe_load(partes[1])
    except yaml.YAMLError as e:
        raise CorpusError(f"YAML inválido no frontmatter: {e}", origin=origin) from e

    if not isinstance(meta, dict) or not meta:
        raise CorpusError("frontmatter vazio ou não é um mapa de chaves", origin=origin)

    return meta, partes[2].lstrip("\n")


def first_heading(body: str) -> str:
    """Primeiro `# Título` do corpo, ou `""`. Mesma lógica de `loader._first_heading`."""
    for linha in body.splitlines():
        s = linha.strip()
        if s.startswith("# "):
            return s[2:].strip()
    return ""


def _section(body: str, heading: str) -> str | None:
    """Recorta a seção `## {heading}` até o próximo `## ` (ou o fim do texto)."""
    marca = f"## {heading}"
    if marca not in body:
        return None
    depois = body.split(marca, 1)[1]
    return depois.split("\n## ", 1)[0]


def parse_table(
    body: str,
    heading: str,
    *,
    columns: tuple[str, ...],
    origin: str,
    required: bool = True,
) -> list[dict]:
    """Linhas de uma tabela markdown sob `## {heading}`, mapeadas para `columns`.

    A primeira coluna é sempre o slug do binding e precisa vir entre crases — é o que
    distingue uma linha de dado de prosa em formato de tabela.

    Seção presente com zero linhas devolve `[]` (os 5 agentes stakeholder têm `methods:
    false` e a tabela vazia). Seção AUSENTE levanta, a menos que `required=False`.
    """
    secao = _section(body, heading)
    if secao is None:
        if required:
            raise CorpusError(f"seção '## {heading}' ausente", origin=origin)
        return []

    # Numa tabela markdown as duas primeiras linhas são sempre cabeçalho e separador.
    brutas = [s for s in (l.strip() for l in secao.splitlines()) if s.startswith("|")]
    if len(brutas) < 2:
        return []

    linhas: list[dict] = []
    for s in brutas[2:]:
        celulas = [c.strip() for c in s.strip("|").split("|")]
        if len(celulas) != len(columns):
            raise CorpusError(
                f"tabela '## {heading}': linha com {len(celulas)} células, esperado "
                f"{len(columns)} {columns} — {s[:60]}",
                origin=origin,
            )
        m = _SLUG_CELL.match(celulas[0])
        if m is None:
            raise CorpusError(
                f"tabela '## {heading}': primeira célula '{celulas[0][:40]}' não é um slug "
                "entre crases",
                origin=origin,
            )
        linha = dict(zip(columns, celulas))
        linha[columns[0]] = m.group(1)
        linhas.append(linha)
    return linhas


# ── Helpers de campo ────────────────────────────────────────────────────────


def _rel(path: str, root: str) -> str:
    """Caminho relativo à raiz do corpus — é o que vai para `source_path`/`path`."""
    return os.path.relpath(path, root).replace(os.sep, "/")


def _lista(valor: object) -> list[str]:
    """Normaliza um campo de lista do frontmatter (escalar vira lista de um)."""
    if valor is None:
        return []
    if isinstance(valor, str):
        valor = [valor]
    return [str(x).strip() for x in valor if str(x).strip()]


def _csv(celula: str) -> list[str]:
    """Célula com valores separados por vírgula (`inquiry, convergence`)."""
    return [x.strip() for x in celula.split(",") if x.strip()]


def _arquivos(celula: str) -> list[str]:
    """Coluna 'Arquivo(s)' dos dossiês: nomes entre crases, separados por vírgula."""
    return [m.strip() for m in _BACKTICKED.findall(celula)]


def _exige_type(meta: dict, esperado: str, *, origin: str) -> None:
    """`type:` é a assinatura da família — documento na pasta errada é erro, não aviso."""
    tipo = meta.get("type")
    if tipo != esperado:
        raise CorpusError(
            f"campo 'type' é '{tipo}', esperado '{esperado}'", origin=origin, field="type"
        )


def _entidade(modelo, dados: dict, *, origin: str):
    """Instancia a entidade traduzindo `ValidationError` em `CorpusError` com a origem."""
    try:
        return modelo(**dados)
    except ValidationError as e:
        raise CorpusError(f"{modelo.__name__} inválido: {e}", origin=origin) from e


# ── Agente ──────────────────────────────────────────────────────────────────


def parse_agent(
    path: str, *, root: str
) -> tuple[AgentDoc, list[AgentMethodBinding], list[AgentDossierBinding], list[AgentTension]]:
    """Lê `library/agents/{slug}.md` → agente + instrumentos + dossiês + tensões.

    Os bindings NÃO vêm do frontmatter: `methods:`/`dossiers:` ali são booleanos. A lista
    real está nas tabelas de prosa do corpo.
    """
    origin = _rel(path, root)
    with open(path, encoding="utf-8") as f:
        meta, body = split_frontmatter(f.read(), origin=origin)
    _exige_type(meta, "agent", origin=origin)

    slug = os.path.basename(path)[:-3]
    agente = _entidade(
        AgentDoc,
        {
            "slug": slug,
            "name": first_heading(body) or str(meta.get("name") or slug),
            "archetype": meta.get("archetype"),
            "description": str(meta.get("description") or ""),
            "model": meta.get("model"),
            "uses_methods": bool(meta.get("methods", False)),
            "uses_dossiers": bool(meta.get("dossiers", False)),
            "uses_datasets": bool(meta.get("datasets", False)),
            "default_knowledge": _lista(meta.get("default-knowledge")),
            "persona": body.strip(),
            "source_path": origin,
            "content_hash": content_hash(path),
        },
        origin=origin,
    )

    metodos = [
        _entidade(
            AgentMethodBinding,
            {
                "agent_slug": slug,
                "method_slug": linha["slug"],
                "purpose": linha["purpose"],
                "modes": _csv(linha["modes"]),
                "ordinal": i,
            },
            origin=origin,
        )
        for i, linha in enumerate(
            parse_table(
                body, "Seus instrumentos", columns=("slug", "purpose", "modes"), origin=origin
            )
        )
    ]

    dossies = [
        _entidade(
            AgentDossierBinding,
            {
                "agent_slug": slug,
                "dossier_slug": linha["slug"],
                "files": _arquivos(linha["files"]),
                "purpose": linha["purpose"],
                "ordinal": i,
            },
            origin=origin,
        )
        for i, linha in enumerate(
            parse_table(
                body,
                "Seus dossiês",
                columns=("slug", "files", "purpose"),
                origin=origin,
                required=False,
            )
        )
    ]

    tensoes = [
        _entidade(
            AgentTension, {"agent_slug": slug, "tension_slug": alvo, "ordinal": i}, origin=origin
        )
        for i, alvo in enumerate(_lista(meta.get("tensions")))
    ]

    return agente, metodos, dossies, tensoes


# ── Método ──────────────────────────────────────────────────────────────────


def parse_method(path: str, *, root: str) -> MethodDoc:
    """Lê `library/knowledge/methods/{slug}.md`."""
    origin = _rel(path, root)
    with open(path, encoding="utf-8") as f:
        meta, body = split_frontmatter(f.read(), origin=origin)
    _exige_type(meta, "knowledge", origin=origin)

    slug = os.path.basename(path)[:-3]
    return _entidade(
        MethodDoc,
        {
            "slug": slug,
            "name": str(meta.get("name") or slug),
            "kind": meta.get("kind"),
            "description": str(meta.get("description") or ""),
            "sources": _lista(meta.get("sources")),
            "visual_artifact_path": meta.get("visual-artifact"),
            "modes": _lista(meta.get("modes")),
            "body": body.strip(),
            "source_path": origin,
            "content_hash": content_hash(path),
        },
        origin=origin,
    )


# ── Dossiê ──────────────────────────────────────────────────────────────────


def parse_dossier(folder: str, *, root: str) -> tuple[DossierDoc, list[DossierSliceDoc]]:
    """Lê `library/knowledge/dossiers/{slug}/`: o INDEX.md é o pai, o resto são slices."""
    origin = _rel(folder, root)
    index_path = os.path.join(folder, _INDEX_FILENAME)
    if not os.path.isfile(index_path):
        raise CorpusError(
            "pasta de dossiê sem INDEX.md (sem ele não há entidade-pai para as slices)",
            origin=origin,
        )

    index_origin = _rel(index_path, root)
    with open(index_path, encoding="utf-8") as f:
        meta, body = split_frontmatter(f.read(), origin=index_origin)
    _exige_type(meta, "knowledge", origin=index_origin)

    slug = os.path.basename(os.path.normpath(folder))
    dossie = _entidade(
        DossierDoc,
        {
            "slug": slug,
            "name": str(meta.get("name") or slug),
            "description": str(meta.get("description") or ""),
            "sources": _lista(meta.get("sources")),
            "index_body": body.strip(),
            "source_path": index_origin,
            "content_hash": content_hash(index_path),
        },
        origin=index_origin,
    )

    slices: list[DossierSliceDoc] = []
    nomes = sorted(f for f in os.listdir(folder) if f.endswith(".md") and f != _INDEX_FILENAME)
    for i, nome in enumerate(nomes):
        caminho = os.path.join(folder, nome)
        slice_origin = _rel(caminho, root)
        with open(caminho, encoding="utf-8") as f:
            s_meta, s_body = split_frontmatter(f.read(), origin=slice_origin)
        slices.append(
            _entidade(
                DossierSliceDoc,
                {
                    "dossier_slug": slug,
                    "slice": str(s_meta.get("slice") or nome[:-3]),
                    "filename": nome,
                    "sources": _lista(s_meta.get("sources")),
                    "body": s_body.strip(),
                    "ordinal": i,
                    "content_hash": content_hash(caminho),
                },
                origin=slice_origin,
            )
        )

    return dossie, slices


# ── Receita ─────────────────────────────────────────────────────────────────


def parse_recipe(path: str, *, root: str) -> tuple[RecipeDoc, list[RecipeRoleDoc], list[RecipePhaseDoc]]:
    """Lê `engine/session-recipes/{slug}.md` → receita + papéis + fases."""
    origin = _rel(path, root)
    with open(path, encoding="utf-8") as f:
        meta, body = split_frontmatter(f.read(), origin=origin)
    _exige_type(meta, "recipe", origin=origin)

    slug = os.path.basename(path)[:-3]
    receita = _entidade(
        RecipeDoc,
        {
            "slug": slug,
            "name": str(meta.get("name") or slug),
            "backbone": str(meta.get("backbone") or ""),
            "readout_template": meta.get("readout-template"),
            "body": body.strip(),
            "source_path": origin,
            "content_hash": content_hash(path),
        },
        origin=origin,
    )

    papeis = [
        _entidade(
            RecipeRoleDoc,
            {
                "recipe_slug": slug,
                "role_id": str(r.get("id")),
                "archetype": str(r.get("archetype") or ""),
                "hint": str(r.get("hint") or ""),
                "min_count": r.get("min"),
                "max_count": r.get("max"),
                "ordinal": i,
            },
            origin=origin,
        )
        for i, r in enumerate(meta.get("roles") or [])
    ]

    fases = [
        _entidade(
            RecipePhaseDoc,
            {
                "recipe_slug": slug,
                "phase_id": str(p.get("id")),
                "name": str(p.get("name") or ""),
                "primitive": str(p.get("primitive") or ""),
                "participants": p.get("participants") or [],
                "tasks": {str(k): str(v) for k, v in (p.get("tasks") or {}).items()},
                "rounds": _lista(p.get("rounds")),
                "slots": {str(k): str(v) for k, v in (p.get("slots") or {}).items()},
                "artifact": (str(p["artifact"]) if p.get("artifact") is not None else None),
                "variant": p.get("variant"),
                "gate": (str(p["gate"]) if p.get("gate") is not None else None),
                "hitl": bool(p.get("hitl", False)),
                "ordinal": i,
            },
            origin=origin,
        )
        for i, p in enumerate(meta.get("phases") or [])
    ]

    return receita, papeis, fases


# ── Manifesto de time ───────────────────────────────────────────────────────


def parse_manifest(path: str, *, root: str) -> tuple[ManifestDoc, list[ManifestMemberDoc]]:
    """Lê `crew_data/squads/{slug}.yaml` → manifesto + membros (o binding papel→agente)."""
    origin = _rel(path, root)
    with open(path, encoding="utf-8") as f:
        try:
            dados = yaml.safe_load(f.read())
        except yaml.YAMLError as e:
            raise CorpusError(f"YAML inválido: {e}", origin=origin) from e

    if not isinstance(dados, dict) or not dados:
        raise CorpusError("manifesto vazio ou não é um mapa de chaves", origin=origin)
    for obrigatorio in ("name", "recipe"):
        if not dados.get(obrigatorio):
            raise CorpusError("campo obrigatório ausente", origin=origin, field=obrigatorio)

    slug = os.path.basename(path).rsplit(".", 1)[0]
    gate = dados.get("quality_gate") if isinstance(dados.get("quality_gate"), dict) else {}
    manifesto = _entidade(
        ManifestDoc,
        {
            "slug": slug,
            "name": str(dados["name"]),
            "recipe_slug": str(dados["recipe"]),
            "description": str(dados.get("description") or ""),
            "language": str(dados.get("language") or "pt-BR"),
            "orchestrator_title": str((dados.get("orchestrator") or {}).get("title") or "Facilitador"),
            "synthesizer_agent": dados.get("synthesizer"),
            "quality_gate_enabled": bool(gate.get("enabled", False)),
            "quality_gate_rubric": gate.get("rubric"),
            "context": str(dados.get("context") or "").strip(),
            "posture": _lista(dados.get("posture")),
            "source_path": origin,
            "content_hash": content_hash(path),
        },
        origin=origin,
    )

    membros = [
        _entidade(
            ManifestMemberDoc,
            {
                "manifest_slug": slug,
                "recipe_slug": manifesto.recipe_slug,
                "role": str(m.get("role")),
                "agent_slug": str(m.get("agent")),
                "dossier_slug": m.get("dossier"),
                "ordinal": i,
            },
            origin=origin,
        )
        for i, m in enumerate(dados.get("members") or [])
    ]

    return manifesto, membros


# ── Artefatos visuais ───────────────────────────────────────────────────────


def parse_visual_artifacts(folder: str, *, root: str) -> list[VisualArtifactDoc]:
    """Lê `library/visual-artifacts/*.html` e `*.css` + os `.context.json` irmãos.

    Categoria pela convenção declarada no INDEX do corpus: `_` prefixado é partial do
    Jinja, `readout-` é readout de receita, o resto é visual de método. A checagem de que
    a categoria bate com quem de fato aponta para o artefato é do grafo (T5) — aqui só há
    o nome do arquivo.

    ⚠ O `.css` entra porque É um template do Jinja, não um asset: os 7 readouts fazem
    `{% include "_readout-base.css" %}` dentro do `<style>`. Enquanto só o `.html` era
    ingerido, `_readout-base.css` simplesmente não existia no corpus do banco — e com o
    motor lendo dali (spec `crew-corpus-runtime-do-banco`), TODO readout falharia com
    `TemplateNotFound`, caindo no fallback markdown sem nenhum erro visível. Em disco o
    problema não aparecia: o `FileSystemLoader` achava o arquivo pela vizinhança.
    """
    _RENDERIZAVEIS = (".html", ".css")
    htmls = sorted(f for f in os.listdir(folder) if f.endswith(_RENDERIZAVEIS))
    contratos = {
        f[: -len(".context.json")] for f in os.listdir(folder) if f.endswith(".context.json")
    }

    artefatos: list[VisualArtifactDoc] = []
    vistos: set[str] = set()
    for nome in htmls:
        caminho = os.path.join(folder, nome)
        origin = _rel(caminho, root)
        base = nome.rsplit(".", 1)[0]

        if nome.startswith("_"):
            categoria = "partial"
        elif nome.startswith("readout-"):
            categoria = "readout"
        else:
            categoria = "method"

        contrato = None
        if base in contratos:
            with open(os.path.join(folder, f"{base}.context.json"), encoding="utf-8") as f:
                contrato = f.read()
            vistos.add(base)
        elif categoria == "readout":
            # O par html+context.json É o contrato do readout: a síntese estrutura o JSON
            # com esse schema e o Jinja renderiza. Um sem o outro é readout quebrado.
            raise CorpusError(
                f"readout '{base}' sem o contrato '{base}.context.json' irmão", origin=origin
            )

        with open(caminho, encoding="utf-8") as f:
            html = f.read()

        artefatos.append(
            _entidade(
                VisualArtifactDoc,
                {
                    "path": origin,
                    "filename": nome,
                    "category": categoria,
                    "html": html,
                    "context_schema": contrato,
                    "source_path": origin,
                    "content_hash": content_hash(caminho),
                },
                origin=origin,
            )
        )

    orfaos = sorted(contratos - vistos)
    if orfaos:
        raise CorpusError(
            f"contrato(s) sem o .html irmão: {', '.join(orfaos)}",
            origin=_rel(folder, root),
        )

    return artefatos


def parse_methods_index(path: str, *, root: str) -> dict[str, dict]:
    """Lê `library/knowledge/methods/INDEX.md` → {slug: {kind, visual_artifact, modes}}.

    Não usa `parse_table`: aqui os slugs vêm SEM crases (`| affinity-diagram | technique |
    … |`). O índice é a fonte única consultada em runtime pelo designer de entregáveis
    para descobrir qual método tem template visual — divergir do card é bug, e é isso que
    `CorpusGraph._violacoes_do_index` checa.
    """
    origin = _rel(path, root)
    with open(path, encoding="utf-8") as f:
        _, body = split_frontmatter(f.read(), origin=origin)

    linhas = [s for s in (l.strip() for l in body.splitlines()) if s.startswith("|")]
    if len(linhas) < 2:
        raise CorpusError("índice de métodos sem tabela", origin=origin)

    indice: dict[str, dict] = {}
    for s in linhas[2:]:
        celulas = [c.strip() for c in s.strip("|").split("|")]
        if len(celulas) != 4:
            raise CorpusError(
                f"linha do índice com {len(celulas)} células, esperado 4 "
                f"(slug, kind, visual-artifact, modes) — {s[:60]}",
                origin=origin,
            )
        slug, kind, visual, modes = celulas
        if slug in indice:
            raise CorpusError(f"método '{slug}' repetido no índice", origin=origin)
        indice[slug] = {"kind": kind, "visual_artifact": visual, "modes": _csv(modes)}
    return indice


# ── Varredura completa ──────────────────────────────────────────────────────


def _exige_pasta(path: str, rotulo: str) -> None:
    if not os.path.isdir(path):
        raise CorpusError(f"{rotulo} não é um diretório", origin=path)


def load_corpus(skill_dir: str, squads_dir: str):
    """Varre o corpus inteiro e devolve um `CorpusGraph` JÁ VALIDADO.

    `skill_dir` é a raiz do `crew_data/`; `squads_dir` é o `crew_data/squads/`, que vive fora
    dele — daí `source_path` dos manifestos ser relativo à raiz do app, não à do corpus.

    Corpus vazio levanta em vez de devolver um grafo sem nada: um `CREW_SKILL_DIR`
    apontando para o lugar errado faria a ingestão APAGAR as tabelas (o banco é espelho e
    remove o que sumiu da fonte). Falhar aqui é a guarda contra isso.
    """
    from corpus.graph import CorpusGraph  # import tardio: o grafo importa deste módulo

    _exige_pasta(skill_dir, "CREW_SKILL_DIR")
    _exige_pasta(squads_dir, "SQUADS_DIR")

    agents_dir = os.path.join(skill_dir, "library", "agents")
    methods_dir = os.path.join(skill_dir, "library", "knowledge", "methods")
    dossiers_dir = os.path.join(skill_dir, "library", "knowledge", "dossiers")
    artifacts_dir = os.path.join(skill_dir, "library", "visual-artifacts")
    recipes_dir = os.path.join(skill_dir, "engine", "session-recipes")
    for rotulo, pasta in (
        ("library/agents", agents_dir),
        ("library/knowledge/methods", methods_dir),
        ("library/knowledge/dossiers", dossiers_dir),
        ("library/visual-artifacts", artifacts_dir),
        ("engine/session-recipes", recipes_dir),
    ):
        _exige_pasta(pasta, rotulo)

    def _cards(pasta: str) -> list[str]:
        return sorted(f for f in os.listdir(pasta) if f.endswith(".md") and f != _INDEX_FILENAME)

    agents, agent_methods, agent_dossiers, agent_tensions = [], [], [], []
    for nome in _cards(agents_dir):
        a, ms, ds, ts = parse_agent(os.path.join(agents_dir, nome), root=skill_dir)
        agents.append(a)
        agent_methods.extend(ms)
        agent_dossiers.extend(ds)
        agent_tensions.extend(ts)

    methods = [parse_method(os.path.join(methods_dir, n), root=skill_dir) for n in _cards(methods_dir)]

    dossiers, dossier_slices = [], []
    for nome in sorted(os.listdir(dossiers_dir)):
        pasta = os.path.join(dossiers_dir, nome)
        if not os.path.isdir(pasta):
            continue
        d, ss = parse_dossier(pasta, root=skill_dir)
        dossiers.append(d)
        dossier_slices.extend(ss)

    recipes, recipe_roles, recipe_phases = [], [], []
    for nome in _cards(recipes_dir):
        r, ps, fs = parse_recipe(os.path.join(recipes_dir, nome), root=skill_dir)
        recipes.append(r)
        recipe_roles.extend(ps)
        recipe_phases.extend(fs)

    visual_artifacts = parse_visual_artifacts(artifacts_dir, root=skill_dir)

    # Manifestos vivem fora do corpus: a raiz deles é a do app (`<app>/crew_data/squads`).
    app_root = os.path.dirname(os.path.dirname(os.path.abspath(squads_dir)))
    manifests, manifest_members = [], []
    for nome in sorted(f for f in os.listdir(squads_dir) if f.endswith((".yaml", ".yml"))):
        m, membros = parse_manifest(os.path.join(squads_dir, nome), root=app_root)
        manifests.append(m)
        manifest_members.extend(membros)

    vazias = [
        rotulo
        for rotulo, colecao in (
            ("agentes", agents), ("métodos", methods),
            ("receitas", recipes), ("manifestos", manifests),
        )
        if not colecao
    ]
    if vazias:
        raise CorpusError(
            f"corpus vazio ou incompleto — sem {', '.join(vazias)}. Recusado: a ingestão "
            "removeria do banco tudo que não estiver na fonte.",
            origin=skill_dir,
        )

    grafo = CorpusGraph(
        agents=agents,
        agent_methods=agent_methods,
        agent_dossiers=agent_dossiers,
        agent_tensions=agent_tensions,
        methods=methods,
        dossiers=dossiers,
        dossier_slices=dossier_slices,
        recipes=recipes,
        recipe_roles=recipe_roles,
        recipe_phases=recipe_phases,
        visual_artifacts=visual_artifacts,
        manifests=manifests,
        manifest_members=manifest_members,
        method_index=parse_methods_index(os.path.join(methods_dir, _INDEX_FILENAME), root=skill_dir),
    )
    grafo.validate()
    return grafo
