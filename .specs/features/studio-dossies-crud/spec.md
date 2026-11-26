# CRUD de dossiês do Squad Studio — Specification

**Escopo:** Large (1 app backend + 1 app frontend, 1 migration, **9 rotas novas**)
**Decisões do usuário:** `context.md` (D-1 a D-8)
**Data:** 2026-09-24
**Branch:** `feat/squad_studio_crud`

---

## Mapa da tela

A aba **Dossiês** do Squad Studio responde por duas URLs, ambas servidas pelo mesmo
componente (`studio-routes.ts` · `ComposeView.tsx:1191`):

```
/canvas/studio/dossiers                    a aba sem squad
/canvas/studio/squads/:slug/dossiers       a mesma aba, com squad aberto no header
```

O componente é `studio/knowledge/KnowledgeExplorer.tsx` — **998 linhas**, e é um arquivo
**distinto** do `features/knowledge/KnowledgeExplorer.tsx` que `/canvas/library/knowledge`
usa. Os dois divergiram em 2026-09-09 (a grade virou lista, o modo-edição saiu, o
cabeçalho entrou na coluna de conteúdo). **Só o do estúdio está no escopo desta entrega.**

### As duas fontes que a tela une hoje

| Fonte | Como chega | O que traz | Escrita |
|---|---|---|---|
| `ownDocs` / `ownFolders` | `useState(MOCK_KNOWLEDGE_DOCS)` e `useState(KNOWLEDGE_FOLDER_SEED)` | 10 documentos fictícios (`src/mocks/knowledge-mock-data.ts`) em 5 pastas ("Regulação & compliance", "Mercado", "Produtos", "Processos", "Pesquisas") | **tudo**, e nada persiste |
| `corpusDocs` / `corpusFolders` | prop ← `useCorpusDossiers(true)` ← `studio-store.state.dossiers` ← `loadStudioCorpus()` ← `src/mocks/studio-corpus.json` | **1** dossiê (`setor-financeiro`) com **26** slices, adaptado por `dossier-to-knowledge.ts`: dossiê → pasta, slice → documento | **nenhuma**, por decisão (Trava 1) |

```
                       ┌─ ownDocs      = MOCK_KNOWLEDGE_DOCS   (10 docs · useState)
docs = useMemo(…)  ────┤
                       └─ corpusDocs   = studio-corpus.json     (26 slices · read-only)
                                          ▲
                                          └── gerado por apps/api-ai-squad/scripts/gera_fixture_estudio.py
```

### O que a tela faz, e onde cada gesto morre

| Gesto | Onde está | Hoje | Depois |
|---|---|---|---|
| Nova pasta | `createFolder` (`ShelfCommandRow`) | `setOwnFolders` | `POST /studio/dossiers` |
| Nova subpasta | `folderActions` | `setOwnFolders` com `parentId` | **sai da UI** (D-5) |
| Renomear pasta | `renaming` + dialog | `setOwnFolders` | `PUT /studio/dossiers/{slug}` |
| Mover pasta | `moveFolder` + dialog | `setOwnFolders` | **sai da UI** (D-5) |
| Apagar pasta | `deleteFolder` | `setOwnFolders` + `setOwnDocs` | `DELETE /studio/dossiers/{slug}` |
| Enviar arquivo | `docFromFile` + `useFileDropZone` | `objectURL` na memória | `PUT …/slices/{filename}` |
| Renomear documento | `renamingDoc` + dialog | `updateDoc` | `PUT …/slices/{filename}` (muda `slice`) |
| Editar conteúdo | `KnowledgeDocPanel` `onSave` | `updateDoc` | `PUT …/slices/{filename}` (muda `body`) |
| Mover documento (⋮ e DnD) | `moveDocTo` | `updateDoc` | `POST …/slices/{filename}/move` |
| Apagar documento | `deleteDoc` | `setOwnDocs` | `DELETE …/slices/{filename}` |
| Baixar | `downloadDoc` | Blob do `content` | **não muda** — o `body` já está em memória |
| Buscar / ordenar | `matchesKnowledgeSearch`, `sortKnowledgeDocs` | client-side | **não muda** |

### O que o backend já tem, e não precisa ser construído

`ai_crew.dossier`, `dossier_version`, `dossier_slice`, `dossier_slice_version` — com posse
por tenant (`PosseMixin`), versionamento (`VersionMixin`), unicidade de slug por dono,
um-rascunho-só (INV-08), imutabilidade da publicada (trigger INV-10 de `8b1e4c9a2d70`), e
as três arestas `expert_dossier`, `expert_dossier_slice`, `squad_expert.dossier_id`.

`writer.py` já traduz os dois documentos: `_identidade_de`, `_payload_de` e `_chave_de`
têm ramo para `dossier` e `dossier_slice`. `scoping.ENTIDADES` já lista `dossier`.
`corpus.entities.DossierDoc` / `DossierSliceDoc` já são o contrato.

**Falta a porta:** rotas, `gravar_dossier` / `gravar_slice` / `arquivar_*` no escritor,
`dossiers_visiveis` no `scoping`, e o front parando de falar com `useState`.

### A terceira fonte de verdade, que ninguém citou até aqui

