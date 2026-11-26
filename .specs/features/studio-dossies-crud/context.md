# CRUD de dossiês do Squad Studio — decisões do usuário

**Data:** 2026-09-24
**Rodadas:** duas, oito perguntas, oito respostas. Nada aqui foi assumido.

---

## D-1 — A tela grava em `ai_crew.dossier`, não no pipeline de documentos

**Pergunta.** Onde os dossiês da tela devem ser gravados?

**Resposta.** `ai_crew.dossier` + `ai_crew.dossier_slice` — o corpus versionado. Pasta é
identidade `dossier`, documento é identidade `dossier_slice`, corpo é markdown em
`dossier_slice_version.body`.

**A alternativa recusada.** Existe, em outro serviço, um pipeline de upload completo e
funcionando: gateway `POST /documents/upload` → `api-app` `Document` (S3 multipart,
`indexingStatus`, RAG). Ele **não** foi escolhido porque é entidade de *workspace*: não
tem versionamento, não tem `PosseMixin`, e nada nele se liga a `expert_dossier` nem a
`inject.dossier`. Um documento gravado lá seria invisível para o vocabulário do Squad.

**Consequência.** A entrega fecha dentro de **um serviço só** (`api-ai-squad`) e reusa o
que já existe: `writer._identidade_de`/`_payload_de`/`_chave_de` já conhecem `dossier` e
`dossier_slice`; `scoping.ENTIDADES` já lista `dossier`; `corpus.entities.DossierDoc` e
`DossierSliceDoc` já são o contrato. O que falta é a porta.

---

## D-2 — Upload só de `.md` e `.txt` nesta entrega

**Pergunta.** O upload aceita pdf/docx/xlsx ou só texto?

**Resposta.** Só `md`/`txt`.

**Por quê.** `dossier_slice_version.body` é `TEXT`. Guardar um PDF exigiria S3 e um
extrator, o que puxaria `api-app` e o storage para dentro da entrega — dois serviços, dois
deploys, um assunto a mais.

**Consequência aceita.** `UPLOAD_ACCEPT` do explorer do estúdio cai de
`.pdf,.docx,.xlsx,.md,.txt` para `.md,.txt`, e arrastar um PDF passa a ser **recusado com o
motivo na tela** — nunca aceito em silêncio. O tipo `pdf`/`docx`/`xlsx` continua existindo
em `KnowledgeDocType` porque `/canvas/library/knowledge` (outro arquivo, outro explorer)
segue usando os cinco.

---

## D-3 — Acervo compartilhado; só `mjv-admin` escreve

**Pergunta.** De quem é o dossiê?

**Resposta.** `tenant_id = NULL` (acervo compartilhado da MJV), com gate de **servidor**
por `x-app-roles ∋ mjv-admin` nas rotas de escrita.

**Consequência 1.** Não há "base de conhecimento do cliente" nesta entrega. O modelo de
posse suporta (`PosseMixin`, `scoping` com desempate "o do tenant vence"), e a entrega não
usa: o escritor carimba `NULL`.

**Consequência 2.** Dois `mjv-admin` diferentes editam o mesmo dossiê, e o segundo passa.
`created_by` é rastro de autoria, não cadeado — mesma escolha que a spec de agentes fez, e
o oposto do que `gravar_squad` faz (lá, `autor != created_by` levanta `SlugEmUso`, porque
squad é de um dono).

---

## D-4 — O motor continua lendo o que sempre leu

**Pergunta.** "100% funcional" inclui o dossiê chegar ao prompt do agente?

**Resposta.** Não. O escopo é CRUD e sobreviver ao F5.

**O que isso significa, sem eufemismo.** `engine/loader.py` resolve `inject.dossier` por
`store_corpus.fetch_dossier_parts`, que lê `crew.crew_dossiers` / `crew_dossier_slices` (ou
os arquivos, quando `CREW_CORPUS_SOURCE=files`). Um dossiê criado pela tela **não é
injetado em sessão nenhuma**. Ele existe, persiste, aparece, se liga a agentes no modelo —
e não chega ao prompt.

**Por que é aceitável.** É a mesma fronteira que a D-4 da spec de agentes traçou, pelo
mesmo motivo: a projeção `ai_crew → crew` esbarra na semântica de espelho do
`ingest_crew_data.py`, que apaga o que não está em `crew_data/`. É entrega própria.

**Registrado como risco, não como detalhe.** Ver R-1 na spec.

---

## D-5 — A tela achata: dossiê é pasta única, sem subpasta

**Pergunta.** A árvore tem subpastas; o modelo do banco é plano. Qual dos dois cede?

**Resposta.** A tela. `ai_crew.dossier` é a pasta, `dossier_slice` o documento, um nível só.

