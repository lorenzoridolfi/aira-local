"""POST /squad/triage/suggest/v2 — o processo de triagem do `api-ai-squad-legacy`
(`sessions/analyze` + `domain/dispatch/`), replicado aqui como a v2 da triagem.

Difere da v1 (`routes/triage.py`) só na DECISÃO: lá a LLM devolve um ranking e o
cliente lê `suggestions[0]` como escolhido. Aqui o guardrail decide — 1 candidato
roteia direto (`selected`); 2+ ou 0 candidatos nunca resolvem sozinhos, viram
`options` para o usuário escolher (`triage_choice.resolve`). Mesmo transporte da v1
(POST JSON síncrono, sem SSE, sem sessão) — o que mudou é a decisão, não o canal.

A v1 continua intocada nesta rota-irmã: convivem até o front migrar.

Montado sob `/squad` (ver `main.py`), logo o path externo é
`POST /squad/triage/suggest/v2`.
"""

from __future__ import annotations

import logging
import uuid

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, field_validator

from starlette.concurrency import run_in_threadpool

import config
import triage_catalog
import triage_choice
from llm.provider import get_llm_provider, medindo
from llm.usage import OP_TRIAGE_V2, UsageIdentity, user_id_do_sub
from routes._guard import guard as _guard
from tenant import get_current_user_id, get_resolved_tenant_id

router = APIRouter()
log = logging.getLogger(__name__)


class SuggestRequestV2(BaseModel):
    """Sem `limit`: o guardrail decide quantos candidatos há — um parâmetro de
    tamanho reintroduziria o servidor cortando/completando a lista, que é
    exatamente a eleição de vencedor que esta v2 elimina. Campo extra é 422
    (`extra="forbid"`), não ignorado em silêncio — um cliente que ainda manda
    `limit` precisa saber que o campo não existe mais aqui."""

    model_config = ConfigDict(extra="forbid")

    challenge: str

    @field_validator("challenge")
    @classmethod
    def _challenge_nao_vazio(cls, v: str) -> str:
        if not (v or "").strip():
            raise ValueError("challenge vazio")
        return v.strip()


@router.post("/triage/suggest/v2")
async def suggest_squads_v2(
    req: SuggestRequestV2,
    tenant_id: str = Depends(get_resolved_tenant_id),
    sub: str = Depends(get_current_user_id),
) -> dict:
    """Times sugeridos pelo Dispatcher, com o guardrail de escolha do legacy.

    Resposta: `{"selected": {squadId, engineSlug, name}}` (1 candidato) OU
    `{"prompt", "options": [{squadId, engineSlug, name, reason}]}` (2+ candidatos,
    ou 0 — options vira o catálogo inteiro).

    401 sem `x-user-sub` · 422 desafio vazio · 502 catálogo sem time executável, LLM
    indisponível · 503 catálogo indisponível (banco fora).

    ⚠ O 401 é MUDANÇA DE COMPORTAMENTO: esta rota não exigia identidade. Ela passa a
    exigir porque a chamada gasta token de um cliente, e um custo sem dono é o defeito
    que a coleta de consumo existe para fechar. É o mesmo `Depends` das rotas de sessão,
    e ele resolve ANTES da validação do body — um POST sem header e com corpo inválido
    responde 401, não 422 (ver a nota MEDIDO em `tenant.get_resolved_tenant_id`).

    ⚠ Segundo efeito da dependency: com o banco fora, o 503 agora pode vir da resolução
    do tenant ("Serviço temporariamente indisponível") em vez do `_guard` do catálogo
    ("catálogo indisponível (sem persistência)") — a dependency roda primeiro. O status é
    o mesmo; muda a mensagem, e é a mesma que as rotas de sessão já devolvem."""
    catalog = await _guard(triage_catalog.build_catalog())
    if not catalog:
        # Antes de gastar LLM: o problema é de catálogo, e a chamada não mudaria isso.
        raise HTTPException(
            status_code=502,
            detail="catálogo sem time executável (nenhum time live com engineSlug)",
        )

    provider = get_llm_provider()
    # Só para o log do servidor — nunca entra na resposta (mesma regra da v1).
    modelo = f"{config.LLM_PROVIDER}:{config.active_model()}"
    prompt = triage_choice.build_triage_prompt(req.challenge, catalog)
    # Uma triagem não é uma sessão: não há `session_id` a que se ligar, então o
    # `correlation_id` é próprio e nasce aqui. É por ele que o api-app agrupa o custo
    # desta chamada.
    usage_id = UsageIdentity(
        tenant_id=tenant_id,
        correlation_id=uuid.uuid4().hex,
        operation=OP_TRIAGE_V2,
        # Idêntico à v1 (`triage.py`), e de propósito: as duas rotas divergem só na
        # decisão e na `operation`. Ver RN-035 para por que a guarda mora na borda.
        user_id=user_id_do_sub(sub),
    )

    def _sugere():
        """A chamada bloqueante, com o escopo de custo em volta.

        ⚠ O `medindo()` abre AQUI, dentro do callable que vai ao `run_in_threadpool`, e
        não em volta do `await`. A identidade viaja num `threading.local()`, e o worker
        do threadpool é OUTRA thread: um escopo aberto do lado de fora compila, roda,
        não emite erro e publica ZERO evento (design §3.1). É o mesmo motivo pelo qual
        o `_spawn` do runner v2 embrulha o callable e não o `ex.map`.

        `session=` recebe o correlation porque, no evento LOCAL de timing, ele é o que
        agrupa — a triagem não tem sessão a que pertencer.
        """
        with medindo(usage_id=usage_id, session=usage_id.correlation_id,
                     bloco="triage_v2"):
            return provider.structured("", prompt, triage_choice.TriageMatchesModel)

    try:
        # `structured` é BLOQUEANTE (SDK síncrono); confinado ao threadpool para não
        # travar o event loop (mesmo do pool asyncpg e dos streams SSE em curso).
        # Sem `system`: o legacy (`invoke_triage`) manda UMA única mensagem de
        # usuário, sem papel de sistema — o guardrail já está no texto do prompt.
        matches = await run_in_threadpool(_sugere)
    except Exception as exc:  # provider fora, timeout, JSON irrecuperável
        # A exceção COMPLETA vai só para o log — o texto costuma carregar
        # endpoint/deployment/modelo, que a resposta ao cliente nunca pode expor.
        log.warning("[triage_v2] sugestão falhou (model=%s): %s", modelo, exc)
        raise HTTPException(
            status_code=502, detail="não foi possível sugerir times agora"
        ) from exc

    validated = triage_choice.validar(matches, catalog)
    if not matches.candidates:
        log.warning("[triage_v2] nenhum time casou (model=%s)", modelo)
    elif not validated:
        log.warning(
            "[triage_v2] %d id(s) descartado(s) por estar(em) fora do catálogo (model=%s)",
            len(matches.candidates), modelo,
        )
    return triage_choice.resolve(validated, catalog)
