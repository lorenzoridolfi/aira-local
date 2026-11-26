"""Unit do JobTicketService — ticket do SSE do job assíncrono (ROLL-07/09/10)."""

import time

import jwt
import pytest

from personas_sinteticas_quali.application.job_ticket_service import JobTicketService
from personas_sinteticas_quali.domain.errors import TicketDeOutroJob, TicketInvalido

SECRET = "segredo-de-teste-com-32-bytes-ou-mais"


def _svc(ttl=1800):
    return JobTicketService(ticket_secret=SECRET, ticket_ttl=ttl)


def test_ticket_valido_devolve_user_id():
    svc = _svc()
    emitido = svc.emitir("u1", "job-a")
    assert emitido["expires_in"] == 1800
    assert svc.validar(emitido["ticket"], "job-a") == "u1"


def test_mesmo_ticket_valida_duas_vezes():
    """Diferença DELIBERADA em relação ao ticket de gerar-direto, que é de uso único.

    Lá, um 2º GET re-dispararia a geração; aqui o job já foi disparado pelo POST e
    roda nas lambdas — reconectar é o comportamento desejado quando a conexão cai.
    Se alguém introduzir uma trava de uso único neste fluxo, este teste quebra.
    """
    svc = _svc()
    ticket = svc.emitir("u1", "job-a")["ticket"]
    assert svc.validar(ticket, "job-a") == "u1"
    assert svc.validar(ticket, "job-a") == "u1"
    assert svc.validar(ticket, "job-a") == "u1"


def test_ticket_de_outro_job_e_rejeitado_com_403():
    svc = _svc()
    ticket = svc.emitir("u1", "job-a")["ticket"]
    with pytest.raises(TicketDeOutroJob):
        svc.validar(ticket, "job-b")


def test_ticket_expirado_e_rejeitado():
    svc = _svc(ttl=-1)
    ticket = svc.emitir("u1", "job-a")["ticket"]
    with pytest.raises(TicketInvalido):
        svc.validar(ticket, "job-a")


def test_ticket_com_outra_assinatura_e_rejeitado():
    forjado = jwt.encode(
        {"sub": "u1", "job_id": "job-a", "exp": time.time() + 60}, "outro-segredo-igualmente-longo-o-suficiente", algorithm="HS256"
    )
    with pytest.raises(TicketInvalido):
        _svc().validar(forjado, "job-a")


def test_ticket_sem_job_id_e_rejeitado():
    """Um ticket de gerar-direto (que não tem `job_id`) não pode abrir este stream."""
    sem_job = jwt.encode(
        {"sub": "u1", "jti": "x", "exp": time.time() + 60}, SECRET, algorithm="HS256"
    )
    with pytest.raises(TicketInvalido):
        _svc().validar(sem_job, "job-a")
