# CRUD de métodos do Squad Studio — Specification

**Escopo:** Large (2 apps — `api-ai-squad` + `apps/web` —, 1 migration, 6 rotas novas)
**Decisões do usuário:** `context.md` (D-1 a D-11)
**Data:** 2026-09-25

---

## Problem Statement

A aba Métodos do Estúdio (`/canvas/studio/methods` e
`/canvas/studio/squads/:slug/methods`) lista 43 métodos, deixa criar, deixa editar — e
**nada disso sai da aba**. A tela não fala com o banco em nenhum dos dois sentidos: não
existe rota de método neste serviço.

A fonte é uma fixture. `MethodShelf.tsx` lê `state.methods` do `studio-store.tsx`, que
`studio-fixture.ts` semeia de `src/mocks/studio-corpus.json` — um JSON gerado por
`scripts/gera_fixture_estudio.py`, **script que não existe mais no repositório**. O que
esse JSON traz de cada método são cinco campos:

```json
{ "slug": "abstraction-laddering", "name": "abstraction-laddering",
  "kind": "technique", "modes": ["inquiry","opening"], "description": "Escada de…" }
```

Sem corpo, sem bibliografia, sem artefato visual. Os 43 cards em
`crew_data/library/knowledge/methods/` somam **132.610 bytes**; o que a fixture carrega
deles são **12.124** — 11× menos. O detalhe admite a falta em comentário de módulo
(`method-card.ts`): *"O CORPO não entra porque não chega ao navegador"*, e `methodCard()`
**fabrica** um `.md` de mentira com frontmatter, `# nome` e a descrição, para o editor de
código ter o que mostrar.

A escrita é um reducer. `method/create` e `method/update` mudam um array em memória, e o
próprio store declara a trava:

> *"Store em memória do Estúdio — o 'backend' das ondas 0–3 (Trava 1: a rota de escrita
> do painel não existe; nada daqui persiste além da aba)."*

E **oito gestos recusam na cara do usuário**, por uma função feita para isso
(`aindaNao`): Apagar método, Mover de modo, Baixar o card, Enviar método, Novo modo,
Renomear modo, Apagar modo e Criar tipo. O cabeçalho de `MethodShelf.tsx` explica por
quê, e é honesto: *"As ações de ESCRITA existem e RECUSAM, com o motivo. (…) Esconder os
botões faria a tela parecer completa e a dependência sumir."*

Do lado do backend, o serviço tem **onze** rotas de escrita de corpus — duas de squad
(`routes/studio.py`) e nove de dossiê (`routes/studio_dossiers.py`) — e **nenhuma** de
método. `routes/catalog.py` também não expõe método em nenhuma das suas nove leituras.

O que **já existe e não precisa ser construído**:

| Peça | Onde | Estado |
|---|---|---|
| `ai_crew.method` + `method_version` | `ai_crew/models.py:249,435` | **Populado**: os 43, `tenant_id NULL`, `created_by NULL`, postos por `ingest_ai_crew.py` |
| `name`, `kind`, `description`, `sources[]`, `modes[]`, **`body`**, `source_path` | `method_version` | colunas prontas; `CHECK kind IN ('technique','framework','rubric')` |
| Posse por tenant, versionamento, unicidade de slug, um rascunho (INV-08), publicada imutável (INV-10) | `PosseMixin`, `VersionMixin`, `versioning.plan()` | prontos e exercitados por squad e dossiê |
| `require_mjv_admin` | `tenant.py:202` | pronto — **T6 de `studio-dossies-crud`** |
| `routes/_contratos.Corpo` (`extra="forbid"`) | `routes/_contratos.py` | pronto — mesma T6 |
| `scoping.resolver`, `dono`, `versao_efetiva`, `dossiers_visiveis` | `ai_crew/scoping.py` | o último é o molde de `methods_visiveis` |
| `writer.gravar_dossier`, `arquivar_dossier`, `restaurar_dossier`, `Bloqueador`, `ResultadoGravacao` | `ai_crew/writer.py:870,1149,1238,1061,531` | molde direto de `gravar_method` e irmãs |
| `routes/studio_dossiers.py` (9 rotas) | — | molde direto de `routes/studio_methods.py` |

Falta a **porta**: uma migration, um `MethodAutorado`, três funções no escritor, um
`methods_visiveis`, seis rotas, o ingestor saindo de cena, e o front parando de falar com
um reducer.

