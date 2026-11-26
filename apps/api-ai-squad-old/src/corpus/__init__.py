"""Corpus — o framework conceitual do Crew Engine como DADO tipado.

`crew_data/` (agentes, receitas, métodos, dossiês, artefatos visuais) e `crew_data/squads/`
(manifestos) são hoje lidos por caminho literal em quatro pontos do motor, sem esquema e
sem validação. Este pacote os representa como entidades Pydantic validadas, para que o
corpus possa ser persistido no schema `crew` e consultado.

Fronteira deliberada: NADA aqui importa SQLAlchemy ou `db`. O parser produz entidades, o
grafo valida referências, e só o ingestor (`scripts/ingest_crew_data.py`) junta este
pacote ao banco.

⚠ Este pacote NÃO está no caminho de execução de sessão. O motor (`engine/loader.py`,
`engine/deliverable.py`, `engine/runner.py`) continua lendo o filesystem — decisão D1 da
spec `crew-data-corpus-entidades`.
"""
