# Design — CRUD de dossiês do Squad Studio

**Spec:** `.specs/features/studio-dossies-crud/spec.md`
**Decisões:** `context.md` (D-1 a D-8)
**Status:** Draft
**Data:** 2026-09-24

---

## 0 · Três refinamentos que este design faz sobre a spec

Medições feitas durante o desenho mudaram três decisões da spec. Estão aqui no topo porque
a spec foi corrigida junto — os dois documentos **não** discordam.

### RF-1 · A rota 2 passa a servir **uma slice**, não a ficha inteira

A spec dizia `GET /studio/dossiers/{slug}` → o dossiê com todas as slices e seus corpos.
Medindo o dossiê que existe hoje (`setor-financeiro`, 26 slices):

| | Tamanho |
|---|---|
| Corpos (`body`) das 26 slices | **238,3 KB** |
| Metadados das mesmas 26 slices | **8,9 KB** |
| Maior slice sozinha | 44.572 bytes |

**27× de diferença.** Abrir uma pasta para ler um documento não pode custar 238 KB. E não
precisa: `matchesKnowledgeSearch` (`knowledge-nav.ts:144`) busca em `name`, `description` e
`tags` — **nunca** em `content`. Então o corpo não participa de busca, de contagem da
árvore nem de ordenação.

Fica assim:

- **Rota 1** traz o acervo inteiro com os metadados de todas as slices (~9 KB hoje).
  Árvore, contagens, busca e as três ordenações funcionam com **uma** requisição.
- **Rota 2** traz o `body` de **uma** slice, quando o painel a abre.

Isso também alinha com a rota que já existe no serviço:
`GET /squad/v2/knowledge/{dossier_slug}/{arquivo}` devolve exatamente uma slice.

### RF-2 · `state.dossiers` **fica** no store — e `use-corpus-dossiers.ts` não é removido

A spec listava `use-corpus-dossiers.ts` como "remover". Errado: `state.dossiers` tem
**cinco** consumidores fora da aba Dossiês.

```
state.dossiers
 ├── AgentEditorView.tsx:122,168   o seletor de repertório do agente + mapa slug→nome
 ├── use-studio-draft.ts:245       `dossierSlugs` da validação do rascunho
 ├── PlanContent.tsx:739           passa adiante
 ├── agent-repertoire.ts:83        catálogo endereçável (`agentsUsingDossier`)
 └── use-corpus-dossiers.ts        a aba Dossiês
```

Remover a coleção quebraria o editor de agente, a validação do rascunho e o plano. É o
mesmo achado que a spec de agentes registrou como R-3 para `state.agents`, e a saída é a
mesma: **a coleção permanece; o que muda é quem a semeia.** Nenhum dos cinco consumidores
muda de assinatura.

Consequência boa: a entrega encolhe. `use-corpus-dossiers.ts` e `dossier-to-knowledge.ts`
continuam sendo o adaptador store→`KnowledgeDoc`, sem saber de onde o store veio.

### RF-3 · `size` e `updatedAt` passam a vir do servidor

`sortKnowledgeDocs` ordena por `size` e por `updatedAt` (`knowledge-nav.ts:127`). Com o
corpo preguiçoso, o cliente não tem como calcular `size` — hoje ele faz
`new TextEncoder().encode(s.body).length`. E `updatedAt` é `""` hoje, com um comentário
honesto em `dossier-to-knowledge.ts` dizendo que derivar data do nada *"faria a ordenação
'recentes' mentir"*.

O servidor tem os dois: `octet_length(body)` e `published_at` da versão efetiva. Então
`size` vira real e **"Mais recentes" passa a ser verdade pela primeira vez** — um defeito
antigo que esta entrega fecha de graça.

---

## 1 · O retrato, antes e depois