Existe **uma** rota de dossiê já publicada, e ela não lê banco nenhum:

```
GET /squad/v2/knowledge/{dossier_slug}/{arquivo}     src/v2/routes/knowledge.py
   └─ v2.engine.dossier.read_slice_for_reader(...)   lê o .md DO DISCO
```

Ela serve o chip de procedência do entregável (`SourceChips`), é **sem autenticação**, e
foi registrada à parte no `main.py` justamente por estar fora da spec da v2. Somando:

| Fonte | Quem lê | Caminho |
|---|---|---|
| `crew_data/library/knowledge/dossiers/*.md` (disco) | o chip de procedência do entregável | `/squad/v2/knowledge/…` |
| `crew.crew_dossiers` / `crew_dossier_slices` | **o motor**, em `inject.dossier` | `store_corpus.fetch_dossier_parts` |
| `ai_crew.dossier` / `dossier_slice` | *ninguém ainda* | — esta entrega |

Três retratos do mesmo dossiê. Esta entrega acende o terceiro e **não apaga nenhum dos
outros dois** — ver **R-1** e **R-9**.

---

## Problem Statement

A aba Dossiês mostra **36 itens**, e nenhum deles é um dado. Dez vêm de um arquivo de
mock; vinte e seis de uma fixture JSON gerada em build. Criar uma pasta, subir um `.md`,
renomear, mover e apagar funcionam **perfeitamente** — e somem no F5.

A metade do corpus se declara read-only e recusa com o motivo
(`MOTIVO_CORPUS = "O material do dossiê vem do repositório do motor."`), o que é honesto.
A outra metade **aceita tudo em silêncio** e perde tudo. O usuário não tem como distinguir
as duas pela tela: a pasta "Mercado" e a pasta "Setor financeiro" são a mesma linha na
árvore.

Do lado do servidor, `routes/studio.py` tem **duas** rotas (`PUT /studio/squads/{slug}` e
`POST /studio/squads/{slug}/suggest-experts`) e nenhuma delas é de dossiê. `grep -rn
"studio/dossier"` no repositório inteiro dá **uma** ocorrência, e ela é um TODO:

> `studio-types.ts:438` — *"Na onda 4 vem de `GET /studio/dossiers/{slug}`."*

Esta é a onda 4.

---

## Goals

- [ ] **G1** — Um dossiê ou documento criado, editado, movido ou apagado em
      `/canvas/studio/dossiers` existe como linha em `ai_crew` e sobrevive ao F5, ao
      logout e ao próximo deploy.
- [ ] **G2** — `MOCK_KNOWLEDGE_DOCS` e `KNOWLEDGE_FOLDER_SEED` deixam de ser importados
      pelo explorer do estúdio. A tela tem **uma** fonte.
- [ ] **G3** — Apagar **arquiva** e **recusa** (409) quando algum agente ou squad usa o
      dossiê ou a slice, dizendo quais.
- [ ] **G4** — Só `mjv-admin` autora, e o gate é de **servidor**, não só de UI.
- [ ] **G5** — Nenhuma das nove rotas serializa identificador de LLM.
- [ ] **G6** — O que a tela não sabe fazer com o banco **some da tela**, em vez de aceitar
      e perder: subpasta, mover pasta e upload de binário.

## Out of Scope

| Item | Razão |
| --- | --- |
| O dossiê autorado chegar ao prompt do agente | **D-4.** `engine/loader.py` resolve `inject.dossier` por `store_corpus.fetch_dossier_parts`, que lê `crew.crew_dossiers`. A projeção `ai_crew → crew` é entrega própria e esbarra na semântica de espelho do `ingest_crew_data.py`. Ver **R-1**. |
| Upload de `pdf`, `docx`, `xlsx` | **D-2.** `dossier_slice_version.body` é `TEXT`. Binário exigiria S3 + extrator, puxando `api-app` para dentro. |
| Base de conhecimento **do cliente** (`tenant_id` preenchido) | **D-3.** O `PosseMixin` suporta; esta entrega carimba `NULL`. |
| Subpastas e mover pasta | **D-5.** O corpus é plano. |
| `/canvas/library/knowledge` | Outro arquivo (`features/knowledge/KnowledgeExplorer.tsx`), outro explorer, outro acervo. Continua no mock. Ver **R-2**. |
| `GET /squad/v2/knowledge/{slug}/{arquivo}` trocar de fonte | Rota já publicada que lê o `.md` do **disco** para o chip de procedência do entregável. Não é tocada aqui: ela só seria chamada para uma slice autorada no dia em que o motor conhecer o dossiê autorado, que é justamente o que **D-4** deixa de fora. Ver **R-9**. |
| Editar `description` e `tags` do documento | Não existem em `dossier_slice_version`. Continuam **derivados** de `sources`, como `dossier-to-knowledge.ts` já os deriva, e viram read-only no painel. |
| Gesto de "Publicar" (draft → published) | Salvar publica direto, como a spec de agentes decidiu. `versioning.publish` segue sem chamador. |
| CRUD de método e de receita | Um assunto por entrega. |
| `scripts/ingest_ai_crew.py` parar de escrever a família `dossier` | **Diferente da spec de agentes**, que tira `expert` do ingestor. Aqui o ingestor continua, porque o dossiê do corpus (`setor-financeiro`) ainda nasce de `crew_data/`. Ver **R-3** — é a divergência mais afiada desta spec. |

