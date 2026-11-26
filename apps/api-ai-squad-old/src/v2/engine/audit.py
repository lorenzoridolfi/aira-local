"""
Captura de auditoria por sessão — o que o motor fez, para o designer conferir.

Espelha engine/timing.py (append-only, JSONL, fail-soft), corrigindo os dois
buracos dele: aqui o diretório é criado no primeiro evento (o timing engole o
evento em silêncio se data/ não existir) e há um flag de liga/desliga (o
timing.jsonl acumulou 6.312 linhas, ~99% delas StubProvider da suíte).

DESLIGADA por default. O markdown NÃO é gerado aqui: engine/audit_render.py o
monta na hora do export, para que o formato evolua sem re-rodar sessão.
"""

from __future__ import annotations

import json
import logging
import os
import re
import threading
from datetime import datetime

from v2 import config

logger = logging.getLogger(__name__)

_LOCK = threading.Lock()
# Um id de sessão vira nome de arquivo: só o alfabeto de um id do motor passa.
_SAFE = re.compile(r"[^A-Za-z0-9_-]")


def enabled() -> bool:
    return bool(config.AUDIT_LOG)


def safe_id(session: str) -> str:
    """O id da sessão reduzido ao alfabeto que pode virar nome de arquivo.

    Usado tanto para nomear a captura em disco quanto para o nome do anexo no
    Content-Disposition — o sid cru é parâmetro de rota, e uma aspa dentro dele
    distorceria o header.
    """
    return _SAFE.sub("", session)


def log_path(session: str) -> str:
    return os.path.join(config.AUDIT_LOG_DIR, f"{safe_id(session)}.jsonl")


def md_path(session: str) -> str:
    """O logs.md gravado ao lado da captura no export."""
    return log_path(session).removesuffix(".jsonl") + "-logs.md"


def purge(session: str) -> int:
    """Apaga a captura da sessão e o logs.md ao lado. Devolve quantos sumiram.

    Chamado pelo DELETE da sessão: o log carrega o prompt efetivo e o texto do
    desafio do cliente, então deixá-lo no disco depois que o usuário excluiu a
    sessão é retenção indevida — e a rota de delete promete excluir "a sessão e
    seus artefatos". Independe do flag: uma captura gravada enquanto a
    auditoria estava ligada tem que sumir mesmo que ela já esteja desligada.
    Fail-soft: nunca levanta.
    """
    if not session or not _SAFE.sub("", session):
        return 0
    apagados = 0
    for path in (log_path(session), md_path(session)):
        try:
            os.remove(path)
            apagados += 1
        except FileNotFoundError:
            continue
        except OSError as exc:
            logger.warning("auditoria: não apagou %s: %s", path, exc)
    return apagados


def record(session: str, kind: str, **fields) -> None:
    """Um evento. No-op quando desligada ou sem sessão; nunca levanta.

    Sem sessão é o caso do Runner.answer() (chat), que roda fora de run() e
    ficaria com id vazio — um arquivo '.jsonl' anônimo acumulando de tudo.
    """
    if not enabled() or not session or not _SAFE.sub("", session):
        return
    line = {"ts": datetime.now().isoformat(timespec="seconds"), "kind": kind, **fields}
    try:
        with _LOCK:
            os.makedirs(config.AUDIT_LOG_DIR, exist_ok=True)
            with open(log_path(session), "a", encoding="utf-8") as f:
                f.write(json.dumps(line, ensure_ascii=False, default=str) + "\n")
    except Exception as exc:  # auditoria nunca derruba a sessão
        logger.warning("auditoria: falha ao gravar evento '%s': %s", kind, exc)


def read(session: str) -> list[dict]:
    """Eventos da sessão, na ordem. Linha corrompida é pulada, não explode.

    "Corrompida" cobre dois casos, não só sintaxe JSON inválida: uma leitura
    concorrente com um `record()` (sem lock em `read()`, de propósito — é
    leitura ocasional pela UI, não vale serializar contra a escrita) pode
    observar uma linha com sequência UTF-8 truncada no meio de um append.
    `errors="replace"` faz o decode nunca levantar `UnicodeDecodeError` (troca
    o byte inválido por U+FFFD); a linha vira ruído que o `json.loads`
    subsequente rejeita como sintaxe inválida — mesmo caminho da linha "{lixo".
    Abortar a leitura inteira nesse ponto (capturando UnicodeDecodeError por
    fora do loop) perderia os eventos válidos que vêm depois da linha ruim;
    isto não perde.
    """
    path = log_path(session)
    if not session or not os.path.exists(path):
        return []
    out: list[dict] = []
    try:
        with open(path, encoding="utf-8", errors="replace") as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                try:
                    parsed = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if isinstance(parsed, dict):
                    out.append(parsed)
    except OSError as exc:
        logger.warning("auditoria: falha ao ler %s: %s", path, exc)
    return out
