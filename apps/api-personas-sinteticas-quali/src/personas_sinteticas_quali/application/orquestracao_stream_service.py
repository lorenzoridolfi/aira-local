"""SSE do job de orquestração assíncrona — traduz o estado no Redis em eventos.

Por que polling e não pub/sub: as lambdas (`aira-persona-generate`,
`aira-persona-orchestration`) escrevem o progresso com `HSET` simples, e esse
lado já está implementado, testado e em uso. Trocar por pub/sub exigiria mexer
nas lambdas; ler em intervalo fixo de dentro da API não exige nada delas.

O contrato de evento é DELIBERADAMENTE o mesmo de `gerar_direto_sse`
(`progress.py`), para o front reaproveitar a barra de progresso sem shape novo.
O cálculo do percentual reusa `ETAPAS_PADRAO`/`calcular_progresso` em vez de
reimplementar a fórmula.
"""

from __future__ import annotations

import asyncio
import json
import logging
from collections.abc import AsyncGenerator
from typing import Optional

from personas_sinteticas_quali.application.geracao.progress import (
    ETAPAS_PADRAO,
    calcular_progresso,
    evento_concluido,
)

logger = logging.getLogger(__name__)

# Sub-etapas por persona, na ordem, SEM "perfis" — essa é do lote inteiro e já
# está concluída quando o plano do job existe no Redis.
_SUBETAPAS = [chave for chave, _label, _peso in ETAPAS_PADRAO if chave != "perfis"]
_ETAPAS_POR_PERSONA = len(ETAPAS_PADRAO)

_STATUS_TERMINAIS_JOB = {"concluido", "persistido"}


def _sse(data: dict) -> str:
    return f"data: {json.dumps(data, ensure_ascii=False, default=str)}\n\n"


def _subetapas_concluidas(persona: dict) -> int:
    """Quantas sub-etapas desta persona já terminaram.

    `sub_etapa` é gravada ao FIM de cada etapa, então a etapa registrada conta
    como concluída (índice + 1).

    Persona em `erro` conta como COMPLETA para efeito de progresso: ela não vai
    avançar mais, e tratá-la como parcial deixaria a barra travada abaixo de 100%
    até o fim do job — sem informar nada de útil. A contagem de falhas vai no
    evento terminal (ROLL-17), que é onde o dado importa.
    """
    status = persona.get("status") or "pendente"
    if status in ("concluido", "erro"):
        return len(_SUBETAPAS)
    if status == "pendente":
        return 0

    sub_etapa = persona.get("sub_etapa") or ""
    if sub_etapa in _SUBETAPAS:
        return _SUBETAPAS.index(sub_etapa) + 1
    # Em andamento sem sub_etapa gravada (lambda antiga, ou etapa ainda em voo):
    # granularidade degrada para "por persona", sem quebrar.
    return 0


class OrquestracaoStreamService:
    def __init__(self, job_store, *, poll_seconds: float = 2.0) -> None:
        self._job_store = job_store
        self._poll = poll_seconds

    async def stream(self, job_id: str) -> AsyncGenerator[str, None]:
        """Emite eventos SSE até o job terminar. Só emite quando o estado muda."""
        anterior: Optional[str] = None

        while True:
            status = await self._job_store.buscar_status(job_id)

            if status is None:
                # A chave existia quando a rota validou o job; sumir aqui é o TTL
                # de 24h expirando no meio do stream.
                yield _sse(
                    {
                        "tipo": "erro",
                        "mensagem": "Job expirado ou removido antes da conclusão.",
                    }
                )
                return

            personas = status.get("personas") or []
            total = int(status.get("total_personas") or len(personas) or 0)
            meta_status = status.get("status") or "planejado"

            if meta_status == "erro":
                yield _sse(
                    {
                        "tipo": "erro",
                        "mensagem": status.get("mensagem_erro")
                        or "Falha ao processar o job de geração.",
                    }
                )
                return

            assinatura = self._assinatura(meta_status, personas)
            if assinatura != anterior:
                anterior = assinatura
                evento = self._evento_progresso(personas, total)
                if evento is not None:
                    yield _sse(evento)

            if self._terminou(status, meta_status, personas, total):
                yield _sse(self._evento_terminal(personas, total))
                return

            await asyncio.sleep(self._poll)

    # -- internos --------------------------------------------------------

    @staticmethod
    def _assinatura(meta_status: str, personas: list[dict]) -> str:
        return "|".join(
            [meta_status]
            + [f"{p.get('status')}:{p.get('sub_etapa') or ''}" for p in personas]
        )

    @staticmethod
    def _terminou(status: dict, meta_status: str, personas: list[dict], total: int) -> bool:
        if meta_status in _STATUS_TERMINAIS_JOB:
            return True
        pendentes = status.get("pendentes")
        if pendentes is not None and str(pendentes).lstrip("-").isdigit():
            # `<=` e não `== 0`: `decrementar_pendentes` usa HINCRBY sem clamp,
            # então uma invocação duplicada leva o contador a negativo — e o
            # stream não pode ficar preso esperando o zero exato.
            if int(pendentes) <= 0:
                return True
        return bool(personas) and all(
            (p.get("status") in ("concluido", "erro")) for p in personas
        ) and len(personas) == total

    def _evento_progresso(self, personas: list[dict], total: int) -> Optional[dict]:
        if total <= 0:
            return None

        # A fase "perfis" já terminou para todas quando o plano existe.
        etapas_concluidas = total + sum(_subetapas_concluidas(p) for p in personas)
        total_etapas = total * _ETAPAS_POR_PERSONA

        atual, persona = self._persona_em_foco(personas)
        evento = calcular_progresso(
            atual,
            total,
            persona.get("sub_etapa") or "",
            persona_nome=persona.get("nome") or None,
        )
        evento["progresso_percentual"] = round(
            min(etapas_concluidas / total_etapas * 100, 99.9), 1
        )
        evento["etapa_global_atual"] = etapas_concluidas
        evento["total_etapas"] = total_etapas
        return evento

    @staticmethod
    def _persona_em_foco(personas: list[dict]) -> tuple[int, dict]:
        """A persona que o evento descreve: a primeira ainda não terminada.

        Com o fan-out todas rodam em paralelo, então não existe "a persona atual"
        de verdade — o campo existe só para alimentar o rótulo da barra, e a
        primeira não-terminada é a escolha estável (não fica pulando a cada tick).
        """
        for indice, persona in enumerate(personas):
            if persona.get("status") not in ("concluido", "erro"):
                return indice, persona
        return (len(personas) - 1 if personas else 0), (personas[-1] if personas else {})

    @staticmethod
    def _evento_terminal(personas: list[dict], total: int) -> dict:
        concluidas = [p for p in personas if p.get("status") == "concluido"]
        falhas = [p for p in personas if p.get("status") == "erro"]
        evento = evento_concluido(
            [{"nome": p.get("nome") or "Persona sem nome"} for p in concluidas], total
        )
        # ROLL-17: sem isto, um job com 3 de 10 personas geradas reporta apenas
        # "3 personas geradas" e as 7 falhas somem do relato.
        evento["falhas"] = len(falhas)
        if falhas:
            evento["mensagem"] = (
                f"{len(concluidas)} de {total} personas geradas — {len(falhas)} falharam."
            )
        return evento
