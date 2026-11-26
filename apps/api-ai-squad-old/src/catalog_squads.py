"""Composição dos squads da biblioteca (spec `library-squads-somente-do-crew-data`).

`GET /squad/catalog/library-squads` serve os times do CORPUS EM ARQUIVO: os manifestos de
`crew_data/squads/*.yaml` resolvidos contra os agentes de `crew_data/library/agents/`. Só
isso — a pasta é a fonte inteira do payload.

⚠ ESTA ROTA NÃO RESPEITA `CREW_CORPUS_SOURCE`, E É DE PROPÓSITO.

A spec `library-squads-do-corpus` (G6) a fazia despachar pela porta `corpus_source` e
completar o retrato com os campos de VITRINE de `crew.squads` (categoria, palavras-chave,
base de conhecimento, avatar do orquestrador). Duas fontes, e nenhuma fixa: a rota
respondia coisas diferentes por ambiente, porque o banco é uma CÓPIA que só anda quando
alguém roda o ingestor, enquanto a pasta é o que se edita e se versiona. A divergência
entre as duas era silenciosa — mesmo 200, cards diferentes.

A spec `library-squads-somente-do-crew-data` fecha a rota na pasta. O preço é explícito
(D-2): `category`, `knowledgeIds` e o `avatarUrl` do orquestrador não existem no corpus e
somem do payload; `keywords` sai `[]`. Nenhum deles vinha do corpus, e é o retrato que dev
já mostra desde `crew-corpus-fonte-configuravel`. O motor continua em `CREW_CORPUS_SOURCE`:
a flag não morreu, perdeu alcance sobre UMA rota de leitura.

Irmã de `catalog_profiles.py` na forma (composição fora de `store_catalog` e de `routes/
catalog.py`, que é HTTP puro), mas não mais na fonte: aquela rota segue na flag e na vitrine.

⚠ O manifesto carrega `context`, `posture` e `quality_gate` — texto que vira prompt do motor
— e os agentes vêm de tabelas com `model`/`persona`. `/squad/*` é publicado pelo ALB sem
auth. Por isso a montagem é CAMPO A CAMPO: nada de `model_dump()` de `Squad` no caminho da
resposta. Não adicione campo a este payload sem revisar `tests/test_nao_vaza_llm.py`.
"""

from __future__ import annotations

import asyncio
import logging

import catalog_profiles
import corpus_files
from corpus_contract import AgentProfile
from engine.models import Squad

logger = logging.getLogger(__name__)

# Copy de UI do lead sintético. NÃO é conteúdo do corpus: o manifesto declara só o TÍTULO do
# orquestrador (`orchestrator.title`), nunca um agente. Estas duas frases descrevem o que o
# orquestrador faz em QUALQUER receita — por isso são fixas.
#
# A descrição do expert `facilitador` do seed não serve aqui: ela diz "conduz o workshop de
# ideação", falso para os três comitês de crise.
_ORQUESTRADOR_ROLE = "Orquestrador da sessão"
_ORQUESTRADOR_DESCRICAO = "Conduz a sessão e consolida a síntese final."


def orchestrator_id(squad_slug: str) -> str:
    """Id do lead sintético do time. Prefixado para nunca colidir com slug de agente do
    corpus nem com id de expert do seed — os três convivem na mesma lista no front."""
    return f"orch:{squad_slug}"


# ── Membros ──────────────────────────────────────────────────────────────────


def _agentes_do_manifesto(manifesto: Squad) -> list[str]:
    """Agentes do time, na ordem de exibição.

    O `synthesizer` é campo PRÓPRIO do manifesto, fora de `members` — mas o motor o spawna e
    a vitrine já o trata como membro. Omiti-lo mostraria um time menor do que o que executa,
    então ele entra ao final, e só quando ainda não estiver entre os membros (2 dos 6
    manifestos de hoje o repetem).
    """
    agentes = [b.agent for b in manifesto.members]
    if manifesto.synthesizer and manifesto.synthesizer not in agentes:
        agentes.append(manifesto.synthesizer)
    return agentes


def _membros(slug: str, agentes: list[str], perfis: dict[str, AgentProfile]) -> list[dict]:
    """`SquadMember` do front por agente resolvido no corpus.

    Duas exclusões, ambas com WARNING porque as duas significam corpus inconsistente:

    - agente REPETIDO no manifesto: `SquadMember` é chaveado por `expertId`, e o id do nó da
      árvore do front (`sq:<time>/ex:<agente>`) também — repetir duplicaria a chave de
      render, não o membro;
    - agente FORA do corpus: o front resolve membro por `experts.find(...)`, que devolve
      `undefined` e some com o card sem erro. Descartar aqui troca um sumiço silencioso por
      uma linha de log que nomeia o culpado.
    """
    out: list[dict] = []
    vistos: set[str] = set()
    for agente in agentes:
        if agente in vistos:
            logger.warning(
                "catalog_squads: squad '%s' repete o agente '%s' — 2ª ocorrência descartada",
                slug, agente,
            )
            continue
        perfil = perfis.get(agente)
        if perfil is None:
            logger.warning(
                "catalog_squads: squad '%s' cita o agente '%s', que não está no corpus — "
                "membro descartado", slug, agente,
            )
            continue
        vistos.add(agente)
        out.append({"expertId": agente, "skillIds": [m.slug for m in perfil.methods]})
    return out


# ── Composição ───────────────────────────────────────────────────────────────


