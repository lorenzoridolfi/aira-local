# CRUD de agentes do Squad Studio — Specification

**Escopo:** Large (2 apps — `api-ai-squad` + `apps/web` —, 1 migration, 5 rotas novas)
**Decisões do usuário:** `context.md` (D-1 a D-12)
**Data:** 2026-09-24

---

## Problem Statement

`/canvas/studio/agents` lista agentes, deixa criar e deixa editar — e **nada disso
sobrevive a um F5**.

A tela monta a união de duas fontes (`ComposeView.tsx`, bloco `tab === "agents"`):

| Fonte | O que traz | Escrita |
|---|---|---|
| `GET /squad/catalog/profiles` → `crew.crew_agents` | os 22 agentes do corpus | nenhuma — espelho de `crew_data/library/agents/*.md` |
| `studio-store.tsx` (reducer em memória, semeado de `studio-fixture.ts`) | prosa, tensões, vínculos, edições | só `dispatch`, some ao recarregar |

O próprio store declara a trava:

> *"Store em memória do Estúdio — o 'backend' das ondas 0–3 (Trava 1: a rota de escrita do
> painel não existe; nada daqui persiste além da aba)."*

E a ficha confirma para o usuário, em toast:
*"Válido nesta aba até a rota de escrita do painel existir."*

**Excluir não existe** e é negado em comentário: `agent/remove` só desfaz um `agent/create`
que ninguém confirmou — *"Não é 'excluir agente': o corpus é read-only e a tela não promete
isso."*

Do lado do backend, o serviço tem **uma** rota de escrita de corpus
(`PUT /squad/studio/squads/{slug}`) e ela cobre só o squad. `writer.py` tem
`gravar_squad` e mais nada.

O que **já existe e não precisa ser construído**: `ai_crew.expert` /
`expert_version` / `expert_method` / `expert_dossier` / `expert_dossier_slice`, com posse
por tenant (`PosseMixin`), versionamento (`VersionMixin`), unicidade de slug por dono,
imutabilidade da versão publicada (trigger INV-10), `scoping.experts_visiveis` e
`validators`. A carga inicial dos 22 agentes já está lá, `tenant_id IS NULL`,
status `published`, posta por `scripts/ingest_ai_crew.py`.

Falta a **porta**: rotas, um `gravar_expert` no escritor, o arquivamento, e o front
parando de falar com um reducer.

## Goals

- [ ] **G1** — Um agente criado ou editado em `/canvas/studio/agents` existe como linha em
      `ai_crew` e sobrevive ao F5, ao logout e ao próximo deploy.
- [ ] **G2** — A tela oferece as quatro operações: listar/abrir, criar, editar e excluir.
- [ ] **G3** — Excluir **arquiva** e **recusa** (409) quando algum squad escala o agente,
      dizendo quais.
- [ ] **G4** — Só `mjv-admin` autora, e o gate é de **servidor**, não só de UI.
- [ ] **G5** — O banco passa a ser a fonte de verdade do agente no estúdio: o ingestor
      deixa de escrever `expert`, e a fixture deixa de semear `state.agents`.
- [ ] **G6** — Nenhum identificador de LLM (`model`) sai do serviço em nenhuma das cinco
      rotas.

## Out of Scope

| Item | Razão |
| --- | --- |
| Executar o agente autorado numa sessão | **D-4.** O motor lê `crew.crew_*` / arquivos. A projeção `ai_crew → crew` é entrega própria, e esbarra na semântica de espelho do `ingest_crew_data.py` (apaga o que não está em `crew_data/`). |
| `/canvas/library/agents` ler `ai_crew` | **D-9.** Fica em `/squad/catalog/profiles`. Ver Risco R-2. |
| Avatar, traços e grupo do agente novo | **D-11.** Não existem em `expert_version`; agente novo cai no DiceBear determinístico, como já acontece hoje para agente do corpus sem linha na vitrine. |
| Gesto de "Publicar" (draft → published) | **D-6.** Salvar publica direto. `versioning.publish` e `validators.publish_gate` continuam sem chamador. |
| CRUD de método, dossiê e receita | O estúdio edita os três em memória. Só o **agente** ganha rota agora — um assunto por entrega. |
| CRUD de persona | Outro serviço (`api-personas-sinteticas-quali`), outra entidade. A aba Personas da tela não muda. |
| Agente com dono de cliente (`tenant_id` preenchido) | **D-2.** O modelo de posse suporta; esta entrega não usa. O escritor carimba `NULL`. |
| Parser de markdown derivando vínculos da prosa | **D-7.** O front envia explícito. |
| Remover `crew_data/library/agents/*.md` do repositório | O motor em `CREW_CORPUS_SOURCE=files` ainda os lê. Ficam como legado. |

