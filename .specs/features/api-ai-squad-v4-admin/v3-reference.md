# Referência factual: semântica da v3 (`apps/api-ai-squad`)

Levantado em 2026-10-05 por leitura do código (caminhos relativos a `apps/api-ai-squad/src/`). É a especificação **de comportamento** do CRUD do admin; o código NÃO deve ser copiado (padrão é o do v4).

Rotas: `v3/routes/_crud.py:57-130` (fábrica única para `expert`→`agents`, `method`, `dossier`, `squad`).

## 1. Leitura (`ai_crew/leitura.py`)

- **Versão vigente** (`:73-80`): `JOIN LATERAL ... ORDER BY (x.id = i.published_version_id) DESC, x.version DESC LIMIT 1` — publicada corrente; sem ponteiro, maior `version` (pode ser draft). Com publicada E rascunho vN+1 ao lado, mostra a **publicada**.
- **listar** (`:83-97`): `tenant_id IS NULL AND archived_at IS NULL`, `ORDER BY slug`. Colunas: `slug, name, description, version, status, updated_at = v.created_at`. Extras (`:54-64`): expert `archetype, avatar_url, group_label (serializa "group"), traits`; method `kind`; dossier `slices_count` = count de `dossier_slice` da identidade (sem olhar versão); squad `origin`, `members_count` = count de `squad_expert` da versão vigente. `persona` nunca no resumo.
- **identidade** (`:100-114`): `id, archived_at, published_version_id` por slug no escopo, `FOR UPDATE` opcional; acha ativa ou arquivada.
- **ficha** (`:175-219`): slug + escopo + `archived_at IS NULL`; senão 404. Campos da versão (`CAMPOS`, `:33-49`):
  - expert: `name, archetype, description, persona, tensions, uses_methods, uses_dossiers, uses_datasets, default_knowledge, avatar_url, group_label, traits` (nunca `model`).
  - method: `name, kind, description, sources, modes, body`; `visual_artifact_path` = `method_visual_artifact`⋈`visual_artifact` por `method_version_id`, `ORDER BY va.path LIMIT 1`.
  - dossier: `name, description, sources, index_body`; `slices` = cada `dossier_slice` da identidade com a SUA versão vigente (`dossier_slice_version`), `ORDER BY ordinal, filename`, campos `filename, slice, sources, body, ordinal`. Fatias não dependem da versão do dossiê.
  - squad: `name, description, language, orchestrator_title, context, posture, backbone, recipe_origin, quality_gate_enabled, objective_goal, objective_decision, objective_truth, context_strategic` (nunca `quality_gate_judge_model`); `roles` (`squad_role`, ordem `ordinal, role_id`); `phases` (`squad_phase`, ordem `ordinal, phase_id`; `tasks/slots` nulos → `{}`); `members` (`squad_expert`⋈`expert`→`agent_slug`, LEFT `dossier`→`dossier_slug`, ordem `ordinal, slug`); `quality_gate_rubric` = slug do método via `squad_method` (`LIMIT 1` por slug); `readout_template` = `visual_artifact.path` via `squad_visual_artifact`; `synthesizer_fallback_agent_slug` = slug do expert de `synthesizer_fallback_expert_id`.
  - agent: `methods` = `expert_method`⋈`method` (`method_slug, purpose, modes, ordinal`, ordem `ordinal, slug`); `dossiers` = união de `expert_dossier` (grupo) e `expert_dossier_slice`⋈`dossier_slice`⋈`dossier` → `[{dossier_slug, slices:[{filename, purpose}]}]`, ordem por slug e fatias por filename. Esses JOINs não filtram arquivado.
  - Metadados: `version, status, updated_at = v.created_at, published_at`.

## 2. Gravar (`ai_crew/escrita.py:138-194`)

1. `identidade(FOR UPDATE)`.
2. Criar com slug arquivado → `SlugArquivado` 409 ("restaure-o"); ativo existente → `SlugTomado` 409; atualizar inexistente/arquivado → `NaoEncontrado` 404. Slug igual em outro dono não conflita.
3. Resolver referências (`:312-373`) ANTES do "nada mudou"; só ativos do escopo; todas as faltas num único `ReferenciaInvalida` 422 ("referência inexistente ou arquivada ...: método 'x', dossiê 'y'").
   - expert: métodos, dossiês, fatias por `(dossier_id, filename)`.
   - method: `visual_artifact_path` com `category='method'`.
   - squad: `members[].agent_slug` + `synthesizer_fallback_agent_slug` (experts ativos), dossiês dos membros, `quality_gate_rubric` (método ativo), `readout_template` (`visual_artifact` categoria `readout`).