---

## User Stories

### P1: O dossiê e o documento são gravados e sobrevivem ⭐ MVP

**User Story**: Como `mjv-admin`, quero que a pasta que criei e o `.md` que subi no Estúdio
sejam gravados, para não perder o trabalho ao recarregar a página.

**Acceptance Criteria**:

1. WHEN o `mjv-admin` confirma `Nova pasta` THEN o servidor SHALL criar identidade em
   `ai_crew.dossier` com `tenant_id = NULL` e `created_by = <sub do token>`, e a versão 1
   já com `status = 'published'`.
2. WHEN o `mjv-admin` envia um `.md` ou `.txt` THEN o servidor SHALL criar identidade em
   `ai_crew.dossier_slice` com `(dossier_id, filename)` e a versão 1 publicada, com
   `body` = o texto do arquivo e `ordinal` = o próximo da pasta.
3. WHEN o `mjv-admin` salva conteúdo diferente do publicado THEN o servidor SHALL criar
   **nova versão publicada** (`vN+1`) e repontar `published_version_id` — nunca reescrever
   a linha publicada anterior (INV-10).
4. WHEN o `mjv-admin` salva sem ter mudado nada THEN o servidor SHALL responder
   `acao: "inalterado"` e não criar versão, pela comparação de `content_hash` que
   `versioning.plan()` já faz.
5. WHEN a página é recarregada THEN a árvore, a lista e o painel SHALL mostrar o que foi
   salvo, lido do banco.
6. WHEN a criação usa um slug de dossiê que já existe no acervo compartilhado THEN o
   servidor SHALL responder **409**, sem renomear nada.
7. WHEN o upload é de `pdf`, `docx` ou `xlsx` THEN a tela SHALL recusar **antes de subir**,
   nomeando o motivo, e o `<input accept>` SHALL ser `.md,.txt`.

**Independent Test**: criar pasta → subir `.md` → F5 → os dois estão lá; editar o corpo no
painel → F5 → a edição está lá; salvar duas vezes sem editar → uma versão só no banco.

---

### P1: Apagar arquiva e recusa se em uso ⭐ MVP

**User Story**: Como `mjv-admin`, quero tirar um dossiê do acervo sem quebrar os agentes
que o abrem.

**Acceptance Criteria**:

1. WHEN nenhuma aresta referencia o dossiê THEN `DELETE /studio/dossiers/{slug}` SHALL
   marcar a identidade como arquivada (`archived_at`, `archived_by`), arquivar **as slices
   dela junto**, e responder **204**.
2. WHEN pelo menos um `expert_dossier` ou um `squad_expert.dossier_id` aponta para o
   dossiê THEN `DELETE` SHALL responder **409** com os slugs e nomes dos agentes e squads,
   e **nada** SHALL ser alterado.
3. WHEN pelo menos um `expert_dossier_slice` aponta para a slice THEN
   `DELETE …/slices/{filename}` SHALL responder **409** nomeando os agentes, e nada SHALL
   ser alterado.
4. WHEN o dossiê ou a slice está arquivado THEN ele SHALL sumir de
   `GET /studio/dossiers`, de `GET /studio/dossiers/{slug}` (404 para o dossiê; ausente da
   lista de slices) e de `scoping.dossiers_visiveis`.
5. WHEN arquivado THEN as versões e as arestas SHALL continuar no banco, íntegras.
6. WHEN se cria um dossiê com o slug de um arquivado THEN o servidor SHALL responder
   **409** citando que existe arquivado com esse slug — os índices
   `uq_dossier_slug_*` não enxergam `archived_at`, e o slug segue reservado.
7. WHEN `POST /studio/dossiers/{slug}/restore` é chamado num arquivado THEN ele SHALL
   voltar ao acervo (`archived_at = NULL`, e as slices junto) e responder **200**.

**Independent Test**: arquivar um dossiê livre (204, some da árvore); tentar arquivar
`setor-financeiro`, que 45 arestas `agent_dossiers` referenciam (409, continua na árvore);
restaurar (volta).

---

### P1: Só o `mjv-admin` autora, e o gate é de servidor ⭐ MVP

**User Story**: Como plataforma, preciso que o acervo de dossiês só mude por quem cura a
biblioteca — e que esconder o botão não seja a única barreira.

**Acceptance Criteria**:

1. WHEN a requisição chega sem `x-user-sub` **ou sem `x-tenant-id`** THEN as **nove** rotas
   SHALL responder **401**, antes de validar a forma do corpo (mesma ordem do `PUT` do
   squad). *Os dois headers são exigidos desde `squad-sessoes-tenant-real-do-token`: um
   request só com o `sub` é 401, e é esse portão que fecha a entrada direta pelo ALB, que
   publica `/squad/*` sem auth (`test_routes_studio.py`, docstring).*
2. WHEN `x-app-roles` não contém `mjv-admin` THEN as **sete** rotas de escrita SHALL
   responder **403**.
