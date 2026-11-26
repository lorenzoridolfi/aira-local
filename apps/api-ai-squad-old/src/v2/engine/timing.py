"""
Telemetria de tempo do motor — append-only em data/timing.jsonl, fail-soft.

Cada linha é um evento JSON com `ts` ISO + campos livres do call site:
  · kind="spawn"        — contribuição de um membro em fase de participantes
  · kind="round_robin"  — fala de um membro numa rodada de debate
  · kind="orch"         — chamada do orquestrador (frame/síntese/consolidação)
  · kind="synthesis"    — estruturação de um fragmento do entregável
                          (`tentativas` = quantas chamadas de LLM custou; o
                          retry reenvia o MESMO prompt e ficava invisível)
  · kind="quality_gate" — verificação independente do entregável
  · kind="repair"       — a onda de reparo disparada por um gate reprovado
  · kind="phase_total"  — wall-time de uma fase inteira
  · kind="deliverable_total" — wall-time da montagem do entregável

O `repair` carrega o EFEITO junto do custo (`converteu`, `veredito_antes`,
`veredito_depois`, `itens_alta_antes`, `itens_alta_depois`), e não só `dur_s` e
`fragmentos`. O motivo é concreto: para descobrir se a onda valia o que custa
era preciso reconstruir à mão os pares de evento `quality_gate` em volta de cada
`repair` — e quando isso foi feito, o resultado foi que em 11 sessões reais o
reparo geral do modo `full` não converteu NENHUM veredito, custando 15% dos
tokens e 14% do relógio da sessão. `converteu` é `None`, não `False`, quando não
houve passe de gate antes do reparo (o modo `fast` repara por defeito
determinístico, antes do único passe do juiz): ali não há conversão a medir.

Medição NUNCA pode derrubar sessão: qualquer erro de IO é engolido. O arquivo é
só diagnóstico local (protótipo) — apague-o antes de uma medição para começar
limpo; a suíte de testes também escreve aqui (stub, durações ~0).
"""

from __future__ import annotations

import json
import logging
import os
import threading
from datetime import datetime

logger = logging.getLogger(__name__)

# ⚠ RE-ÂNCORA DO PORT (design.md §4): no demo, o avô deste arquivo era a raiz do backend.
# Aqui é `src/`, e o timing cairia em `src/data/`. A raiz do app é um nível acima —
# `src/v2/engine/timing.py` → engine → v2 → src → <app>. Como `record()` é fail-soft, uma
# âncora errada não quebra nada: só perde a medição, calada.
_PATH = os.path.join(
    os.path.dirname(
        os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    ),
    "data",
    "timing.jsonl",
)
_lock = threading.Lock()


def record(**fields) -> None:
    """Grava um evento de timing. Fail-soft: erro vira debug-log, nunca exceção.

    ⚠ O `makedirs` não é zelo: sem ele esta função era um NO-OP SILENCIOSO. Ninguém
    cria `data/` — nem o Dockerfile (que só faz `WORKDIR /app`), nem o boot, e a pasta
    não é versionada. O `open(..., "a")` não cria diretório, então todo `record()`
    levantava `FileNotFoundError` e caía no `except` abaixo, em nível DEBUG. O fail-soft,
    que existe para a medição nunca derrubar uma sessão, escondia o fato de que não havia
    medição nenhuma — e os testes não pegavam porque trocam `record` inteiro por um mock
    (`test_medindo.py`), nunca exercitando a escrita real.

    `exist_ok=True` custa um `stat` por chamada, irrelevante ao lado da serialização e do
    `open` que já acontecem aqui. É o mesmo que `audit.py` já fazia para o diretório dele.
    """
    try:
        line = json.dumps(
            {"ts": datetime.now().isoformat(timespec="milliseconds"), **fields},
            ensure_ascii=False,
        )
        os.makedirs(os.path.dirname(_PATH), exist_ok=True)
        with _lock, open(_PATH, "a", encoding="utf-8") as f:
            f.write(line + "\n")
    except Exception:
        logger.debug("timing.record falhou", exc_info=True)
