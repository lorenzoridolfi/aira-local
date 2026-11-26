"""
Verificação independente do entregável (quality-gate).

Porta o system-agent `verificador-independente` do crew_v1.4 ao motor: depois que o
entregável é construído, um agente de CONTEXTO FRESCO (não viu o processo, só o
entregável) aplica uma rubrica dimensão a dimensão e devolve um veredito estruturado
(`pass | pass-com-ressalvas | fail`). É opt-in por manifesto (`Squad.quality_gate`).

Fail-soft: provider que cai ou JSON que não parseia vira `ok=False` — a UI mostra
"verificação indisponível" em vez de quebrar; o entregável segue válido.
"""

from __future__ import annotations

import json
import logging
from typing import Optional

from pydantic import BaseModel, Field

import config
from engine.models import Verdict, VerdictDimension, VerdictItem
from llm.provider import LLMProvider
from run_trace import NULL_TRACE, PHASE_QUALITY_GATE

logger = logging.getLogger(__name__)


class VerdictPayload(BaseModel):
    """Forma que o LLM devolve (espelha _SCHEMA) — é o Verdict SEM o campo `ok`, que
    é da ai-squad (fail-soft), não do modelo. Alimentado ao structured() tipado; o
    mapeamento/normalização final fica em _to_verdict."""
    veredito: str = ""
    dimensoes: list[VerdictDimension] = Field(default_factory=list)
    itens: list[VerdictItem] = Field(default_factory=list)

# As 6 dimensões canônicas da primitiva independent-check (engine/system-agents/
# verificador-independente.md). Sem rubrica de domínio no manifesto, são estas que
# o verificador aplica.
CANONICAL_DIMENSIONS = [
    "Completude vs. contrato",
    "Consistência interna",
    "Diversidade de lentes preservada",
    "Grounding e proveniência",
    "Pontos cegos preservados",
    "Acionabilidade",
]

_DIMENSION_HELP = {
    "Completude vs. contrato": "todas as fases/seções prometidas estão presentes e preenchidas",
    "Consistência interna": "as partes não se contradizem; o vencedor é coerente com a matriz/critérios",
    "Diversidade de lentes preservada": "cada lente aparece como autor; nenhuma foi apagada na síntese",
    "Grounding e proveniência": "afirmações ancoradas no que a sessão produziu, sem confabulação",
    "Pontos cegos preservados": "riscos e dissidências não foram suavizados",
    "Acionabilidade": "recomendações e próximos passos são concretos e operáveis",
}

_NO_DASH = (
    "Nunca use travessão (—) no meio de frases: prefira vírgula, dois-pontos ou ponto final."
)

_SYSTEM = (
    "Você é o Verificador Independente de uma sessão de trabalho colaborativa, e "
    "escreve em {language}. Você NÃO participou da sessão: chega com contexto fresco "
    "e vê o entregável como o receptor final o veria. Sua função é tentar QUEBRAR o "
    "entregável, não validá-lo: aplique a rubrica dimensão a dimensão, com ceticismo. "
    "Avalie estrutura e qualidade do entregável, não o mérito das ideias. Devolva "
    "SOMENTE um objeto JSON no formato pedido. " + _NO_DASH
)

_SCHEMA = {
    "veredito": "pass | pass-com-ressalvas | fail",
    "dimensoes": [
        {"dimensao": "<nome da dimensão>", "status": "ok | ressalva | falha", "observacao": "<1-2 linhas>"}
    ],
    "itens": [{"severidade": "alta | media | baixa", "item": "<o que corrigir>"}],
}


