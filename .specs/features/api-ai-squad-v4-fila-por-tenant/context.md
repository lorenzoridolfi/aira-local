# Fila por tenant — decisões do usuário (27/10/2026)

- **D-1 — `WAITING_HUMAN` segura a vaga.** Uma run pausada no gate HITL conta como "motor em
  andamento". A fila do tenant espera a aprovação ou o cancelamento. O risco de travar a fila
  com uma aprovação esquecida foi aceito, e o timeout ficou em Deferred.
- **D-2 — Tela mostra "na fila" + posição.** O status legado ganha `queued` com
  `queue_position`. O canvas mostra "Aguardando — N à frente" e começa sozinho quando a vez
  chega.
- **D-3 — Vale para toda run do tenant.** A trava fica no worker (claim): home, rerun, Studio
  e API. Não há exceção por origem.
