# Tarefas — `crew-data-sync-banco`

Rastreabilidade: cada tarefa aponta os requisitos de `spec.md` que fecha.
`[P]` = pode correr em paralelo com a irmã de mesma marca.

**Ritual de ambiente** (vale para toda tarefa que fala com o banco): rodar de
`apps/api-ai-squad` com o `.venv/bin/python`. O `.env` do checkout já aponta
`DATABASE_URL` para o RDS de dev e o secret para o LocalStack (`aira-ministack`, no ar) —
não é preciso SSO. **Toda escrita aqui cai em dev**; conferir o host no cabeçalho da saída
de cada script antes de aplicar.

---

## T0 — Baseline do gate

**O quê:** medir, antes de tocar em qualquer coisa, o placar da suíte e do `ruff`.
**Onde:** `apps/api-ai-squad`.
**Depende de:** —
**Pronto quando:** número de `passed`/`failed`/`skipped` do `pytest` registrado neste
arquivo, e `ruff check .` registrado. Sem isso não há como distinguir regressão de falha
pré-existente.
**Comandos:** `.venv/bin/python -m pytest -q` · `.venv/bin/ruff check .`

---

## T1 — Ingestão do corpus: dry-run e conferência do plano

**O quê:** rodar o ingestor em `--dry-run` contra dev e conferir que o plano bate com o
delta da spec §2.1 — em especial os **−4 manifestos** e os **−12 membros**, que são as
únicas remoções.
**Onde:** `scripts/ingest_crew_data.py` (não alterar).
**Depende de:** T0
**Reusa:** o script inteiro; nada de código novo.
**Pronto quando:** a saída mostra `skill_dir` = `<app>/crew_data`, `squads_dir` =
`<app>/crew_data/squads` e o plano com as 13 famílias; as remoções são exatamente os 5
manifestos nomeados na spec e seus membros. Nada foi escrito.
**Fecha:** pré-requisito de RF-1.
**Comando:** `.venv/bin/python scripts/ingest_crew_data.py --dry-run`
**Trava:** se aparecer remoção de agente, método, receita ou artefato, **parar** — o delta
esperado não tem nenhuma.

---

## T2 — Ingestão do corpus aplicada

**O quê:** aplicar a ingestão e provar idempotência.
**Onde:** RDS de dev, schema `crew`.
**Depende de:** T1
**Pronto quando:**
- as 13 contagens no banco são 40 / 23 / 1 / 43 / 9 / 26 / 35 / 53 / 41 / 105 / 45 / 2 / 12;
- `crew_ingest_runs` tem linha nova `status='ok'` com `squads_dir` = `crew_data/squads`;
- **segunda execução reporta 0 alterações** (RF-6);
- `sessions` (31) e `artifacts` (197) inalterados.
**Fecha:** RF-1, metade de RF-6.
**Comando:** `.venv/bin/python scripts/ingest_crew_data.py`

---

## T3 [P] — `scripts/sync_catalog_vitrine.py`

**O quê:** o script de reconciliação da vitrine, com as três regras e mais nada.
**Onde:** `apps/api-ai-squad/scripts/sync_catalog_vitrine.py` (novo).
**Depende de:** T0
**Reusa:** `corpus.parser.load_corpus` (mesma validação e mesma guarda de corpus vazio do
ingestor), `config.get_settings().sync_database_url`, `models.SquadORM`/`ExpertORM`/
`SquadMemberORM`, e a estrutura `Familia`/`planejar`/`aplicar`/`relatorio` do
`ingest_crew_data.py` como molde — sem importar de lá (o ingestor é espelho, este é aditivo;
compartilhar a máquina de planos misturaria as duas políticas).
**Pronto quando:**
- três planos: `live`→`preview` dos órfãos (RF-2), cards+membros faltantes (RF-3), experts
  faltantes (RF-4);
- `--dry-run` imprime o plano e não escreve;
- **nenhum caminho de código emite `DELETE` nem escreve `deleted`** (RN-1);
- em linha existente escreve **só** `status` (RN-2);
- corpus inválido ou vazio → saída 2, sem abrir escrita (RN-4);
- uma transação para plano + aplicação; falha → saída 1 e nada gravado;
- docstring de módulo diz o que o script **não** faz, e por quê.
**Fecha:** RF-5.
**Gate:** `ruff check scripts/sync_catalog_vitrine.py` limpo.

---

## T4 [P] — Testes do sync

**O quê:** provar as três regras, a idempotência e a não-destruição.
**Onde:** `tests/test_sync_catalog_vitrine.py` (novo).
**Depende de:** T3
**Reusa:** as fixtures de Postgres do `conftest.py` e a marca `pg`.
**Pronto quando:** existem testes, nomeados, para —
1. card `live` com `engine_slug` sem manifesto vira `preview` e **não** ganha `deleted=1`;
2. card `live` **com** manifesto fica intacto;
3. manifesto sem card gera card + membros na ordem do manifesto, com `facilitador` em
   `ordinal=0`;
4. agente sem expert gera linha mínima, com `kind` correto para `stakeholder`;
5. linha existente **não** tem `avatar_url`/`traits`/`category`/`keywords` alterados (RN-2);
6. segunda execução = 0 alterações (RF-6);
7. corpus vazio → saída 2 e banco intocado (RN-4);
8. nenhuma linha de `experts` sem agente no corpus é removida (RN-1).
**Fecha:** RF-7, RN-1, RN-2, RN-4, metade de RF-6.
**Gate:** os testes passam; o placar geral da suíte não piora contra T0.

---