⚠ **`studio-dossies-crud` está na árvore de trabalho e não commitada.** Esta spec assume
que `require_mjv_admin`, `routes/_contratos.py` e o molde de `studio_dossiers.py` estão
disponíveis. Ver Risco R-6.

## Goals

- [ ] **G1** — Um método criado ou editado na aba Métodos existe como linha em
      `ai_crew.method` e sobrevive ao F5, ao logout e ao próximo deploy.
- [ ] **G2** — A tela oferece as quatro operações: listar/abrir, criar, editar e excluir.
- [ ] **G3** — Excluir **arquiva** e **recusa** (409) quando algum agente ou squad
      referencia o método, nomeando quais.
- [ ] **G4** — O corpo do card chega ao navegador e volta gravado: a vista Código deixa de
      ser uma reconstituição e passa a ser o documento.
- [ ] **G5** — Só `mjv-admin` autora, e o gate é de **servidor**, não só de UI.
- [ ] **G6** — O banco vira a fonte de verdade do método no estúdio: o ingestor deixa de
      escrever `method`, e a fixture deixa de semear `state.methods`.
- [ ] **G7** — Nenhum identificador de LLM (`model`, provider, endpoint) sai do serviço em
      nenhuma das seis rotas.

## Out of Scope

| Item | Razão |
| --- | --- |
| O método autorado chegar a uma sessão | O motor lê `crew.crew_*` / arquivos em `CREW_CORPUS_SOURCE=files`. A projeção `ai_crew → crew` é entrega própria — a mesma que `studio-dossies-crud` deixou de fora (R-1 de lá) e `studio-agentes-crud` deixou de fora (D-4). Um método criado aqui aparece na tela, versiona, arquiva — e nenhum agente o aplica. |
| Tabela de módulo com FK real | **D-9.** `generates` é `TEXT[]` sem FK porque não há a que apontar: o `ai_crew` não tem entidade de módulo e o corpus atual não tem a pasta `modulos/`. |
| Ler o `gera` de um card `.md` | Nenhum card do corpus atual declara `gera:` — a chave não existe em `MethodDoc`. O dado vem do backfill literal dos 9 (D-9) e, daí em diante, da tela. |
| `Novo modo`, `Renomear modo`, `Apagar modo`, `Criar tipo` | **D-7.** Modo é faceta do frontmatter, não pasta; `kind` tem `CHECK` no banco. Os quatro seguem recusando, com o motivo atualizado. |
| `Enviar método` (upload de `.md`) e `Baixar o card` | Fora do pedido. Seguem recusando. O upload de `.md` existe em Dossiês porque lá o documento **é** o anexo; aqui o card é o registro. |
| Método com dono de cliente (`tenant_id` preenchido) | **D-2.** O modelo de posse suporta; esta entrega não usa. O escritor carimba `NULL`. |
| Gesto de "Publicar" (draft → published) | Salvar publica direto, como em squad e dossiê. Cada Salvar que muda conteúdo cria uma versão já `published`. |
| `/canvas/library/*` ler `ai_crew.method` | Não há seção de Métodos na biblioteca (`LIBRARY_TABS` tem quatro: squads, profiles, knowledge, sessions). Não existe a segunda tela que criaria divergência — ao contrário do que acontece com agentes. |
| CRUD de agente e de dossiê | Entregas irmãs, cada uma com sua spec. |

---

## User Stories

### P1: O método autorado é gravado e sobrevive ⭐ MVP

**User Story**: Como `mjv-admin`, quero que o método que criei ou editei no Estúdio seja
gravado, para não perder o trabalho ao recarregar a página.

**Acceptance Criteria**:

1. WHEN o `mjv-admin` confirma `Criar método` THEN o servidor SHALL criar identidade em
   `ai_crew.method` com `tenant_id = NULL` e `created_by = <sub do token>`, e a versão 1
   já com `status = 'published'`.
2. WHEN o `mjv-admin` salva uma ficha existente com conteúdo diferente THEN o servidor
   SHALL criar uma **nova versão publicada** (`vN+1`) e repontar
   `method.published_version_id` — nunca reescrever a linha publicada anterior (INV-10).
3. WHEN o `mjv-admin` salva sem ter mudado nada THEN o servidor SHALL responder
   `acao: "inalterado"` e não criar versão, pela comparação de `content_hash` que
   `versioning.plan()` já faz.
4. WHEN a página é recarregada THEN a estante SHALL mostrar o que foi salvo, lido do banco.
5. WHEN a criação usa um slug que já existe no acervo THEN o servidor SHALL responder
   **409**, sem renomear nada — renomear no servidor faria a URL aberta no navegador do
   autor apontar para outra coisa em silêncio.