3. WHEN `x-app-roles` não contém `mjv-admin` THEN os **dois** `GET` SHALL responder
   normalmente — ler o acervo compartilhado já é aberto hoje por `/squad/catalog/profiles`.
4. WHEN o front não é `mjv-admin` THEN `Enviar arquivo`, `Nova pasta` e todo ⋮ de ação
   SHALL não ser renderizados, por `useCanCurateLibrary()`.
5. WHEN dois `mjv-admin` diferentes editam o mesmo dossiê THEN o segundo SHALL conseguir:
   `created_by` é rastro de autoria, **não** cadeado (D-3, consequência 2).

**Independent Test**: as nove rotas sem header (401); com `x-app-roles: customer-admin`
(403 nas sete de escrita, 200 nas duas de leitura); dois `sub` distintos editando o mesmo
slug (os dois passam).

---

### P2: A tela deixa de falar com o `useState`

**User Story**: Como `mjv-admin`, quero que a árvore, a lista e o painel mostrem o que está
no banco, e não um mock.

**Acceptance Criteria**:

1. WHEN `/canvas/studio/dossiers` monta THEN a árvore SHALL vir de
   `GET /studio/dossiers`, e `MOCK_KNOWLEDGE_DOCS` / `KNOWLEDGE_FOLDER_SEED` SHALL deixar
   de ser importados por `studio/knowledge/KnowledgeExplorer.tsx`.
2. WHEN um documento é aberto no painel THEN o corpo dele SHALL vir de
   `GET /studio/dossiers/{slug}/slices/{filename}` — a listagem traz metadados, `size` e
   `updatedAt`, nunca `body` (238,3 KB de corpos contra 8,9 KB de metadados, medido).
3. WHEN a lista está carregando THEN a coluna SHALL mostrar estado de carregamento, nunca
   a árvore vazia.
4. WHEN a escrita falha THEN o painel SHALL permanecer aberto com o rascunho na tela e
   mostrar a frase correspondente ao status — mesmo desenho de `erroDoEstudio`
   (`studio-api.ts:90`).
5. WHEN a escrita conclui THEN a árvore e a lista SHALL refletir a mudança sem F5.
6. WHEN o corpus (`setor-financeiro`) e o acervo gravado convivem THEN os dois SHALL vir da
   **mesma** rota — `CORPUS_PREFIX` e `isCorpusId` deixam de separar duas origens e passam
   a marcar **origem de ingestão** (`origin = "files"`), que é o que ainda governa o ⋮
   recusado.

**Independent Test**: com a rede desligada, a aba mostra erro e não uma árvore vazia; com a
rede ligada, criar pasta → a árvore mostra a pasta nova sem recarregar.

---

### P2: O que a tela não sabe fazer some da tela

**User Story**: Como `mjv-admin`, quero que a interface não me ofereça gesto que o banco
recusa.

**Acceptance Criteria**:

1. WHEN o menu de uma pasta abre THEN `Nova subpasta` e `Mover` SHALL não estar nele (D-5).
2. WHEN o seletor de destino de "Mover documento" abre THEN ele SHALL listar os dossiês em
   um nível só, sem indentação — `flattenFolders` deixa de precisar de profundidade.
3. WHEN um arquivo fora de `.md`/`.txt` é arrastado THEN a tela SHALL recusar nomeando o
   motivo (D-2).
4. WHEN o documento aberto no painel é de origem `files` THEN `onSave` SHALL **não** ser
   passado ao `KnowledgeDocPanel`. *(Hoje ele é passado sempre, e `updateDoc` filtra
   `ownDocs` — então editar um documento do corpus já perde a edição em silêncio. É bug
   vivo, e esta entrega o fecha de graça.)*
5. WHEN `description` ou `tags` aparecem no painel THEN eles SHALL ser read-only, derivados
   de `sources`.

**Independent Test**: abrir uma slice de `setor-financeiro`, editar o corpo, salvar — o
botão não existe; abrir uma slice autorada, editar, salvar — persiste.

---

## Rotas

Todas montadas sob `/squad` (ver `main.py`), logo o path externo tem o prefixo.
`✔` = exige `mjv-admin`.

| # | Método e caminho | O que faz | Respostas |
|---|---|---|---|
| **1** | `GET /studio/dossiers` | O acervo não arquivado, **com os metadados de todas as slices** (`slice`, `filename`, `ordinal`, `sources`, `size`, `updatedAt`). **Sem** `body`. | 200 · 401 · 503 |
| **2** | `GET /studio/dossiers/{slug}/slices/{filename}` | O `body` de **uma** slice. Único lugar em que o corpo sai do serviço. | 200 · 401 · 404 · 503 |
| **3** ✔ | `POST /studio/dossiers` | Cria a pasta. Corpo: `slug`, `name`, `description?`, `sources?`, `indexBody?`. | 201 · 401 · 403 · 409 · 422 · 503 |
| **4** ✔ | `PUT /studio/dossiers/{slug}` | Renomeia / edita metadados da pasta. Nova versão publicada, ou `inalterado`. | 200 · 401 · 403 · 404 · 422 · 503 |
| **5** ✔ | `DELETE /studio/dossiers/{slug}` | Arquiva a pasta e as slices dela. | 204 · 401 · 403 · 404 · **409** · 503 |
| **6** ✔ | `POST /studio/dossiers/{slug}/restore` | Desarquiva a pasta e as slices dela. | 200 · 401 · 403 · 404 · 503 |
| **7** ✔ | `PUT /studio/dossiers/{slug}/slices/{filename}` | Upsert do documento. Corpo: `slice`, `body`, `sources?`, `ordinal?`. | 200 · **201** · 401 · 403 · 404 · 422 · 503 |
| **8** ✔ | `DELETE /studio/dossiers/{slug}/slices/{filename}` | Arquiva o documento. | 204 · 401 · 403 · 404 · **409** · 503 |
| **9** ✔ | `POST /studio/dossiers/{slug}/slices/{filename}/move` | Move o documento para outro dossiê. Corpo: `{"para": "<slug>"}`. | 200 · 401 · 403 · 404 · **409** · 503 |