---

## User Stories

### P1: O agente autorado é gravado e sobrevive ⭐ MVP

**User Story**: Como `mjv-admin`, quero que o agente que criei ou editei no Estúdio seja
gravado, para não perder o trabalho ao recarregar a página.

**Acceptance Criteria**:

1. WHEN o `mjv-admin` confirma `Criar agente` THEN o servidor SHALL criar identidade em
   `ai_crew.expert` com `tenant_id = NULL` e `created_by = <sub do token>`, e a versão 1
   já com `status = 'published'`.
2. WHEN o `mjv-admin` salva uma ficha existente com conteúdo diferente THEN o servidor
   SHALL criar uma **nova versão publicada** (`vN+1`) e repontar
   `expert.published_version_id` — nunca reescrever a linha publicada anterior (INV-10).
3. WHEN o `mjv-admin` salva sem ter mudado nada THEN o servidor SHALL responder
   `acao: "inalterado"` e não criar versão, pela comparação de `content_hash` que
   `versioning.plan()` já faz.
4. WHEN a página é recarregada THEN a tela SHALL mostrar o que foi salvo, lido do banco.
5. WHEN a criação usa um slug que já existe no acervo compartilhado THEN o servidor SHALL
   responder **409**, sem renomear nada.

**Independent Test**: criar agente → F5 → o agente está lá; editar → F5 → a edição está lá;
salvar duas vezes sem editar → uma versão só no banco.

---

### P1: Excluir arquiva e recusa se em uso ⭐ MVP

**User Story**: Como `mjv-admin`, quero tirar um agente do acervo sem quebrar os squads
que já o escalaram.

**Acceptance Criteria**:

1. WHEN nenhum squad referencia o agente THEN `DELETE` SHALL marcar a identidade como
   arquivada (`archived_at`, `archived_by`) e responder **204**.
2. WHEN pelo menos um `ai_crew.squad_expert` aponta para qualquer versão deste agente
   THEN `DELETE` SHALL responder **409** com os slugs e nomes dos squads, e **nada** SHALL
   ser alterado.
3. WHEN o agente está arquivado THEN ele SHALL sumir de `GET /squad/studio/agents`, de
   `GET /squad/studio/agents/{slug}` (404) e de `scoping.experts_visiveis` — logo, também
   da sugestão de elenco da LLM.
4. WHEN o agente está arquivado THEN as versões e arestas dele SHALL continuar no banco,
   íntegras.
5. WHEN se cria um agente com o slug de um arquivado THEN o servidor SHALL responder
   **409** citando que existe arquivado com esse slug.
6. WHEN `POST /squad/studio/agents/{slug}/restore` é chamado num arquivado THEN ele SHALL
   voltar ao acervo (`archived_at = NULL`) e responder **200**. *(Existe para que o
   arquivamento não seja um beco sem saída; é um `UPDATE` de uma coluna.)*

**Independent Test**: arquivar um agente livre (204, some da lista); tentar arquivar um
agente escalado por squad (409, continua na lista); restaurar (volta).

---

### P1: Só o `mjv-admin` autora, e o gate é de servidor ⭐ MVP

**User Story**: Como plataforma, preciso que o acervo de agentes só mude por quem cura a
biblioteca — e que esconder o botão não seja a única barreira.

**Why P1**: `library-curadoria-somente-mjv-admin` deixou registrado, no próprio quadro de
riscos, que o gate era **só de UI** *"porque não há rota de escrita a proteger. Quando
existir, o gate de servidor é obrigatório"*. Esta entrega cria a rota.

**Acceptance Criteria**:

1. WHEN a requisição chega sem `x-user-sub` THEN as cinco rotas SHALL responder **401**,
   antes de validar a forma do corpo (mesma ordem do `PUT` do squad).
2. WHEN `x-app-roles` não contém `mjv-admin` THEN `POST`, `PUT`, `DELETE` e `restore`
   SHALL responder **403**.
3. WHEN `x-app-roles` não contém `mjv-admin` THEN os dois `GET` SHALL responder normalmente
   — ler o acervo compartilhado já é público hoje por `/squad/catalog/profiles`.