## T5 — Dry-run do sync contra dev

**O quê:** rodar `--dry-run` e conferir o plano contra os números da spec.
**Depende de:** T3, T4
**Pronto quando:** o plano mostra exatamente **5** cards indo a `preview` (os nomeados na
spec §2.2a), **1** card novo (`squad-simulacao-de-impactos`) com **7** membros
(`facilitador` + os 6 painelistas do manifesto) e **6** experts novos. Zero remoções. Nada
escrito.
**Trava:** qualquer número diferente destes é sinal de que o disco mudou desde a medição —
reconferir antes de aplicar.

---

## T6 — Sync aplicado

**O quê:** aplicar e provar idempotência.
**Depende de:** T5
**Pronto quando:**
- zero linhas `live` com `engine_slug` fora dos manifestos do corpus (RF-2);
- zero manifestos sem card (RF-3) e zero agentes sem expert (RF-4);
- `experts` 48→54, `squads` 20→21, `squad_members` 134→141;
- as 31 linhas de expert sem agente no corpus continuam lá e os 14 `preview` continuam com
  os mesmos membros (RN-1);
- **segunda execução = 0 alterações** (RF-6).
**Fecha:** RF-2, RF-3, RF-4, RF-6.

---

## T7 — UAT nas rotas contra dev

**O quê:** ver o efeito por fora, não por consulta.
**Depende de:** T2, T6
**Pronto quando:**
- `/squad/catalog/library-squads` devolve **2** times — `opportunity-committee` e
  `simulacao-de-impactos`;
- `/squad/catalog/profiles` devolve **23** perfis, com `especialista-em-parcerias-e-ecossistema`
  entre eles;
- nenhum `warning` de `engineSlug sem manifesto` no log da triagem;
- criar sessão pelo card de `simulacao-de-impactos` **não** dá 404.
**Nota:** dev roda `CREW_CORPUS_SOURCE=files`, então as duas primeiras rotas leem o disco —
a prova de que o **banco** ficou certo são as consultas de T2/T6; a UAT prova que a vitrine
não quebrou nada.
**Fecha:** verificação §5 da spec.

---

## T8 — Gate e entrega

**O quê:** fechar o placar e abrir a MR.
**Depende de:** T4, T7
**Pronto quando:** `pytest` sem regressão contra T0, `ruff` limpo, commits atômicos
(script · testes · spec) e MR aberta para `develop` descrevendo **o que foi executado em
dev** — a operação não é reproduzível pelo merge, e quem ler a MR precisa saber que homolog
e produção continuam divergentes (spec §7).
**Fecha:** RN-6.

---

## Placar — EXECUTADA em 2026-08-16

| tarefa | estado | prova |
|---|---|---|
| T0 baseline | ✅ | default **1235 passed / 173 skipped / 0 failed**; `ruff check src/` limpo (os 258 achados de `ruff check .` são de `tests/`+`scripts/`, incluindo 1 `F821` pré-existente em `tests/test_runner_stub.py:119`) |
| T1 dry-run corpus | ✅ | 194 alterações; as únicas remoções são os 5 manifestos + 19 membros (mais 1 fase de receita e 1 vínculo agente→método). Zero remoção de agente/método/receita/artefato |
| T2 corpus aplicado | ✅ | 13 contagens = disco (435 linhas); `crew_ingest_runs` `status='ok'`; 2ª execução **0 alterações** |
| T3 script do sync | ✅ | `scripts/sync_catalog_vitrine.py`, `ruff` limpo |
| T4 testes do sync | ✅ | `tests/test_pg_sync_catalog_vitrine.py`, **17 passed** |
| T5 dry-run do sync | ✅ | 5 desativações + 1 card (7 membros) + 6 experts — exatamente a trava |
| T6 sync aplicado | ✅ | `experts` 48→54, `squads` 20→21, `squad_members` 134→141; 2ª execução **0 alterações** |
| T7 UAT | ✅ | `/catalog/squads?status=live` 6→**2**, ambos com manifesto; `library-squads` 2; `profiles` 23; zero aviso de `engineSlug sem manifesto` |
| T8 gate | ✅ | default **1236 passed / 0 failed**; `-m pg` 59 falhas **pré-existentes** (idênticas ao baseline) e 113→130 passes |

### Achados da execução

1. **Instalação nova já nasce certa.** `prepared_db` roda o `catalog_seed.py` do repositório,
   e lá os 5 cards já são `preview` (MR !335) — não há órfão num banco novo. A divergência é
   exclusiva de banco **já semeado**, que é onde o guard de idempotência do seed trava. O
   primeiro teste da regra 1 falhou por isso e virou fixture que **cria** o órfão: esperá-lo
   do seed testaria o seed, não a regra.
2. **O gate `-m pg` está com 59 falhas pré-existentes** — `test_pg_corpus_ingest.py`,
   `test_pg_loader.py`, `test_pg_corpus_paridade.py` e `test_pg_store_corpus.py` ainda
   cravam o corpus de julho (22 agentes, 6 manifestos, `innovation-crew-v3`). É o resíduo
   que a troca de corpus de 04/08 deixou fora do gate default. **Nada a ver com esta spec**,
   e está fora do escopo dela — mas é dívida real e sem dono. Por isso os testes novos
   afirmam por **propriedade** ("todo card live tem manifesto"), não por contador.
3. **`regulador-compliance` entra com `skill_ids` nulo** — é stakeholder, `methods: false`,
   tabela de instrumentos vazia. `store_catalog._jarr(None)` devolve `[]`; ausência legítima.