### Notas de contrato

- **Por que o corpo é preguiçoso, e por slice.** Medido no dossiê que existe
  (`setor-financeiro`, 26 slices): os corpos somam **238,3 KB** e os metadados **8,9 KB** —
  27× de diferença, com a maior slice sozinha em 44.572 bytes. E o corpo não participa de
  nada da listagem: `matchesKnowledgeSearch` busca em `name`, `description` e `tags`,
  **nunca** em `content`. Uma requisição monta árvore, contagens, busca e as três
  ordenações; o corpo chega quando o painel abre. *(Refinamento RF-1 do `design.md`.)*
- **`size` e `updatedAt` vêm do servidor** (`octet_length(body)` e `published_at`). Hoje o
  cliente calcula `size` do corpo — que ele deixa de ter — e `updatedAt` é `""`, com o
  comentário de `dossier-to-knowledge.ts` admitindo que derivar data do nada *"faria a
  ordenação 'recentes' mentir"*. **"Mais recentes" passa a ser verdade pela primeira vez.**
- **Por que `move` é rota, e não `PUT` com destino no corpo.** `dossier_slice.dossier_id`
  é coluna da **identidade**; um `UPDATE` nela preserva id, versões e as arestas
  `expert_dossier_slice`. Enfiar isso num `PUT` cujo caminho já declara o dossiê de origem
  faria o caminho e o corpo discordarem. 409 quando o destino já tem esse `filename`
  (`uq_dossier_slice_arquivo`).
- **Por que `PUT` na slice e não `POST`.** A identidade é `(dossier_id, filename)`, e o
  cliente a conhece antes de escrever — é o caso canônico de `PUT` idempotente. 201 na
  criação, 200 na atualização.
- **Renomear documento não é `move`.** `filename` é a identidade; `slice` é o rótulo, campo
  de versão. Renomear vai na rota 7 e produz `vN+1`.
- **Nenhuma resposta carrega `model`, provider ou endpoint** (G5). Diferente da spec de
  agentes, aqui não há `persona` — dossiê não tem system prompt —, então **não** se repete
  o risco R-1 daquela spec.
- **Corpo com chave desconhecida é 422**, por `extra="forbid"` herdado de
  `corpus.entities`, como `SquadDoPainel` já faz.
- **O dono vem do token**, nunca do corpo: `tenant_id = NULL` e `created_by = sub` são
  carimbados pelo servidor.

---

## Requisitos