```mermaid
graph TD
    subgraph ANTES
        A1[KnowledgeExplorer] --> A2["useState(MOCK_KNOWLEDGE_DOCS)<br/>10 docs · 5 pastas"]
        A1 --> A3[prop corpusDocs]
        A3 --> A4[useCorpusDossiers] --> A5[store.state.dossiers]
        A5 --> A6["studio-fixture.ts<br/>studio-corpus.json"]
    end

    subgraph DEPOIS
        B1[KnowledgeExplorer] --> B2[useStudioDossiers]
        B2 --> B3["GET /squad/studio/dossiers<br/>≈9 KB, sem body"]
        B2 -->|dossiers/loaded| B4[store.state.dossiers]
        B4 --> B5[useCorpusDossiers] --> B1
        B1 -->|abrir documento| B6["GET .../slices/{filename}<br/>o body, ≤44 KB"]
        B6 -->|slice/body-loaded| B4
        B1 -->|mutação| B7[dossiers-api.ts]
        B7 -->|201/200/204| B4
    end
```

A seta que importa é a última: **a rede decide, e só então o store reflete.** Falhou a
rota, o store não muda, o painel fica aberto com o rascunho na tela (P2/AC4).

---

## 2 · Contrato das rotas

Prefixo externo `/squad` (montado em `main.py` com `API_PREFIX`). `✔` = exige `mjv-admin`.

### `GET /squad/studio/dossiers`

O acervo não arquivado, com os metadados de todas as slices. **Sem `body`.**

```jsonc
{
  "dossiers": [
    {
      "slug": "setor-financeiro",
      "name": "Setor financeiro",
      "description": "Panorama regulatório e de mercado",
      "sources": ["BCB", "Febraban"],
      "origin": "files",              // "files" | "panel" — ver §3.6
      "updatedAt": "2026-09-12",
      "slices": [
        {
          "filename": "03-pix.md",
          "slice": "Pix",
          "ordinal": 3,
          "sources": ["BCB Res. 1"],
          "size": 18432,              // octet_length(body)
          "updatedAt": "2026-09-12"
        }
      ]
    }
  ]
}
```

`origin` é **por dossiê**, não por slice: a unidade de curadoria é a pasta. Uma slice
autorada dentro de um dossiê do corpus não existe — `PUT` de slice em dossiê `files` é 409
(§3.6).

### `GET /squad/studio/dossiers/{slug}/slices/{filename}`

O corpo de uma slice. Único lugar em que `body` sai do serviço.

```jsonc
{ "dossier": "setor-financeiro", "filename": "03-pix.md", "slice": "Pix", "body": "# Pix\n\n…" }
```

⚠ **Travessia de caminho.** `{filename}` vem da URL, mas aqui ele **não vira caminho em
disco** — vira parâmetro ligado de um `WHERE filename = :f`. É a diferença desta rota para
a `v2/knowledge`, que abre arquivo e por isso precisa da allowlist de forma em
`read_slice_for_reader`. Vale dizer isso no docstring, para que ninguém "harmonize" as
duas depois.

### `POST /squad/studio/dossiers` → 201 ✔

```jsonc
{ "slug": "open-finance", "name": "Open Finance", "description": "", "sources": [], "indexBody": "" }
```

`slug` vem do cliente (não é derivado do `name` no servidor): a tela já o mostra na URL do
dossiê, e derivar no servidor faria o nome e o endereço divergirem na primeira renomeação.

### `PUT /squad/studio/dossiers/{slug}` → 200 ✔

Mesmo corpo, sem `slug`. Renomear a pasta é isto — `name` é campo de **versão**, então
renomear produz `vN+1` e o endereço não muda.

### `DELETE /squad/studio/dossiers/{slug}` → 204 ✔ · `POST /{slug}/restore` → 200 ✔

### `PUT /squad/studio/dossiers/{slug}/slices/{filename}` → 201 | 200 ✔

```jsonc
{ "slice": "Pix", "body": "# Pix\n\n…", "sources": ["BCB Res. 1"] }
```

`ordinal` **não** vem do corpo: o servidor atribui `MAX(ordinal)+1` na criação e preserva
no update. A tela não tem gesto de reordenar slice, e aceitar o campo abriria um estado que
nenhuma interface consegue produzir nem corrigir.

### `DELETE …/slices/{filename}` → 204 ✔ · `POST …/slices/{filename}/move` → 200 ✔

```jsonc
// move
{ "para": "open-finance" }
```