4. Dossiê em update: corpo precisa listar TODAS as fatias existentes; senão `CorpoInvalido` 422 com os nomes.
5. "Nada mudou" (`:168-176`, `canonico` `:99-124`): ficha anterior normalizada pelo modelo do corpo vs corpo; ordenações: expert `methods` por `(ordinal, method_slug)`, `dossiers` por slug e fatias por filename; dossier `slices` por `(ordinal, filename)`; squad `roles (ordinal, role_id)`, `phases (ordinal, phase_id)`, `members (ordinal, agent_slug)`. Se a ficha não valida no modelo, conta como mudou. Igual → `inalterado`, nada gravado. Não usa `content_hash` gravado.
6. Versão: colunas do corpo + herdados + `synthesizer_fallback_expert_id`; `source_path=NULL`; `content_hash` = SHA-256 do JSON canônico (`sort_keys`, `ensure_ascii=False`, `(",",":")`).
7. Herdados (`:226-244`): expert `model` da vigente (criação NULL); squad `quality_gate_judge_model` e `origin` (criação NULL e `'panel'`). Corpo recusa esses campos (extra=forbid).
8. Vigente `draft` → `UPDATE ... WHERE id=:vid AND status='draft'` (mesma version, `salvar_rascunho`, ponteiro e `published_at` intocados). Senão → INSERT `version = max+1` (sobre todas as versões), `published`, `published_at=now()`, reaponta ponteiro; `criar_identidade` ou `nova_versao`. Rascunho ao lado de publicada fica intocado.
9. Arestas (`:400-499`): limpa as da versão alvo e reinsere. expert: `expert_method`, `expert_dossier`, `expert_dossier_slice` (sempre as duas de dossiê). method: `method_visual_artifact`. squad: apaga `squad_expert, squad_role, squad_phase, squad_method, squad_visual_artifact` (ordem por FK INV-05), insere `squad_role` → `squad_phase` → `squad_expert` → `squad_method` (`link_kind='quality_gate_rubric'`) → `squad_visual_artifact` (`link_kind='readout_template'`).
10. Fatias (`:502-526`), sempre, inclusive no caminho de rascunho: fatia nova = `dossier_slice` + v1 published; existente ganha versão nova se a vigente não é published ou se mudou `slice, sources, body, ordinal` (`or None` iguala vazio/None); sempre published com ponteiro.
- Identidade: `INSERT (slug, tenant_id, created_by=sub)`.
- Corridas: POST concorrente → `IntegrityError` no índice de slug → `SlugTomado`; colisão em `uq_<t>_version_seq` → `VersaoConcorrente` 409.
- Resposta: `{slug, version, status, acao}`, `acao ∈ {criar_identidade, nova_versao, salvar_rascunho, inalterado}`.

## 3. Arquivar / restaurar (`escrita.py:627-649`, `ai_crew/uso.py`)

- arquivar: `identidade FOR UPDATE`; inexistente/já arquivado → 404; `quem_usa` → `EmUso` 409; senão `archived_at=now(), archived_by=sub`. 204.
- "Em uso": só a **versão vigente** de identidade **não arquivada**, de **qualquer dono**. expert ← `squad_expert.expert_id`, `squad_version.synthesizer_fallback_expert_id`; method ← `expert_method`, `squad_method`; dossier ← `expert_dossier`, `expert_dossier_slice` (via `dossier_slice.dossier_id`), `squad_expert.dossier_id`; squad: nunca. Referências `[{entidade, slug, name}]` sem repetição, ordem `(entidade, slug)`.
- restaurar: `UPDATE archived_at=NULL, archived_by=NULL WHERE slug, escopo, archived_at IS NOT NULL`; 0 linhas → 404 ("não está arquivado"); devolve a ficha.

## 4. Erros

404 `NaoEncontrado`; 409 `SlugTomado`, `SlugArquivado`, `VersaoConcorrente`, `EmUso` (com `referenciado_por`); 422 `CorpoInvalido`, `ReferenciaInvalida`. 422 do contrato: extra, slug `^[a-z0-9][a-z0-9_-]*$`, name vazio, Literals (`archetype` 5 valores, `kind` technique|framework|rubric, `hitl` nunca|manual|sempre), `budget<0`, repetidos (método/dossiê no agente, fatia, papel, fase, agente no elenco), membro em papel inexistente.

## 5. Publicar

A v3 **não** tem rota de publicar. Mecânica existente sem chamador: `versioning.publish` (`:122-162`: `status='published', published_at=now()` + ponteiro) e portão INV-11 em `validators.publish_gate` (`:216-240`: alvos publicados).

## 6. Banco

INV-10 trigger recusa UPDATE/DELETE com `OLD.status='published'` nas `*_version`; INV-08 um rascunho por identidade; ponteiro FK composta `(published_version_id, id)`; `ck_*_published_at`; `uq_*_version_seq`; slug: `uq_<ent>_slug_compartilhado WHERE tenant_id IS NULL`, `uq_<ent>_slug_do_tenant (tenant_id, slug) WHERE tenant_id IS NOT NULL` (ignoram arquivado); INV-05 FK `squad_expert(squad_version_id, role_id)` → `squad_role`; CHECKs de archetype, kind, hitl, budget, `origin IN ('squads','squads-inprogress','recipe-template','panel')`, `link_kind`. Arestas→identidade RESTRICT, arestas→versão CASCADE.

## 7. Armadilhas

- R-1: o ingestor cria rascunho vN+1 sem ponteiro; PUT posterior cria vN+2 publicada e deixa o rascunho (docstring de `v3/__init__.py` sobre `publicar_rascunho` está desatualizado).
- PUT é substituição total (campos omitidos voltam ao default).
- `group_label` aceita `group` ou `group_label` na entrada; sai `group`.
- Ordens das consultas da ficha precisam bater com o canônico.
- Não se remove fatia; fatias gravadas `published` mesmo com dossiê em rascunho.
- `updated_at` = `created_at` da versão (reescrever rascunho não muda).
