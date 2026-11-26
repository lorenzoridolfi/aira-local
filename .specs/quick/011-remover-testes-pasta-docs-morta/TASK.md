# 011 — Remover os testes que dependem da pasta `docs/_Testes_V1.7_*` (morta)

**Data:** 2026-07-31
**Escopo:** 3 arquivos de teste do `apps/api-ai-squad` + 1 doc de baseline
**Modo:** quick

## Problema

`.venv/bin/pytest` fecha em **22 failed**. Todas as 22 vêm da mesma causa: três
módulos de teste pinam `config.CREW_SKILL_DIR` em

```
Plataform/docs/_Testes_V1.7_Times_Agentes_Claude_Code/
```

um corpus **externo ao repo** que não existe mais. Sem a pasta, `load_recipe`
levanta `CorpusNotFound`, `load_context_example` devolve `None` e os pipelines não
resolvem agente nenhum.

Arquivos afetados:

- `tests/test_opportunity_committee.py`
- `tests/test_crisis_committee.py`
- `tests/test_concept_ideation_sprint.py`

## Decisão

Remover os testes que verificam aquela pasta (escolha do usuário, 2026-07-31).

A alternativa avaliada — repontar a constante para `crew_data`, que tem as 9
receitas, os dossiês e os 8 readout templates — foi medida e fecharia em
**36 passed / 0 failed**, preservando a cobertura. O usuário optou pela remoção
literal. Fica registrado aqui porque a cobertura perdida é real:

- pipeline ponta a ponta dos 3 times (comitê de oportunidades, 3 comitês de crise,
  sprint de ideação)
- grounding por dossiê (injeção só no dono do spawn)
- postura/contexto do manifesto chegando aos prompts
- render dos 3 readouts com o próprio `.context.json`
- veredito do quality-gate entrando antes do render

## Escopo da remoção

Sai: a constante `DOCS_SKILL`, a fixture `docs_skill` e todo teste que a consome.
Nos testes parametrizados por base (`docs_skill` × `vendored_skill`,
`DOCS_SKILL` × `CREW_DATA`), sai só o parâmetro da pasta morta — o `parametrize`
colapsa e o caso do `crew_data` continua.

Fica: `test_load_dossier_missing_is_fail_loud`. Ele carregava a fixture, mas o que
verifica é o fail-loud de um slug inexistente — não a pasta. Passa a rodar contra o
corpus default.

## Verificação

- `.venv/bin/python -m pytest -q` → **0 failed** (baseline anterior: 22 failed)
- nenhuma referência a `_Testes_V1.7` sobra em código executável
- `.specs/codebase/TESTING.md` atualizado: o gate deixa de ser "as mesmas 22"

## Nota

`crew_data/squads/*.yaml` cita `docs/_Testes_V1.7...` em comentário de **fonte de
autoria**. É procedência histórica, não caminho resolvido em runtime — fica.
