# `library-squads` lê SOMENTE a pasta `crew_data/` — Specification

**Escopo:** Medium (backend; sem mudança de contrato para o front)
**App:** `apps/api-ai-squad`
**Revisa:** `library-squads-do-corpus` (G6) e `crew-corpus-fonte-configuravel` (o alcance da flag)
**Data:** 2026-08-19

---

## Problem Statement

`GET /squad/catalog/library-squads` monta os cards da aba Squads da biblioteca a partir de
DUAS fontes, e nenhuma delas é fixa:

1. o **corpus** (manifestos + perfis dos agentes) vem pela porta `corpus_source`, que
   despacha por `CREW_CORPUS_SOURCE`: `files` lê `crew_data/squads/*.yaml` e
   `crew_data/library/agents/*.md`; `db` lê as tabelas `crew_squad_manifests` /
   `crew_agents`;
2. a **vitrine** (`category`, `keywords`, `knowledgeIds`, e o `avatarUrl` do orquestrador)
   vem da tabela `crew.squads` — consultada só no modo `db`.

O resultado é uma rota que responde coisas diferentes por ambiente: dev roda `files` e
mostra os 2 manifestos do disco; homolog/prod rodam `db` e mostram o que a última ingestão
gravou, acrescido dos campos de vitrine. A pasta é a fonte que se edita e se versiona; o
banco é uma cópia que só se atualiza quando alguém roda o ingestor — e a divergência entre
as duas é silenciosa.

**Decisão do usuário (2026-08-19):** esta rota passa a servir a pasta, e **só** a pasta.
Todas as informações do payload saem de `crew_data/`, em qualquer valor de
`CREW_CORPUS_SOURCE`.

## Goals

- [ ] **G1** — `list_library_squads` lê os manifestos de `crew_data/squads/*.yaml`
      (`config.SQUADS_DIR`) em qualquer modo, ignorando `CREW_CORPUS_SOURCE`.
- [ ] **G2** — Os perfis que resolvem os membros saem da MESMA pasta
      (`crew_data/library/agents/`), pelo mesmo motivo: manifesto do disco resolvido contra
      perfil do banco descarta membro em silêncio quando as duas fontes divergem.
- [ ] **G3** — A rota não abre conexão com o banco. Nem uma vez, em nenhum modo — incluindo
      a vitrine, que deixa de ser consultada.
- [ ] **G4** — Zero regressão nas demais rotas: `/catalog/squads`, `/catalog/experts` e
      `/catalog/profiles` seguem exatamente como estão, e o motor continua respeitando
      `CREW_CORPUS_SOURCE` para executar sessão.
- [ ] **G5** — Nenhuma resposta expõe provider/modelo/endpoint de LLM nem os campos do
      manifesto que só servem ao motor (`context`, `posture`, `quality_gate`).

## Out of Scope

| Item | Motivo |
|---|---|
| `GET /squad/catalog/profiles` (aba Perfis) | Mesma família, outra rota. O pedido nomeia `library-squads`; mudar as duas de uma vez mistura escopos e o `/profiles` tem vitrine própria (`traits`, avatar dos 48 experts do seed) |
| `GET /squad/catalog/squads` (seed/vitrine) | Alimenta Canvas, Triagem e Atividades (D-4 da spec original) |
| A origem do corpus para o MOTOR (`engine/loader.py`) | Executar sessão segue em `CREW_CORPUS_SOURCE`. A flag não morre — perde alcance sobre uma rota de leitura |
| Mover os 5 manifestos de `squads-inprogress/` de volta | Decisão de produto, registrada em `squad-manifestos-inprogress`. A rota mostra o que está em `squads/` — hoje 2 |
| Exigir `CREW_SKILL_DIR`/`SQUADS_DIR` no BOOT em modo `db` | Ver D-3 |

---

## Decisões

**D-1 — Corpus inteiro da pasta, não só a lista.**
`_membros()` resolve cada agente do manifesto contra os perfis e DESCARTA o que não achar
(com WARNING, mas a resposta HTTP é 200 com o card menor). Ler manifesto do disco e perfil
do banco reintroduz exatamente esse descarte toda vez que a pasta andar à frente da
ingestão. As duas leituras andam juntas.

**D-2 — A vitrine sai.**
"Todas as informações vêm de `crew_data/`" não admite um campo do banco. O preço é
explícito e já é o comportamento de dev hoje: em homolog/prod os cards perdem `category`,
`keywords` (vira `[]`), `knowledgeIds` e o `avatarUrl` do orquestrador — que cai no DiceBear
determinístico já implementado no front. Nenhum desses campos existe no corpus, e o front já
os trata como opcionais (é o caminho que dev exercita desde `crew-corpus-fonte-configuravel`).

**D-3 — A falta da pasta NÃO derruba o boot.**
Hoje `config.py` só exige `CREW_SKILL_DIR`/`SQUADS_DIR` quando `CREW_CORPUS_SOURCE=files`.
Tornar a exigência incondicional seria coerente com o "fail-loud no boot" do serviço, mas
daria a uma rota de BIBLIOTECA o poder de impedir o motor de subir — troca ruim. A pasta
viaja na imagem (`COPY . /app/` no Dockerfile), então o caso é remoto; se ocorrer,
`corpus_files.list_squads()` já levanta `CorpusError("pasta de manifestos ausente",
origin=SQUADS_DIR)`, que nomeia o caminho resolvido e degrada só esta rota.

