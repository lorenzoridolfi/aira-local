# Design — CRUD de métodos do Squad Studio

**Spec**: `.specs/features/studio-metodos-crud/spec.md`
**Decisões**: `.specs/features/studio-metodos-crud/context.md` (D-1 a D-11)
**Status**: Draft
**Data**: 2026-09-25

---

## 0 · Quatro refinamentos que este design faz sobre a spec

A spec descreve o QUE. Ao percorrer o código para descrever o COMO, quatro coisas
apareceram que a spec não podia saber. Estão aqui, no topo, porque duas delas **mudam
critério de aceite**.

### RF-1 · O card real precisa de um contrato de frontmatter, e ele é uniforme

A spec diz "a vista Código passa a ser o card real". Medindo os 43 arquivos de
`crew_data/library/knowledge/methods/`, o frontmatter é **perfeitamente uniforme** — 43 de
43 têm as mesmas sete chaves, **na mesma ordem**:

```
name, type, kind, description, sources, visual-artifact, modes
```

Isso é uma sorte de design: o serializador não precisa de heurística nem de preservação de
ordem arbitrária. Consequências:

- **`type: knowledge`** está em 43 de 43 e **não existe** em `MethodDoc` nem em
  `method_version` — o parser o descarta. O compositor o emite como **constante**, e o
  leitor o **aceita e ignora**. Sem isso, o card que a tela mostra não seria o card que
  está no disco, e a primeira pessoa a comparar os dois acharia que a tela perdeu um campo.
- **`visual-artifact: none`** aparece em **12** dos 43 (`MethodDoc._none_literal_vira_null`
  mapeia a string `none` → `None`). O compositor faz o caminho de volta: `None` → `none`.
  Emitir campo vazio ou omitir a chave quebraria o round-trip visual de um terço do acervo.
- **`gera:`** é a chave nova (D-8). **Nenhum** card do corpus a declara, então ela é
  **omitida quando a lista está vazia** — os 34 métodos sem componentes continuam com um
  card byte-a-byte igual ao arquivo.

### RF-2 · "Salvar sem editar → inalterado" é FALSO para os 43, e a correção é do escritor

**Este é o refinamento que mais importa.** A spec pede (P1/AC3) que salvar sem mudar nada
responda `acao: "inalterado"`. Com o desenho do dossiê copiado tal e qual, isso **não
acontece** para nenhum dos 43 métodos do corpus — e o motivo é estrutural:

| Origem da linha | Como `content_hash` foi calculado |
|---|---|
| Ingerida (os 43) | `corpus.parser.content_hash` — SHA-256 do **arquivo** `.md` inteiro |
| Escrita pelo painel | `writer.hash_do_payload` — SHA-256 do **payload canônico** (`model_dump`) |

São dois digests de coisas diferentes. `versioning.plan()` compara string com string, então
a primeira gravação de qualquer método do corpus acusaria "mudou" mesmo sem uma tecla
digitada, e criaria `v2` idêntico ao `v1`.

Em dossiês o problema **não aparece** porque `DossierDeOutraOrigem` proíbe editar dossiê
ingerido — os dois universos nunca se encontram. Aqui **D-6 remove essa trava de
propósito**: o painel passa a ser o dono dos 43.

**A correção**: `gravar_method` não compara contra o `content_hash` **armazenado**. Ele
reconstrói um `MethodAutorado` a partir das colunas da versão efetiva e calcula
`hash_do_payload` sobre ele — comparando payload com payload. É `_estado_do_metodo()`
(§3.5), uma consulta e uma construção de modelo por gravação.

Sem isso, P1/AC3 é um teste que passa só a partir da segunda gravação, e o histórico ganha
43 versões que ninguém pediu.

### RF-3 · `origin` de método é por VERSÃO, não por identidade

Em dossiês, `origin` é derivado de `identidade.created_by IS NULL` porque ali ele é um
**cadeado**: decide quem pode escrever. Copiar isso para método daria um retrato errado —
`created_by` da identidade nunca muda, então um método do corpus editado pelo painel
continuaria se declarando `files` para sempre.

Como D-6 tira o cadeado, `origin` aqui é **só procedência**, e a procedência honesta é a da
versão que vale:

```python
origin = "files" if versao_efetiva.source_path is not None else "panel"
```

`gravar_method` grava `source_path = None` (o método do painel não tem arquivo), então a
primeira gravação de um card do corpus **vira `panel`** — que é a verdade: daquele ponto em
diante, o conteúdo não corresponde mais a nenhum arquivo.

### RF-4 · O botão Salvar do detalhe ignora edição de corpo

`MethodDetailPanel.tsx:230` trava o Salvar em `disabled={!metadataDirty || cardError !== null}`,
e `metadataDirty` só olha `name`, `kind`, `modes` e `description`. Hoje isso está certo por
acidente: o corpo do card falso **é** a descrição, então mexer nele move `description` pelo
`lerMethodCard` e `metadataDirty` acusa.

