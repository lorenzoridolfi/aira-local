# Design — Catálogo semeado por migration

## Decisão central: dados embutidos, gerados pelo mapping puro

O seed vivia no lifespan (e não numa migration) por um motivo declarado
(`seed_catalog.py:4-8`): uma migration roda com psycopg2 síncrono e **teria de ler o disco**,
acoplando o schema à presença de `CREW_CONTENT` (volume externo). 

**Este design remove essa objeção**: a migration NÃO lê o corpus em tempo de upgrade — ela carrega
um **snapshot JSON embutido no repositório** (empacotado na imagem via `COPY . /app/`, portanto
sempre presente, ao contrário do volume `CREW_CONTENT`). O disco é lido UMA vez, **offline**, por
um gerador, para produzir esse snapshot.

### DD-1 — Gerador offline (fidelidade sem transcrição manual)

Script `scripts/gen_catalog_snapshot.mjs`-equivalente em Python (`scripts/gen_catalog_snapshot.py`,
rodado sob o venv) que:

1. Lê o corpus com o **mesmo** código do seed: `FilesystemContentSource().load_components(dir)`,
   `load_agent_personas(dir)`, e as missões de `teams/INDEX.md` (`load_team_catalog`).
2. Monta `ExpertRecord`/`TeamRecord` e chama as funções **puras**
   `expert_record_to_columns` / `team_record_to_columns` (`catalog_mapping.py`). Zero risco de
   divergência de serialização — é o mesmo caminho da escrita real.
3. Serializa em `alembic/versions/data/<rev>__catalog_seed.json`:
   `{"experts": [ {colunas...}, ... ], "teams": [ {colunas...}, ... ]}` (JSONB já são dict/list).

O gerador é ferramenta de build; roda quando o corpus muda. Não é chamado em runtime nem no CI de
teste (o snapshot versionado é o artefato).

### DD-2 — A migration

Nova revisão, `down_revision = "c4a91d7b2e58"` (head atual). Síncrona (psycopg2), padrão Alembic.

```
def upgrade():
    conn = op.get_bind()
    # CSM-02: guard idempotente (espelha catalog_seed_guard: conta sem filtrar deleted_at)
    n = conn.execute(sa.text('SELECT count(*) FROM ai_squad.catalog_teams')).scalar()
    if n and n > 0:
        return  # já semeado (boot antigo ou re-run) — no-op
    data = json.loads((Path(__file__).parent / "data" / "<rev>__catalog_seed.json").read_text())
    op.bulk_insert(experts_table, data["experts"])   # experts antes de teams (paridade com seed)
    op.bulk_insert(teams_table, data["teams"])
    total = len(data["experts"]) + len(data["teams"])
    conn.execute(sa.text(
        'UPDATE ai_squad.catalog_version SET version = version + :n, updated_at = now() WHERE id = 1'
    ), {"n": total})   # CSM-03: invalida o holder

def downgrade():
    conn = op.get_bind()
    slugs = [...]  # do snapshot
    # CSM-07: só as linhas do seed; preserva o que a tela criou
    conn.execute(sa.text(
        'DELETE FROM ai_squad.catalog_experts WHERE created_by_sub IS NULL AND slug = ANY(:s)'),
        {"s": expert_slugs})
    conn.execute(... teams idem ...)
```

- `experts_table`/`teams_table`: `sa.table(...)` leves com as colunas de conteúdo + `sa.Column`
  dos JSONB como `postgresql.JSONB` para o `bulk_insert` serializar corretamente. Sem `id`
  (serial), sem `created_at/updated_at` (server_default), sem `deleted_at`.
- **`catalog_version`**: a linha `id=1` sempre existe (a migration `c4a91d7b2e58:154` a inseriu),
  então `UPDATE ... version + total` é seguro. O valor final espelha o que o seed produzia
  (1 bump por linha).

### DD-3 — Fate do seed (CSM-05/06)

Removidos, porque com a migration como única via de seed eles viram código morto e manter dois
caminhos de semeadura é fonte de confusão:

| Alvo | Ação | Observação |
|------|------|-----------|
| `main.py:101` (chamada) | remover a linha + comentário do bloco de seed | `content_dir` continua usado logo abaixo (`build_registry_holder`, `main.py:109`) — **não** remover a var |
| `dependencies.py:432-447` `seed_catalog_on_boot` | remover | |
| `application/seed_catalog.py` | remover arquivo | `CatalogSeedError`/`SeedOutcome` só o seed usa |
| `adapters/persistence/catalog_seed_guard.py` | remover arquivo | único consumidor era o seed |
| `tests/integration/test_pg_seed_catalog.py` | remover (10 testes) | substituído pelo teste da migration (T5) |
| `adapters/content/agent_personas.py` (`load_agent_personas`) | remover **se** órfão | verificar `grep` antes; o gerador (DD-1) usa direto, mas o gerador não é runtime — decidir na T4 |

> ⚠ Verificar na execução: `grep -rn "load_agent_personas\|seed_catalog\|catalog_seed_guard\|CatalogSeedError\|SeedOutcome" src tests` para não deixar import quebrado. O gerador (DD-1) importa
> `load_agent_personas` e o mapping; se `agent_personas.py` for removido do `src`, o gerador precisa
> de outra via — por isso a decisão de manter/remover fica na T4, após o snapshot já gerado (T1).

### DD-4 — O que NÃO muda

`DbCatalogSource`, `RegistryHolder`, `CompositeContentSource`, o CRUD do catálogo e o schema das
tabelas. Receitas/primitivas/knowledge/visual seguem do disco (não-objetivo CSM-07).

## Riscos

- **R1 — instalações já semeadas** (STATE.md: boot já semeou 7/20 hoje). O guard CSM-02 cobre:
  a migration nova roda uma vez e vira no-op se já houver times. Sem o guard, o índice único
  parcial faria o `bulk_insert` explodir com violação de unicidade — falha barulhenta, não
  duplicata silenciosa, mas ainda assim quebraria o `upgrade`.
- **R2 — versão do snapshot desatualizada.** Se alguém editar o corpus depois, o snapshot não
  acompanha sozinho (é um artefato de build). Aceitável por D4: o banco é a fonte da verdade e
  edições passam pela tela, não pelo corpus.
- **R3 — o boot ainda quebra sem `CREW_CONTENT`** (receitas). Esta feature reduz a superfície, não
  a zera. Documentar no README do serviço.