### Tabela de erros

| Status | Quando | Corpo |
|---|---|---|
| **401** | sem `x-user-sub` **ou** sem `x-tenant-id`, nas nove | `detail` |
| **403** | sem `mjv-admin`, nas sete de escrita | `detail` |
| **404** | slug/filename inexistente, arquivado, ou destino do `move` ausente | `detail` |
| **409** | slug tomado · slug de arquivado · `filename` colidindo no destino · **arquivar o que está em uso** · escrever em dossiê `files` | `detail` + `bloqueadores[]` no caso de uso |
| **422** | corpo inválido, chave desconhecida, `name` vazio, `body` vazio | pydantic |
| **503** | banco fora (via `routes/_guard.guard`) | `detail` |

O 409 de uso é o único com corpo estruturado, porque a tela precisa **nomear** quem
bloqueia (R25):

```jsonc
{
  "detail": "dossiê em uso por 3 agentes",
  "bloqueadores": [
    { "tipo": "expert", "slug": "analista-risco", "name": "Analista de risco" },
    { "tipo": "squad",  "slug": "comite-credito", "name": "Comitê de crédito" }
  ]
}
```

⚠ Nenhuma resposta carrega `model`, provider ou endpoint (G5). Diferente da spec de
agentes, **não há `persona` aqui** — dossiê não tem system prompt —, então o risco R-1
daquela spec (a `persona` saindo do serviço por uma rota publicada sem gateway) **não se
repete**. É a única superfície nova desta entrega que é estritamente mais segura que a
irmã.

---

## 3 · Onde o código mora — backend

### 3.1 Rotas: módulo novo

`src/routes/studio_dossiers.py`, registrado em `main.py` com o mesmo `API_PREFIX`.
`routes/studio.py` já tem dois assuntos e ~450 linhas; nove rotas de dossiê fariam três.
`routes/__init__.py` está **vazio** e continua — a importação é `from routes import …` no
`main.py`.

O `_Corpo` (base com `extra="forbid"`) hoje é privado de `studio.py`. Sobe para
`routes/_contratos.py`, como a spec de agentes já previu — copiá-lo criaria duas bases que
divergem no primeiro ajuste. **Se a entrega de agentes chegar primeiro, este arquivo já
existe** (D-8).

### 3.2 Gate de papel: `tenant.py`

```python
MJV_ADMIN_ROLE = "mjv-admin"   # já existe, linha 87

def require_mjv_admin(request: Request, sub: str = Depends(get_current_user_id)) -> str:
    """403 para quem não cura a biblioteca.

    O 401 vem ANTES, de `get_current_user_id` — portão antes da forma. E `x-tenant-id`
    também é exigido: um request só com o `sub` já é 401 hoje
    (`squad-sessoes-tenant-real-do-token`).
    """
```

Mora em `tenant.py` porque é lá que `x-app-roles` já é lido (linha 143). Um segundo leitor
do mesmo header em outro módulo é a semente de dois critérios de "é admin".

**Artefato compartilhado com a entrega de agentes** — quem chegar primeiro cria (D-8).

### 3.3 Escritor: `writer.gravar_dossier` e `writer.gravar_slice`

```python
def gravar_dossier(conn, schema, doc: DossierDoc, *, tenant_id, created_by) -> ResultadoGravacao
def gravar_slice(conn, schema, doc: DossierSliceDoc, *, tenant_id, created_by) -> ResultadoGravacao
```

Espelham `gravar_squad`, com as mesmas três diferenças que a spec de agentes já negociou:

| | `gravar_squad` | `gravar_dossier` | Por quê |
|---|---|---|---|
| `created_by` divergente | `raise SlugEmUso` | **passa** | D-3: acervo compartilhado curado por um time |
| `status` da versão | sempre `draft` | sempre **`published`** | não há gesto de publicar |
| identidade por dono | `tenant_id = :t` | `tenant_id IS NULL` | D-3 |