| ID | Requisito | Verificação |
|---|---|---|
| **R1** | Migration adiciona `archived_at TIMESTAMPTZ NULL` e `archived_by TEXT NULL` em `ai_crew.dossier` **e** em `ai_crew.dossier_slice`, com índice parcial `WHERE archived_at IS NULL` em cada | `test_pg_ai_crew_schema.py` |
| **R1b** | Migration torna `ai_crew.dossier_version.source_path` **anulável** — o dossiê criado na tela não tem arquivo em `crew_data/`. Descoberto na T3; repete `c9f2a7d31b04`, que fez o mesmo por `squad_version` | idem |
| **R2** | `writer.gravar_dossier(conn, schema, doc, *, created_by)` grava identidade + versão **publicada** numa transação só | `test_pg_ai_crew_gravar_dossier.py` |
| **R3** | `writer.gravar_slice(conn, schema, doc)` idem, resolvendo `dossier_slug` → `dossier_id` no acervo compartilhado | idem |
| **R4** | Conteúdo igual ao publicado → `acao: "inalterado"`, zero escrita (por `content_hash`) | idem |
| **R5** | Conteúdo diferente → `vN+1` `published`, `published_version_id` repontado, versão anterior intacta | idem |
| **R6** | `writer.arquivar_dossier` arquiva a pasta **e** as slices dela na mesma transação; `restaurar_dossier` desfaz | idem |
| **R7** | `writer.mover_slice` faz `UPDATE dossier_slice SET dossier_id` preservando versões e arestas; destino com `filename` igual → erro nomeado | idem |
| **R8** | `created_by` divergente **não** bloqueia escrita de dossiê (≠ do squad) | idem |
| **R9** | `scoping.dossiers_visiveis(conn, schema, tenant_id)` devolve os não arquivados, com desempate "o do tenant vence" | `test_pg_ai_crew_scoping.py` |
| **R10** | Rota 1 devolve o acervo não arquivado com metadados de slice, `size` e `updatedAt`, e **sem** `body`; rota 2 devolve o `body` de uma slice | `test_pg_routes_studio_dossiers.py` |
| **R11** | Rota 3 cria (201) · slug tomado → 409 · slug de arquivado → 409 | idem |
| **R12** | Rota 4 atualiza (200) · slug inexistente ou arquivado → 404 | idem |
| **R13** | Rota 5 arquiva (204) · dossiê com `expert_dossier` ou `squad_expert` → 409 com a lista | idem |
| **R14** | Rota 6 desarquiva (200) · não arquivado → 404 | idem |
| **R15** | Rota 7 cria (201) / atualiza (200) / `inalterado` · dossiê inexistente → 404 | idem |
| **R16** | Rota 8 arquiva (204) · slice com `expert_dossier_slice` → 409 com a lista | idem |
| **R17** | Rota 9 move (200) · destino inexistente → 404 · `filename` colidindo → 409 | idem |
| **R18** | Sem `x-user-sub` **ou** sem `x-tenant-id` → 401 nas nove; sem `mjv-admin` → 403 nas sete de escrita. Teste de **borda, sem Postgres**, no molde de `test_routes_studio.py`: todo caso aqui tem de ser recusado ANTES de tocar o banco — se algum passar, o teste falha por erro de conexão, que é o sinal desejado | `test_routes_studio_dossiers.py` (criar) |
| **R19** | Nenhuma das nove rotas serializa `model`, provider ou endpoint | `test_nao_vaza_llm.py` estendido |
| **R20** | `studio/knowledge/KnowledgeExplorer.tsx` não importa mais `MOCK_KNOWLEDGE_DOCS` nem `KNOWLEDGE_FOLDER_SEED` | `grep` + `KnowledgeExplorer.test.tsx` |
| **R21** | `dossiers-api.ts` e `use-studio-dossiers.ts` existem na feature e consomem `apiFetch`; o erro passa por `erroDoEstudio` | `dossiers-api.test.ts` |
| **R22** | `Nova subpasta` e `Mover` (pasta) não são renderizados; `UPLOAD_ACCEPT` é `.md,.txt` | `KnowledgeExplorer.test.tsx` |
| **R23** | `canUpload` do `ComposeView` passa a ser `useCanCurateLibrary()`; fora de `mjv-admin` nenhum ⋮ de ação é renderizado | `ComposeView.test.tsx` |
| **R24** | Documento de origem `files` não recebe `onSave` no `KnowledgeDocPanel` | `KnowledgeExplorer.test.tsx` |
| **R25** | Apagar na tela pede confirmação e mostra os agentes bloqueadores quando a rota devolve 409 | `KnowledgeExplorer.test.tsx` |

⚠ **R2 e R3 perderam `tenant_id` na T3, e a R3 também perdeu `created_by`.** As duas
assinaturas foram escritas aqui por simetria com `gravar_squad`, mas nenhuma das funções
teria o que fazer com os argumentos: o acervo de dossiês é um só (D-3), então não existe
dossiê "do cliente" para recortar, e `DossierSlice` não tem `PosseMixin` — não há coluna
onde carimbar autoria. O `ARG001` do ruff recusa argumento não lido, e estaria certo.

Consequência prática para a T7: a rota resolve o tenant para o **gate de papel** e para a
leitura, e não o repassa ao escritor.

---

## Riscos

