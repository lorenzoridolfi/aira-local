"""Leitura do corpus EM ARQUIVO — o adaptador do modo `CREW_CORPUS_SOURCE=files`.

Irmão de `store_corpus.py` (que lê as mesmas coisas das tabelas `crew_*`). Os dois
produzem os MESMOS tipos de domínio a partir de fontes diferentes: aqui,
`CREW_SKILL_DIR` (`crew_data/`) e `SQUADS_DIR` (`crew_data/squads/`).

⚠ ESTE MÓDULO ESTAVA EM `tests/`, E A MUDANÇA É DELIBERADA.

A spec `crew-corpus-runtime-do-banco` (MR !233) o pôs lá com um aviso explícito de
"não volte para `src/`": naquele desenho, um leitor de arquivo em produção só poderia
ser um fallback silencioso — cair no disco quando o banco falha mascara corpus
defasado do mesmo jeito que um default de provider mascarava síntese quebrada.

A spec `crew-corpus-fonte-configuravel` reverte aquela decisão, de propósito e com o
que faltava para torná-la segura: a origem agora é ESCOLHA DECLARADA (env obrigatória,
sem default, validada no boot e registrada no log), nunca uma queda automática. Nenhum
caminho de código troca de origem sozinho — quem escolhe é o operador, por ambiente.
O modo arquivo existe para iterar no corpus sem re-ingerir e para operar quando a
ingestão de um ambiente está defasada.

A forma do bundle espelha EXATAMENTE o que a ingestão produz
(`engine.models.VisualBundle`): mesmas chaves duplas (caminho completo + basename),
mesmo `entry`. Se as duas divergirem, o teste de render passa e a produção quebra —
por isso a construção é uma só, aqui.
"""

from __future__ import annotations

import json
import logging
import os
import re
from typing import Optional

import yaml

import config
from corpus.entities import CorpusError
from corpus.parser import parse_agent, parse_dossier, parse_method
from engine.models import (
    Agent,
    QualityGate,
    Recipe,
    RecipePhase,
    RecipeRole,
    RunBundle,
    Squad,
    SquadMemberBinding,
    VisualBundle,
)
from corpus_contract import AgentProfile, AgentProfileMethod, CorpusNotFound, format_dossier_parts

logger = logging.getLogger(__name__)

_ARTEFATOS = ("library", "visual-artifacts")


def skill_path(rel: str) -> str:
    """Caminho absoluto de um artefato relativo à raiz do skill (`CREW_SKILL_DIR`)."""
    return os.path.join(config.CREW_SKILL_DIR, *rel.split("/"))


def _abrir(caminho: str, entidade: str, slug: str) -> str:
    """Lê um arquivo do corpus, traduzindo ausência para `CorpusNotFound`.

    O adaptador de banco levanta `CorpusNotFound(entidade, slug)`; se aqui vazasse
    `FileNotFoundError`, o `except CorpusNotFound` das rotas não casaria e o mesmo slug
    morto daria 404 numa origem e 500 na outra.
    """
    try:
        with open(caminho, encoding="utf-8") as f:
            return f.read()
    except (FileNotFoundError, NotADirectoryError, IsADirectoryError) as exc:
        raise CorpusNotFound(entidade, slug) from exc


def load_context_example(rel: str) -> Optional[dict]:
    """Companheiro do template: `readout-x.html` → `readout-x.context.json`.

    Era `engine.deliverable._load_context_example` antes da migração; agora o runtime lê
    isso de `crew_visual_artifacts.context_schema`.
    """
    path = skill_path(re.sub(r"\.html$", ".context.json", rel))
    if not os.path.exists(path):
        return None
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def load_visual_bundle(path: str) -> Optional[VisualBundle]:
    """Monta um `VisualBundle` a partir dos arquivos, como a ingestão montaria.

    Traz TODOS os partials (`_*.html`, `_*.css`) da pasta de artefatos — é o que
    `store_corpus.load_visual_bundle` faz com `category='partial'`. Sem eles,
    `{% import "_readout.html" %}` não resolve.

    Devolve `None` quando o template não existe: é a ÚNICA exceção ao fail-loud deste
    módulo, e é a mesma do banco. O readout é o último passo de uma sessão que já gastou
    dezenas de chamadas de LLM, e o chamador degrada para markdown — matar a sessão aqui
    perderia o trabalho inteiro por causa da apresentação.

    Sem a checagem de basename ambíguo que o banco faz: lá as chaves são caminhos
    completos de qualquer pasta, e dois artefatos podem colidir no basename; aqui os
    partials vêm de UMA pasta plana, onde dois caminhos distintos com o mesmo nome de
    arquivo não existem.
    """
    abs_path = skill_path(path)
    if not os.path.exists(abs_path):
        return None

    pasta = os.path.join(config.CREW_SKILL_DIR, *_ARTEFATOS)
    templates: dict[str, str] = {}

    def _add(caminho_abs: str, caminho_rel: str) -> None:
        with open(caminho_abs, encoding="utf-8") as f:
            html = f.read()
        templates[caminho_rel] = html
        templates[os.path.basename(caminho_rel)] = html

    _add(abs_path, path)
    if os.path.isdir(pasta):
        for nome in sorted(os.listdir(pasta)):
            if nome.startswith("_"):
                _add(os.path.join(pasta, nome), "/".join((*_ARTEFATOS, nome)))

    return VisualBundle(
        templates=templates,
        context_schema=load_context_example(path) or {},
        entry=os.path.basename(path),
    )