**Reuso quase total.** `writer.py` já sabe traduzir as duas entidades:
`_identidade_de` (linha 53), `_payload_de` (62) e `_chave_de` (110) têm ramo para
`dossier` e `dossier_slice`. `_gravar_versao` (213) já escreve `published_at = now()`
quando `decisao.status == "published"`. `_apontar_publicada` (239) já reponta o ponteiro.
`hash_do_payload` (501) já é genérico (`doc.model_dump`).

**A mecânica de "publica direto"**, respeitando a INV-10 (trigger recusa `UPDATE` em linha
publicada):

```
conteúdo igual ao publicado  → "inalterado", zero escrita     (plan() já decide)
conteúdo novo ou diferente   → INSERT de versão status='published', published_at=now()
                               UPDATE dossier.published_version_id → a nova
```

`versioning.plan()` entra **sem alteração**. Como nunca existe rascunho, o ramo
`draft_version_id is not None` (linha 92) jamais dispara e a INV-08 nunca é exercida. O que
`gravar_dossier` faz por cima é promover `Decisao.status` a `published` antes de escrever —
a mesma promoção que `gravar_expert` fará.

Precisa de um `_estado_da_identidade` por entidade: o atual (linha 535) tem `squad` cravado
na f-string. Vira `_estado_da_identidade(conn, schema, entidade, ident_id)`, parametrizado
pela tupla `FAMILIAS` que já existe — **uma** função para as três, em vez de três cópias.

`gravar_slice` resolve `dossier_slug → dossier_id` por `scoping.resolver`, o mesmo caminho
que `_ref` (linha 566) já usa, e **recusa** quando o dossiê é `files` (§3.6).

### 3.4 Arquivamento: `writer.arquivar_dossier` e `arquivar_slice`

```python
def arquivar_dossier(conn, schema, slug, *, arquivado_por) -> list[Bloqueador]
def arquivar_slice(conn, schema, dossier_id, filename, *, arquivado_por) -> list[Bloqueador]
```

Devolvem **vazio** quando arquivaram; devolvem a lista quando recusaram. Não levantam
exceção: a rota traduz em 409 e nada é escrito (R13/R16).

As três arestas, e por que cada uma exige uma consulta diferente:

```sql
-- 1. expert_dossier → aponta para a VERSÃO do expert e a IDENTIDADE do dossiê
SELECT DISTINCT e.slug, ev.name
  FROM {s}.expert_dossier ed
  JOIN {s}.expert_version ev ON ev.id = ed.expert_version_id
  JOIN {s}.expert         e  ON e.id  = ev.expert_id
 WHERE ed.dossier_id = :d

-- 2. squad_expert.dossier_id → aponta para a IDENTIDADE do dossiê
SELECT DISTINCT sq.slug, sv.name
  FROM {s}.squad_expert se
  JOIN {s}.squad_version sv ON sv.id = se.squad_version_id
  JOIN {s}.squad         sq ON sq.id = sv.squad_id
 WHERE se.dossier_id = :d

-- 3. expert_dossier_slice → aponta para a IDENTIDADE da slice (só no arquivar slice)
SELECT DISTINCT e.slug, ev.name
  FROM {s}.expert_dossier_slice eds
  JOIN {s}.expert_version ev ON ev.id = eds.expert_version_id
  JOIN {s}.expert         e  ON e.id  = ev.expert_id
 WHERE eds.dossier_slice_id = :sl
```

⚠ As três FKs são `ondelete="RESTRICT"` (`models.py:659, 610, 679`). **Um hard delete
falharia no banco de qualquer jeito** — o arquivamento não é cortesia com o histórico, é a
única forma de "sair do acervo" que este schema admite sem reescrever aresta. O 409 é a
mesma recusa do banco, com a lista de quem bloqueia.

**Arquivar o dossiê arquiva as slices dele junto**, na mesma transação (P1/AC1). Mas a
checagem de uso do dossiê consulta só (1) e (2): uma slice presa por (3) **não** impede
arquivar o dossiê inteiro, porque quem prende a slice prende por dentro do dossiê que está
saindo. *(Se isso se mostrar errado na prática, a correção é acrescentar (3) à checagem do
dossiê — uma linha. Registrado para não virar descoberta.)*

### 3.5 `writer.mover_slice`