| Risco | Mitigação |
|---|---|
| **R-1 · O dossiê gravado não chega a sessão nenhuma.** `engine/loader.py:89` resolve `inject.dossier` por `store_corpus.fetch_dossier_parts`, que lê `crew.crew_dossiers`. Um dossiê criado pela tela persiste, aparece, se liga — e **nunca entra num prompt**. Para quem usa, "funciona"; para o motor, não existe. | **D-4**, aceito. Registrado aqui, no docstring do módulo de rotas e no comentário do cliente novo. A entrega que fecha é a projeção `ai_crew → crew`. **Vale dizer isto ao usuário na entrega, em uma frase, e não no rodapé.** |
| **R-2 · Duas telas, dois acervos.** `/canvas/studio/dossiers` passa a ler `ai_crew.dossier`; `/canvas/library/knowledge` continua em `MOCK_KNOWLEDGE_DOCS`. As duas se parecem e mostram coisas diferentes, sem erro nenhum. | Aceito nesta onda — é o mesmo tipo de divergência que R-2 da spec de agentes aceitou. A biblioteca migra quando ganhar rota própria. |
| **R-3 · O ingestor e o painel disputam a mesma identidade.** `versioning.plan()` só admite **um rascunho por identidade** (INV-08). A spec de agentes resolveu tirando `expert` do `ingest_ai_crew.py`; aqui o ingestor **continua** escrevendo `dossier`, porque `setor-financeiro` nasce de `crew_data/`. Editar `setor-financeiro` pelo painel e rodar o ingestor faz o ingestor ganhar, em silêncio. | **Mitigação de contrato, não de código:** o dossiê de `origin = "files"` é **read-only no painel** — o mesmo tratamento que a tela já dá ao corpus hoje (`MOTIVO_CORPUS`). O painel só escreve o que ele mesmo criou. Um teste pina a recusa (`PUT` em dossiê de origem `files` → **409**). **O discriminador não precisa de coluna nova:** `_garantir_identidade` (`writer.py:177`) insere só as colunas de `_identidade_de` — para `dossier`, apenas `slug` —, logo toda identidade ingerida tem `created_by IS NULL`, e o painel sempre carimba o `sub`. Com isso a colisão do INV-08 fica **inalcançável por construção**: um dossiê do painel não tem arquivo em `crew_data/`, nunca entra em `alvos`, e `plan()` não gera decisão para ele. Brecha residual nomeada em `design.md` §3.6. Se um dia o painel precisar editar o corpus, a saída é a mesma da spec de agentes: tirar a família do ingestor. |
| **R-4 · Dois heads no alembic.** `d1a4b7e92c05` (agentes) está **não commitado** na árvore com `down_revision = "c9f2a7d31b04"`, que é a head commitada. Uma migration de dossiês apontando para a mesma head quebra `alembic upgrade head`. | A migration de dossiês nasce com `down_revision = "d1a4b7e92c05"`. **Se a entrega de agentes for abandonada, reordenada ou rebaseada, este campo é o primeiro a corrigir** — e o `pytest -m pg` acusa na hora. As duas entregas também querem criar `require_mjv_admin` em `tenant.py`: quem chegar primeiro cria, o segundo reusa (D-8). |
| **R-5 · Baseline vermelho do `api-ai-squad`, e o documento que o descreve está velho.** O gate default fecha com **17** falhas (não 2, como o `TESTING.md` registra) e o `-m pg` com 59 — medido em 24/09, mesma branch. | Comparar por **conjunto de IDs**, nunca por total. T0 mede de novo na árvore de hoje, porque a baseline irmã foi medida **antes** da T1/T2 de agentes, que está na árvore sem commit. |
| **R-6 · A suíte do `web` oscila.** A suíte completa varia entre 3 e 15 falhas no mesmo commit. | Rodar **isolado** em `src/features/aira-squad` e registrar o baseline do dia antes de começar. |
| **R-7 · `KnowledgeExplorer.tsx` do estúdio tem 998 linhas e 10 gestos de mutação.** Trocar `useState` por rede toca todos, e cada um ganha estado de erro e de carregamento. É o arquivo mais pesado da entrega. | A mutação sai do componente para o hook (`use-studio-dossiers.ts`), que expõe as mesmas funções que hoje são locais (`createFolder`, `updateDoc`, `deleteDoc`, `moveDocTo`…). O componente perde o `useState` e não muda de forma. Ver `design.md`. |
| **R-9 · O chip de procedência do entregável continua lendo disco.** `GET /squad/v2/knowledge/{slug}/{arquivo}` resolve a slice por `v2.engine.dossier.read_slice_for_reader`, que abre o `.md` em `crew_data/`. Uma slice autorada pela tela **não tem arquivo**, então clicar no chip que a citasse daria 404. | Hoje isso é inalcançável: só o motor emite `[fonte: …]`, e o motor não conhece o dossiê autorado (R-1). Ou seja, **R-9 só vira bug no dia em que R-1 for resolvido** — e a entrega que resolver R-1 é a mesma que precisa trocar a fonte desta rota. Registrado aqui para que aquela entrega não a esqueça. Nada a fazer agora além de citar a dependência no docstring. |
| **R-8 · `dossier-to-knowledge.ts` muda de papel.** Hoje ele adapta a **fixture**; depois adapta a **resposta da rota**. `CORPUS_PREFIX`/`isCorpusId` deixam de significar "veio da fixture" e passam a significar "origem `files`". | O rename é parte da entrega, não efeito colateral: o módulo ganha docstring nova e os dois helpers passam a derivar de `origin`, não de prefixo de id. |

---

## Arquivos