# Nome anterior, mantido enquanto as fixtures do conftest ainda o citam.
bundle_from_files = load_visual_bundle

# ── Loader de ARQUIVO ───────────────────────────────────────────────────────
# Este bloco é, linha a linha, o `engine/loader.py` ANTERIOR à migração para o banco.
# Preservá-lo (em vez de reescrever a leitura) é o que garante que o modo `files`
# reproduz o comportamento que rodou em produção por meses.
#
# Ele também continua servindo os testes do MOTOR (`test_runner_stub`, `test_trace_*`,
# os por receita), que precisam de corpus para exercitar fases, spawns e gates sem
# subir Postgres — não estão testando de onde o corpus vem.
#
# Contrapartida da promoção a produção: os pontos fail-soft daqui (dossiê ausente
# devolvendo "", manifesto inválido sumindo do catálogo) deixam de ser aceitáveis. A
# flag troca a ORIGEM, não a política de erro.


def _split_frontmatter(text: str) -> tuple[dict, str]:
    """Separa o frontmatter YAML (entre '---') do corpo em prosa."""
    if text.lstrip().startswith("---"):
        parts = text.split("---", 2)
        if len(parts) >= 3:
            meta = yaml.safe_load(parts[1]) or {}
            return meta, parts[2].lstrip("\n")
    return {}, text


def _first_heading(body: str) -> str:
    for line in body.splitlines():
        s = line.strip()
        if s.startswith("# "):
            return s[2:].strip()
    return ""


def load_recipe(slug: str) -> Recipe:
    path = os.path.join(config.CREW_SKILL_DIR, "engine", "session-recipes", f"{slug}.md")
    meta, _ = _split_frontmatter(_abrir(path, "receita", slug))

    roles = [
        RecipeRole(id=r["id"], archetype=r.get("archetype", ""), hint=r.get("hint", ""))
        for r in meta.get("roles", [])
    ]

    phases: list[RecipePhase] = []
    for p in meta.get("phases", []):
        participants = p.get("participants", [])
        if isinstance(participants, str):
            participants = [participants]
        tasks = p.get("tasks") or {}
        phases.append(
            RecipePhase(
                id=str(p["id"]),
                name=p.get("name", ""),
                primitive=p.get("primitive", ""),
                participants=[str(x) for x in participants],
                tasks={str(k): str(v) for k, v in tasks.items()},
                rounds=[str(x) for x in (p.get("rounds") or [])],
                artifact=(str(p["artifact"]) if p.get("artifact") is not None else None),
                variant=p.get("variant"),
                gate=(str(p["gate"]) if p.get("gate") is not None else None),
            )
        )

    return Recipe(
        name=meta.get("name", slug),
        backbone=meta.get("backbone", ""),
        roles=roles,
        phases=phases,
        readout_template=meta.get("readout-template"),
    )


def load_agent(slug: str) -> Agent:
    # Layout flat do crew_v1.3: library/agents/{slug}.md (antes era {slug}/agent.md).
    path = os.path.join(config.CREW_SKILL_DIR, "library", "agents", f"{slug}.md")
    meta, body = _split_frontmatter(_abrir(path, "agente", slug))
    return Agent(
        slug=slug,
        name=_first_heading(body) or meta.get("name", slug),
        archetype=meta.get("archetype", "expert"),
        description=meta.get("description", ""),
        persona=body.strip(),
    )