Com o card real, editar só um parágrafo de `## Armadilhas` deixa os quatro metadados
intactos — e o Salvar **fica desabilitado**. A condição passa a ser
`!sujo || cardError !== null`, com `sujo = metadataDirty || bodyDirty || generatesDirty`.
E `salvar()` (linha 163) hoje envia `{...method, name, kind, modes, description}`: precisa
passar a enviar `body`, `generates`, `sources` e `visualArtifact`.

---

## 1 · O retrato, antes e depois

```mermaid
graph LR
  subgraph HOJE
    A1[MethodShelf] --> B1[state.methods]
    B1 --> C1[studio-fixture.ts]
    C1 --> D1[(studio-corpus.json<br/>43 métodos, 5 campos)]
    C1 -.comGera.-> E1[(modulos-corpus.json<br/>gera: 9)]
    A1 -.8 gestos.-> F1[aindaNao toast]
    G1[(ai_crew.method<br/>43 linhas, com body)] -.nunca lido.-> X1[ ]
  end
  subgraph DEPOIS
    A2[MethodShelf] --> B2[state.methods]
    B2 --> H2[use-studio-methods]
    H2 --> I2[methods-api.ts]
    I2 --> J2[6 rotas /squad/studio/methods]
    J2 --> K2[scoping + writer]
    K2 --> G2[(ai_crew.method<br/>fonte de verdade)]
    E2[(modulos-corpus.json)] -.só o preview do módulo.-> A2
  end
```

Quatro coisas mudam de lugar, e uma não muda:

| | Hoje | Depois |
|---|---|---|
| Lista | `studio-corpus.json` | `GET /squad/studio/methods` |
| Corpo do card | não existe no navegador | `GET /squad/studio/methods/{slug}` |
| Escrita | `dispatch` no reducer | `POST`/`PUT`/`DELETE`/`restore` → só então `dispatch` |
| `gera` | `modulos-corpus.json` | coluna `method_version.generates` |
| **`state.methods`** | **coleção no store** | **coleção no store** (muda só quem a semeia) |

A última linha é o princípio que protege os cinco consumidores fora da aba (R-1 da spec).

---

## 2 · Contrato das rotas

Prefixo externo `/squad` (montado em `main.py` com `API_PREFIX`). `✔` = exige `mjv-admin`.

### `GET /squad/studio/methods`

O acervo não arquivado. **Sem `body`** — ver RF do tamanho abaixo.

```jsonc
{
  "methods": [
    {
      "slug": "affinity-diagram",
      "name": "affinity-diagram",
      "kind": "technique",
      "description": "Organiza itens por afinidade em clusters temáticos…",
      "modes": ["synthesis", "convergence"],
      "generates": ["territorios"],
      "sources": ["MJV Press. Design Thinking Business Innovation…"],
      "visualArtifact": "library/visual-artifacts/affinity-diagram.html",
      "origin": "files",          // "files" | "panel" — por VERSÃO (RF-3)
      "updatedAt": "2026-09-12",
      "size": 4187                // octet_length(body)
    }
  ]
}
```

**Por que `body` fica de fora**: medido nos 43 cards, os arquivos somam **132.610 bytes** e
os metadados que a tela usa somam **12.124** — 11×. A busca da estante (`matches`, em
`MethodShelf.tsx:101`) só olha `name` e `description`, e a grade de modos
(`MethodModeCards`) só mostra nome. `size` ocupa o lugar do corpo no que a tela precisa
exibir. Mesma decisão, mesma razão, do `RespostaDoAcervo` de dossiês.

⚠ `sources` e `visualArtifact` **entram na lista**, ao contrário de `body`. São pequenos
(estão dentro dos 12,1 KB) e são o que o round-trip de D-5 precisa ter em mãos quando o
usuário salva um card que nunca abriu no detalhe.

### `GET /squad/studio/methods/{slug}`

A ficha. Único lugar em que `body` sai do serviço.

```jsonc
{
  "slug": "affinity-diagram", "name": "affinity-diagram", "kind": "technique",
  "description": "…", "modes": ["synthesis","convergence"],
  "generates": ["territorios"], "sources": ["MJV Press…"],
  "visualArtifact": "library/visual-artifacts/affinity-diagram.html",
  "origin": "files", "updatedAt": "2026-09-12",
  "body": "# Affinity Diagram\n\n## O que é\n…"
}
```

`body` é o texto **depois** do frontmatter — é o que `method_version.body` guarda e o que
`corpus.parser` produz. A linha `# Affinity Diagram` faz parte dele.

### `POST /squad/studio/methods` → 201 ✔

```jsonc
{ "slug": "mapa-de-tensoes", "name": "Mapa de tensões", "kind": "technique",
  "description": "Cruza as forças que puxam a decisão…", "modes": [],
  "generates": [], "sources": [], "visualArtifact": null, "body": "" }
```

`slug` vem do **cliente**, como em dossiês e pela mesma razão: a tela já o deriva
(`slugDeMetodo`, em `PickMethodDialog.tsx:30`) e o mostra; derivar no servidor faria nome e
endereço divergirem na primeira renomeação.

### `PUT /squad/studio/methods/{slug}` → 200 ✔

