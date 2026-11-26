# CRUD v3 do corpus `ai_crew` (squads, agentes, métodos, dossiês): especificação

**Escopo:** Complex. Um app (`api-ai-squad`), 1 migration, 24 rotas novas em `/squad/v3`.
**Decisões:** `context.md` (D-1 a D-4, P-1 a P-6)
**Data:** 2026-09-25

---

## Problema

O schema `ai_crew` tem 21 tabelas com versionamento, posse, imutabilidade da versão publicada
(INV-10) e um rascunho por identidade (INV-08). Mesmo assim, o serviço só escreve nele por uma
porta: `PUT /squad/studio/squads/{slug}`. Essa rota grava squad **de cliente** e em `draft`.
Agente, método e dossiê não têm rota nenhuma. O acervo compartilhado da MJV
(`tenant_id IS NULL`, com 145 identidades carregadas em dev) só muda por
`scripts/ingest_ai_crew.py`, a partir de `crew_data/`.

Existe uma tentativa paralela, só para agentes: `origin/feat/squad_studio_crud`. A D-1 a
absorve.

## Objetivos

- [ ] **G1**: CRUD completo (listar, ler, criar, atualizar, arquivar e restaurar) das quatro
      entidades do acervo compartilhado, sob `/squad/v3`, lendo e gravando em `ai_crew`.
- [ ] **G2**: toda escrita respeita as invariantes do schema. Versão publicada nunca é
      reescrita, cada mudança gera `vN+1`, e salvar sem mudança não cria versão.
- [ ] **G3**: só `mjv-admin` escreve, e quem barra é o servidor.
- [ ] **G4**: nenhum identificador de LLM sai do serviço em nenhuma das 24 rotas.
- [ ] **G5**: nada que alguém referencia sai do acervo sem aviso. O arquivamento recusa com a
      lista de quem referencia.

## Fora do escopo

| Item | Razão |
|---|---|
| Rodar sessão com o que a v3 grava | O motor lê `crew.crew_*` ou arquivos. A projeção `ai_crew → crew` é outra entrega (os schemas `crew` e `ai_crew` são distintos). |
| Front (`/canvas/studio/*`, biblioteca) | P-6. |
| Registros de cliente (`tenant_id` preenchido) | D-4 e P-1. |
| Fatias de dossiê como recurso próprio, e remoção de fatia | P-4. Elas são editadas dentro do dossiê. |
| Artefatos visuais (`visual_artifact`) | Não foram pedidos. A v3 os **referencia** por `path` (método e squad) e não os escreve. |
| Gesto de publicar, rascunho e diff entre versões | D-3. |
| Paginação e busca nas listas | O acervo tem cerca de 145 identidades. Entra quando alguém precisar. |
| Mudar o `ingest_ai_crew.py` | Ver o risco R-1. |
| Apagar `/squad/studio/agents` da branch do Lucas | Ela não está em develop. O alinhamento é conversa (D-1), não código desta entrega. |

---

## Contrato comum às 4 entidades

As entidades aparecem como `squads`, `agents` (tabela `expert`), `methods` e `dossiers`. Cada
uma tem as seis rotas abaixo sob `/squad/v3/<entidade>`:

| Método | Caminho | Sucesso | Quem pode |
|---|---|---|---|
| GET | `/` | 200, lista resumida das ativas | autenticado |
| GET | `/{slug}` | 200, ficha completa da versão vigente | autenticado |
| POST | `/` | 201, `{slug, version, status, acao}` | `mjv-admin` |
| PUT | `/{slug}` | 200, `{slug, version, status, acao}` | `mjv-admin` |
| DELETE | `/{slug}` | 204 | `mjv-admin` |
| POST | `/{slug}/restore` | 200, ficha | `mjv-admin` |

### US-1 (P1 ⭐ MVP): ler o acervo

1. **R1**: WHEN chega `GET /squad/v3/<entidade>` com `x-user-sub` THEN o servidor SHALL
   devolver as identidades com `tenant_id IS NULL` e `archived_at IS NULL`, ordenadas por
   `slug`, cada uma com o resumo da **versão vigente** (`scoping.versao_efetiva`: a publicada
   corrente, ou o rascunho quando não houver publicada), incluindo `version` e `status`.
2. **R2**: WHEN chega `GET /{slug}` de uma identidade ativa THEN o servidor SHALL devolver a
   ficha completa da versão vigente, com as arestas resolvidas para **slugs** (nunca ids
   internos).
3. **R3**: WHEN o slug não existe, é de cliente, ou está arquivado THEN `GET /{slug}` SHALL
   responder 404. Os três casos respondem igual.
4. **R4**: WHEN falta `x-user-sub` THEN as 24 rotas SHALL responder 401 **antes** de validar o
   corpo.

### US-2 (P1 ⭐ MVP): criar e atualizar publicando direto