def list_agent_profiles() -> list[AgentProfile]:
    """`library/agents/*.md` + `library/knowledge/methods/*.md` → perfis da biblioteca
    (spec `library-perfis-do-crew-data`). Espelha `list_squads`: ordem alfabética de
    arquivo, pasta ausente levanta, pasta vazia loga e devolve `[]`.

    Reusa `corpus.parser.parse_agent` — o MESMO parser que a ingestão usa para popular
    `crew_agents`/`crew_agent_methods` — e descarta `AgentDoc.persona`/`.model` na
    conversão: eles não têm para onde ir, porque `AgentProfile` não os define.

    Método vinculado sem arquivo correspondente é omitido com `WARNING`, não derruba o
    perfil — no modo banco a FK `RESTRICT` já torna esse estado impossível de existir;
    aqui, sem essa garantia, um `crew_data/` editado à mão pode produzi-lo.
    """
    pasta = os.path.join(config.CREW_SKILL_DIR, "library", "agents")
    if not os.path.isdir(pasta):
        raise CorpusError("pasta de agentes ausente", origin=pasta)
    nomes = [
        fn for fn in sorted(os.listdir(pasta))
        if fn.endswith(".md") and fn != "INDEX.md"
    ]
    if not nomes:
        logger.warning(
            "corpus: nenhum agente em %s — nenhum perfil disponível. O corpus está "
            "presente neste ambiente? (CREW_CORPUS_SOURCE=files lê do disco)",
            pasta,
        )
        return []

    metodos_dir = os.path.join(config.CREW_SKILL_DIR, "library", "knowledge", "methods")
    cache_nomes_metodo: dict[str, Optional[str]] = {}

    def _nome_do_metodo(slug: str) -> Optional[str]:
        if slug not in cache_nomes_metodo:
            path = os.path.join(metodos_dir, f"{slug}.md")
            cache_nomes_metodo[slug] = (
                parse_method(path, root=config.CREW_SKILL_DIR).name
                if os.path.isfile(path) else None
            )
        return cache_nomes_metodo[slug]

    perfis: list[AgentProfile] = []
    for fn in nomes:
        agente, vinculos, _dossies, _tensoes = parse_agent(
            os.path.join(pasta, fn), root=config.CREW_SKILL_DIR
        )
        metodos: list[AgentProfileMethod] = []
        for v in vinculos:
            nome = _nome_do_metodo(v.method_slug)
            if nome is None:
                logger.warning(
                    "corpus: agente '%s' vincula método inexistente '%s'",
                    agente.slug, v.method_slug,
                )
                continue
            metodos.append(
                AgentProfileMethod(slug=v.method_slug, name=nome, purpose=v.purpose, modes=v.modes)
            )
        perfis.append(
            AgentProfile(
                slug=agente.slug,
                name=agente.name,
                archetype=agente.archetype,
                description=agente.description,
                methods=metodos,
            )
        )
    return perfis


def load_squad(slug: str) -> Squad:
    """Manifesto de time (`crew_data/squads/{slug}.yaml`) → `Squad`.

    Manifesto ILEGÍVEL não é o mesmo que manifesto AUSENTE, e os dois não podem virar a
    mesma exceção: ausente é `CorpusNotFound` (a rota devolve 404, o slug não existe);
    quebrado é `CorpusError` nomeando o arquivo (500 barulhento — o corpus está podre e
    alguém precisa consertá-lo). Devolver 404 para corpus corrompido esconderia o
    problema atrás de um "não encontrado" plausível.
    """
    path = os.path.join(config.SQUADS_DIR, f"{slug}.yaml")
    bruto = _abrir(path, "time", slug)
    origem = os.path.basename(path)
    try:
        data = yaml.safe_load(bruto) or {}
        if not isinstance(data, dict):
            raise TypeError("o conteúdo não é um mapa YAML")
        members = [
            SquadMemberBinding(role=m["role"], agent=m["agent"], dossier=m.get("dossier"))
            for m in data.get("members", [])
        ]
        orchestrator = data.get("orchestrator") or {}
        qg = data.get("quality_gate")
        quality_gate = QualityGate(**qg) if isinstance(qg, dict) else None
        posture = data.get("posture") or []
        if isinstance(posture, str):
            posture = [posture]
        return Squad(
            name=data["name"],
            recipe=data["recipe"],
            description=data.get("description", ""),
            language=data.get("language", "pt-BR"),
            orchestrator_title=orchestrator.get("title", "Facilitador"),
            members=members,
            synthesizer=data.get("synthesizer"),
            quality_gate=quality_gate,
            context=str(data.get("context") or "").strip(),
            posture=[str(p).strip() for p in posture if str(p).strip()],
        )
    except CorpusError:
        raise
    except Exception as exc:  # noqa: BLE001 — qualquer defeito do YAML vira erro nomeado
        raise CorpusError(f"manifesto inválido ({type(exc).__name__}: {exc})", origin=origem) from exc