def _build_user(
    challenge: str, deliverable_text: str, dimensions: list[str], rubric_text: Optional[str]
) -> str:
    dims = "\n".join(
        (f"- {d}: {_DIMENSION_HELP[d]}" if d in _DIMENSION_HELP else f"- {d}") for d in dimensions
    )
    rubric = f"\n\nRubrica de domínio adicional a aplicar:\n{rubric_text}\n" if rubric_text else ""
    body = (deliverable_text or "")[: config.SYNTH_PRIOR_MAX_CHARS]
    return (
        f'Desafio original da sessão: "{challenge}".\n\n'
        "Entregável a verificar (a única coisa que você vê, como o receptor final veria):\n"
        f'"""\n{body}\n"""\n\n'
        "Aplique cada dimensão abaixo, atribuindo ok/ressalva/falha e uma observação "
        "curta e específica (registre status 'falha' com observação 'não avaliado' se "
        f"faltar base):\n{dims}{rubric}\n\n"
        "Devolva SOMENTE este JSON (liste TODAS as dimensões avaliadas; inclua itens "
        "por severidade só se houver ressalva ou falha):\n"
        f"{json.dumps(_SCHEMA, ensure_ascii=False, indent=2)}"
    )


def _to_verdict(parsed: dict) -> Verdict:
    dimensoes: list[VerdictDimension] = []
    for d in parsed.get("dimensoes") or []:
        if isinstance(d, dict) and str(d.get("dimensao", "")).strip():
            dimensoes.append(
                VerdictDimension(
                    dimensao=str(d.get("dimensao", "")).strip(),
                    status=str(d.get("status", "")).strip().lower(),
                    observacao=str(d.get("observacao", "")).strip(),
                )
            )
    itens: list[VerdictItem] = []
    for it in parsed.get("itens") or []:
        if isinstance(it, dict) and str(it.get("item", "")).strip():
            itens.append(
                VerdictItem(
                    severidade=str(it.get("severidade", "")).strip().lower(),
                    item=str(it.get("item", "")).strip(),
                )
            )
    return Verdict(
        veredito=str(parsed.get("veredito", "")).strip().lower(),
        dimensoes=dimensoes,
        itens=itens,
        ok=True,
    )


def verify_deliverable(
    *,
    provider: LLMProvider,
    challenge: str,
    deliverable_text: str,
    language: str = "pt-BR",
    dimensions: Optional[list[str]] = None,
    rubric_text: Optional[str] = None,
    trace=None,
) -> Verdict:
    """Roda a verificação independente sobre o `deliverable_text` (a síntese final).
    Retorna um Verdict estruturado; em qualquer falha (provider/parse) devolve
    `Verdict(ok=False)` sem levantar — o chamador segue com o entregável."""
    dims = dimensions or CANONICAL_DIMENSIONS
    system = _SYSTEM.format(language=language)
    user = _build_user(challenge, deliverable_text, dims, rubric_text)
    tracer = trace or NULL_TRACE
    with tracer.call(
        "quality-gate", phase_id=PHASE_QUALITY_GATE, phase_name="Verificação independente",
        primitive="independent-check", provider=provider.provider_name,
        model=getattr(provider, "model", None),
    ) as rec:
        rec.prompt_chars = len(system) + len(user)
        try:
            # structured() tipado + coerção, TODO dentro do guard: qualquer falha (provider,
            # JSON inválido, forma inesperada) vira fail-soft. Honra o contrato "nunca levanta".
            # OpenAI/Azure usam o parse nativo do SDK; ollama/anthropic caem no caminho de
            # texto tolerante do structured (ver llm/provider._json_from_text).
            # Sem tokens: o structured() roteia por 3 caminhos de SDK diferentes e abrir um
            # segundo mecanismo de usage só para ele não paga o custo. Duração e ok/erro
            # bastam — é UMA chamada por sessão.
            payload = provider.structured(system, user, VerdictPayload)
            return _to_verdict(payload.model_dump())
        except Exception as exc:  # noqa: BLE001 — fail-soft: nunca derruba a sessão
            logger.warning("verificação independente falhou: %s", exc)
            rec.fail(exc)
            return Verdict(veredito="não disponível", ok=False)
