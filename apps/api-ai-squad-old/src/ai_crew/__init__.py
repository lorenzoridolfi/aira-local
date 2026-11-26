"""`ai_crew` — o corpus de `crew_data/` como modelo relacional VERSIONADO.

Difere do bloco `crew_*` de `models.py` em três pontos, todos deliberados:

- **schema próprio** (`AI_CREW_DB_SCHEMA`, default nenhum), separado do `crew`;
- **toda entidade é versionada**: identidade estável + N versões, cada uma com
  `status` `draft` | `published` (spec `crew-data-modelo-relacional`, decisão D5);
- **a receita não existe como entidade** — é absorvida no squad (decisão D2).

Fronteira, a mesma que `src/corpus/` declara e pela mesma razão: nada aqui entra no
caminho de execução de sessão. O motor (`engine/loader.py`, `engine/runner.py`,
`engine/deliverable.py`) segue lendo o filesystem; este pacote só persiste e consulta.

O parse é REUSADO de `src/corpus/` sem alteração: `parser.py` produz os `*Doc`
pydantic, `graph.py` valida as referências, e só o ingestor
(`scripts/ingest_ai_crew.py`) junta isto ao banco.
"""