4. WHEN o front não é `mjv-admin` THEN `Criar agente`, `Editar` e `Excluir` SHALL não ser
   renderizados, por `useCanCurateLibrary()` — o helper que já existe.
5. WHEN dois `mjv-admin` diferentes editam o mesmo agente THEN o segundo SHALL conseguir:
   `created_by` é rastro de autoria, **não** cadeado (ver `context.md`, consequência 3).

**Independent Test**: as cinco rotas sem header (401); com `x-app-roles: customer-admin`
(403 nas de escrita, 200 nas de leitura); dois `sub` distintos editando o mesmo slug (os
dois passam).

---

### P2: A tela deixa de falar com o reducer

**User Story**: Como `mjv-admin`, quero que a lista, a ficha e o repertório mostrem o que
está no banco, e não uma fixture.

**Acceptance Criteria**:

1. WHEN `/canvas/studio/agents` monta THEN a lista SHALL vir de
   `GET /squad/studio/agents`, e a fixture `studio-fixture.ts` SHALL deixar de semear
   `state.agents`.
2. WHEN a lista está carregando THEN a galeria SHALL mostrar o estado de carregamento que
   já existe (`emptyState` com "Carregando agentes…"), nunca "Nenhum perfil nesta
   categoria ainda."
3. WHEN a escrita falha THEN a ficha SHALL permanecer aberta com o rascunho na tela e
   mostrar a frase correspondente ao status — mesmo desenho de `erroDoEstudio` em
   `studio-api.ts`, e mesma disciplina do `return false` que `onSaveAgent` já usa.
4. WHEN o agente é salvo THEN a lista SHALL refletir a mudança sem F5.
5. WHEN o agente vem do corpus e tem linha em `crew.experts` THEN a ilustração SHALL
   continuar aparecendo — `withSeedPresentation` (`lib/corpus-agents.ts`) segue aplicado
   sobre a fonte nova.

**Independent Test**: com a rede desligada, a aba Agentes mostra erro e não uma lista
vazia; com a rede ligada, criar → a galeria mostra o agente novo sem recarregar.

---

### P2: O banco vira a fonte de verdade do agente

**User Story**: Como time, preciso que a ingestão de `.md` pare de disputar a mesma linha
com o painel.

**Why P2**: `versioning.plan()` só admite **um rascunho por identidade** (INV-08). Sem esta
história, uma edição do painel e uma mudança de arquivo colidiriam no mesmo slot e o
ingestor sobrescreveria o painel em silêncio.

**Acceptance Criteria**:

1. WHEN `scripts/ingest_ai_crew.py` roda THEN ele SHALL não coletar nem escrever `expert`,
   `expert_method`, `expert_dossier` nem `expert_dossier_slice`.
2. WHEN o ingestor roda THEN ele SHALL registrar, no resumo, que a família `expert` está
   fora por decisão (D-10) — silêncio aqui viraria "sumiu sem ninguém notar".
3. WHEN o ingestor roda THEN `squad` SHALL continuar sendo ingerido, e as arestas
   `squad_expert` SHALL continuar resolvendo contra os experts que já estão no banco.
4. WHEN `scripts/ingest_crew_data.py` roda THEN ele SHALL continuar como está — é o
   espelho do schema `crew`, que alimenta o motor e a biblioteca (D-9).

**Independent Test**: editar um agente pelo painel, rodar `ingest_ai_crew.py`, reabrir a
ficha — a edição continua lá.

---

## Requisitos

