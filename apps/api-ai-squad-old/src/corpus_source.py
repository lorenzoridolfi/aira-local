"""Porta ASSÍNCRONA do corpus — o ponto único de decisão da origem para quem roda no
event loop (rotas e triagem).

Irmã de `engine/loader.py`, que faz o mesmo para quem roda em THREAD. Duas portas e não
uma porque a fronteira do serviço é o CONTEXTO DE EXECUÇÃO: o pool asyncpg é preso ao loop
do app, então a thread do worker precisa de `db.db_call` no modo banco, e chamar `db_call`
de dentro do loop é deadlock permanente. Um despachante só teria de servir os dois, e o
lado errado da escolha trava o processo sem exceção e sem log.

Por que o `if` não mora dentro do `store_corpus`: o módulo cujo docstring é "leitura do
corpus em PostgreSQL" passaria a servir arquivo, e a implementação de banco teria de sair
dele mesmo assim para não recursionar. O ganho seria não mexer em três imports.

⚠ No modo `files`, a leitura vai para `asyncio.to_thread`. Este loop serve os streams SSE
de TODAS as sessões em andamento: ler ~6 YAMLs de forma síncrona aqui pausa o keepalive de
todo mundo. O custo é um hop de thread numa rota que já faz I/O.
"""

from __future__ import annotations

import asyncio

import config
import corpus_files
import store_corpus
from corpus_contract import AgentProfile, CorpusNotFound  # noqa: F401 — reexport p/ as rotas
from engine.models import Agent, Recipe, Squad, VisualBundle

# As leituras que compõem a porta. Existe como constante porque `test_corpus_contract`
# a usa para provar que os dois adaptadores expõem a mesma superfície — duas
# implementações da mesma porta divergem em silêncio, e é a divergência que quebraria a
# promessa de que a flag só troca a origem.
FUNCOES = (
    "load_recipe",
    "load_agent",
    "load_squad",
    "list_squads",
    "load_dossier_parts",
    "load_rubric",
    "load_visual_bundle",
    "list_agent_profiles",
)


def _do_arquivo() -> bool:
    """Origem ativa, lida A CADA CHAMADA (mesma razão de `engine.loader._do_arquivo`:
    imutável em produção, alternável por `monkeypatch` de uma linha no teste)."""
    return config.CORPUS_SOURCE == "files"


async def load_recipe(slug: str) -> Recipe:
    if _do_arquivo():
        return await asyncio.to_thread(corpus_files.load_recipe, slug)
    return await store_corpus.load_recipe(slug)


async def load_agent(slug: str) -> Agent:
    if _do_arquivo():
        return await asyncio.to_thread(corpus_files.load_agent, slug)
    return await store_corpus.load_agent(slug)


async def load_squad(slug: str) -> Squad:
    if _do_arquivo():
        return await asyncio.to_thread(corpus_files.load_squad, slug)
    return await store_corpus.load_squad(slug)


async def list_squads() -> list[dict]:
    if _do_arquivo():
        return await asyncio.to_thread(corpus_files.list_squads)
    return await store_corpus.list_squads()


async def load_dossier_parts(slug: str) -> list[str]:
    if _do_arquivo():
        return await asyncio.to_thread(corpus_files.load_dossier_parts, slug)
    return await store_corpus.load_dossier_parts(slug)


async def load_rubric(slug: str | None) -> str | None:
    if _do_arquivo():
        return await asyncio.to_thread(corpus_files.load_rubric, slug)
    return await store_corpus.load_rubric(slug)


async def load_visual_bundle(path: str) -> VisualBundle | None:
    if _do_arquivo():
        return await asyncio.to_thread(corpus_files.load_visual_bundle, path)
    return await store_corpus.load_visual_bundle(path)


async def list_agent_profiles() -> list[AgentProfile]:
    if _do_arquivo():
        return await asyncio.to_thread(corpus_files.list_agent_profiles)
    return await store_corpus.list_agent_profiles()