| Arquivo | App | Fronteira | Verbo |
|---|---|---|---|
| `alembic/versions/<novo>_ai_crew_dossie_arquivado.py` | api-ai-squad | — | criar |
| `src/ai_crew/models.py` | api-ai-squad | — | editar (2 colunas + índice em `Dossier` e em `DossierSlice`) |
| `src/ai_crew/entities.py` | api-ai-squad | — | editar (docs do painel) |
| `src/ai_crew/writer.py` | api-ai-squad | — | editar (`gravar_dossier`, `gravar_slice`, `arquivar_dossier`, `arquivar_slice`, `restaurar_dossier`, `mover_slice`) |
| `src/ai_crew/scoping.py` | api-ai-squad | — | editar (`dossiers_visiveis`, excluir arquivados) |
| `src/routes/studio_dossiers.py` | api-ai-squad | — | criar (9 rotas) |
| `src/routes/_contratos.py` | api-ai-squad | — | criar (`_Corpo` com `extra="forbid"`, hoje privado de `studio.py`) — **se a de agentes não o criou** (R-4) |
| `src/main.py` | api-ai-squad | — | editar (`from routes import …, studio_dossiers` + `include_router`). `routes/__init__.py` está **vazio** e continua |
| `src/tenant.py` | api-ai-squad | — | editar (`require_mjv_admin`, **se a de agentes não o criou** — R-4) |
| `tests/test_pg_ai_crew_gravar_dossier.py` · `tests/test_pg_routes_studio_dossiers.py` · `tests/test_routes_studio_dossiers.py` | api-ai-squad | — | criar |
| `tests/test_nao_vaza_llm.py` · `test_pg_ai_crew_scoping.py` · `test_pg_ai_crew_schema.py` | api-ai-squad | — | editar |
| `src/features/aira-squad/studio/lib/dossiers-api.ts` | web | 🟢 | criar |
| `src/features/aira-squad/studio/lib/use-studio-dossiers.ts` | web | 🟢 | criar |
| `src/features/aira-squad/studio/lib/dossier-to-knowledge.ts` | web | 🟢 | editar (`size`/`updatedAt` vêm do dado; `isCorpusId` deriva de `origin`, não de prefixo) |
| `src/features/aira-squad/studio/lib/use-corpus-dossiers.ts` | web | 🟢 | **não muda** — lê `state.dossiers` e adapta; não sabe de onde o store veio |
| `src/features/aira-squad/studio/knowledge/KnowledgeExplorer.tsx` | web | 🟢 | editar (o arquivo pesado — R-7) |
| `src/features/aira-squad/studio/knowledge/KnowledgeDocPanel.tsx` | web | 🟢 | editar (`onSave` condicional, `description`/`tags` read-only) |
| `src/features/aira-squad/studio/compose/ComposeView.tsx` | web | 🟢 | editar (`canUpload`, props do explorer) |
| `src/features/aira-squad/studio/lib/studio-types.ts` · `studio-store.tsx` · `studio-fixture.ts` | web | 🟢 | editar (parar de semear `state.dossiers`) |
| `src/mocks/knowledge-mock-data.ts` | web | 🟢 | **manter** — `/canvas/library/knowledge` ainda o consome (R-2) |

⚠ Nenhum item 🟡 ou 🔴 é **editado**. Três são **consumidos**, que é o uso normal deles:
`@/lib/api` (`apiFetch`, `ApiError`), `hooks/use-fetch.ts` e `hooks/use-mutation.ts` — o
mesmo consumo que `studio-api.ts` e os hooks vizinhos da feature já fazem. O hook novo mora
em `studio/lib/`, não em `src/hooks/`.

---

## Verificação

**Backend** (`apps/api-ai-squad`, venv própria — no Windows, `.venv/Scripts/pytest`):

```bash
pnpm --filter api-ai-squad test           # ruff check src + pytest; ABORTA se o lint reprovar
                                          # baseline MEDIDA 24/09: 17 failed / 1640 passed / 348 skipped
AWS_SECRET_ARN= AWS_SECRET_NAME= \
AI_SQUAD_TEST_DB=postgresql://aira:aira@localhost:5432/aira_ai_squad_test \
  .venv/Scripts/python.exe -m pytest -m pg -q   # baseline MEDIDA 24/09: 59 failed / 290 passed
```

Comparar por **conjunto de IDs**, nunca por total (R-5).

⚠ **O `.specs/codebase/TESTING.md` está desatualizado para o gate default** — ele registra
"2 failed / 1366 passed / 275 skipped", medido em 2026-09-01. O medido em 24/09
(`studio-agentes-crud/baseline.md`) é **17 / 1640 / 348**. As 59 do `-m pg` batem. Os
números acima são os **medidos**. Atualizar o `TESTING.md` é entrega própria.

⚠ `AWS_SECRET_ARN=` e `AWS_SECRET_NAME=` zerados **não são opcionais**: com o ponteiro do
secret ativo, a `DATABASE_URL` aponta para o banco de desenvolvimento e o Alembic aplica a
migration no banco errado. Já aconteceu na entrega irmã.

**Frontend** (da raiz):

```bash
pnpm --filter web typecheck                                   # zero erros — portão duro
pnpm --filter web test -- --run src/features/aira-squad       # isolado (R-6)
```

**Na tela**, com um `mjv-admin`:

1. `/canvas/studio/dossiers` → a árvore carrega do banco (Network: `GET /squad/studio/dossiers`).
2. `Nova pasta` → nomear → **F5** → está lá.
3. Arrastar um `.md` para dentro dela → **F5** → o documento está lá, com o texto.
4. Arrastar um `.pdf` → recusa nomeando o motivo, sem subir nada.
5. Abrir o documento, editar o corpo, `Salvar` → **F5** → a mudança está lá.
6. `Salvar` de novo sem editar → nenhuma versão nova no banco.
7. Mover o documento para outra pasta → **F5** → está na pasta nova.
8. Apagar um documento livre → some da lista.
9. Apagar `setor-financeiro` → recusa, nomeando os agentes que o usam.
10. Abrir uma slice de `setor-financeiro` → o painel não oferece salvar.
11. Com um `customer-admin`: nenhum ⋮ de ação, nenhum `Enviar arquivo`, e a árvore continua
    visível e navegável.

**O que dizer na entrega, sem rodapé:** um dossiê criado aqui **ainda não entra no prompt de
nenhum agente** (R-1 / D-4). A tela passa a ser verdadeira; o motor, não ainda.