Mesmo corpo, **sem `slug`**. Renomear é isto: `name` é campo de versão, produz `vN+1`, e o
endereço não muda.

### `DELETE /squad/studio/methods/{slug}` → 204 ✔ · `POST /{slug}/restore` → 200 ✔

Sem corpo nos dois.

### Tabela de erros

| Status | Quando | Corpo |
|---|---|---|
| **401** | sem `x-user-sub` ou sem `x-tenant-id`, nas seis | `detail` |
| **403** | sem `mjv-admin`, nas quatro de escrita | `detail` |
| **404** | slug inexistente **ou arquivado** (`GET/{slug}`, `PUT`, `DELETE`) · `restore` de não-arquivado | `detail` |
| **409** | slug tomado · slug de **arquivado** · **arquivar o que está em uso** | `detail` + `bloqueadores[]` no caso de uso |
| **422** | corpo inválido, chave desconhecida, `name` vazio, `slug` com espaço/barra, `kind` fora do CHECK, `visualArtifact` inexistente | pydantic / `detail` |
| **503** | banco fora (via `routes/_guard.guard`) | `detail` |

O 409 de uso é o único com corpo estruturado — a tela precisa **nomear** quem bloqueia (R26):

```jsonc
{
  "detail": "método em uso por 4 agentes e 1 squad",
  "bloqueadores": [
    { "tipo": "expert", "slug": "facilitador",     "name": "Facilitador" },
    { "tipo": "squad",  "slug": "comite-credito",  "name": "Comitê de crédito" }
  ]
}
```

⚠ **Nenhuma resposta carrega `model`, provider ou endpoint** (G7). Como em dossiês, aqui
isso é fácil de sustentar: método não tem `persona` nem system prompt. O risco R-1 da spec
de agentes (a `persona` saindo por uma rota publicada sem gateway) **não se repete** —
registrado como R-4 da spec desta entrega.

---

## 3 · Onde o código mora — backend

### 3.1 Rotas: módulo novo

`src/routes/studio_methods.py`, registrado em `main.py` com o mesmo `API_PREFIX`, ao lado
de `studio.py` e `studio_dossiers.py`. `routes/__init__.py` continua **vazio** — a
importação é `from routes import …` no `main.py`.

Módulo próprio pelo mesmo argumento que criou `studio_dossiers.py`: `studio.py` já carrega
dois assuntos (CRUD de squad + sugestão de elenco pela LLM) em ~490 linhas.

### 3.2 Gate de papel: nada a fazer

`require_mjv_admin` **já existe** (`tenant.py:202`) e `routes/_contratos.Corpo` **já
existe** — os dois entregues pela T6 de `studio-dossies-crud`. Esta entrega **consome** e
não cria nenhum dos dois.

⚠ **A ordem dos portões é 401 → 403 → 422**, e não é escolha desta rota: o FastAPI resolve
as dependencies antes de validar o corpo, e `get_current_user_id` é dependency de
`require_mjv_admin`. Um `POST` sem header e com corpo inválido responde **401**.

### 3.3 `ai_crew/entities.py` — `MethodAutorado`

```python
class MethodAutorado(MethodDoc):
    """Método escrito no Estúdio — a mesma entidade, sem o arquivo debaixo dela."""
    source_path: Optional[str] = None
    content_hash: str = ""
    generates: list[str] = Field(default_factory=list)
```

Os dois primeiros campos repetem `DossierAutorado`, palavra por palavra e pelo mesmo
motivo. O terceiro é a decisão desta entrega.

**Por que `generates` fica aqui e não em `MethodDoc`.** `corpus/entities.py` espelha o que
um card `.md` **pode declarar**, e nenhum card declara `gera:` — a chave não existe em
nenhum dos 43 e o parser nunca a produziria. Pô-la lá seria o corpus afirmar que conhece um
campo que ele não tem como ler.

A consequência é que `writer._payload_de("method")` precisa de
`"generates": getattr(doc, "generates", [])` — a chave **sempre presente**, inclusive para
um `MethodDoc` puro. Se ela aparecesse só às vezes, dois documentos com o mesmo conteúdo
dariam hashes diferentes conforme o tipo, e o `inalterado` de RF-2 deixaria de funcionar.

### 3.4 `writer.gravar_method`

Molde exato de `gravar_dossier` (linha 870), **menos uma coisa e mais duas**.

```python
def gravar_method(conn, schema, doc, *, created_by: str) -> ResultadoGravacao:
    doc.source_path = None
    if not doc.content_hash:
        doc.content_hash = hash_do_payload(doc)

    alvo = Alvo("method", doc.slug, doc.content_hash, status_inicial="published")
    existente = _metodo_do_acervo(conn, schema, doc.slug)   # (id, arquivado)

    if existente is None:
        method_id = INSERT method (slug, NULL, created_by) RETURNING id
        decisao = Decisao(alvo, "criar_identidade", version=1, status="published")
    else:
        method_id, arquivado = existente
        if arquivado: raise MetodoArquivado(doc.slug)
        estado = _estado_do_metodo(conn, schema, method_id)          # §3.5 — RF-2
        decisao = _sempre_publicada(plan([alvo], {("method", doc.slug): estado}).decisoes[0])
        if decisao.acao == "inalterado":
            return ResultadoGravacao(… acao="inalterado" …)

    version_id = _gravar_versao(conn, "method", doc, decisao, method_id)
    _ligar_visual(conn, schema, version_id, doc.visual_artifact_path)   # ← a mais
    _apontar_publicada(conn, "method", method_id, version_id)
    return ResultadoGravacao(…)
```