| ID | Requisito | Verificação |
|---|---|---|
| **R1** | Migration adiciona `archived_at TIMESTAMPTZ NULL` e `archived_by TEXT NULL` em `ai_crew.expert`, com índice parcial `WHERE archived_at IS NULL` | `test_pg_ai_crew_schema.py` |
| **R2** | `writer.gravar_expert(conn, schema, doc, vinculos, *, tenant_id, created_by)` grava identidade + versão **publicada** + arestas numa transação só | `test_pg_ai_crew_gravar_expert.py` |
| **R3** | Conteúdo igual ao publicado → `acao: "inalterado"`, zero escrita (comparação por `content_hash`) | idem |
| **R4** | Conteúdo diferente → `vN+1` `published`, `published_version_id` repontado, versão anterior intacta | idem |
| **R5** | Vínculo apontando método/dossiê inexistente ou invisível → `ReferenciaDesconhecida` → **422**, transação inteira desfeita | idem |
| **R6** | `created_by` divergente **não** bloqueia escrita de agente (≠ do squad) | idem |
| **R7** | `GET /squad/studio/agents` devolve o acervo não arquivado no shape `Expert` do front, **sem** `persona` e **sem** `model` | `test_studio_agents_rotas.py` |
| **R8** | `GET /squad/studio/agents/{slug}` devolve a ficha **com** `persona`, `tensions` e vínculos, e **sem** `model` | idem + `test_nao_vaza_llm.py` |
| **R9** | `POST` cria (201) · slug tomado → 409 · slug de arquivado → 409 | idem |
| **R10** | `PUT` atualiza (200) · slug inexistente ou arquivado → 404 | idem |
| **R11** | `DELETE` arquiva (204) · agente escalado por squad → 409 com a lista | idem |
| **R12** | `POST /{slug}/restore` desarquiva (200) · não arquivado → 404 | idem |
| **R13** | Sem `x-user-sub` → 401 nas cinco; sem `mjv-admin` → 403 nas quatro de escrita | idem |
| **R14** | `scoping.experts_visiveis` exclui arquivados — logo a sugestão de elenco não os cita | `test_pg_ai_crew_scoping.py` |
| **R15** | `ingest_ai_crew.py` não escreve mais nenhuma tabela da família `expert`, e diz isso no resumo | `test_pg_ai_crew_ingest.py` |
| **R16** | `studio-fixture.ts` deixa de semear `state.agents`; a fonte é a rota | `studio-store.test.tsx` |
| **R17** | `AgentEditorView` e `onSaveAgent` do `ComposeView` chamam a API; a ficha continua aberta quando a escrita falha | `AgentEditorView.test.tsx`, `ComposeView.test.tsx` |
| **R18** | `Criar agente`, `Editar` e `Excluir` não são renderizados fora de `mjv-admin` | `ComposeView.test.tsx` |
| **R19** | Excluir na tela pede confirmação e mostra os squads bloqueadores quando a rota devolve 409 | `AgentsExplorer.test.tsx` |
| **R20** | Nenhuma das cinco rotas serializa `model`, provider ou endpoint | `test_nao_vaza_llm.py` estendido |

## Riscos

| Risco | Mitigação |
|---|---|
| **R-1 · A `persona` passa a sair do serviço.** Ela é o system prompt do spawn e hoje **nunca** deixa o backend: `AgentProfile` a omite de propósito, porque `/squad/*` é publicado pelo ALB **sem passar pelo gateway** (regra de prioridade 10) e forja de `x-user-sub`/`x-app-roles` direto no ALB não tem barreira — registrado em `tenant.py` e aceito como pendência em `squad-sessoes-tenant-real-do-token` (D-3). Sem a `persona`, porém, **não há como editar o agente**. | A `persona` sai **só** em `GET /{slug}` (a ficha), nunca na lista; a rota exige `x-user-sub`; e a pendência do ALB fica citada no docstring do módulo, ligada à mesma decisão D-3. **Esta é a decisão que vale levar ao time de infra junto com a entrega.** |
| **R-2 · Duas telas, dois retratos.** Por D-9, `/canvas/studio/agents` lê `ai_crew.expert` e `/canvas/library/agents` lê `crew.crew_agents`. Um agente editado no estúdio aparece **desatualizado** na biblioteca, sem erro nenhum — divergência muda, do mesmo tipo que `lib/corpus-agents.ts` foi criado para evitar. | Aceito nesta onda. Registrado aqui e em comentário no cliente novo, apontando esta spec. A entrega que unifica é a que muda `/squad/catalog/profiles` de fonte — e ela precisa antes **fechar a rota pública**. |
| **R-3 · `state.agents` tem muitos consumidores.** `CastSection`, `PickAgentDialog`, `AgentRepertoire`, `DeliverableView`, `squadsUsingAgent`, `studioAgentsToExperts` e `perspectivaDoAgente` leem a coleção. Trocar a origem para assíncrona faz todos passarem por um instante com a lista vazia. | A coleção **permanece** no store; o que muda é quem a semeia (ação `agents/loaded` no lugar da fixture) e o fato de as mutações escreverem na API antes de tocar o store. Nenhum consumidor muda de assinatura. Ver `design.md`. |
| **R-4 · Baseline vermelho do `api-ai-squad`.** O gate default fecha com 2 falhas e o `-m pg` com 59, estáveis (`.specs/codebase/TESTING.md`). | Comparar por **conjunto de IDs**, nunca por total — a mesma disciplina do `studio-sync-24-09`. |
| **R-5 · A suíte do `web` oscila.** A suíte completa varia entre 3 e 15 falhas no mesmo commit (adendo do `baseline.md` de `studio-persistir-squad-autorado`). | Rodar **isolado** em `src/features/aira-squad` e registrar o baseline do dia antes de começar. |
| **R-6 · `apps/web/src/hooks/**` é 🟡** (`fronteiras.md`). | Não se toca em `use-fetch.ts`: o hook novo é da feature (`studio/lib/`), e consome o `useFetch` como os vizinhos já consomem. |

