"""Triagem do desafio → times sugeridos pela LLM.

Substitui o ranqueamento por keywords que rodava no NAVEGADOR (`select-squad.ts`), que
partia de um time default hardcoded e, na prática, sugeria sempre o mesmo. Aqui a escolha
é da LLM e o universo de escolha é o catálogo REAL persistido.

Duas regras governam o módulo:

1. **A LLM escolhe, não inventa.** Ela recebe os ids candidatos e devolve ids. O que volta
   é validado contra o índice do catálogo; `engineSlug` e `name` da resposta são lidos do
   BANCO, nunca do texto do modelo. Id alucinado é descartado — não vira execução.
2. **Sem time não há sugestão.** Nada de cair num default quando a LLM falha ou quando
   nada válido sobra: responde 502. É a mesma disciplina do resto do serviço (ver o
   bloco "Config obrigatória" em `config.py`) — o fail-soft aqui reapareceria lá na
   frente como um entregável do time errado.

Montado sob `/squad` (ver `main.py`), logo o path externo é `POST /squad/triage/suggest`.
"""

from __future__ import annotations

import logging
import uuid

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from starlette.concurrency import run_in_threadpool

import config
import store_catalog
from llm.provider import get_llm_provider, medindo
from llm.usage import OP_TRIAGE, UsageIdentity, user_id_do_sub
from routes._guard import guard as _guard
from tenant import get_current_user_id, get_resolved_tenant_id

router = APIRouter()
log = logging.getLogger(__name__)


# ── Contrato ─────────────────────────────────────────────────────────────────


class SuggestRequest(BaseModel):
    challenge: str
    # Default DE CONTRATO (mesma natureza do `hitl` de CreateSession): governa o TAMANHO
    # da lista, não QUAL time roda. Nenhum default deste módulo escolhe time.
    limit: int = Field(default=3, ge=1, le=5)

    @field_validator("challenge")
    @classmethod
    def _challenge_nao_vazio(cls, v: str) -> str:
        if not (v or "").strip():
            raise ValueError("challenge vazio")
        return v.strip()


class SquadSuggestion(BaseModel):
    """Um time sugerido. `squadId`/`engineSlug`/`name` vêm do catálogo; só o
    `rationale` é texto da LLM."""

    squadId: str
    engineSlug: str
    name: str
    rationale: str


class SuggestResponse(BaseModel):
    """Resposta da triagem.

    ⚠ NÃO ACRESCENTE campo que identifique provider/modelo. Qual LLM roda no backend é
    detalhe de operação: expor isso entrega ao cliente (e a quem chega em `/squad/*`, que
    o ALB publica sem auth) o mapa de qual fornecedor atacar e qual modelo tentar
    manipular. A rastreabilidade "qual modelo produziu esta sugestão" vive no LOG do
    servidor, onde só o operador lê."""

    # Ordenados do mais para o menos aderente — a ORDEM é o ranking.
    suggestions: list[SquadSuggestion]


# ── Saída estruturada da LLM ─────────────────────────────────────────────────


class _LlmChoice(BaseModel):
    squad_id: str
    rationale: str


class _LlmChoices(BaseModel):
    choices: list[_LlmChoice]


# ── Prompt ───────────────────────────────────────────────────────────────────


def _system_prompt() -> str:
    return (
        "Você é o orquestrador de triagem do Aira Squad. Recebe um desafio de negócio e "
        "escolhe, entre os times disponíveis, os mais aderentes.\n"
        "Regras:\n"
        "- Escolha APENAS entre os ids listados na mensagem do usuário. Nunca invente um id.\n"
        "- Ordene do mais aderente para o menos aderente.\n"
        "- Não repita o mesmo id.\n"
        "- Se poucos times servirem, devolva poucos. Não complete a lista para atingir o "
        "limite pedido.\n"
        "- Escreva a justificativa em português do Brasil, uma frase, sem CAPSLOCK, "
        "explicando o que naquele time atende ao desafio."
    )


def _user_prompt(challenge: str, candidatos: list[dict], limit: int) -> str:
    """Desafio + catálogo em linhas `id | nome | missão | keywords`.

    Só entram os campos que ajudam a decidir. Membros, habilidades e `knowledgeIds`
    ficam de fora: engordam o contexto e não mudam a aderência do time ao desafio."""
    linhas = [
        " | ".join(
            [
                q["id"],
                q.get("name") or "",
                q.get("mission") or "",
                ", ".join(q.get("keywords") or []),
            ]
        )
        for q in candidatos
    ]
    return (
        f"Desafio:\n{challenge}\n\n"
        f"Times disponíveis (id | nome | missão | palavras-chave):\n"
        + "\n".join(linhas)
        + f"\n\nDevolva no máximo {limit} times."
    )


# ── Rota ─────────────────────────────────────────────────────────────────────