6. WHEN o `mjv-admin` renomeia um método THEN o **slug não muda**: `name` é campo de
   versão e o endereço é a identidade (mesma regra de `DossieEditado`).

**Independent Test**: criar método → F5 → está lá; editar → F5 → a edição está lá; salvar
duas vezes sem editar → uma versão só no banco.

---

### P1: O card real, com corpo ⭐ MVP

**User Story**: Como `mjv-admin`, quero abrir o card do método e ver o documento inteiro —
`## O que é`, `## Quando usar`, `## Como aplicar`, `## Armadilhas` —, para poder editá-lo
de verdade.

**Why P1**: sem o corpo, "editar o método" significa editar quatro metadados sobre um
texto que a tela não mostra. É a pendência §1 de
`.specs/features/studio-squads/pendencias-backend.md`, declarada em dois módulos do front.

**Acceptance Criteria**:

1. WHEN `GET /squad/studio/methods/{slug}` responde THEN o corpo SHALL trazer `body`,
   `sources` e `visualArtifact` além dos metadados.
2. WHEN `GET /squad/studio/methods` (a lista) responde THEN ele SHALL **omitir `body`** e
   trazer `size` em bytes no lugar — os corpos são 11× os metadados (132.610 B × 12.124 B
   medidos nos 43 cards), e a busca da estante (`matches`, em `MethodShelf.tsx`) só olha
   nome e descrição.
3. WHEN o detalhe abre na vista Código THEN o texto SHALL ser o card real, e `methodCard()`
   SHALL deixar de fabricar o `.md`.
4. WHEN o `mjv-admin` edita o corpo no `CodeBlock` e salva THEN `method_version.body`
   SHALL receber o texto — e a gravação SHALL cair em `inalterado` se nada de substantivo
   mudou (o `content_hash` é do payload canônico).
5. WHEN o card é serializado e relido sem edição THEN `sources` e `visualArtifact` SHALL
   voltar idênticos (**D-5**): salvar um método do corpus não apaga a bibliografia nem
   desfaz o vínculo do artefato visual.
6. WHEN o texto do editor não é um card válido THEN a tela SHALL mostrar a frase de erro e
   **não** habilitar Salvar — como `lerMethodCard` já faz hoje.

**Independent Test**: abrir `affinity-diagram` no Código → o texto tem `## O que é` e a
`sources` do frontmatter; salvar sem editar → nenhuma versão nova; editar uma linha do
corpo → `vN+1` com `sources` intactas.

---

### P1: Excluir arquiva e recusa se em uso ⭐ MVP

**User Story**: Como `mjv-admin`, quero tirar um método do acervo sem quebrar os agentes
que o têm no repertório nem os squads que o usam como rubrica.

**Acceptance Criteria**:

1. WHEN nenhum agente e nenhum squad referencia o método THEN `DELETE` SHALL marcar a
   identidade como arquivada (`archived_at`, `archived_by`) e responder **204**.
2. WHEN pelo menos um `ai_crew.expert_method` ou um `ai_crew.squad_method` aponta o método
   THEN `DELETE` SHALL responder **409** com `bloqueadores[]` (tipo, slug, nome), e
   **nada** SHALL ser alterado.
3. WHEN o método está arquivado THEN ele SHALL sumir de `GET /squad/studio/methods`, de
   `GET /squad/studio/methods/{slug}` (404) e de `scoping.methods_visiveis`.
4. WHEN o método está arquivado THEN as versões e arestas dele SHALL continuar no banco,
   íntegras.
5. WHEN se cria um método com o slug de um arquivado THEN o servidor SHALL responder
   **409** citando que existe arquivado com esse slug — os índices de unicidade não
   enxergam `archived_at`, e o slug continua reservado.
6. WHEN `POST /squad/studio/methods/{slug}/restore` é chamado num arquivado THEN ele SHALL
   voltar ao acervo (`archived_at = NULL`) e responder **200**; num não-arquivado, **404**.

**Why arquivar e não apagar**: `expert_method.method_id` e `squad_method.method_id`
apontam a **identidade** com `ondelete="RESTRICT"` (`models.py:715,793`). Um `DELETE` de
método que qualquer agente declare falharia no próprio Postgres. O 409 é a mesma recusa
que o banco daria — só que nomeando quem bloqueia.