def _to_squad_dict(slug: str, manifesto: Squad, membros: list[dict]) -> dict:
    """`Squad` do manifesto → o `ExpertSquad` camelCase do front.

    `name` e `mission` vêm do manifesto (decisão D-5 da spec original), agora sem "a não ser
    que a vitrine tenha": manifesto sem `description` sai com `mission` VAZIA, e o card fica
    sem subtítulo. Era a última concessão à vitrine, e cai com ela (D-2) — o corpus é a fonte
    inteira, inclusive quando o que ele tem é nada.

    `keywords` sai sempre `[]` e `category`/`knowledgeIds` nunca aparecem: são campos que só
    existem em `crew.squads`. Ficam no payload como lista vazia / chave ausente porque é o
    contrato que o front já consome (é o retrato de dev desde `crew-corpus-fonte-configuravel`).
    """
    return {
        "id": slug,
        "name": manifesto.name,
        "mission": manifesto.description or "",
        "recipe": manifesto.recipe,
        # Igual ao `id` por construção (o slug do manifesto É o engineSlug). Vai no payload
        # para o front tratar squad do corpus e squad da vitrine pelo mesmo campo.
        "engineSlug": slug,
        # Time do corpus é executável por definição — o "preview" é o que só existe na vitrine.
        "status": "live",
        "leadId": orchestrator_id(slug),
        "leadTitle": manifesto.orchestrator_title,
        "members": membros,
        "keywords": [],
    }


def _to_orchestrator_dict(slug: str, manifesto: Squad) -> dict:
    """Lead sintético do time, no shape `Expert` do front.

    Um por manifesto (e não um compartilhado) porque o título varia: "Facilitador" na
    ideação, "Coordenador do Comitê" nos comitês de crise.

    Sai SEM `avatarUrl`: o avatar oficial era emprestado do expert `facilitador` da vitrine,
    e a vitrine saiu (D-2). `sexo`/`idade`/`tone` continuam preenchidos pelo mesmo derivado
    determinístico do slug que já servia de fallback, então o front cai no DiceBear em vez de
    renderizar card sem rosto.
    """
    seed = catalog_profiles.hash_slug(slug)
    return {
        "id": orchestrator_id(slug),
        "name": manifesto.orchestrator_title,
        "role": _ORQUESTRADOR_ROLE,
        "description": _ORQUESTRADOR_DESCRICAO,
        "traits": [],
        "kind": "expert",
        "sexo": "Feminino" if seed % 2 == 0 else "Masculino",
        "idade": 35,
        "tone": catalog_profiles.TONES[seed % len(catalog_profiles.TONES)],
        "skills": [],
    }


# ── Leitura do disco ─────────────────────────────────────────────────────────


def _montar_do_disco() -> dict:
    """Lê `crew_data/` e monta o payload inteiro. SÍNCRONA de propósito.

    Todas as leituras de arquivo desta rota moram nesta função, e é ela — não cada leitura —
    que vai para `asyncio.to_thread` em `list_library_squads`. Um hop de thread em vez de
    1 + N + 1: o event loop deste processo serve o SSE de TODAS as sessões em andamento, e
    cada ida e volta de thread é uma oportunidade de intercalar (o custo que `corpus_source`
    documenta ao levar cada leitura individualmente).

    Também torna o retrato CONSISTENTE: manifestos e perfis são lidos na mesma passagem, sem
    janela para alguém reescrever a pasta no meio.

    São 1 + N leituras (`list_squads` devolve o catálogo sem membros; cada manifesto exige o
    seu `load_squad`). O N+1 é aceito e herdado do desenho original (DD-8): são 2 manifestos
    hoje, e o disco é local ao container.

    Qualquer erro PROPAGA — `corpus_files` levanta `CorpusError` com o caminho resolvido para
    pasta ausente e para manifesto inválido. Corpus quebrado não pode responder 200 com uma
    lista curta: seria indistinguível de "não há times".
    """
    manifestos = corpus_files.list_squads()
    perfis: dict[str, AgentProfile] = {p.slug: p for p in corpus_files.list_agent_profiles()}

    squads: list[dict] = []
    orquestradores: list[dict] = []
    for entrada in manifestos:
        slug = entrada["slug"]
        manifesto = corpus_files.load_squad(slug)
        membros = _membros(slug, _agentes_do_manifesto(manifesto), perfis)
        squads.append(_to_squad_dict(slug, manifesto, membros))
        orquestradores.append(_to_orchestrator_dict(slug, manifesto))

    return {"squads": squads, "orchestrators": orquestradores}


async def list_library_squads() -> dict:
    """Squads da biblioteca: os manifestos de `crew_data/squads/`, e nada mais.

    Os orquestradores viajam em lista PRÓPRIA, e não dentro de cada squad, porque são leads
    sintéticos: não são agentes do corpus e não podem entrar em `/squad/catalog/profiles`
    sem poluir a aba Perfis. O front os junta à sua pool de experts.

    ⚠ Não consulta o banco. Em NENHUM modo — ver o ⚠ do topo do módulo. Nada aqui olha para
    `config.CORPUS_SOURCE`, e é essa ausência que o teste
    `test_modo_db_ainda_le_do_disco_sem_tocar_o_banco` fixa: um `if` de conveniência que
    voltasse a completar o retrato pelo banco devolveria a rota ao estado de responder coisas
    diferentes por ambiente, e passaria despercebido em dev, que roda `files`.
    """
    return await asyncio.to_thread(_montar_do_disco)