def load_dossier_parts(slug: str) -> list[str]:
    """As PARTES do dossiê, na ordem, sem cortar — âncora factual do spawn do agente dono.

    Reusa `corpus.parser.parse_dossier`, o MESMO parser que a ingestão usa para popular
    `crew_dossiers`/`crew_dossier_slices`, e formata com `corpus_contract`, o mesmo
    formatador do adaptador de banco. As duas escolhas são pela mesma razão: o texto que
    chega ao prompt tem de ser idêntico nas duas origens, e reimplementar a separação de
    frontmatter aqui seria a maneira mais fácil de as duas divergirem sem ninguém ver.

    FAIL-LOUD: pasta ausente levanta. A versão anterior devolvia `""`, e era assim que um
    agente perdia o grounding em silêncio — o sintoma aparecia como resposta genérica no
    entregável, a dez passos da causa.

    Não corta: `DOSSIER_FILE_MAX_CHARS`/`DOSSIER_MAX_CHARS` são política do MOTOR, e quem
    a aplica é `engine/loader.load_dossier`, sobre estas partes.
    """
    base = os.path.join(config.CREW_SKILL_DIR, "library", "knowledge", "dossiers", slug)
    if not os.path.isdir(base):
        raise CorpusNotFound("dossiê", slug)
    dossie, slices = parse_dossier(base, root=config.CREW_SKILL_DIR)
    return format_dossier_parts(
        dossie.index_body, [(sl.filename, sl.sources, sl.body) for sl in slices]
    )


def list_squads() -> list[dict]:
    """Catálogo: todos os times em SQUADS_DIR (slug, nome, receita, descrição).

    Manifesto inválido LEVANTA (era `except Exception: continue`). Engolir o erro fazia o
    time sumir do catálogo com resposta HTTP idêntica à de "não há times" — o operador
    não tinha como distinguir corpus quebrado de corpus vazio, e a rota seguia 200.

    Pasta vazia devolve `[]` COM warning, como o adaptador de banco: sem o log, "não há
    times cadastrados" e "o corpus não está neste ambiente" continuam sendo a mesma
    resposta — e o segundo é o caso que dói.
    """
    if not os.path.isdir(config.SQUADS_DIR):
        raise CorpusError("pasta de manifestos ausente", origin=config.SQUADS_DIR)
    nomes = [
        fn for fn in sorted(os.listdir(config.SQUADS_DIR))
        if fn.endswith(".yaml") or fn.endswith(".yml")
    ]
    if not nomes:
        logger.warning(
            "corpus: nenhum manifesto em %s — nenhum time disponível. O corpus está "
            "presente neste ambiente? (CREW_CORPUS_SOURCE=files lê do disco)",
            config.SQUADS_DIR,
        )
        return []
    times = [load_squad(fn.rsplit(".", 1)[0]) for fn in nomes]
    return [
        {"slug": fn.rsplit(".", 1)[0], "name": t.name, "recipe": t.recipe,
         "description": t.description}
        for fn, t in zip(nomes, times)
    ]


def load_rubric(slug: Optional[str]) -> Optional[str]:
    """Rubrica de domínio em `library/knowledge/methods/{slug}.md`.

    `slug` None devolve None — é o "manifesto sem rubrica", que o verificador trata caindo
    nas dimensões canônicas. Slug PREENCHIDO que não existe levanta: o manifesto pediu uma
    verificação específica, e silenciá-la troca o gate pedido por outro sem avisar.

    ⚠ Devolve o CORPO, sem o frontmatter — via `corpus.parser.parse_method`, o mesmo
    parser da ingestão, que é o que garante a paridade por construção.

    A versão anterior fazia `f.read()` cru e mandava o YAML (`name:`, `type:`, `kind:`,
    `description:`, `sources:`) junto. O banco guarda só `crew_methods.body`, então a
    MESMA rubrica chegava diferente ao quality-gate conforme a origem: em modo arquivo, o
    verificador recebia sete linhas de metadado de ingestão como se fossem critério. O
    teste de paridade `-m pg` pegou isto; nenhum teste sem banco pegaria.
    """
    if not slug:
        return None
    path = os.path.join(config.CREW_SKILL_DIR, "library", "knowledge", "methods", f"{slug}.md")
    if not os.path.isfile(path):
        raise CorpusNotFound("método", slug)
    return parse_method(path, root=config.CREW_SKILL_DIR).body