**Independent Test**: arquivar um método livre (204, some da estante); arquivar
`affinity-diagram`, que agentes declaram (409, continua na estante, com os nomes);
restaurar (volta).

---

### P1: Só o `mjv-admin` autora, e o gate é de servidor ⭐ MVP

**User Story**: Como plataforma, preciso que o acervo de métodos só mude por quem cura a
biblioteca — e que esconder o botão não seja a única barreira.

**Acceptance Criteria**:

1. WHEN a requisição chega sem `x-user-sub` THEN as seis rotas SHALL responder **401**,
   antes de validar a forma do corpo — o FastAPI resolve as dependencies antes do corpo, e
   `get_current_user_id` é dependency de `require_mjv_admin`.
2. WHEN `x-app-roles` não contém `mjv-admin` THEN `POST`, `PUT`, `DELETE` e `restore`
   SHALL responder **403**.
3. WHEN `x-app-roles` não contém `mjv-admin` THEN os dois `GET` SHALL responder
   normalmente — ler o acervo é de todo mundo (mesma regra de dossiês).
4. WHEN o front não é `mjv-admin` THEN `Criar método`, o `Editar` da linha, o `Apagar` e o
   Salvar do detalhe SHALL não ser renderizados, por `useCanCurateLibrary()`.
5. WHEN o front não é `mjv-admin` THEN o passo "cadastrar método novo" do
   `PickMethodDialog` SHALL não aparecer (**D-10**) — a lista de escolha continua.
6. WHEN dois `mjv-admin` diferentes editam o mesmo método THEN o segundo SHALL conseguir:
   `created_by` é rastro de autoria, **não** cadeado.

**Independent Test**: as seis rotas sem header (401); com `x-app-roles: customer-admin`
(403 nas quatro de escrita, 200 nas duas de leitura); dois `sub` distintos editando o
mesmo slug (os dois passam).

---

### P2: A estante deixa de falar com o reducer

**User Story**: Como `mjv-admin`, quero que a estante, o detalhe e o repertório mostrem o
que está no banco, e não uma fixture.

**Acceptance Criteria**:

1. WHEN a aba Métodos monta THEN `state.methods` SHALL vir de
   `GET /squad/studio/methods`, e `studio-fixture.ts` SHALL deixar de semear `methods`.
2. WHEN a lista está carregando THEN a estante SHALL mostrar estado de carregamento; erro
   de rede SHALL virar erro nomeado, **nunca** uma árvore de modos vazia.
3. WHEN a escrita falha THEN o detalhe SHALL permanecer aberto com o rascunho na tela e
   mostrar a frase correspondente ao status — mesmo desenho de `erroDoEstudio`
   (`studio-api.ts:90`).
4. WHEN o método é salvo THEN a estante SHALL refletir a mudança sem F5.
5. WHEN `modes` muda na ficha THEN o método SHALL trocar de pasta na árvore — é isto que
   "mover de modo" passa a significar (**D-7**), e o item `Mover` do ⋮ segue recusando.
6. WHEN o método não tem `modes` THEN ele SHALL continuar caindo no balde `Sem modo`, que
   já existe.

**Independent Test**: com a rede desligada, a aba mostra erro e não uma estante vazia; com
a rede ligada, criar → a grade de modos mostra o método novo sem recarregar.

---

### P2: Os componentes que o método gera vêm do banco

**User Story**: Como `mjv-admin`, quero declarar quais componentes do entregável o método
sabe preencher, para a herança de módulos parar de depender de uma fixture órfã.

**Why P2**: `modulos-corpus.json` foi gerado por `scripts/gera_fixture_modulos.py`, script
que não existe mais, a partir de uma pasta `modulos/` que o corpus atual não tem, lendo um
`gera:` que card nenhum declara. A aba Componentes funciona hoje por inércia de um dado
congelado — e um método autorado nunca aparece nela.

**Acceptance Criteria**:

1. WHEN a migration roda THEN `method_version` SHALL ganhar `generates TEXT[] NOT NULL
   DEFAULT '{}'`, e os **nove** métodos abaixo SHALL receber seus componentes por backfill
   literal: `affinity-diagram`, `brainstorming`, `concept-card`, `decision-matrix`,
   `guiding-criteria`, `how-might-we`, `problem-definition`, `prototype-testing-plan`,
   `risk-matrix` (os nove existem em `crew_data/`, conferidos).
2. WHEN `GET /squad/studio/methods/{slug}` responde THEN `generates` SHALL vir do banco, e
   o `comGera()` de `studio-fixture.ts` SHALL deixar de injetá-lo.