1. **R5**: WHEN o `POST` cria um slug livre THEN o servidor SHALL criar a identidade com
   `tenant_id = NULL` e `created_by = <x-user-sub>`, criar a `v1` com `status = 'published'`
   e `published_at`, apontar `published_version_id` para ela e responder 201 com
   `acao: "criar_identidade"`.
2. **R6**: WHEN o `POST` usa um slug que já existe no acervo compartilhado, ativo ou arquivado,
   THEN o servidor SHALL responder 409 sem mudar nada. Para o arquivado, a mensagem SHALL
   indicar o `restore`.
3. **R7**: WHEN o `PUT` traz conteúdo diferente do da versão vigente THEN o servidor SHALL
   criar `vN+1` já `published`, com N igual à maior versão existente, e repontar
   `published_version_id`. A linha publicada anterior SHALL continuar intacta (INV-10).
4. **R8**: WHEN a identidade tem um rascunho, como os 10 squads `draft` da carga, e o `PUT`
   chega THEN o servidor SHALL reescrever esse rascunho com o conteúdo novo e **promovê-lo** a
   `published`. INV-08 permite um rascunho só, e o trigger permite `draft → published`.
5. **R9**: WHEN o `PUT` traz o mesmo conteúdo da versão vigente **publicada** THEN o servidor
   SHALL responder 200 com `acao: "inalterado"` e não criar versão. A comparação é pelo
   `content_hash` canônico do payload.
6. **R10**: WHEN o `PUT` chega para um slug inexistente, de cliente ou arquivado THEN o
   servidor SHALL responder 404. O `PUT` não cria identidade.
7. **R11**: WHEN o corpo tem chave desconhecida, ou traz `slug` diferente do caminho, THEN o
   servidor SHALL responder 422.
8. **R12**: WHEN o corpo referencia outra entidade (método, dossiê, agente, fatia ou artefato
   visual) que não existe no acervo compartilhado ou está **arquivada** THEN o servidor SHALL
   responder 422 nomeando a referência, e **nada** SHALL ser gravado. É uma transação só.
9. **R13**: WHEN uma versão nova é criada THEN `model` (agente) e `quality_gate_judge_model`
   (squad) SHALL ser herdados da versão anterior, ou `NULL` na criação. Nenhum dos dois é
   aceito no corpo.

### US-3 (P1 ⭐ MVP): arquivar e restaurar

1. **R14**: WHEN o `DELETE` chega para uma identidade ativa que ninguém usa THEN o servidor
   SHALL gravar `archived_at = now()` e `archived_by = <sub>` e responder 204. Versões e
   arestas ficam intactas.
2. **R15**: WHEN a identidade está em uso (P-5) THEN o `DELETE` SHALL responder 409 com a lista
   `[{entidade, slug, name}]` de quem referencia, e nada SHALL mudar. "Em uso" significa, para
   cada entidade:
   - **agente**: está sentado (`squad_expert`) na versão vigente de algum squad ativo;
   - **método**: está em `expert_method` da versão vigente de algum agente ativo, ou em
     `squad_method` da versão vigente de algum squad ativo;
   - **dossiê**: está em `expert_dossier` ou `expert_dossier_slice` (via fatia) da versão
     vigente de algum agente ativo, ou em `squad_expert.dossier_id` da versão vigente de algum
     squad ativo;
   - **squad**: nunca está em uso, porque nada no `ai_crew` aponta para squad.
3. **R16**: WHEN o `DELETE` chega para um slug inexistente ou já arquivado THEN o servidor
   SHALL responder 404.
4. **R17**: WHEN o `POST /{slug}/restore` chega para um arquivado THEN o servidor SHALL zerar
   `archived_at`/`archived_by` e responder 200 com a ficha. Para uma identidade ativa ou
   inexistente, 404.
5. **R18**: WHEN um agente está arquivado THEN `scoping.experts_visiveis` e
   `scoping.experts_do_acervo` SHALL deixar de devolvê-lo. Assim a sugestão de elenco do
   Estúdio (`suggest-experts`) não oferece agente arquivado.

### US-4 (P1 ⭐ MVP): o gate é do servidor

1. **R19**: WHEN `x-app-roles` não contém `mjv-admin` THEN `POST`, `PUT`, `DELETE` e `restore`
   SHALL responder 403. A ordem é 401 (sem sub), depois 403, depois 422 do corpo.
2. **R20**: WHEN o chamador não é `mjv-admin` THEN os dois `GET` SHALL responder normalmente.

### US-5 (P1 ⭐ MVP): nada de LLM sai do serviço

1. **R21**: Nenhuma resposta das 24 rotas, **inclusive as de erro**, SHALL conter `model`,
   `quality_gate_judge_model` ou as marcas de `PISTAS` (`test_nao_vaza_llm.py`).
2. **R22**: `persona` SHALL aparecer só em `GET /squad/v3/agents/{slug}` (P-3).