**Menos**: não há `MetodoDeOutraOrigem`. É a diferença deliberada com o dossiê — D-6 tira o
ingestor de cena, então não há disputa a proteger. Copiar a recusa aqui travaria justamente
o que a entrega existe para destravar: editar os 43 pela tela.

**Mais 1** — `_ligar_visual`, a aresta `method_visual_artifact`, que é **por versão**
(`method_version_id`, `ondelete="CASCADE"`). Toda versão nova precisa ser religada, ou o
método perderia o visual na primeira gravação. A resolução é por `path`, que é a identidade
de `visual_artifact` (`uq_visual_artifact_path`):

```sql
SELECT id FROM {schema}.visual_artifact WHERE path = :p
```

`None` → nenhuma linha inserida. Caminho que não resolve → `ReferenciaDesconhecida` → 422,
transação inteira desfeita (R7 da spec). Molde: `writer._ref` (linha 630) e o bloco
`method_visual_artifact` de `_arestas` (linha 346).

**Mais 2** — `MetodoArquivado`, irmã de `DossierArquivado` e pela mesma razão: os índices de
unicidade de slug **não enxergam** `archived_at`, então o slug de um arquivado continua
reservado e o `INSERT` morreria em `IntegrityError`. Consultar antes transforma um erro de
banco numa recusa com nome, que a rota traduz em 409.

⚠ `created_by` é gravado só na **criação** da identidade e nunca reescrito — é rastro de
autoria, não cadeado (R8). Dois `mjv-admin` editando o mesmo método passam os dois.

### 3.5 `_estado_do_metodo` — o coração do RF-2

```python
def _estado_do_metodo(conn, schema, method_id) -> EstadoIdentidade:
    """`EstadoIdentidade` com os hashes RECALCULADOS do payload, não os armazenados.

    O `content_hash` das 43 linhas ingeridas é o digest do ARQUIVO
    (`corpus.parser.content_hash`); o que o painel produz é o digest do PAYLOAD
    (`hash_do_payload`). Comparar os dois acusaria mudança em toda primeira gravação.
    """
    base = _estado_da_identidade(conn, schema, "method", method_id)
    return replace(
        base,
        published_hash=_hash_da_versao(conn, schema, base.identidade_id, publicada=True),
        draft_hash=_hash_da_versao(conn, schema, base.identidade_id, publicada=False),
    )
```

`_hash_da_versao` lê as colunas da versão (`name`, `kind`, `description`, `sources`,
`modes`, `body`, `generates`), monta um `MethodAutorado` e devolve `hash_do_payload` dele.
`source_path` e `content_hash` ficam de fora do digest por construção — `hash_do_payload`
já os exclui —, então a versão ingerida e a versão do painel com o mesmo conteúdo dão o
**mesmo** hash. É exatamente o que RF-2 precisa.

⚠ `_estado_da_identidade` **já é parametrizado por entidade** (T2 de `studio-dossies-crud`):
não precisa de mudança, só de chamador.

### 3.6 Arquivamento e bloqueadores

`arquivar_method(conn, schema, slug, *, arquivado_por)` → `list[Bloqueador]`. Lista vazia =
arquivou; lista cheia = **nada** foi alterado e a rota devolve 409.

```python
def _bloqueadores_do_metodo(conn, schema, method_id) -> list[Bloqueador]:
    """Duas arestas, as duas que apontam a IDENTIDADE com RESTRICT."""
    # expert_method.method_id  → method.id   (models.py:715)
    # squad_method.method_id   → method.id   (models.py:793)
```

```sql
-- agentes
SELECT DISTINCT e.slug, ev.name
  FROM {s}.expert_method em
  JOIN {s}.expert_version ev ON ev.id = em.expert_version_id
  JOIN {s}.expert         e  ON e.id  = ev.expert_id
 WHERE em.method_id = :m
-- squads (rubrica do quality gate)
SELECT DISTINCT sq.slug, sv.name
  FROM {s}.squad_method sm
  JOIN {s}.squad_version sv ON sv.id = sm.squad_version_id
  JOIN {s}.squad         sq ON sq.id = sv.squad_id
 WHERE sm.method_id = :m
```

⚠ **Sem filtro por versão publicada**, de propósito e igual ao dossiê: uma versão antiga de
agente que cite o método mantém a aresta `RESTRICT` viva. "Quem usa" inclui quem usou — e
é essa a pergunta que o Postgres faria num `DELETE`.

⚠ `method_visual_artifact` **não** é bloqueador: ela aponta a VERSÃO com `CASCADE`, e aponta
do método **para fora**, não de fora para o método.