3. WHEN o `mjv-admin` edita `generates` na ficha THEN o `PUT` SHALL gravá-lo.
4. WHEN o método declara um componente THEN a aba Componentes SHALL aparecer, e o preview
   SHALL continuar sendo desenhado de `modulos-corpus.json` — que permanece como catálogo
   dos 40 módulos, e deixa de ser a fonte do vínculo.
5. WHEN o método declara um slug de componente que o catálogo não conhece THEN a aba SHALL
   mostrá-lo sem preview, e **não** SHALL falhar — o vínculo não tem FK, e o catálogo é
   uma fixture que pode ficar para trás.

**Independent Test**: `affinity-diagram` mostra `territorios` na aba Componentes, lido da
rota; criar método, declarar `enquadramento`, F5 → a aba está lá.

---

### P2: O banco vira a fonte de verdade do método

**User Story**: Como time, preciso que a ingestão de `.md` pare de disputar a mesma linha
com o painel.

**Why P2**: `versioning.plan()` só admite **um rascunho por identidade** (INV-08, índice
`uq_method_version_um_rascunho`). Sem esta história, uma edição do painel e uma mudança de
arquivo colidiriam no mesmo slot e o ingestor sobrescreveria o painel em silêncio.

**Acceptance Criteria**:

1. WHEN `scripts/ingest_ai_crew.py` roda THEN ele SHALL não coletar nem escrever `method`
   nem a aresta `method_visual_artifact`.
2. WHEN o ingestor roda THEN ele SHALL registrar, no resumo, que a família `method` está
   fora por decisão (D-6) — silêncio aqui viraria "sumiu sem ninguém notar".
3. WHEN o ingestor roda THEN `expert` (enquanto ainda ingerido), `dossier`,
   `visual_artifact` e `squad` SHALL continuar como estão, e as arestas `expert_method` e
   `squad_method` SHALL continuar resolvendo contra os métodos que já estão no banco.
4. WHEN `scripts/ingest_crew_data.py` roda THEN ele SHALL continuar como está — é o espelho
   do schema `crew`, que alimenta o motor.

**Independent Test**: editar um método pelo painel, rodar `ingest_ai_crew.py`, reabrir o
card — a edição continua lá.

---

## Requisitos