```python
def mover_slice(conn, schema, slice_id, destino_id) -> None
```

Um `UPDATE dossier_slice SET dossier_id = :destino WHERE id = :sl`. Preserva id, versões e
as arestas `expert_dossier_slice` — é por isso que mover é rota própria e não
delete+create. A colisão é `uq_dossier_slice_arquivo` (`(dossier_id, filename)`,
`models.py:267`): o escritor consulta antes e devolve erro nomeado, que a rota vira 409.

### 3.6 A origem, e a trava que ela guarda (R-3 da spec)

O ingestor **continua** escrevendo `dossier` (diferente da entrega de agentes, que tira
`expert` do ingestor). Sem trava, editar `setor-financeiro` pelo painel e rodar
`ingest_ai_crew.py` faria o ingestor ganhar em silêncio.

**A trava é a origem, e ela não precisa de coluna nova.** `_garantir_identidade` (linha
177) insere apenas as colunas de `_identidade_de` — para `dossier`, só `slug`. Logo, toda
identidade ingerida tem `tenant_id IS NULL` **e** `created_by IS NULL`. O painel sempre
carimba `created_by = sub`. Então:

```python
origin = "files" if created_by is None else "panel"
```

Escrever (`PUT`, `DELETE`, `move`, `PUT` de slice) em dossiê `files` → **409**, com o mesmo
motivo que a tela já diz hoje: *"O material do dossiê vem do repositório do motor."*
O painel só escreve o que ele mesmo criou.

Isso torna a colisão do INV-08 **inalcançável**, e por construção: um dossiê do painel não
tem arquivo em `crew_data/`, então nunca entra em `alvos`, e `plan()` não gera decisão para
ele (a "preservação da premissa 7" que `versioning.py:115` documenta). Os dois universos
não se tocam.

⚠ **A brecha que sobra, nomeada.** `_garantir_identidade` busca o dossiê por
`slug = :slug AND tenant_id IS NULL` — e o painel também grava com `tenant_id IS NULL`
(D-3). Se alguém criar no painel um dossiê cujo slug **depois** apareça em `crew_data/`, o
ingestor encontrará a identidade do painel e escreverá uma versão dentro dela. Exige
coincidência de slug e é improvável, mas é real. Mitigação barata e suficiente: o teste de
ingestão pina que uma identidade com `created_by IS NOT NULL` **não** é alvo do ingestor.

### 3.7 `scoping.dossiers_visiveis`

Novo, no molde exato de `experts_visiveis` (linha 116): `DISTINCT ON (i.slug)`, o mesmo
desempate de três níveis, `AND i.archived_at IS NULL` no `WHERE`. `experts_visiveis` ganha
a mesma cláusula quando a entrega de agentes chegar — as duas são independentes.

Recortar aqui, e não filtrar depois, é o que o docstring do módulo já exige.

### 3.8 Migration

```python
for tabela in ("dossier", "dossier_slice"):
    op.add_column(tabela, sa.Column("archived_at", sa.DateTime(timezone=True)), schema=_SCHEMA)
    op.add_column(tabela, sa.Column("archived_by", sa.Text()), schema=_SCHEMA)

op.create_index("ix_dossier_ativo", "dossier", ["slug"],
                schema=_SCHEMA, postgresql_where=sa.text("archived_at IS NULL"))
op.create_index("ix_dossier_slice_ativa", "dossier_slice", ["dossier_id", "filename"],
                schema=_SCHEMA, postgresql_where=sa.text("archived_at IS NULL"))
```

`down_revision = "d1a4b7e92c05"` — **encadeada na de agentes** (R-4 da spec). Sem isso são
dois heads e `alembic upgrade head` falha com `Multiple head revisions are present`. Se a
entrega de agentes for abandonada ou reordenada, **este campo é o primeiro a corrigir.**

O schema vem de `AI_CREW_DB_SCHEMA` e a migration **falha alto** sem ela — o padrão de
`8b1e4c9a2d70`, que existe porque o banco é compartilhado com `crew`, `ai_squad` e
`personas`.