## Arquivos

| Arquivo | App | Fronteira | Verbo |
|---|---|---|---|
| `alembic/versions/<novo>_ai_crew_expert_arquivado.py` | api-ai-squad | — | criar |
| `src/ai_crew/models.py` | api-ai-squad | — | editar (2 colunas + índice em `Expert`) |
| `src/ai_crew/entities.py` | api-ai-squad | — | editar (`ExpertDoc` do painel) |
| `src/ai_crew/writer.py` | api-ai-squad | — | editar (`gravar_expert`, `arquivar_expert`) |
| `src/ai_crew/scoping.py` | api-ai-squad | — | editar (excluir arquivados) |
| `src/routes/studio.py` | api-ai-squad | — | editar (5 rotas) ou `src/routes/studio_agents.py` — ver `design.md` |
| `src/tenant.py` | api-ai-squad | — | editar (`require_mjv_admin`) |
| `scripts/ingest_ai_crew.py` | api-ai-squad | — | editar (tirar a família `expert`) |
| `tests/test_pg_ai_crew_gravar_expert.py` · `tests/test_studio_agents_rotas.py` | api-ai-squad | — | criar |
| `tests/test_nao_vaza_llm.py` · `test_pg_ai_crew_scoping.py` · `test_pg_ai_crew_ingest.py` · `test_pg_ai_crew_schema.py` | api-ai-squad | — | editar |
| `src/features/aira-squad/studio/lib/agents-api.ts` | web | 🟢 | criar |
| `src/features/aira-squad/studio/lib/use-studio-agents.ts` | web | 🟢 | criar |
| `src/features/aira-squad/studio/lib/studio-store.tsx` | web | 🟢 | editar (ação `agents/loaded`) |
| `src/features/aira-squad/studio/lib/studio-fixture.ts` | web | 🟢 | editar (parar de semear `agents`) |
| `src/features/aira-squad/studio/compose/ComposeView.tsx` | web | 🟢 | editar |
| `src/features/aira-squad/studio/agent/AgentEditorView.tsx` | web | 🟢 | editar |
| `src/features/aira-squad/components/AgentsExplorer.tsx` | web | 🟡 — consumido também pela biblioteca | editar (prop de excluir) |

⚠ `AgentsExplorer.tsx` é consumido pelo `LibraryView` além do estúdio
(`grep -rn "AgentsExplorer" apps/web/src`). A prop de excluir entra **opcional e ausente
por padrão**, para que a biblioteca não ganhe o gesto sem pedir. Diff mostrado antes de
entregar, conforme `fronteiras.md`.

## Verificação

**Backend** (`apps/api-ai-squad`, venv própria — no Windows, `.venv/Scripts/pytest`):

```bash
.venv/bin/pytest -q                       # baseline: 2 failed / 1366 passed / 275 skipped
AWS_SECRET_ARN= AWS_SECRET_NAME= \
AI_SQUAD_TEST_DB=postgresql://aira:aira@localhost:5432/aira_ai_squad_test \
  .venv/bin/pytest -m pg -q               # baseline: 59 failed / 217 passed
```

Comparar por **conjunto de IDs**, nunca por total (R-4).

**Frontend** (da raiz):

```bash
pnpm --filter web typecheck                                   # zero erros — portão duro
pnpm --filter web test -- --run src/features/aira-squad       # isolado (R-5)
```

**Na tela**, com um `mjv-admin`:

1. `/canvas/studio/agents` → a lista carrega do banco (Network: `GET /squad/studio/agents`).
2. `Criar agente` → preencher nome, arquétipo, prosa → `Criar agente` → **F5** → está lá.
3. Abrir a ficha, mudar a descrição, `Salvar` → **F5** → a mudança está lá.
4. `Salvar` de novo sem editar → nenhuma versão nova no banco.
5. Excluir um agente livre → some da lista.
6. Excluir um agente que um squad escala → recusa, nomeando os squads.
7. Com um `customer-admin`: os três gestos não aparecem; a lista continua visível.