| ID | Requisito | Verificação |
|---|---|---|
| **R1** | Migration adiciona `archived_at TIMESTAMPTZ NULL` e `archived_by TEXT NULL` em `ai_crew.method`, com índice parcial `WHERE archived_at IS NULL` | `test_pg_ai_crew_schema.py` |
| **R2** | A mesma migration torna `method_version.source_path` anulável — método do painel não tem arquivo (molde: `f2b8c5a91d47`) | idem |
| **R3** | A mesma migration adiciona `generates TEXT[] NOT NULL DEFAULT '{}'` e faz o backfill dos 9 (D-9) | idem |
| **R4** | `writer.gravar_method(conn, schema, doc, *, created_by)` grava identidade + versão **publicada** + a aresta do artefato visual numa transação só | `test_pg_ai_crew_gravar_method.py` |
| **R5** | Conteúdo igual ao publicado → `acao: "inalterado"`, zero escrita (comparação por `content_hash`) | idem |
| **R6** | Conteúdo diferente → `vN+1` `published`, `published_version_id` repontado, versão anterior intacta | idem |
| **R7** | `visualArtifact` apontando caminho inexistente → `ReferenciaDesconhecida` → **422**, transação inteira desfeita | idem |
| **R8** | `created_by` divergente **não** bloqueia escrita de método (D-2, consequência 2 do `context.md`) | idem |
| **R9** | `writer.arquivar_method` devolve `list[Bloqueador]` de `expert_method` + `squad_method`; lista vazia = arquivou | idem |
| **R10** | `writer.restaurar_method` desarquiva e devolve `bool` | idem |
| **R11** | `scoping.methods_visiveis` devolve o acervo não arquivado no molde de `dossiers_visiveis` (`DISTINCT ON (i.slug)`, desempate de três níveis) | `test_pg_ai_crew_scoping.py` |
| **R12** | `GET /squad/studio/methods` devolve o acervo não arquivado **sem `body`**, com `size`, `origin` e `updatedAt` | `test_pg_routes_studio_methods.py` |
| **R13** | `GET /squad/studio/methods/{slug}` devolve a ficha **com** `body`, `sources`, `visualArtifact` e `generates`; 404 no inexistente e no arquivado | idem |
| **R14** | `POST` cria (201) · slug tomado → 409 · slug de arquivado → 409 · slug com espaço ou barra → 422 | idem |
| **R15** | `PUT` atualiza (200) · slug inexistente ou arquivado → 404 · renomear **não** muda o slug | idem |
| **R16** | `DELETE` arquiva (204) · método referenciado → 409 com `bloqueadores[]` no topo do corpo | idem |
| **R17** | `POST /{slug}/restore` desarquiva (200) · não arquivado → 404 | idem |
| **R18** | Sem `x-user-sub` → 401 nas seis; sem `mjv-admin` → 403 nas quatro de escrita, 200 nas duas de leitura | idem |
| **R19** | `ingest_ai_crew.py` não escreve mais `method` nem `method_visual_artifact`, e diz isso no resumo | `test_pg_ai_crew_ingest.py` |
| **R20** | `studio-fixture.ts` deixa de semear `state.methods`; `parseStudioCorpus` **continua** exigindo `methods` no JSON | `studio-store.test.tsx`, `studio-fixture.test.ts` |
| **R21** | `StudioMethod` ganha `body?`, `sources`, `visualArtifact`, `origin`, `updatedAt`, `size`; `generates` deixa de ser opcional | `typecheck` |
| **R22** | `methods-api.ts` cobre as seis rotas por `apiFetch`; `erroDoMetodo` distingue as duas causas de 409 (slug tomado × em uso, pela presença de `bloqueadores`) | `methods-api.test.ts` |
| **R23** | `use-studio-methods.ts` carrega por `useFetch` e expõe as quatro mutações; cada uma despacha no store **só** no sucesso | `use-studio-methods.test.ts` |
| **R24** | `method-card.ts` serializa e parseia o card **real** (corpo, `sources`, `visual-artifact`), com round-trip provado | `method-card.test.ts` |
| **R25** | `Criar método`, `Editar`, `Apagar` e Salvar não são renderizados fora de `mjv-admin`; o passo "novo" do `PickMethodDialog` também não | `MethodShelf.test.tsx`, `ComposeView.test.tsx` |
| **R26** | Apagar na tela pede confirmação e mostra os bloqueadores quando a rota devolve 409 | `MethodShelf.test.tsx` |
| **R27** | Os cinco consumidores de `state.methods` fora da aba não mudam de assinatura | `typecheck` limpo |
| **R28** | Nenhuma das seis rotas serializa `model`, provider ou endpoint | `test_nao_vaza_llm.py` estendido |

## Riscos

