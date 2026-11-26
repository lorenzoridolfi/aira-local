"""Ticket JWT do SSE do job de orquestração assíncrona.

Espelha `GerarDiretoStreamService` na emissão (HS256, mesmo `sse_ticket_secret`),
com DUAS diferenças deliberadas — ambas travadas por teste:

1. **Claim `job_id`.** O stream é por job, não por usuário: o ticket carrega o
   `job_id` e `validar` recusa um ticket emitido para outro job (ROLL-10).

2. **Sem uso único.** No `gerar-direto` o uso único existe porque um 2º GET
   RE-DISPARARIA a geração. Aqui o job roda nas lambdas e já foi disparado pelo
   POST: reconectar é exatamente o comportamento desejado quando a conexão cai
   (ROLL-09). Por isso este fluxo NÃO grava `sse_ticket_used:{jti}` — a ausência
   é o requisito, não um esquecimento.

O `jti` continua sendo emitido (rastreabilidade em log/suporte), só não é
consumido como trava.
"""

from __future__ import annotations

import time
import uuid

import jwt

from personas_sinteticas_quali.domain.errors import TicketDeOutroJob, TicketInvalido


class JobTicketService:
    def __init__(self, *, ticket_secret: str, ticket_ttl: int) -> None:
        self._secret = ticket_secret
        self._ttl = ticket_ttl

    def emitir(self, user_id: str, job_id: str) -> dict:
        """Emite o ticket do stream deste job. Não toca no Redis (nada a guardar)."""
        now = time.time()
        claims = {
            "sub": user_id,
            "job_id": job_id,
            "jti": str(uuid.uuid4()),
            "iat": now,
            "exp": now + self._ttl,
        }
        ticket = jwt.encode(claims, self._secret, algorithm="HS256")
        return {"ticket": ticket, "expires_in": self._ttl}

    def validar(self, ticket: str, job_id: str) -> str:
        """Devolve o `user_id` do ticket, ou levanta `TicketInvalido`.

        Levanta `TicketInvalido` (401) para assinatura inválida, expiração ou
        claims ausentes; `TicketDeOutroJob` (403) quando o ticket é bom mas foi
        emitido para outro job — o que impede que o ticket de um job abra o
        stream de outro.
        """
        try:
            claims = jwt.decode(ticket, self._secret, algorithms=["HS256"])
        except jwt.PyJWTError:
            raise TicketInvalido("ticket invalido")

        sub = claims.get("sub")
        job_do_ticket = claims.get("job_id")
        if not sub or not job_do_ticket:
            raise TicketInvalido("ticket invalido")
        if job_do_ticket != job_id:
            # 403, não 401: a credencial é válida; falta autorização para ESTE job.
            raise TicketDeOutroJob("ticket nao pertence a este job")
        return sub