⚠ Os índices de unicidade de slug (`uq_dossier_slug_compartilhado`, `uq_dossier_slug_do_tenant`)
**não** mudam: slug de arquivado segue reservado, e é por isso que `POST` sobre ele é 409 e
não criação (P1/AC6). A saída é `restore`.

⚠ O trigger de imutabilidade de `8b1e4c9a2d70` é `BEFORE UPDATE OR DELETE` **de linha** nas
tabelas `*_version`. `dossier` e `dossier_slice` são identidades — arquivar nunca o dispara.
E `ALTER TABLE` é DDL, que não o dispara em tabela nenhuma.

---

## 4 · Front — o que muda, e o que deliberadamente não muda

### O princípio

**`state.dossiers` continua existindo no store**, com o mesmo tipo (`StudioDossier[]`) e os
cinco consumidores intocados (RF-2). O que muda é **quem o semeia** e **o que as mutações
fazem antes de tocá-lo**. É o desenho que o próprio store prometeu:

> *"quando elas nascerem, `studio-api.ts` troca o reducer por `apiFetch` e os consumidores
> (hooks/telas) não mudam"*

### `studio/lib/dossiers-api.ts` (novo)

Transporte, no molde exato de `studio-api.ts`: tudo por `apiFetch` (base URL,
`Authorization: Bearer`, CSRF, retry no 401), propaga `ApiError`, e traz
`erroDoDossie(e: unknown): string` no molde de `erroDoEstudio` (`studio-api.ts:90`) — uma
frase por status, porque *"um 409 pede uma AÇÃO, não paciência"*.

O 409 aqui tem duas causas e **duas frases diferentes**, discriminadas pela presença de
`bloqueadores` no corpo:

| Causa | Frase |
|---|---|
| slug tomado / arquivado | "Já existe um dossiê com este identificador. Renomeie para salvar." |
| em uso (`bloqueadores`) | "Este dossiê está em uso por: …. Desfaça os vínculos antes de apagar." |
| origem `files` | "O material deste dossiê vem do repositório do motor e não pode ser editado aqui." |

### `studio/lib/use-studio-dossiers.ts` (novo)

`useFetch` sobre `/squad/studio/dossiers` — a dedup por chave (`url::token::invalidateKey`,
`use-fetch.ts`) é o que impede o double-invoke do StrictMode de virar duas requisições.

Expõe `{ loading, error, recarregar }` e as sete mutações. Cada uma: chama a API, e **só no
sucesso** despacha no store. Depois de escrever, `recarregar()` bump o `invalidateKey` — é
como a árvore reflete a mudança sem F5 (P2/AC5).

As mutações usam `useMutation` (`hooks/use-mutation.ts`), que já dá `isPending`, `error` e o
toast com id estável por instância (retry substitui, não empilha). **Consumido, não
alterado** — `src/hooks/**` é 🟡.

### `studio-store.tsx`

| Ação | Antes | Depois |
|---|---|---|
| seed | `loadStudioCorpus().dossiers` | `[]` |
| — | — | **`dossiers/loaded`** (nova): substitui a coleção |
| — | — | **`slice/body-loaded`** (nova): preenche o `body` de uma slice |
| — | — | **`dossier/*`**, **`slice/*`**: efeito local, despachado só após o 2xx |

### `studio-types.ts`

```ts
export interface StudioDossierSlice {
  slice: string;
  filename: string;
  ordinal: number;
  sources: StudioFonte[];
  /** Preguiçoso: chega em `GET …/slices/{filename}` quando o painel abre.
      `undefined` = ainda não buscado (238 KB de corpos vs 9 KB de metadados — RF-1). */
  body?: string;
  /** `octet_length(body)` do servidor — o cliente não tem o corpo para medir. */
  size: number;
  /** `YYYY-MM-DD` de `published_at`. Era `""`, e por isso "Mais recentes" mentia. */
  updatedAt: string;
}

export interface StudioDossier {
  slug: string;
  name: string;
  description: string;
  sources: StudioFonte[];
  /** `files` = ingerido de `crew_data/`, read-only no painel (§3.6). */
  origin: "files" | "panel";
  updatedAt: string;
  slices: StudioDossierSlice[];
}
```