| Risco | Mitigação |
|---|---|
| **R-1 · `state.methods` tem cinco consumidores fora da aba.** `AgentEditorView:116,167` (seletor do repertório e o nome do método), `ComposeView:334,342,349,1072` (autoria do corpus, catálogo do `PickMethodDialog`, repertório do agente), `QualityGateSection:124` (as rubricas do gate — **duas**, `kind: 'rubric'`), `studio-to-vitrine.ts:115`. Trocar a origem para assíncrona faz todos passarem por um instante com a lista vazia — e no `QualityGateSection` isso poderia apagar da tela o critério que o manifesto declara. | A coleção **permanece** no store; o que muda é quem a semeia (ação `methods/loaded` no lugar da fixture) e o fato de as mutações escreverem na API antes de tocar o store. Nenhum consumidor muda de assinatura (R27). O `QualityGateSection` **já** se protege: *"Um critério já gravado que a loja não conhece CONTINUA na lista"* — a lista vazia não apaga nada. |
| **R-2 · O método autorado não roda.** Como em dossiês, o que esta entrega grava não alimenta prompt nenhum: o motor lê `crew_data/` ou `crew.crew_*`. Um método criado aqui aparece, versiona, arquiva — e nenhum agente o aplica. | Aceito e fora de escopo, como nas duas entregas irmãs. **Não prometer o contrário na tela.** O texto de ajuda do detalhe precisa deixar de dizer que a escrita é local, sem passar a dizer que ela chega ao motor. |
| **R-3 · `generates` é a única coluna sem par no corpus.** Sem FK, sem entidade de módulo, sem `gera:` em card nenhum, alimentada por um backfill literal de 9 linhas. O próximo leitor vai querer "corrigir" para uma FK. | A migration explica os três motivos no docstring, como `e3c6d9a15b28` e `f2b8c5a91d47` fazem. O catálogo dos 40 módulos continua em `modulos-corpus.json`, e o AC-5 da história dos Componentes garante que um slug fora do catálogo não quebra a tela. |
| **R-4 · O corpo do card cruza a rede.** `/squad/*` é publicado pelo ALB **sem passar pelo gateway** (regra de prioridade 10), e forja de `x-user-sub`/`x-app-roles` direto no ALB não tem barreira — pendência registrada em `tenant.py` e aceita em `squad-sessoes-tenant-real-do-token`. | Diferente do agente, aqui **não há segredo**: o card de método é material de biblioteca, não system prompt. Não existe `persona` nem `model` nesta família. A rota ainda exige `x-user-sub`, e a pendência do ALB fica citada no docstring do módulo — a mesma leitura que `studio_dossiers.py` já registra. |
| **R-5 · Baseline vermelho do `api-ai-squad`.** `back-rapido` fecha com **17 failed / 1640 passed / 353 skipped** e o `-m pg` com **59 failed**, estáveis — medidos na T0 de `studio-dossies-crud`. O `.specs/codebase/TESTING.md` está **desatualizado** (registra 2/1366/275, de 2026-09-01). | Medir a baseline do dia antes de começar (T0 própria) e comparar por **conjunto de IDs** (`comm` nas duas direções), nunca por total. |
| **R-6 · Esta spec assume código não commitado.** `require_mjv_admin`, `routes/_contratos.py`, `writer.gravar_dossier` e `routes/studio_dossiers.py` estão na árvore de trabalho (`git status`: `?? src/routes/studio_dossiers.py`), não em `develop`. | Confirmar, no início da execução, que os três estão presentes. Se a branch de dossiês for revertida, esta entrega precisa criar `require_mjv_admin` e `_contratos.py` — dois arquivos pequenos, já especificados na T6 de lá. |
| **R-7 · A suíte do `web` oscila.** Varia entre 3 e 15 falhas no mesmo commit; a medição de referência é **4 failed / 1607 passed** com `typecheck` limpo. | Rodar **isolado** em `src/features/aira-squad`, nunca junto do `-m pg`, e registrar o baseline do dia. |
| **R-8 · `apps/web/src/hooks/**` é 🟡.** | Não se toca em `use-fetch.ts` nem em `use-mutation.ts`: o hook novo é da feature (`studio/lib/use-studio-methods.ts`) e os **consome**, como `use-studio-dossiers.ts` faz. |

## Arquivos

| Arquivo | App | Fronteira | Verbo |
|---|---|---|---|
| `alembic/versions/<novo>_ai_crew_metodo_do_painel.py` | api-ai-squad | — | criar (R1+R2+R3 numa migration só: é um assunto, "o banco aceita método do painel") |
| `src/ai_crew/models.py` | api-ai-squad | — | editar (`archived_at`/`archived_by`/índice em `Method`; `generates` e `source_path` anulável em `MethodVersion`) |
| `src/ai_crew/entities.py` | api-ai-squad | — | editar (`MethodAutorado`, molde de `DossierAutorado`) |
| `src/ai_crew/writer.py` | api-ai-squad | — | editar (`gravar_method`, `arquivar_method`, `restaurar_method`, `_bloqueadores_do_metodo`) |
| `src/ai_crew/scoping.py` | api-ai-squad | — | editar (`MethodVisivel`, `methods_visiveis`) |
| `src/routes/studio_methods.py` | api-ai-squad | — | **criar** (6 rotas) — módulo próprio, como `studio_dossiers.py`; `studio.py` já carrega dois assuntos |
| `src/main.py` | api-ai-squad | — | editar (1 import + 1 `include_router`) |
| `scripts/ingest_ai_crew.py` | api-ai-squad | — | editar (tirar a família `method`) |
| `tests/test_pg_ai_crew_gravar_method.py` · `tests/test_pg_routes_studio_methods.py` | api-ai-squad | — | criar |
| `tests/test_nao_vaza_llm.py` · `test_pg_ai_crew_scoping.py` · `test_pg_ai_crew_ingest.py` · `test_pg_ai_crew_schema.py` | api-ai-squad | — | editar |
| `src/features/aira-squad/studio/lib/methods-api.ts` | web | 🟢 | criar |
| `src/features/aira-squad/studio/lib/use-studio-methods.ts` | web | 🟢 | criar |
| `src/features/aira-squad/studio/lib/studio-types.ts` | web | 🟢 | editar (`StudioMethod`) |
| `src/features/aira-squad/studio/lib/studio-store.tsx` | web | 🟢 | editar (ação `methods/loaded`) |
| `src/features/aira-squad/studio/lib/studio-fixture.ts` | web | 🟢 | editar (parar de semear `methods`; `comGera` sai) |
| `src/features/aira-squad/studio/shelf/method-card.ts` | web | 🟢 | editar (card real: corpo, `sources`, `visual-artifact`) |
| `src/features/aira-squad/studio/shelf/MethodShelf.tsx` | web | 🟢 | editar (os gestos passam a chamar o hook) |
| `src/features/aira-squad/studio/shelf/MethodDetailPanel.tsx` | web | 🟢 | editar (corpo no Preview e no Código; `generates` editável) |
| `src/features/aira-squad/studio/compose/ComposeView.tsx` | web | 🟢 | editar (`onCreateMethod` chama a API) |
| `src/features/aira-squad/components/PickMethodDialog.tsx` | web | 🟡 — consumido também pelo `AgentEditorView` | editar (o passo "novo" atrás de `canCurate`) |