`restaurar_method(conn, schema, slug) -> bool` — `UPDATE` de uma coluna. `False` quando o
método não estava arquivado, que a rota traduz em 404 (para quem chama, restaurar o que já
está no acervo é pedido sem objeto, não conflito).

⚠ Arquivar é `UPDATE` na **identidade**, fora do alcance do trigger INV-10
(`8b1e4c9a2d70`), que é `BEFORE UPDATE OR DELETE` de linha nas tabelas `*_version`.

### 3.7 `scoping.methods_visiveis`

Novo, no molde exato de `dossiers_visiveis` (linha 233) — mas **uma consulta só**, não
duas: método não tem filhas (o dossiê tem slices, e é isso que lá exige a segunda query).

```sql
SELECT DISTINCT ON (i.slug)
       i.id, i.slug, i.tenant_id, i.created_by,
       v.name, v.kind, v.description, v.sources, v.modes, v.generates,
       v.source_path, v.published_at,
       COALESCE(octet_length(v.body), 0) AS size
  FROM {s}.method i
  JOIN {s}.method_version v ON v.method_id = i.id
 WHERE (i.tenant_id IS NULL OR i.tenant_id = :tenant)
   AND i.archived_at IS NULL
 ORDER BY i.slug,
          (i.tenant_id IS NOT NULL) DESC,
          (v.id = i.published_version_id) DESC,
          v.version DESC
```

O mesmo desempate de três níveis. `visualArtifact` sai de um `LEFT JOIN` em
`method_visual_artifact` + `visual_artifact` pela versão escolhida.

Recortar **aqui**, e não filtrar depois, é o que o docstring do módulo exige: o arquivado
que escapasse apareceria na estante como card vivo, e alguém tentaria escrever nele.

### 3.8 Migration — `<rev>_ai_crew_metodo_do_painel`

Uma só, porque é **um assunto**: "o banco aceita método escrito pelo painel".

```python
op.add_column("method", sa.Column("archived_at", sa.DateTime(timezone=True)), schema=_SCHEMA)
op.add_column("method", sa.Column("archived_by", sa.Text()), schema=_SCHEMA)
op.create_index("ix_method_ativo", "method", ["slug"],
                schema=_SCHEMA, postgresql_where=sa.text("archived_at IS NULL"))

op.alter_column("method_version", "source_path", nullable=True, schema=_SCHEMA)

op.add_column("method_version",
              sa.Column("generates", postgresql.ARRAY(sa.Text()),
                        nullable=False, server_default="{}"), schema=_SCHEMA)
# backfill dos 9 (D-9) — literal, aplicado à versão publicada de cada slug
```

`down_revision` — **encadear no head corrente**. Hoje é `f2b8c5a91d47`
(`ai_crew_dossie_do_painel_sem_arquivo`), da entrega de dossiês, que **ainda não está
commitada**. Se a ordem das entregas mudar, **este campo é o primeiro a corrigir**: dois
heads fazem `alembic upgrade head` falhar com `Multiple head revisions are present`.

**O backfill**, os nove pares conferidos contra `crew_data/` (os nove arquivos existem):

| slug | `generates` |
|---|---|
| `affinity-diagram` | `territorios` |
| `brainstorming` | `ideias-por-lente` |
| `concept-card` | `cartoes-de-oportunidade`, `cartoes-de-conceito` |
| `decision-matrix` | `matriz-de-priorizacao`, `matriz-de-decisao`, `matriz-360`, `ranking-de-ideias`, `ranking-de-conceitos`, `dispersao-impacto-esforco`, `eliminados` |
| `guiding-criteria` | `criterios-de-priorizacao`, `criterios-de-avaliacao`, `criterios-360` |
| `how-might-we` | `enquadramento` |
| `problem-definition` | `enquadramento`, `enquadramento-da-ideacao` |
| `prototype-testing-plan` | `plano-de-teste` |
| `risk-matrix` | `riscos-por-oportunidade` |

⚠ **O backfill é `UPDATE` numa linha `published`, e o trigger INV-10 vai recusá-lo.**
Conferido no fonte de `8b1e4c9a2d70`: a função é

```sql
IF OLD.status = 'published' THEN RAISE EXCEPTION 'versao publicada e imutavel (INV-10)…'
```

e o trigger é `BEFORE UPDATE OR DELETE ON {schema}.method_version FOR EACH ROW`. Os nove
métodos do backfill estão todos `published`, então a migration **morre no primeiro deles**.

As três migrations anteriores (`c9f2a7d31b04`, `d1a4b7e92c05`, `e3c6d9a15b28`) puderam
escrever *"nem o upgrade nem o downgrade reescrevem linha"* porque só faziam DDL. Esta
**não pode** — e é o único ponto da entrega inteira em que uma migration toca dado.

A saída, na mesma transação e com o porquê no docstring:

```python
op.execute(f"ALTER TABLE {_SCHEMA}.method_version DISABLE TRIGGER trg_method_version_imutavel")
#   … os nove UPDATE …
op.execute(f"ALTER TABLE {_SCHEMA}.method_version ENABLE TRIGGER trg_method_version_imutavel")
```

Duas notas que economizam uma rodada:

- **`ADD COLUMN … server_default '{}'` não dispara o trigger.** É DDL, e no PG 11+ nem
  reescreve a tabela. Só os nove `UPDATE` precisam da janela — o `DISABLE` fica o mais
  estreito possível.
- **`ALTER TABLE … DISABLE TRIGGER` exige ser dono da tabela.** O usuário que roda o
  Alembic criou o schema, então é ele; se a migration falhar com `must be owner of table`,
  o problema é de credencial do ambiente, **não** do desenho — e a mensagem é essa.

**É o ponto mais fácil de errar da entrega inteira.**

⚠ Os índices de unicidade de slug **não mudam**: slug de arquivado segue reservado, e é por
isso que `POST` sobre ele é 409 e não criação. A saída é `restore`.

⚠ O schema vem de `AI_CREW_DB_SCHEMA` e a migration **falha alto** sem ela — padrão de
`8b1e4c9a2d70`, porque o banco é compartilhado com `crew`, `ai_squad` e `personas`.

### 3.9 `scripts/ingest_ai_crew.py` — a saída de cena

`writer.coletar()` (linha 125) deixa de devolver `"method"`, e o bloco
`method_visual_artifact` de `_arestas` (linha 346) sai junto — a aresta não tem quem a
declare depois que o método não é coletado.

O resumo do ingestor **diz** que a família saiu, por decisão (D-6). Silêncio aqui viraria
"sumiu sem ninguém notar" — que é exatamente o modo de falha que esta entrega existe para
evitar do outro lado.

`squad_method` **continua** sendo escrita: ela é declarada pelo manifesto
(`quality_gate.rubric`), não pelo card do método, e resolve contra os métodos que já estão
no banco.

---

## 4 · Front — o que muda, e o que deliberadamente não muda

### O princípio

**`state.methods` fica no store.** Os cinco consumidores fora da aba
(`AgentEditorView:116,167`, `ComposeView:334,342,349,1072`, `QualityGateSection:124`,
`studio-to-vitrine.ts:115`) não mudam de assinatura (R27). O que muda é **quem semeia** a
coleção e o fato de as mutações escreverem na API **antes** de tocar o store.

### `studio-types.ts` — `StudioMethod`

```ts
export interface StudioMethod {
  slug: string; name: string; kind: string; modes: string[]; description: string;
  generates: string[];              // deixa de ser opcional — vem da rota
  sources: StudioFonte[];           // NOVO — round-trip de D-5
  visualArtifact: string | null;    // NOVO — round-trip de D-5
  origin: "files" | "panel";        // NOVO — por versão (RF-3)
  updatedAt: string | null;         // NOVO
  size: number;                     // NOVO — octet_length(body)
  body?: string;                    // NOVO, PREGUIÇOSO: só depois do GET /{slug}
}
```

`body` opcional é a contraparte de a lista não trazê-lo. `StudioFonte` **já existe**
(`studio-types.ts:450`) e já aceita as duas formas (string solta e objeto) — reusar evita
um segundo vocabulário de fonte.

### `studio-store.tsx`

Duas ações novas, no lugar das duas que hoje mutam em memória:

- **`methods/loaded`** — substitui a coleção (o que o `useFetch` traz)
- **`method/body-loaded`** — preenche o `body` de um método (o que o `GET /{slug}` traz)

`method/create` e `method/update` **ficam**, e continuam com a mesma forma: o que muda é que
só são despachadas **depois** do sucesso da rota. `method/archive` entra para tirar da
coleção.

### `studio-fixture.ts`

Para de semear `methods` e `comGera()` **sai inteiro** — era o único consumidor do `gera`
de `modulos-corpus.json`.

⚠ `parseStudioCorpus` **continua** exigindo `methods` no JSON. Tirar da validação mudaria o
contrato do gerador da fixture por um motivo que não é dele — e `squads`, `recipes` e
`agents` ainda saem de lá.

### `shelf/method-card.ts` — o contrato do card (RF-1)

`methodCard(m)` deixa de fabricar e passa a **compor**:

```
---
name: <slug>
type: knowledge
kind: <kind>
description: "<description>"
sources: [...]
visual-artifact: <path | none>
modes: [<modes>]
gera: [<generates>]        ← omitida quando vazia
---

<body>
```

`lerMethodCard(texto, slug)` faz o caminho de volta e **aceita-e-ignora** `type`. As regras
que já existem ficam: `name` do frontmatter é o slug e não muda; `kind` obrigatório; `modes`
tem de ser lista de strings; erro devolve frase, não exceção.

O que **sai**: a exigência de que a primeira linha do corpo seja `# `. Ela existia porque o
nome do método era extraído dali; agora `name` é campo do frontmatter e o corpo é livre.

Ganha teste de **round-trip** sobre os 43: `lerMethodCard(methodCard(m)) === m` (R24).

### `studio/lib/methods-api.ts` (novo)

Uma função por rota, todas por `apiFetch` (base URL, `Bearer`, CSRF, retry no 401). Molde
exato: `studio-api.ts`, inclusive o desenho de `erroDoEstudio` (linha 90).