### `dossier-to-knowledge.ts`

Muda de papel, não de forma (R-8 da spec). `size` e `updatedAt` param de ser derivados e
passam a vir do dado. `isCorpusId` deixa de significar "veio da fixture" e passa a
significar **origem `files`** — o `CORPUS_PREFIX` continua sendo como o id é montado, mas o
predicado passa a consultar `origin`.

`semComentariosHtml` **fica**: os `<!-- Audience: … -->` estão no `body` gravado, não na
fixture, e a razão de escondê-los na exibição não mudou.

### `use-corpus-dossiers.ts`

**Não muda.** Lê `store.state.dossiers` e adapta — e não sabe de onde o store veio. Foi o
desenho certo desde o começo.

### `KnowledgeExplorer.tsx` (o arquivo pesado — R-7)

O `useState` de `ownDocs`/`ownFolders` sai; os dois imports de mock saem. Os dez gestos de
mutação deixam de ser `setOwnDocs`/`setOwnFolders` e passam a chamar o hook. **O componente
não muda de forma** — perde estado, ganha chamadas.

Três coisas somem da UI (P2 · G6):

| O quê | Como some |
|---|---|
| "Nova subpasta" e "Mover" de pasta | saem de `folderActions` (D-5) |
| Upload de binário | `UPLOAD_ACCEPT` vira `.md,.txt`; o drop de outro tipo recusa nomeando o motivo |
| Gestos para quem não cura | `ShelfCommandRow.onUpload` **já é opcional** e, omitido, tira o botão da linha — o comentário dele cita `canCurateLibrary` por nome. Zero código novo. |

**Abrir um documento passa a ser assíncrono.** O corpo chega em `GET …/slices/{filename}`.
Para não piscar um painel vazio, `selected` só é preenchido **depois** que o corpo resolve,
com estado pendente na linha. Isso evita acrescentar prop de carregamento ao
`KnowledgeDocPanel` — que é o caminho mais barato e o que menos mexe em superfície alheia.

### `KnowledgeDocPanel.tsx`

**Quase nada muda, e por sorte boa:** `onSave` já é opcional, e o docstring dele já diz que,
omitido, *"o painel inteiro vira leitura: sem renomear, sem Reverter/Salvar, sem editar o
conteúdo, e os campos travados."* É exatamente o que D-7 e P2/AC4 pedem.

Então: documento de origem `files`, ou usuário sem `mjv-admin` → **não passa `onSave`**.
O bug vivo de hoje (o painel oferece salvar para documento do corpus e `updateDoc` descarta
a edição em silêncio, porque filtra `ownDocs`) fecha aqui, sem código novo.

Só sobra tornar `description` e `tags` read-only: não têm coluna em
`dossier_slice_version`, e continuam derivados de `sources`.

### `ComposeView.tsx` — aba `dossiers`

- `canUpload` deixa de ser a constante `true` e vira `useCanCurateLibrary()`
  (`app-role.ts:70`). O comentário atual — *"O gate do estúdio é o da rota
  (`canManageSquad`): quem autora envia material para os dossiês"* — fica falso e sai junto.
- `useCorpusDossiers(true)` continua na linha 373, sem mudança.
- Entra `useStudioDossiers()` para carregar e expor as mutações.

### `studio-fixture.ts`

Para de semear `dossiers`. Continua semeando `squads`, `recipes`, `agents` e `methods` —
todos ainda em memória (Out of Scope / entrega de agentes).

`parseStudioCorpus` continua exigindo `dossiers` no JSON (`exigeArray`): a fixture segue
sendo gerada com a chave, e tirá-la da validação seria mudar o contrato do gerador por um
motivo que não é dele.

### `src/mocks/knowledge-mock-data.ts`

**Fica.** `/canvas/library/knowledge` (`features/knowledge/KnowledgeExplorer.tsx`, arquivo
diferente) ainda o consome, e `agent-repertoire.ts:82` também. Apagá-lo quebraria os dois.
É o R-2 da spec: duas telas, dois acervos, aceito nesta onda.

---

