"""Tipos compartilhados pelas DUAS origens do corpus (banco e arquivo).

O corpus tem dois adaptadores — `store_corpus.py` (tabelas `crew_*`) e `corpus_files.py`
(`crew_data/` + `crew_data/squads/`) — e a origem ativa é escolhida por `CREW_CORPUS_SOURCE`
(spec `crew-corpus-fonte-configuravel`). O que mora aqui é o que os dois precisam
compartilhar sem um depender do outro: sem este módulo, o leitor de arquivo importaria
`CorpusNotFound` do módulo de BANCO — dependência invertida que reapareceria no primeiro
`except` e amarraria o modo `files` ao código de Postgres.

`VisualBundle` NÃO mora aqui: é tipo de domínio e vive em `engine.models`, junto de
`Recipe` e `Squad`. `store_corpus` re-exporta `CorpusNotFound` por compatibilidade.
"""

from __future__ import annotations

from typing import Iterable, Sequence

from pydantic import BaseModel, Field


def format_dossier_parts(
    index_body: str, slices: Iterable[tuple[str, Sequence[str], str]]
) -> list[str]:
    """Monta as PARTES de um dossiê no formato que vai para o prompt do agente.

    Vive aqui porque as duas origens precisam produzir o MESMO texto: se o banco e o
    arquivo formatarem por conta própria, o mesmo dossiê gera prompts diferentes conforme
    a flag — e "trocar a origem" passaria a mudar o resultado do motor. Com uma função
    só, a paridade é estrutural, não algo que um teste de comparação precisa vigiar.

    `slices` é `(filename, sources, body)` na ordem em que devem aparecer.

    Formato:

        ### INDEX.md
        {index_body}

        ### {filename}
        _Fontes: a; b_
        {body}

    Duas escolhas deliberadas: o frontmatter YAML (`dossier:`, `slice:`, `sources:`) NÃO
    entra — é metadado de ingestão e só ocuparia janela do modelo; mas `sources` volta
    como prosa, porque é conteúdo de grounding e o agente cita a fonte.

    NÃO corta. O cap (`DOSSIER_FILE_MAX_CHARS`/`DOSSIER_MAX_CHARS`) é política do MOTOR,
    aplicada em `engine/loader` — cortar aqui aplicaria o limite duas vezes.
    """
    partes: list[str] = []
    if (index_body or "").strip():
        partes.append(f"### INDEX.md\n{index_body.strip()}")
    for filename, sources, body in slices:
        corpo = (body or "").strip()
        if not corpo:
            continue
        fontes = [str(f).strip() for f in (sources or []) if str(f).strip()]
        cabecalho = f"### {filename}"
        if fontes:
            cabecalho += f"\n_Fontes: {'; '.join(fontes)}_"
        partes.append(f"{cabecalho}\n{corpo}")
    return partes


class CorpusNotFound(LookupError):
    """Slug pedido não existe no corpus (em qualquer das duas origens).

    Herda de `LookupError`, NÃO de `OSError`: se algum `except FileNotFoundError` do
    tempo do loader de arquivo ficar para trás, ele deixa de casar e a rota devolve 500
    — barulhento. Se herdasse de OSError, o handler antigo continuaria "funcionando" e
    a migração passaria despercebida até alguém investigar um 404 que nunca acontece.
    """

    def __init__(self, entidade: str, slug: str) -> None:
        self.entidade = entidade
        self.slug = slug
        super().__init__(f"{entidade} '{slug}' não existe no corpus")


class AgentProfileMethod(BaseModel):
    """Um método vinculado a um agente, no shape que a biblioteca (front) precisa —
    NÃO no shape de `AgentMethodBinding` (que carrega `agent_slug`, redundante aqui)."""

    slug: str
    name: str
    purpose: str = ""
    modes: list[str] = Field(default_factory=list)


class AgentProfile(BaseModel):
    """Um agente do corpus para a biblioteca de Perfis (spec `library-perfis-do-crew-data`).

    ⚠ Campo ausente DE PROPÓSITO, não por esquecimento: `persona` (vira o system prompt do
    spawn) e `model`/`source_path`/`content_hash` (identificador de LLM e proveniência do
    arquivo). `/squad/*` é publicado pelo ALB sem auth — a mesma razão pela qual
    `store_corpus.load_agent` não copia `model` para `engine.models.Agent`. Aqui a defesa é
    estrutural: o tipo não TEM o campo, então nem um `.model_dump()` desatento o alcança.
    Não adicione nenhum desses quatro campos sem revisar `tests/test_nao_vaza_llm.py`.
    """

    slug: str
    name: str
    archetype: str
    description: str = ""
    methods: list[AgentProfileMethod] = Field(default_factory=list)
