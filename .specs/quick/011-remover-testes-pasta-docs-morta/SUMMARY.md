# 011 — SUMMARY

**Status:** concluído — 2026-07-31

## O que foi feito

Removidos os testes que pinavam `config.CREW_SKILL_DIR` em
`docs/_Testes_V1.7_Times_Agentes_Claude_Code` (pasta inexistente).

| Arquivo | Antes | Depois |
|---|---|---|
| `tests/test_opportunity_committee.py` | 14 casos, 9 falhando | 5 casos, 0 falhando |
| `tests/test_crisis_committee.py` | 15 casos, 9 falhando | 6 casos, 0 falhando |
| `tests/test_concept_ideation_sprint.py` | 7 casos, 4 falhando | 3 casos, 0 falhando |

Saiu: constante `DOCS_SKILL`, fixture `docs_skill` e todo caso que a consumia. Os
helpers que ficaram órfãos junto (`CapStub`, `_Synth`, `_build`, `_capturing_runner`,
`OPP_TEMPLATE`) foram removidos, e os imports que só existiam para eles também
(`json`/`os`/`config` onde deixaram de ser usados, `engine.runner`, `engine.models`,
`llm.provider`, `build_deliverable`, `run_bundle_from_files`, `bundle_from_files`,
`load_context_example`, e o `_MISSING` que já estava sem uso).

Nos dois testes parametrizados por base (`docs_skill` × `vendored_skill` e
`DOCS_SKILL` × `CREW_DATA`) saiu só o parâmetro da pasta morta — o `parametrize`
colapsou e o caso do `crew_data` continua rodando.

**Um caso foi preservado sem a fixture:** `test_load_dossier_missing_is_fail_loud`.
Ele carregava `docs_skill`, mas o que verifica é o fail-loud de um slug inexistente,
não a pasta. Passa a rodar contra o corpus default e segue verde — e agora pelo motivo
certo (antes passava porque o diretório inteiro sumia).

## Verificação

```
.venv/bin/python -m pytest -q
748 passed, 190 skipped in 27.44s
```

Baseline anterior: **22 failed**. O gate default do api-ai-squad passa a ser **zero
falhas** — `.specs/codebase/TESTING.md` atualizado, porque instruía a comparar por diff
de IDs contra um baseline de 22 que não existe mais.

## Cobertura perdida (consciente)

Some a verificação de:

- pipeline ponta a ponta dos 3 times (comitê de oportunidades, 3 comitês de crise,
  sprint de ideação Claro)
- grounding por dossiê — injeção só nos spawns do dono
- postura e contexto do manifesto chegando ao system prompt do orquestrador e dos agentes
- `tasks.orchestrator` da fase 0 chegando ao frame-challenge
- modo auto × manual da fase 0 do comitê de crise (roteiro de dois turnos)
- render dos 3 readouts com o próprio `.context.json`, incluindo o selo do quality-gate
  entrando antes do render

Tudo isso **passaria** contra o `crew_data` (medido: 36 passed). Se um dia o valor
compensar, o caminho é recolocar os casos apontando a constante para
`apps/api-ai-squad/crew_data` — não para a pasta `docs`, que não volta.

## Fora de escopo (deixado como está)

`crew_data/squads/*.yaml` cita `docs/_Testes_V1.7...` em comentário de **fonte de
autoria** — é procedência histórica, não caminho resolvido em runtime.
