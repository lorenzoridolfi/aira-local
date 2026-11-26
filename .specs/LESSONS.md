# LESSONS - auto-maintained by scripts/lessons.py

> Machine-owned. Do NOT hand-edit. Changes are overwritten on the next `lessons.py` write.
> Canonical state lives in `.specs/lessons.json`. Edit lessons only via the script.
> promote_threshold=2 distinct features · window_days=45 · quarantine_threshold=2

## Confirmed (load these at Specify/Design)

Corroborated across multiple features. Safe to apply as guidance.

_none_

## Candidates (under observation - do NOT load as guidance yet)

Seen once or not yet corroborated. Tracked, not trusted.

### L-001 - Dado importado de arquivo que alimenta um pool por id (lead, membros) precisa de teste de auto-consistência: id órfão não lança, some do card em silêncio.
- signal: `surviving_mutant` · recurrence: 1 feature(s) · scope: `apps/web/src/features/aira-squad` · harmful: 0
- features: squads-do-json-na-biblioteca
- evidence: M7 — apps/web/src/mocks/squad-screen-data.json (apps/web/src/features/aira-squad)
- last seen: 2026-08-24T20:42:01Z

### L-002 - Trocar a fonte de uma tela cujo teste mocka o módulo antigo não deixa asserção nenhuma sobre a nova fonte; o dobro só muda de caminho e o mutante morre por cascata de import, não por detecção.
- signal: `ac_gap` · recurrence: 1 feature(s) · scope: `apps/web/src/features/aira-squad` · harmful: 0
- features: squads-do-json-na-biblioteca
- evidence: SQJSON-07 / M6 (apps/web/src/features/aira-squad)
- last seen: 2026-08-24T20:42:01Z

### L-003 - Antes de espelhar um retrato de mock num contrato de backend, compare CAMPO A CAMPO com o manifesto: mock que mete o lead dentro de members muda a contagem do card e a eleicao do entregavel final.
- signal: `spec_precision_gap` · recurrence: 1 feature(s) · scope: `apps/web/src/features/aira-squad` · harmful: 0
- features: squads-do-json-na-biblioteca
- evidence: SQJSON-08 / N4 (apps/web/src/features/aira-squad)
- last seen: 2026-08-24T20:55:58Z

### L-004 - Teste de grade que so faz getByText prova presenca, nao ordem nem escopo: fixe a sequencia por seletor estavel e meca o escopo comparando dois renders, nao um numero de chrome.
- signal: `surviving_mutant` · recurrence: 1 feature(s) · scope: `apps/web/src/features/aira-squad` · harmful: 0
- features: squads-do-json-na-biblioteca
- evidence: P6, P7 — SquadDetail.tsx (apps/web/src/features/aira-squad)
- last seen: 2026-08-24T21:50:05Z

## Quarantined (failed when applied - ignore)

A confirmed lesson that recurred alongside failure. Kept for the maintainer to review.

_none_