---

## Corpo de cada entidade (escrita)

Chaves em `snake_case`, como em `routes/studio.py`, com `extra="forbid"`. O `slug` vem no
`POST` e no `PUT` precisa ser igual ao do caminho. As listas são **substitutivas**: o que vem é
a verdade da versão nova.

| Entidade | Campos da versão | Arestas (por slug) |
|---|---|---|
| **agent** | `name`\*, `archetype`\* (um dos 5 de `ARQUETIPOS`), `description`, `persona`, `tensions[]`, `uses_methods`, `uses_dossiers`, `uses_datasets`, `default_knowledge[]` | `methods[]: {method_slug, purpose, modes[], ordinal}` · `dossiers[]: {dossier_slug, slices[]: {filename, purpose}}` |
| **method** | `name`\*, `kind`\* (`technique`, `framework` ou `rubric`), `description`, `sources[]`, `modes[]`, `body` | `visual_artifact_path` (opcional) |
| **dossier** | `name`\*, `description`, `sources[]`, `index_body` | `slices[]: {filename, slice, sources[], body, ordinal}`, fatias **compostas**, versionadas uma a uma (P-4) |
| **squad** | `name`\*, `description`, `language`, `orchestrator_title`, `context`, `posture[]`, `backbone`, `quality_gate_enabled`, `objective_goal`, `objective_decision`, `objective_truth`, `context_strategic` | `roles[]`, `phases[]`, `members[]: {agent_slug, role_id, dossier_slug?, ordinal}`, `quality_gate_rubric` (método), `readout_template` (artefato visual), `synthesizer_fallback_agent_slug` |

\* obrigatório. `origin`: squad novo nasce `panel`, e o existente mantém a origem que tinha.
`source_path`: `NULL` nas versões gravadas pela v3.

## Casos-limite

- Dois `PUT` simultâneos no mesmo slug: o segundo pode colidir em
  `uq_<ent>_version_seq`. O servidor SHALL responder 409 ("versão concorrente, recarregue") e
  não 500.
- Membro de squad com `role_id` fora de `roles[]`: 422. É a FK composta INV-05, e ela precisa
  ser validada antes do INSERT.
- Agente sentado duas vezes no mesmo squad: 422 (PK de `squad_expert`).
- Fatia de dossiê citada por agente e ausente do dossiê: 422.
- Banco fora do ar: 503, pelo `routes._guard`.

## Riscos

| # | Risco | Mitigação |
|---|---|---|
| **R-1** | **O ingestor sobrescreve a edição da v3.** O `ingest_ai_crew.py` compara hash por slug compartilhado. Um agente editado pela v3 tem hash diferente do `.md`, e a próxima ingestão cria `vN+1` a partir do arquivo, revertendo a edição em silêncio. Com a migration de carga (`3e7a91c5d2f8`, branch não mergeada), o mesmo vale para homolog. | Fica documentado. **Decisão pendente do usuário:** o ingestor deve pular identidades cuja versão vigente tenha `source_path IS NULL`, ou seja, as gravadas pela v3? É uma linha no `writer.aplicar`, fora desta entrega a menos que seja pedida. |
| **R-2** | **Conflito de migration com a branch do Lucas.** `d1a4b7e92c05` e a migration desta entrega partem de `c9f2a7d31b04` e adicionam as mesmas colunas em `expert`. Se as duas forem mergeadas, o Alembic fica com dois heads e o `ADD COLUMN` duplicado falha. | D-1: esta migration substitui a dele. Os nomes de coluna e índice (`archived_at`, `archived_by`, `ix_<ent>_ativo`) são **os mesmos** da dele, então o schema resultante fica compatível. |
| **R-3** | `/squad/*` é publicado pelo ALB sem passar pelo gateway (regra de prioridade 10), e `x-app-roles` pode ser forjado direto no ALB. Isso torna o gate de `mjv-admin` contornável. | É a mesma pendência já aceita em `squad-sessoes-tenant-real-do-token` (D-3), citada no docstring do pacote. Esta entrega **aumenta** o custo da pendência: a v3 é a primeira escrita de acervo **compartilhado**. É a decisão que vale levar ao time de infra junto com a entrega. |
| **R-4** | A biblioteca (`/squad/catalog/profiles` → `crew.crew_agents`) e a v3 (`ai_crew`) mostram retratos diferentes do mesmo agente. | Aceito, pois está fora do escopo (P-6). |

## Critérios de sucesso

- As 24 rotas respondem conforme R1–R22, e cada requisito tem um teste nomeado em `tasks.md`.
- A suíte default (sem banco) não ganha falhas acima da baseline registrada na T0.
- A suíte `-m pg` não ganha falhas acima da baseline medida em worktree limpo na T0
  (o `-m pg` tem falhas pré-existentes).
- `alembic upgrade head` → `downgrade -1` → `upgrade head` passa no Postgres local.