## 5 · Tratamento de erro

| Cenário | Tratamento | O que o usuário vê |
|---|---|---|
| Banco fora (503) | `routes/_guard.guard` já converte | "O serviço de dossiês está indisponível no momento." |
| Rede fora na listagem | `useFetch` devolve `error`; a coluna mostra o erro | erro nomeado, **nunca** árvore vazia (P2/AC3) |
| Escrita falha (qualquer) | `useMutation` mostra o toast; o store **não** é tocado | o painel fica aberto com o rascunho (P2/AC4) |
| 409 por uso | `bloqueadores[]` entra na frase | "Este dossiê está em uso por: Analista de risco, Comitê de crédito." |
| 409 por origem `files` | frase própria | "O material deste dossiê vem do repositório do motor." |
| Upload de tipo recusado | barrado no cliente, antes de subir | "Só `.md` e `.txt` por enquanto." |
| 401/403 | frase de sessão, como `erroDoEstudio` já faz | "Sua sessão expirou. Entre de novo para continuar." |

---

## 6 · Decisões técnicas não óbvias

| Decisão | Escolha | Razão |
|---|---|---|
| Granularidade do corpo | uma slice por requisição | 238 KB vs 8,9 KB, medido (RF-1) |
| `state.dossiers` | permanece no store | cinco consumidores fora da aba (RF-2) |
| Discriminador de origem | `created_by IS NULL` | estrutural, não convencional: `_garantir_identidade` nunca escreve a coluna (§3.6). Zero migration |
| `ordinal` da slice | servidor atribui | a tela não tem gesto de reordenar; aceitar o campo abriria estado incorrigível |
| `slug` do dossiê | vem do cliente | derivar do `name` no servidor faria nome e endereço divergirem na primeira renomeação |
| Mover slice | rota própria | `UPDATE dossier_id` preserva versões e arestas; delete+create as perderia |
| `_estado_da_identidade` | parametrizado por entidade | evita a terceira cópia da mesma query com um nome de tabela trocado |
| `down_revision` | `d1a4b7e92c05` | encadeia na migration de agentes; dois heads quebram o upgrade (R-4) |

---

## 7 · Ordem de construção

Backend inteiro antes do front: o front não tem como ser verificado contra uma rota que não
existe, e um front que fala com mock volta a ser o problema que esta entrega fecha.

```
 1. migration + models              → o banco aceita arquivar as duas identidades
 2. _estado_da_identidade genérico  → refactor sem mudança de comportamento
 3. writer.gravar_dossier/_slice    → escrita transacional, testada sem HTTP
 4. writer.arquivar_* / mover_slice → recusa por uso, testada sem HTTP
 5. scoping.dossiers_visiveis       → o arquivado some
 6. require_mjv_admin               → gate de papel, testado sem banco
 7. routes/studio_dossiers.py       → as 9 rotas + registro no main.py
    ────────── backend verde ──────────
 8. dossiers-api.ts + hook          → transporte
 9. store + types + fixture         → a origem
10. dossier-to-knowledge            → origem em vez de prefixo; size/updatedAt do dado
11. KnowledgeExplorer               → os dez gestos (o pedaço pesado)
12. KnowledgeDocPanel + ComposeView → o gate e o read-only
```

O passo **2** é um refactor puro e vale commit próprio: ele toca um caminho que o ingestor
usa, e misturá-lo com comportamento novo é o que a fronteira de tamanho proíbe
(*"refatoração e correção de bug não viajam juntas"*).

---

## 8 · Verificação

Os comandos e os baselines estão na spec (§ Verificação). Dois lembretes que valem repetir
porque são os que mais custam quando esquecidos:

- **Comparar por conjunto de IDs, nunca por total** — o `api-ai-squad` tem baseline
  vermelho estável (2 no default, 59 no `-m pg`).
- **Rodar o front isolado** em `src/features/aira-squad` — a suíte completa oscila entre 3
  e 15 falhas no mesmo commit.

E um portão que só existe nesta entrega: depois do passo 1, rodar
`alembic upgrade head` e confirmar que ele **não** reclama de múltiplos heads (R-4).