# ── O RunBundle do modo arquivo ─────────────────────────────────────────────


def _agentes_do_manifesto(squad) -> dict[str, Agent]:
    """Os agentes de um manifesto, lidos dos ARQUIVOS.

    ⚠️ Gêmeo de `engine.loader._agentes_do_manifesto`, que faz o mesmo lendo do banco —
    mesmo nome de propósito, para que a divergência entre os dois ramos fique visível a
    quem editar um deles. As duas políticas de falha têm de continuar iguais nos dois:
    membro morto é FAIL-LOUD; synthesizer é FAIL-SOFT (campo de topo do manifesto, só
    algumas fases o bindam — derrubar a sessão por causa dele endureceria um caminho que
    ninguém pediu para endurecer).

    Dedup porque o mesmo agente pode ocupar vários papéis."""
    agents: dict[str, Agent] = {}
    for m in squad.members:
        if m.agent not in agents:
            agents[m.agent] = load_agent(m.agent)

    if squad.synthesizer and squad.synthesizer not in agents:
        try:
            agents[squad.synthesizer] = load_agent(squad.synthesizer)
        except CorpusNotFound as exc:
            logger.warning(
                "synthesizer '%s' indisponível: %s; as fases que o bindam vão para "
                "o orquestrador", squad.synthesizer, exc,
            )
    return agents


def _dossies_por_agente(squad, cap) -> dict[str, str]:
    """Dossiê é do AGENTE (grounding-protocol: cada um lê só o seu), então a chave é o
    slug do agente — é assim que o `_spawn` o procura.

    `cap` é a política de corte, que pertence ao MOTOR e chega por parâmetro: duplicar o
    corte aqui faria o mesmo dossiê caber diferente conforme a origem."""
    dossiers: dict[str, str] = {}
    for m in squad.members:
        if m.dossier and m.agent not in dossiers:
            dossiers[m.agent] = cap(load_dossier_parts(m.dossier))
    return dossiers


def run_bundle_from_files(
    slug: str,
    *,
    cap=None,
    done_artifacts: Optional[list] = None,
    adjustments: Optional[dict] = None,
) -> RunBundle:
    """O `RunBundle` de um time, montado dos ARQUIVOS.

    É o ramo `files` de `engine.loader.load_run_bundle` — não um espelho dele. Esta
    função nasceu em `tests/corpus_files.py`, montada à mão para os testes do motor, com
    o aviso "se esta montagem divergir da do banco, o teste passa e a produção quebra".
    Com `CREW_CORPUS_SOURCE`, ela deixa de ser uma segunda montagem: produção e teste
    percorrem exatamente este código.

    `cap` é a política de corte do dossiê, que pertence ao MOTOR (a janela do modelo é
    dele) e não ao corpus. Resolve tardiamente em `engine.loader.cap_dossier` para não
    criar ciclo de import — e é parâmetro, e não uma cópia local, porque duplicar o corte
    faria o mesmo dossiê caber diferente conforme a origem.

    `done_artifacts`/`adjustments` são estado da SESSÃO, não corpus: quem os lê do banco é
    o loader (só na retomada). Ficam como parâmetro para os testes do motor montarem uma
    retomada sem Postgres.
    """
    if cap is None:
        from engine.loader import cap_dossier as cap  # noqa: PLC0415 — evita ciclo

    squad = load_squad(slug)
    recipe = load_recipe(squad.recipe)

    return RunBundle(
        squad=squad,
        recipe=recipe,
        agents=_agentes_do_manifesto(squad),
        dossiers=_dossies_por_agente(squad, cap),
        rubric=load_rubric(squad.quality_gate.rubric if squad.quality_gate else None),
        visual=(
            load_visual_bundle(recipe.readout_template) if recipe.readout_template else None
        ),
        done_artifacts=list(done_artifacts or []),
        adjustments=dict(adjustments or {}),
    )

# Sem adaptação assíncrona aqui. Quem roda no event loop (rotas, triagem) chama
# `corpus_source`, que faz o despacho e leva estas leituras para `asyncio.to_thread` —
# manter dublês-corrotina neste módulo duplicaria a porta e deixaria um segundo caminho,
# não despachado, à disposição de quem importasse errado.