⚠ `PickMethodDialog.tsx` mora em `components/` e é montado pelo `AgentEditorView` além do
`ComposeView` (`grep -rn "PickMethodDialog" apps/web/src`). A prop de curadoria entra
**opcional e permissiva por padrão**, para nenhuma superfície perder o passo sem pedir.
Diff mostrado antes de entregar, conforme `fronteiras.md`.

## Verificação

**Backend** (`apps/api-ai-squad`, venv própria — no Windows, `.venv/Scripts/python.exe -m pytest`):

```bash
pnpm --filter api-ai-squad test          # baseline: 17 failed / 1640 passed / 353 skipped
                                         # ⚠ roda `ruff check src` ANTES e aborta se reprovar

AWS_SECRET_ARN= AWS_SECRET_NAME= \
AI_SQUAD_TEST_DB=postgresql://aira:aira@localhost:5432/aira_ai_squad_test \
  .venv/Scripts/python.exe -m pytest -m pg -q      # baseline: 59 failed

CREW_DB_SCHEMA=crew AI_CREW_DB_SCHEMA=ai_crew AWS_SECRET_ARN= AWS_SECRET_NAME= \
AI_SQUAD_TEST_DB=… .venv/Scripts/python.exe -m alembic heads   # um head só
```

Comparar por **conjunto de IDs** (`comm` nas duas direções), nunca por total (R-5).

⚠ `AWS_SECRET_ARN=` e `AWS_SECRET_NAME=` zerados **não são opcionais**: com o ponteiro do
secret ativo, a `DATABASE_URL` do LocalStack vence e a migration é aplicada no banco de
**desenvolvimento**. Já aconteceu na entrega irmã.

⚠ `CREW_DB_SCHEMA` e `AI_CREW_DB_SCHEMA` são obrigatórias em **qualquer** comando do
alembic — sem elas, duas migrations falham no import, antes de qualquer conexão.

**Frontend** (da raiz):

```bash
pnpm --filter web typecheck                                   # zero erros — portão duro
pnpm --filter web test -- --run src/features/aira-squad       # isolado (R-7)
```

⚠ Nunca medir dois portões pesados ao mesmo tempo: a primeira medição do `web test` da
entrega irmã rodou junto com o `-m pg` e fechou com 6 falhas, **todas** por timeout.

**Na tela**, com um `mjv-admin`:

1. `/canvas/studio/methods` → a grade de modos carrega do banco (Network:
   `GET /squad/studio/methods`), com os 43.
2. Abrir `affinity-diagram` → o Preview mostra `## O que é`, `## Como aplicar` e
   `## Armadilhas`; o Código mostra o card com `sources` e `visual-artifact`.
3. `Salvar` sem editar → nenhuma versão nova no banco.
4. Editar uma linha do corpo → `Salvar` → **F5** → a mudança está lá, e as `sources`
   continuam.
5. `Criar método` na grade → nome e descrição → **F5** → está lá, no balde `Sem modo`.
6. Editar os `modes` de um método → ele troca de pasta na árvore, sem F5.
7. Aba Componentes de `affinity-diagram` → `territorios`, lido da rota.
8. Apagar um método livre → some da estante.
9. Apagar `affinity-diagram` → recusa, nomeando os agentes que o declaram.
10. Com um `customer-admin`: os gestos de escrita não aparecem; a estante continua visível,
    e o passo "cadastrar método" do `PickMethodDialog` também não aparece.