`erroDoMetodo(e)` distingue as **duas** causas de 409 pela presença de `bloqueadores` no
corpo — slug tomado pede uma AÇÃO (renomear), método em uso pede outra (tirar dos agentes
primeiro), e "tente de novo" não serve para nenhuma das duas.

⚠ Nenhum campo de provider, modelo ou endpoint no tipo do cliente — herda o aviso que abre
`studio-api.ts`.

### `studio/lib/use-studio-methods.ts` (novo)

`useFetch` sobre `/squad/studio/methods`; expõe `{ loading, error, recarregar }` e quatro
mutações (criar, salvar, arquivar, restaurar) mais `carregarCorpo(slug)`.

- Cada mutação despacha no store **só** no sucesso — falhou a rota, o store não muda.
- Sucesso bump o `invalidateKey` → a estante reflete sem F5.
- `carregarCorpo(slug)` busca o `body` e despacha `method/body-loaded`.

Reusa `hooks/use-fetch.ts` (dedup por `url::token::invalidateKey`, que impede o
double-invoke do StrictMode de virar duas requisições) e `hooks/use-mutation.ts`
(`isPending`, `error`, toast com id estável). **Os dois são 🟡 e são consumidos, não
editados** — o hook novo mora na feature.

### `shelf/MethodShelf.tsx`

O arquivo perde o `dispatch` direto e ganha o hook. Gesto a gesto:

| Gesto | Hoje | Depois |
|---|---|---|
| Criar método (card fantasma) | `dispatch` | `POST`, e só então `dispatch` |
| Editar (ícone e ⋮) | abre no código | **igual** — mas o corpo é carregado antes |
| Apagar | `aindaNao` | confirmação → `DELETE` → 409 mostra os bloqueadores |
| Mover de modo | `aindaNao` | **`aindaNao`**, com motivo novo: mover é editar os modos (D-7) |
| Baixar · Enviar · Novo modo · Renomear modo · Apagar modo · Criar tipo | `aindaNao` | **`aindaNao`** — fora de escopo |

Carregando → estado de carregamento; erro de rede → erro nomeado, **nunca** grade de modos
vazia. `ShelfCommandRow.onUpload` e os gestos de escrita omitidos para quem não cura — a
prop **já é opcional** e o comentário dela já cita `canCurateLibrary`.

⚠ As mensagens do `aindaNao` precisam ser reescritas. `MOTIVO_METODO` hoje é *"Os cards de
método vêm do repositório do motor"* — depois desta entrega isso é **falso**. O motivo novo
de cada gesto é próprio dele, e o cabeçalho do módulo (o bloco ⚠ da Trava 1) sai.

### `shelf/MethodDetailPanel.tsx`

Três mudanças, além de RF-4:

1. **Preview** mostra o `body` real via `ChatMarkdown` (já importado, linha 21), em vez da
   descrição solta.
2. **Código** mostra o card composto (RF-1), e escrever nele atualiza os campos.
3. **`generates`** ganha um `TagInput` ao lado de `modes` — mesmo componente, mesma forma.

`onCreateKind` continua recusando (D-7): os três `kind` são os do `CHECK` do banco.

### `compose/ComposeView.tsx` e `components/PickMethodDialog.tsx`

`onCreateMethod` (linha 1168) deixa de despachar e passa a chamar o hook. O diálogo promete
*"fica disponível para os outros agentes"* no ato da confirmação — a promessa passa a ser
verdade, e o `await` acontece antes do passo de aviso.

`PickMethodDialog` ganha `podeCadastrar?: boolean` (**default `true`**) que esconde o passo
`novo` (D-10). Default permissivo porque o componente é montado também pelo
`AgentEditorView`, e nenhuma superfície deve perder o gesto sem alguém ter pedido.

### `src/mocks/modulos-corpus.json`

**Fica.** Deixa de ser fonte do vínculo e passa a ser só o catálogo dos 40 módulos, que é o
que `ComponentesDoMetodo` usa para desenhar o preview. Um `generates` que o catálogo não
conhece aparece **sem preview** e não quebra a aba (AC-5 da história dos Componentes) — o
vínculo não tem FK e o catálogo pode ficar para trás.

---

## 5 · Tratamento de erro

| Onde | Falha | O que o usuário vê |
|---|---|---|
| Lista | rede/503 | erro nomeado no lugar da grade, com "tentar de novo" — nunca grade vazia |
| Detalhe | 404 | "Este método não existe mais." e volta para a lista |
| Salvar | 409 slug | "Já existe um método com este identificador. Renomeie para salvar." |
| Salvar | 422 | "Há algo incompleto no card — confira o tipo e o nome antes de salvar." |
| Salvar | 401/403 | "Sua sessão expirou. Entre de novo para continuar." |
| Salvar | qualquer | **o detalhe permanece aberto com o rascunho na tela** (P2/AC3) |
| Apagar | 409 uso | diálogo nomeando os agentes e squads; o método **permanece** na estante |
| Código | card ilegível | faixa de erro do bloco + Salvar travado (já existe) |

O princípio do `erroDoEstudio` vale inteiro: cada status é um modo de falha distinto, e
quem está autorando precisa saber qual. "Tente de novo" só vale para o que é transitório.