@router.post("/triage/suggest", response_model=SuggestResponse)
async def suggest_squads(
    req: SuggestRequest,
    tenant_id: str = Depends(get_resolved_tenant_id),
    sub: str = Depends(get_current_user_id),
) -> SuggestResponse:
    """Times do catálogo mais aderentes ao desafio, escolhidos pela LLM configurada.

    401 sem `x-user-sub` · 422 desafio vazio / `limit` fora de 1..5 · 503 catálogo
    indisponível · 502 catálogo sem time executável, LLM indisponível ou nenhuma escolha
    válida.

    ⚠ Esta rota vive na árvore `src/routes/` da v1, mas é ROTA, não motor — o motor v1 é
    que está fora do escopo da coleta de consumo. Ela segue sendo a única entrada de
    triagem do front hoje, então deixá-la de fora seria deixar de fora a triagem que de
    fato roda em produção.

    ⚠ O 401 é MUDANÇA DE COMPORTAMENTO, pelas mesmas razões da v2 (`triage_v2.py`): a
    chamada gasta token de um cliente, e um custo sem dono é o defeito que a coleta
    existe para fechar. A dependency resolve ANTES da validação do body — sem header, um
    corpo inválido responde 401, não 422."""
    squads = await _guard(store_catalog.list_squads("live"))

    # Um time sem `engineSlug` não tem receita no motor: sugeri-lo produziria um card
    # que o botão Executar não consegue acionar. Fora do universo de escolha.
    candidatos = [q for q in squads if (q.get("engineSlug") or "").strip()]
    if not candidatos:
        # Antes de gastar LLM: o problema é de catálogo, e a chamada não mudaria isso.
        raise HTTPException(
            status_code=502,
            detail="catálogo sem time executável (nenhum time live com engineSlug)",
        )

    provider = get_llm_provider()
    # Só para o log do servidor — nunca entra na resposta (ver SuggestResponse).
    modelo = f"{config.LLM_PROVIDER}:{config.active_model()}"
    # Uma triagem não é uma sessão: sem `session_id` a que se ligar, o `correlation_id` é
    # próprio e nasce aqui. É por ele que o api-app agrupa o custo desta chamada.
    usage_id = UsageIdentity(
        tenant_id=tenant_id,
        correlation_id=uuid.uuid4().hex,
        operation=OP_TRIAGE,
        # A guarda de forma roda AQUI, na borda: uma vez por request, e não uma vez por
        # chamada LLM (RN-035). Nesta rota dá no mesmo — é uma chamada — mas a regra é a
        # mesma da sessão, onde são dezenas, e divergir faria o log mudar de volume
        # dependendo de qual entrada o usuário usou.
        user_id=user_id_do_sub(sub),
    )

    def _sugere() -> _LlmChoices:
        """A chamada bloqueante, com o escopo de custo em volta.

        ⚠ O `medindo()` abre AQUI, dentro do callable que vai ao `run_in_threadpool`, e
        não em volta do `await`. A identidade viaja num `threading.local()`, e o worker do
        threadpool é OUTRA thread: um escopo aberto do lado de fora compila, roda, não
        emite erro e publica ZERO evento.

        `session=` recebe o correlation porque, no evento LOCAL de timing, ele é o que
        agrupa — a triagem não tem sessão a que pertencer.
        """
        with medindo(usage_id=usage_id, session=usage_id.correlation_id,
                     bloco="triage"):
            return provider.structured(
                _system_prompt(),
                _user_prompt(req.challenge, candidatos, req.limit),
                _LlmChoices,
            )

    try:
        # `structured` é BLOQUEANTE (SDK síncrono). Numa rota async isso travaria o event
        # loop — que aqui é o mesmo do pool asyncpg e dos streams SSE em curso.
        escolhas: _LlmChoices = await run_in_threadpool(_sugere)
    except Exception as exc:  # provider fora, timeout, JSON irrecuperável
        # A exceção COMPLETA vai só para o log. Erro de provider costuma carregar o
        # endpoint, o nome do deployment e o modelo no texto — devolvê-lo ao cliente
        # vazaria pela mensagem exatamente o que o schema deixou de expor.
        log.warning("[triage] sugestão falhou (model=%s): %s", modelo, exc)
        raise HTTPException(
            status_code=502, detail="não foi possível sugerir times agora"
        ) from exc

    sugestoes = _validar(escolhas, candidatos, req.limit)
    if not sugestoes:
        # A LLM respondeu, mas nada aproveitável (só ids inexistentes). Sem sugestão o
        # front não mostra time — melhor que oferecer um que ninguém escolheu.
        log.warning("[triage] nenhuma escolha válida (model=%s)", modelo)
        raise HTTPException(
            status_code=502, detail="a triagem não indicou nenhum time válido do catálogo"
        )

    return SuggestResponse(suggestions=sugestoes, model=modelo)


def _validar(
    escolhas: _LlmChoices, candidatos: list[dict], limit: int
) -> list[SquadSuggestion]:
    """Escolhas da LLM → sugestões do catálogo.

    Descarta id fora do catálogo, deduplica preservando a primeira posição e corta em
    `limit`. Os dados exibidos/enviados (`name`, `engineSlug`) saem do BANCO."""
    indice = {q["id"]: q for q in candidatos}
    vistos: set[str] = set()
    out: list[SquadSuggestion] = []
    for c in escolhas.choices:
        sid = (c.squad_id or "").strip()
        squad = indice.get(sid)
        if squad is None:
            log.warning("[triage] id fora do catálogo descartado: %r", sid)
            continue
        if sid in vistos:
            continue
        vistos.add(sid)
        out.append(
            SquadSuggestion(
                squadId=sid,
                engineSlug=squad["engineSlug"],
                name=squad["name"],
                rationale=(c.rationale or "").strip(),
            )
        )
        if len(out) == limit:
            break
    return out
