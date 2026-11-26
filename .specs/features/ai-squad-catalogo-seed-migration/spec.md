# Spec — Catálogo semeado por migration (não mais no boot)

**Feature:** `ai-squad-catalogo-seed-migration`
**Serviço:** `apps/api-ai-squad`
**Data:** 2026-07-20
**Origem:** pedido do usuário — "inserir os dados de cada team no banco e buscar direto do banco",
evoluindo a decisão **D4** de `ai-squad-catalogo-persistencia` (seed único do corpus no boot →
banco fonte da verdade).

## Contexto (estado atual, verificado no código)

- **Leitura em runtime já vem do banco.** `CompositeContentSource` lê `teams` e `agents` do
  `DbCatalogSource` (`adapters/content/composite_content_source.py:61-77`). O corpus NÃO é a
  fonte de times/experts desde SQCP-05.
- **O único ponto que lê `content/teams`** é o seed de boot: `main.py:101` →
  `dependencies.seed_catalog_on_boot` → `application/seed_catalog.py`. Copia o corpus para o
  banco UMA vez, com advisory lock + guard de contagem.
- O seed grava via `create_expert`/`create_team` (`catalog_repository.py`), que usam as funções
  **puras** `expert_record_to_columns`/`team_record_to_columns` (`catalog_mapping.py`) e bumpam
  `catalog_version` a cada linha.

## O que muda

Substituir o seed-de-boot por uma **migration Alembic com os dados do catálogo embutidos**. Um
ambiente novo passa a ter os times só com `alembic upgrade head` — sem depender do volume/corpus
para o catálogo, e sem executar código de seed no lifespan.

## Requisitos

| ID | Requisito |
|----|-----------|
| **CSM-01** | O catálogo inicial (7 times, 20 experts do corpus atual) é inserido por uma migration Alembic nova, com os dados **embutidos** (sem ler `CREW_CONTENT`/disco em tempo de upgrade). |
| **CSM-02** | **Idempotência e segurança para instalações já semeadas:** se `ai_squad.catalog_teams` já tiver ≥1 linha, a migration é **no-op** — não duplica (índice único parcial por slug vivo) e não sobrescreve edição feita pela tela. Espelha o guard do seed. |
| **CSM-03** | A migration atualiza `ai_squad.catalog_version.version` para um valor > o lido por qualquer registry já esquentado, forçando rebuild no primeiro read. |
| **CSM-04** | **Fidelidade:** as colunas inseridas (inclusive JSONB) são idênticas às que o seed produzia. Os dados são gerados reusando as funções puras de `catalog_mapping.py` — não transcritos à mão. `created_by_sub`/`updated_by_sub` = NULL (igual ao seed com `actor_sub=None`); `id` serial; `created_at`/`updated_at` por server_default; sem `deleted_at`. |
| **CSM-05** | O seed de boot é **removido**: a chamada em `main.py:101` e `seed_catalog_on_boot` em `dependencies.py`. O boot deixa de ler `content/teams` para o catálogo. |
| **CSM-06** | Código e testes que ficam **órfãos** com a remoção do seed são removidos: `application/seed_catalog.py`, `adapters/persistence/catalog_seed_guard.py`, `tests/integration/test_pg_seed_catalog.py` (10 testes), e `load_agent_personas`/`agent_personas.py` **se** não tiverem outro consumidor. |
| **CSM-07** | **Downgrade** da migration remove apenas as linhas do seed (slugs semeados, `created_by_sub IS NULL`), preservando times/experts criados pela tela. |

## Não-objetivos (constraints declaradas)

- **CREW_CONTENT continua necessário no boot.** Receitas, primitivas, knowledge cards, visual
  templates e o lint seguem lidos do disco (`composite_content_source.py:73-76`,
  `build_knowledge_source`, `build_visual_template_source`). Esta feature **não** elimina a
  dependência do corpus — só a do **catálogo de times/experts**. Trazer receitas ao banco é DR-2,
  fora de escopo.
- Não mexe no contrato de leitura (`DbCatalogSource`, `RegistryHolder`) nem no CRUD do catálogo.
- Não altera o schema das tabelas (`c4a91d7b2e58` permanece).

## Critérios de aceite

1. `alembic upgrade head` num banco **vazio** (tabelas criadas, catálogo vazio) resulta em 7 times
   e 20 experts, `catalog_version.version` > 0, dados idênticos aos do seed (CSM-01/03/04).
2. `alembic upgrade head` num banco **já semeado** (7 times) é no-op: continua 7 times, sem
   duplicata e sem alteração das linhas existentes (CSM-02).
3. Boot completo (`entrypoint.sh` → `alembic upgrade head` → uvicorn) sobe com o catálogo lido do
   banco, **sem** executar `seed_catalog` e **sem** ler `content/teams` (CSM-05).
4. `alembic downgrade -1` remove as linhas do seed e preserva um time criado à mão (CSM-07).
5. Suíte verde após a remoção: `pnpm test` e `pnpm test:pg` sem os testes órfãos e sem import
   quebrado (CSM-06).