**Por quê.** É o que `dossier-to-knowledge.ts` já faz há semanas, e o comentário dele já
explicava: *"Aninhar sob uma pasta 'Dossiês' acrescentaria um nível que não existe no
corpus — lá o dossiê JÁ é o agrupamento."* A alternativa (`parent_id` self-FK em `dossier`)
foi recusada: nenhum dossiê do corpus tem hierarquia, então a coluna nasceria com 100% de
`NULL` para servir só à parte mock da tela.

**Consequência.** Somem do explorer do estúdio: **"Nova subpasta"** e **"Mover pasta"**.
`KnowledgeFolder.parentId` continua no tipo (o explorer da biblioteca o usa), e no estúdio
toda pasta é raiz.

---

## D-6 — Apagar arquiva, e recusa 409 quando algum agente usa

**Pergunta.** O que "Apagar" faz no banco?

**Resposta.** Arquiva (`archived_at`, `archived_by`), responde 204 quando livre, e **409
nomeando os agentes** quando há vínculo. Com `restore` para não ser beco sem saída.

**Não é preferência de estilo — é o que o schema admite.** As três arestas que apontam para
dossiê são `ondelete="RESTRICT"`:

| Aresta | Aponta para | Efeito de um DELETE |
|---|---|---|
| `expert_dossier.dossier_id` | identidade `dossier` | o banco recusa |
| `squad_expert.dossier_id` | identidade `dossier` | o banco recusa |
| `expert_dossier_slice.dossier_slice_id` | identidade `dossier_slice` | o banco recusa |

Um `DELETE` de dossiê vinculado falharia no banco com erro de FK — que é uma recusa sem
explicação. O 409 é a mesma recusa, com a lista de quem bloqueia.

**Consequência.** A migration dá `archived_at`/`archived_by` a **duas** identidades:
`dossier` e `dossier_slice`.

---

## D-7 — Quem não é `mjv-admin` lê tudo e não escreve nada

**Pergunta.** Com posse compartilhada e gate `mjv-admin`, o que o `customer-admin` vê?

**Resposta.** A árvore inteira, read-only. Sem "Enviar arquivo", sem "Nova pasta", sem ⋮ de
ação.

**Consequência.** O `canUpload` do `KnowledgeExplorer` no `ComposeView` deixa de ser a
constante `true` e passa a ser `useCanCurateLibrary()` — o mesmo helper que o `LibraryView`
já usa (`app-role.ts:70`). O comentário atual (*"O gate do estúdio é o da rota
(`canManageSquad`): quem autora envia material para os dossiês"*) fica falso e sai junto.

**Os dois GET continuam públicos** para quem tem token, como `/squad/catalog/profiles` já
é. Ler o acervo compartilhado nunca foi restrito.

---

## D-8 — Independente da `studio-agentes-crud`, em paralelo

**Pergunta.** Esta entrega depende da spec de agentes, que está escrita e não implementada?

**Resposta.** Independente. Quem chegar primeiro cria os artefatos comuns; o segundo reusa.

**O estado real da árvore de trabalho, medido em 2026-09-24.** A `studio-agentes-crud` não
está só escrita — a T1 dela está **em curso e não commitada** nesta mesma branch
(`feat/squad_studio_crud`):

```
?? apps/api-ai-squad/alembic/versions/d1a4b7e92c05_ai_crew_expert_arquivado.py
 M apps/api-ai-squad/src/ai_crew/models.py          (Expert ganhou archived_at/archived_by)
 M apps/api-ai-squad/tests/test_pg_ai_crew_schema.py
```

**Consequência, e é a que dói.** `d1a4b7e92c05` tem `down_revision = "c9f2a7d31b04"`, que é
a head **commitada**. Uma migration de dossiês escrita em paralelo apontaria para a mesma
head e produziria **dois heads no alembic** — `alembic upgrade head` falha com
`Multiple head revisions are present`.

**Mitigação, decidida aqui:** a migration de dossiês nasce com
`down_revision = "d1a4b7e92c05"` e a spec registra que **se a de agentes for abandonada ou
reordenada, este campo é o primeiro a corrigir.** Ver T1 e R-4 na spec.

**Artefatos que as duas entregas querem criar:** `require_mjv_admin` em `tenant.py` e o
arquivo de rotas sob `src/routes/`. Ver R-4.

---

## O que NÃO foi perguntado, e por quê

| Assunto | Tratamento |
|---|---|
| `description` e `tags` do `KnowledgeDoc` | **Não têm coluna** em `dossier_slice_version` (que tem `slice`, `sources`, `body`, `ordinal`). Hoje o adapter os DERIVA de `sources`. A spec mantém a derivação e torna os dois read-only no painel — inventar coluna para caber num campo de UI é o caminho oposto ao desta entrega. Decisão de implementação, registrada em AC. |
| Renomear documento | `filename` é identidade, `slice` é campo de versão. Renomear na tela muda `slice` (nova versão) e **não** toca `filename`. Resolve sem rota especial. |
| Mover documento entre pastas | `dossier_slice.dossier_id` é coluna comum da identidade; um `UPDATE` preserva id, versões e arestas. Ganha rota própria para ser uma transação só. |