**D-4 — O `_guard` sai desta rota.**
`routes/_guard.guard` traduz `OperationalError`/`InterfaceError` em 503. Sem leitura de
banco não há o que traduzir, e mantê-lo insinuaria uma dependência que não existe mais.

## Requirements

### R1 — Origem única

| ID | Requisito |
|---|---|
| R1.1 | `catalog_squads.list_library_squads()` chama `corpus_files.list_squads`, `corpus_files.load_squad` e `corpus_files.list_agent_profiles` — nunca `corpus_source` nem `store_corpus` |
| R1.2 | As três leituras vão para `asyncio.to_thread`: são I/O de disco síncrono no loop que serve o SSE de todas as sessões (mesma razão documentada em `corpus_source`) |
| R1.3 | `catalog_squads` deixa de importar `store_catalog`, `corpus_source` e `config` (a flag some do módulo) |
| R1.4 | `_vitrine()`, `_AVATAR_DOADOR` e os parâmetros `vitrine`/`doador` de `_to_squad_dict`/`_to_orchestrator_dict` são removidos |

### R2 — Payload

| ID | Requisito |
|---|---|
| R2.1 | O shape não muda: `{squads: [...], orchestrators: [...]}`, camelCase, os mesmos campos |
| R2.2 | `keywords` sai sempre `[]`; `category` e `knowledgeIds` ficam ausentes; o orquestrador sai sem `avatarUrl` — em TODOS os ambientes |
| R2.3 | `name` e `mission` vêm do manifesto; missão vazia continua vazia (a concessão "cai na vitrine" morre com a vitrine) |
| R2.4 | Nenhum campo novo. `context`/`posture`/`quality_gate` seguem fora — montagem campo a campo, sem `model_dump()` |

### R3 — Rota

| ID | Requisito |
|---|---|
| R3.1 | `GET /squad/catalog/library-squads` responde 200 com o banco INDISPONÍVEL, em `CREW_CORPUS_SOURCE=db` |
| R3.2 | O `_guard` é removido desta rota (e só dela); o comentário de escopo em `routes/catalog.py` passa a dizer que a rota lê a pasta |

---

## Acceptance Criteria

Todos rodam de `apps/api-ai-squad` com `PYTHONPATH=src`.

- **CA-1** — `pytest tests/test_catalog_squads.py -q` passa, incluindo o teste novo
  `test_modo_db_ainda_le_do_disco_sem_tocar_o_banco`, que fixa `CORPUS_SOURCE="db"`,
  espiona `db.read`/`db.write` e exige 200 + zero acessos.
- **CA-2** — `pytest tests/test_corpus_files_sem_banco.py -q` passa: `library-squads` migra
  de `ROTAS_DO_CORPUS` (que exige acesso ao banco no controle em modo `db`) para uma lista
  própria, `ROTAS_SEMPRE_DO_DISCO`, cujo controle exige o INVERSO — zero acesso nos dois
  modos.
- **CA-3** — `pytest tests/test_nao_vaza_llm.py -q` passa sem alteração: a garantia de não
  vazamento não pode depender da origem.
- **CA-4** — Com o corpus real do disco, `GET /squad/catalog/library-squads` em modo `db`
  devolve os 2 manifestos de `crew_data/squads/` (`opportunity-committee`,
  `simulacao-de-impactos`), cada um com `members` não vazio — provado por
  `test_corpus_de_verdade_*` estendido ao modo `db`.
- **CA-5** — `.venv/bin/ruff check src` limpo (é o que o `buildspec.yml` roda — `tests/`
  está fora do escopo do linter, e a baseline lá já tinha 8 `ARG001` de fixture).
- **CA-6** — `grep -nE "^import (corpus_source|store_catalog|store_corpus)|(corpus_source|store_catalog|store_corpus)\."
  src/catalog_squads.py` não retorna nada (as menções que sobram são de docstring, e
  explicam a decisão).
- **CA-7** — Mutação: reintroduzir a consulta à vitrine em modo `db`, e voltar a despachar
  pela flag, derrubam a suíte. Verde só com a leitura fechada na pasta.

### Verificação executada (2026-08-19)

| Critério | Resultado |
|---|---|
| CA-1 / CA-2 / CA-4 | `pytest tests/test_catalog_squads.py tests/test_corpus_files_sem_banco.py` → **29 passed** |
| CA-3 | `pytest tests/test_nao_vaza_llm.py` → passa, arquivo **não alterado** |
| CA-5 | `ruff check src` → *All checks passed* |
| CA-7 | Mutação 1 (vitrine volta em `db`) → **20 failed**; mutação 2 (volta a despachar pela flag) → **20 failed** |
| Regressão | Suíte completa: **1343 passed, 2 failed** — as 2 (`tests/v2/test_config_ancoras.py`) são **pré-existentes**, confirmadas em worktree limpo no HEAD |

## Riscos

| Risco | Mitigação |
|---|---|
| Homolog/prod perdem `category`/`keywords`/`knowledgeIds`/avatar nos cards da aba Squads | Aceito e explícito (D-2). É o retrato que dev já mostra; o front trata os campos como opcionais |
| A ingestão para o banco deixa de ter efeito nesta rota — quem editar via banco não verá mudança | A pasta passa a ser a única superfície de edição desta aba. Registrar no README, na seção "Origem do corpus" |
| Manifesto inválido na pasta agora derruba a rota em qualquer ambiente (`list_squads` LEVANTA, por design) | Comportamento pré-existente do adaptador de arquivo, e deliberado: corpus quebrado ≠ corpus vazio |