---

## 6 · Decisões técnicas não óbvias

1. **`_payload_de("method")` ganha `generates` com `getattr`, não com acesso direto.** A
   chave tem de estar **sempre** presente, ou o `inalterado` de RF-2 quebra conforme o tipo
   do documento. Ver §3.3.

2. **Não existe `MetodoDeOutraOrigem`.** É a diferença deliberada com o dossiê, e a razão
   está em D-6: sem ingestor, não há disputa. Escrever a recusa "por simetria" travaria o
   que a entrega existe para destravar.

3. **`origin` é derivado de `source_path` da versão, não de `created_by` da identidade.**
   RF-3. Em dossiê é o contrário, e a divergência é intencional: lá `origin` é cadeado, aqui
   é procedência.

4. **O backfill desliga o trigger INV-10.** §3.8. É `UPDATE` em linha `published`, e é o
   único ponto da entrega em que uma migration toca dado.

5. **A lista traz `sources` e `visualArtifact`, mas não `body`.** Os dois primeiros cabem
   nos 12,1 KB de metadado e são necessários para o round-trip de D-5 mesmo quando o usuário
   salva um card que nunca abriu. O terceiro é 11× tudo isso junto.

6. **`lerMethodCard` deixa de exigir o `# ` na primeira linha.** A regra existia para
   extrair o nome; com `name` no frontmatter, ela só rejeitaria corpos legítimos.

7. **`method_visual_artifact` é religada a cada versão.** `CASCADE` na versão significa que
   ela morre com a versão anterior — sem `_ligar_visual`, o método perderia o visual na
   primeira gravação, em silêncio.

---

## 7 · Ordem de construção

```
T1  migration + modelos (archived_at, source_path anulável, generates + backfill)
     ↓
T2  entities.MethodAutorado + _payload_de ganha generates
     ↓
T3  writer: _estado_do_metodo, _hash_da_versao          ← RF-2, o núcleo
     ↓
T4  writer: gravar_method + _ligar_visual + MetodoArquivado
     ↓
T5  writer: arquivar_method, restaurar_method, _bloqueadores_do_metodo
     ↓
T6  scoping.methods_visiveis
     ↓
T7  routes/studio_methods.py — as duas leituras
     ↓
T8  routes/studio_methods.py — as quatro escritas       ← backend fechado
     ↓
T9  ingest_ai_crew.py sai de cena + testes transversais (não-vaza-llm, ingest)
     ↓
T10 [P] studio-types + store + fixture   ‖  T11 [P] method-card.ts (round-trip dos 43)
     └──────────────┬───────────────────────────────┘
                    ↓
T12 methods-api.ts → T13 use-studio-methods.ts → T14 MethodShelf → T15 MethodDetailPanel
     ↓
T16 ComposeView + PickMethodDialog (D-10)
```

**O único par paralelo é T10 ‖ T11**: os dois só dependem do contrato da rota, e tocam
arquivos disjuntos. Tudo o mais é sequencial porque cada degrau consome a assinatura do
anterior.

⚠ **T14 e T15 são sequenciais**, embora toquem arquivos diferentes e o `web` seja
parallel-safe: `MethodShelf` passa `onSave` para `MethodDetailPanel`, e as duas tarefas
mudam lados opostos dessa assinatura. Dois agentes editando os dois lados de um contrato ao
mesmo tempo é colisão garantida.

⚠ **T3 antes de T4.** A tentação é escrever `gravar_method` primeiro, copiando
`gravar_dossier`, e "ajustar o hash depois". Feito nessa ordem, os testes de `inalterado`
falham de um jeito que parece bug do `plan()` — que é código compartilhado com o ingestor e
está correto. RF-2 primeiro.

---

## 8 · Verificação

Os portões e as armadilhas estão na `spec.md` §Verificação e valem inteiros. O que é
específico deste design:

| O quê | Como |
|---|---|
| RF-1 (round-trip) | `method-card.test.ts` itera os **43** da fixture: `lerMethodCard(methodCard(m))` devolve `m`, incluindo os 12 com `visual-artifact: none` |
| RF-2 (`inalterado`) | `test_pg_ai_crew_gravar_method.py`: gravar um método **ingerido** com o conteúdo idêntico → `acao == "inalterado"` e `COUNT(*) FROM method_version` não muda. **Este é o teste que prova o refinamento**; sem ele a regressão é invisível |
| RF-3 (`origin`) | mesma suíte: método ingerido responde `files`; depois de um `PUT`, responde `panel` |
| RF-4 (Salvar) | `MethodDetailPanel.test.tsx`: editar **só** o corpo habilita Salvar |
| Backfill | `test_pg_ai_crew_schema.py`: os 9 têm `generates` preenchido, os 34 têm `{}` |
| Trigger no backfill | `alembic upgrade head` roda limpo num banco com os 43 publicados |
| Bloqueadores | `test_pg_routes_studio_methods.py`: `DELETE` de `affinity-diagram` → 409 nomeando agentes; `DELETE` de método recém-criado → 204 |
