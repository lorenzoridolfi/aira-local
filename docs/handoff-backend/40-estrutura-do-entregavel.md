# 40. Estrutura do entregável no v4: nome, guardas do PUT, catálogo de componentes, corpus no banco e migração do acervo

> **Numeração das migrations revista em 16/11/2026** (nota 42 §2): a `v4_0018` e a `v4_0019` da develop são `slice_description` e `run_paused`, e a cadeia da Flint foi deslocada em +2. Os números abaixo já são os novos.

Spec de backend sobre a develop. Continua a nota 39 (contrato por componente e síntese pelas
abas) e cobre a parte de motor do plano `docs/superpowers/plans/2026-10-29-estrutura-do-entregavel.md`
(Frente B, tarefas 7 a 13) e da spec `docs/superpowers/specs/2026-10-26-entregavel-mora-no-squad-design.md`
(§3.1, §3.4, §4). Acrescenta o que o plano não previa: o corpus do entregável entra no banco
por migration (`v4_0025`), e o layout de cada template vira linha do banco, de onde o
compositor do Studio lê os componentes que o template mostra.

Caminhos do motor relativos a `apps/api-ai-squad/`; os do admin, a `app/modules/admin/`; os do
front, a `apps/web/src/features/aira-squad/`.

## 1. Objetivo

A combinação de componentes de um squad passa a ser a **estrutura do entregável**: tem nome
próprio, mora na versão do squad e é conferida no `PUT` antes de gravar (formato e existência
de cada componente). O Studio passa a ler do banco o que pode oferecer: os templates
(`GET /squad/v1/templates`, já existe), os componentes com o contrato
(`GET /squad/v1/componentes`, novo) e o que cada método sabe preencher (`generates` na lista de
métodos). Todo ambiente recebe o corpus do entregável (templates, layouts, partials e os 40
componentes) no `alembic upgrade head`, e os squads de template composto ganham a estrutura
gravada por um script de migração.

## 2. Ponto de partida na develop

| Peça | Onde está hoje | O que falta |
|---|---|---|
| `deliverable_layout` no squad | coluna JSONB de `squad_version` (`v4_0013`); `DeliverableTabIn` e `DeliverableLayoutIn` em `interfaces/http/schemas.py:702` e `:712` (`cabecalho` obrigatório, `abas`); `SquadIn.deliverable_layout` na linha 748; gravado em `infrastructure/persistence/writer.py:248`, lido em `reader.py:496` | `nome`; regras de formato; existência dos componentes |
| Regras de domínio do squad | `domain/rules.py:107`, `_squad_problems`; `SLUG_PATTERN` na linha 23; 422 `invalid_body` com `problems` (`domain/errors.py`) | `deliverable_layout_problems` |
| Resolvedor de referências | `infrastructure/persistence/references.py`: ramo `SquadBody` (linha 76), `_artifact(path, category, missing)` (linha 146); 422 `invalid_reference` (`domain/errors.py:51`); fake em `tests/fakes/admin_library.py` (`artifact`, linha 309; `seed_visual_artifact`, linha 243) | conferir cabeçalho e módulos como `modulo` |
| `PUT /squad/studio/squads/{slug}` | `PanelSquadIn` em `interfaces/http/compat/schemas.py:364`, `merged_into` na linha 414; mantém o que o painel não manda | aceitar `deliverable_layout` |
| Lista de templates | `GET /squad/v1/templates` em `interfaces/http/compat/v3_router.py:449`; `reader.py:93`, `list_readouts` (só `category='readout'` publicado); `ListReadoutsUseCase` (`application/use_cases/entities.py:98`); porta em `application/ports/library.py:103` | nada; passa a ter dado em todo ambiente |
| Lista de métodos | `GET /squad/v1/methods`, item `MethodListItemV3` (`interfaces/http/compat/schemas.py:98`); o `gera` da `method_version` já chega à ficha como `generates` (`reader.py:339`, `domain/entities.py:141`) | `generates` no item da lista |
| Tabela de versão de artefato no admin | `infrastructure/persistence/tables.py` declara `visual_artifact` (sem a versão) | `visual_artifact_version` só leitura |
| Carga do corpus | `scripts/seed_readouts.py`: `ENV=local`, só templates e partials, lê `apps/api-ai-squad-old/crew_data`, hash só do HTML, nunca atualiza | núcleo compartilhado; migration de dados |
| Corpus no serviço | já está em `apps/api-ai-squad/corpus/library/visual-artifacts/`: 7 `readout-*.html` + `.context.json`, 4 `readout-*.layout.json` (com `nome`), `_readout.html`, `_readout-base.css`, `modulos/<slug>/contrato.json` (40) | o `Dockerfile` não o copia (linhas 25 a 27: `app`, `migrations`, `scripts`) |
| Layout do template no banco | não existe | `category='layout'` |

Não existe ainda: `app/shared/domain/deliverable.py` (a nota 39 o cria),
`app/shared/infrastructure/db/deliverable_corpus.py`, `scripts/migrate_deliverable_layouts.py`,
a rota de componentes e as migrations `v4_0020` e `v4_0025`.

## 3. Contrato com o front

### 3.1 `deliverable_layout` na ficha do squad

Entra no `POST /squad/v1/squads`, no `PUT /squad/v1/squads/{slug}` e no
`PUT /squad/studio/squads/{slug}`; volta na ficha `GET /squad/v1/squad/{slug}`.

```json
{
  "nome": "Mapa de impactos",
  "cabecalho": "cabecalho-da-crise",
  "abas": [
    {"value": "recomendacao", "label": "Recomendação", "modulos": ["recomendacao-estrategica"]},
    {"value": "mapa", "label": "Mapa de impactos", "modulos": [["mapa-de-impactos", "leitura-transversal"]]}
  ]
}
```

| Campo | Tipo | Regra |
|---|---|---|
| `nome` | `str \| null`, até 200 | novo; só espaços grava `null` (validador no `DeliverableLayoutIn`) |
| `cabecalho` | `str`, 1 a 200 | slug de componente; obrigatório, como hoje |
| `abas[].value` | `str`, 1 a 200 | único na estrutura |
| `abas[].label` | `str`, até 500 | rótulo visível |
| `abas[].modulos` | `(str \| str[])[]` | item lista é grupo; cada slug uma vez em toda a estrutura |

- `deliverable_layout: null` ou ausente no `PUT /squad/v1/squads/{slug}`: sem estrutura (como
  hoje, a ficha inteira substitui).
- A ficha devolve o JSON como gravado: versão gravada antes do `nome` volta sem a chave (o
  front lê `nome ?? null`).
- O banco e o front falam `value`/`label`; o corpus e o `meta.forma` falam `valor`/`rotulo`.
  A conversão fica nas pontas (`forma_do_layout` no motor, nota 39; `layout_para_o_banco` no
  script de migração, R12).

**Erros** (problem+json, 422, todos de uma vez, antes de qualquer escrita):

| Caso | `code` / `type` | `problems` / `detail` |
|---|---|---|
| cabeçalho em branco | `invalid_body` | `deliverable_layout: cabecalho must not be blank` |
| slug fora da `SLUG_PATTERN` (aba ou cabeçalho) | `invalid_body` | `deliverable_layout: invalid module slug 'Z Z'` |
| `value` repetido | `invalid_body` | `deliverable_layout: tab value 'x' repeated` |
| componente repetido (inclui o cabeçalho repetido numa aba) | `invalid_body` | `deliverable_layout: module 'y' appears more than once` |
| grupo vazio | `invalid_body` | `deliverable_layout: tab 'x' has an empty group` |
| componente que o banco não tem | `invalid_reference` | `detail`: `missing or archived reference in this library: visual artifact 'library/visual-artifacts/modulos/x/contrato.json' of category 'modulo'` |

Formato que o Pydantic recusa (sem `cabecalho`, chave desconhecida, `nome` com mais de 200)
segue o 422 de validação de sempre.

**`PanelSquadIn`** (`PUT /squad/studio/squads/{slug}`): `deliverable_layout:
DeliverableLayoutIn | None = None`. Enviado substitui; `null` limpa; ausente mantém o atual
(decide-se por `"deliverable_layout" in model_fields_set`, como o resto do painel, AD-16).

Quem consome: `studio/lib/salvar-fases-v3.ts` (`salvarEntregavelV3`, `fichaDaTela`,
`salvarSquadDaTelaV3`; o toast lê o `detail` do 422), `studio/lib/deliverable-tabs.ts`
(`LayoutDoEntregavelV3`, `layoutParaOBanco`, `escolhaDoLayout`), `studio/lib/squad-ficha-v3.ts`
(lê `deliverable_layout` da ficha). O painel (`studio/lib/studio-payload.ts`) não manda o
campo, por isso o "ausente mantém" é o que importa ali.

### 3.2 `GET /squad/v1/componentes` (novo)

Só `mjv-admin` (mesma dependência do `GET /squad/v1/templates`). Sem parâmetros. `200`:

```json
[
  {"slug": "cabecalho-da-crise", "path": "library/visual-artifacts/modulos/cabecalho-da-crise/contrato.json", "contrato": {"titulo": "", "lead": ""}},
  {"slug": "veredito-do-comite", "path": "library/visual-artifacts/modulos/veredito-do-comite/contrato.json", "contrato": {}}
]
```

- Os `visual_artifact` de `category='modulo'` com versão publicada, ordenados por `slug`.
- `slug` é a pasta do contrato (o penúltimo segmento do `path`).
- `contrato` é o `context_schema` da versão publicada lido como objeto JSON; ausente, vazio,
  inválido ou não objeto vira `{}` (o componente continua listado).
- Lista vazia é `[]`, não erro. 401/403 como as demais rotas `mjv-admin`.

Quem consome: `studio/lib/use-componentes-do-banco.ts` (`COMPONENTES_DO_BANCO`, usa só os
`slug`), chamado em `studio/compose/ComposeView.tsx`; filtra o "Adicionar componente" em
`studio/lib/modulos.ts` (`modulosDisponiveis`, opção `noBanco`).

### 3.3 `generates` em `GET /squad/v1/methods`

Cada item ganha `"generates": ["matriz-swot"]`, o `gera` da versão corrente do método (o mesmo
que a ficha já devolve). Sem `gera`, `[]`.

Quem consome: `studio/lib/methods-api.ts` (`MetodoDaEstante.generates`),
`studio/lib/use-studio-methods.ts` (`metodosDaEstante`: a rota vence a fixture),
`studio/compose/ComposeView.tsx` (monta o "Trazidos por").

### 3.4 `GET /squad/v1/templates` (existe; não muda de forma)

`[{"path": "library/visual-artifacts/readout-crisis-committee.html"}, ...]`: os `readout` com
versão publicada, por `path`. Os layouts (`category='layout'`) **não** entram. Depois da
`v4_0025` devolve 7 em qualquer ambiente.

Quem consome: `studio/lib/use-templates-do-banco.ts` e `studio/lib/templates.ts`
(`templatesDaBiblioteca`: lista o que o banco tem, mais o template em uso; lista nula mostra
todos e o `PUT` fica de guarda), em `studio/deliverable/DeliverableView.tsx`, que passa a lista à
`studio/deliverable/DeliverableLibrary.tsx`.

## 4. Modelo de dados e migrations

Nenhuma coluna nova. Mudam o CHECK de categoria e o conteúdo do JSONB.

| Objeto | Mudança |
|---|---|
| `squad_version.deliverable_layout` | ganha a chave `nome` (`str \| null`) |
| `ck_visual_artifact_category` | `method`, `readout`, `partial`, `modulo` (`v4_0020`, nota 39) e `layout` (`v4_0025`) |
| `visual_artifact` de `category='layout'` | um por `readout-*.layout.json`: `path` `library/visual-artifacts/readout-x.layout.json`, JSON em `context_schema`, `html` vazio, `filename` o nome do arquivo |

**`v4_0020_visual_artifact_modulo`** (down: `v4_0019_run_paused`): especificada na
nota 39 §4.

**`v4_0025_deliverable_corpus`** (arquivo sugerido
`migrations/versions/20261102_v4_0025_deliverable_corpus.py`), `down_revision =
"v4_0024_lineage_version_unique"`. A `0021` a `0024` são de outras frentes (notas 41 e 43); se
esta for implementada antes delas, a `down_revision` acompanha a head do momento, e a cadeia é
refeita no merge.

- `upgrade`: troca o CHECK para as cinco categorias e chama `load_corpus(op.get_bind(),
  collect())` (abaixo). Carrega o corpus do checkout ou da imagem, não um retrato embutido no
  arquivo: um banco novo recebe o corpus vigente como versão 1.
- `downgrade`: zera `published_version_id` dos `layout`, apaga as versões deles com o gatilho
  `trg_visual_artifact_version_imutavel` desligado só na transação, religa, apaga os `layout` e
  volta o CHECK de quatro categorias. Templates, partials e componentes **ficam**: podem ter
  vindo do seed manual e ter squad ligado. Descer até antes da `v4_0020` apaga os componentes.

**Núcleo da carga**, novo `app/shared/infrastructure/db/deliverable_corpus.py` (síncrono, sobre
uma `sqlalchemy.Connection`, para servir à migration e ao seed):

- `CORPUS_ROOT` = `apps/api-ai-squad/corpus` (na imagem, `/app/corpus`); `CORPUS_FOLDER` =
  `CORPUS_ROOT/library/visual-artifacts`. `path` é relativo a `CORPUS_ROOT`.
- `collect(folder, root) -> list[Artifact]` (`Artifact`: `path`, `filename`, `category`, `html`,
  `context_schema`, `content_hash`):
  - `_*.html`/`_*.css` é `partial`;
  - `readout-*.html` é `readout` e exige o `.context.json` irmão (`CorpusError` sem ele);
    `content_hash` = sha256(bytes do HTML + texto do `.context.json`);
  - `readout-*.layout.json` é `layout`, `content_hash` = sha256 dos bytes;
  - `modulos/*/contrato.json` é `modulo` (nota 39 §4);
  - pasta inexistente é `CorpusError`, nunca corpus vazio.
- `action(existing_hash, new_hash) -> "skip" | "update"`: pura; igual pula, diferente ou
  `None` atualiza.
- `load_corpus(conn, artifacts) -> (created, updated)`: `path` novo vira `visual_artifact` +
  versão 1 publicada; `path` existente com hash diferente ganha versão `max + 1` publicada e o
  `published_version_id` anda (versão publicada é imutável, INV-10, nunca se reescreve); igual
  não faz nada.

Em `app/shared/domain/deliverable.py`, ao lado do que a nota 39 cria: `LAYOUT_CATEGORY =
"layout"`, `LAYOUT_SUFFIX = ".layout.json"` e `template_of_layout(layout_path)`
(`readout-x.layout.json` → `readout-x.html`).

No admin, `tables.py` declara `visual_artifact_version` **só leitura** (`id`,
`visual_artifact_id`, `context_schema`); o admin continua sem escrever artefato visual (AD-25).

## 5. Regras de comportamento

**Estrutura no `PUT`**

- **R1. Formato antes do banco.** `rules.deliverable_layout_problems(layout) -> list[str]`,
  chamada em `_squad_problems`. Layout `None` não acusa nada. Acusa, nesta ordem e todas de
  uma vez: cabeçalho em branco ou com slug inválido; `value` repetido (cada valor uma vez, na
  ordem da primeira repetição); componente repetido entre cabeçalho e abas (o cabeçalho
  repetido numa aba conta); grupo vazio, nomeado pela aba; slug inválido nas abas (cada slug
  uma vez). Mensagens exatas na §3.1.
- **R2. Existência.** `rules.layout_component_slugs(layout) -> list[str]` (cabeçalho e depois
  os módulos das abas, achatados, cada um uma vez). No ramo `SquadBody` do resolvedor, para
  cada slug, `_artifact(component_contract_path(slug), COMPONENT_CATEGORY, missing)`. Confere a
  **linha**, não a versão publicada, como o `readout_template`. Os ids entram em
  `visual_artifacts` do resultado, mas não viram ligação em `squad_visual_artifact` (o writer
  só liga o `readout_template`). O fake faz o mesmo.
- **R3. `nome`.** Por squad, na versão; `"  "` grava `null`; não é único nem obrigatório.
- **R4. Painel.** `PanelSquadIn.merged_into`: `deliverable_layout` só muda quando veio no corpo
  (§3.1).
- **R5. Ficha inteira.** O front grava a ficha inteira em todo `PUT`, então um squad com
  estrutura gravada e componente fora do banco recebe 422 em **qualquer** salvamento (fases,
  Sobre, mesa) até o corpus estar no banco. Por isso a `v4_0025` vai junto das guardas (§8).

**Catálogo**

- **R6. Componentes.** `LibraryReader.list_componentes() -> tuple[Componente, ...]`;
  `Componente(slug, path, contrato: JsonObject)` em `domain/sheet.py`, ao lado de `Summary`.
  Lê `visual_artifact` `category='modulo'` em join com a versão publicada; ordena por slug.
  Caso de uso `ListComponentesUseCase` no molde de `ListReadoutsUseCase`, Protocol
  `ListComponentes` em `application/ports/inbound/entities.py`, ligação em `dependencies.py` e
  `bootstrap/container.py`, rota `_componentes_router()` em `compat/v3_router.py`.
- **R7. `generates`.** `MethodListItemV3.generates: list[str]`, de `body.generates`.

**Corpus no banco**

- **R8. Idempotência.** Rodar a `v4_0025` (ou o seed) sobre o mesmo corpus não escreve nada.
  Num banco já semeado à mão com o mesmo corpus, só os layouts entram. Num banco semeado pelo
  seed de hoje (hash só do HTML), os 7 templates ganham versão nova, com conteúdo igual e hash
  novo: esperado, uma vez.
- **R9. Corpus mudado depois.** Mudar um arquivo do corpus pede uma migration nova que chame o
  mesmo `load_corpus`. No ambiente local, `seed_readouts` faz o mesmo sem esperar a migration.
- **R10. Seed.** `scripts/seed_readouts.py` passa a ser um invólucro do núcleo (chamado por
  `run_sync`): `[--dir PATH] [--root PATH] [--force-env]`; recusa `ENV` diferente de `local`
  sem `--force-env`; retorna `(created, updated, total)` e loga `visual artifacts: N created,
  N updated, N unchanged`. `ROOT`/`FOLDER` passam a ser os do corpus do serviço.
- **R11. Deriva do corpus antigo.** Enquanto `apps/api-ai-squad-old/crew_data` existir, um
  teste compara os digests dos `_*`, `readout-*` e `modulos/*/contrato.json` das duas pastas
  (pula se a antiga não estiver no checkout). Arquivo mudado num lado e não no outro falha.

**Migração do acervo**

- **R12. Script** `scripts/migrate_deliverable_layouts.py`, `python -m
  scripts.migrate_deliverable_layouts [--dry-run] [--force-env] [--dir PATH] [--root PATH]`:
  - `layout_para_o_banco(layout_json) -> dict` (pura): `{nome, cabecalho, abas: [{value: valor,
    label: rotulo, modulos}]}`, abas na ordem, grupos copiados; `nome` em branco ou ausente vira
    `None`; sem cabeçalho ou sem abas, recusa.
  - `layouts_por_template(folder, root)`: `readout_template` (o `path` do `.html` irmão) →
    layout convertido, para cada `readout-*.layout.json`.
  - Alvo: toda versão **corrente** (a apontada por `published_version_id` e o rascunho, se
    houver) de squad não arquivado, ligada em `squad_visual_artifact` (`link_kind =
    'readout_template'`) a um template com layout, com `deliverable_layout IS NULL`; por slug e
    versão.
  - Escreve com `UPDATE ai_crew.squad_version SET deliverable_layout = CAST(:l AS jsonb)
    WHERE id = :i AND deliverable_layout IS NULL`. Não cria versão nem muda `content_hash`.
  - Versão publicada é imutável (`trg_squad_version_imutavel`, INV-10): o gatilho é desligado
    só dentro da transação dos `UPDATE` e religado antes do commit, como a `v4_0007` e a
    `v4_0012` fazem. Em `--dry-run` nada é desligado nem escrito.
  - Log por versão: `<slug> v<n> (<status>): <nome> <- <template>`; no fim, `deliverable
    structures: N version(s) written` (ou `to write`).
  - Recusa (`exit 2`): `ENV` não local sem `--force-env`, sem `DATABASE_URL`, pasta sem
    nenhum layout.
- **R13. O que fica como está.** Squad com estrutura gravada não é tocado. Squad de template
  sem `layout.json` (`readout-decision-council`, `readout-structured-debate`,
  `readout-synthetic-focus-group`) fica sem estrutura. O `readout_template` dos migrados fica
  (a sala e o PDF ainda o leem). O `content_hash` das versões migradas deixa de bater com o
  corpo canônico; nada o lê hoje (`same_content` compara corpos), mas é assim que fica.
- **R14. Nomes.** Os quatro `layout.json` do corpus já trazem `nome`: "Mapa de impactos"
  (`readout-crisis-committee`), "Mural de ideias" (`readout-ideation-workshop`), "Mapa de
  oportunidades" (`readout-opportunity-committee`), "Conceitos 360"
  (`readout-concept-ideation-sprint`), os nomes genéricos de `studio/lib/templates.ts`.

**Layout do template para o compositor**

- **R15.** O leitor ganha `_template_layouts() -> dict[template_path, tuple[slug, ...]]`: para
  cada `layout` publicado, `template_of_layout(path)` → `layout_component_slugs` do JSON
  (layout que não é objeto não mostra nada). O acervo do compositor soma, para cada template,
  os componentes do layout dele e depois os dos squads publicados que o usam, sem repetir.
  Sem isso, num banco sem squads publicados todo template chega ao prompt como documento
  fechado e a conferência derruba os componentes propostos (nenhum método tem `gera` no banco
  ainda). O compositor em si, o prompt e a conferência são da nota 44.

## 6. Decisões de arquitetura

Registrar em `apps/api-ai-squad/docs/decisions.md`:

- **AD-37: a estrutura do entregável é do squad.** Tem nome; é validada no `PUT` (formato no
  domínio, existência no resolvedor, nos dois caminhos de `PUT`); o Studio lê o catálogo de
  componentes e o `generates` dos métodos; o acervo migra por script, sem versão nova, com o
  gatilho do INV-10 desligado só na transação. O resolvedor confere a linha e não a versão
  publicada, porque o corpus sempre publica. Fora: os itens da §9.
- **AD-50: o corpus do entregável entra no banco pela migration `v4_0025`, e o template diz os
  próprios componentes.** Sintoma: banco recém-migrado com `visual_artifact` vazia (Studio sem
  template nem componente, `PUT` com estrutura em 422, sessão fechando em `markdown`). O corpus
  mora em `apps/api-ai-squad/corpus` e a imagem o leva; o núcleo de carga é compartilhado entre
  migration e seed; o layout vira `category='layout'`. Descartados: o seed como passo manual de
  release (mais um passo num deploy que já não o roda) e ler os layouts do disco a cada pedido
  (o banco é o estado). Sem env nova.

Em `apps/api-ai-squad/docs/deploy.md`, uma seção "Corpus do entregável (`v4_0025`)" com a ordem
da §8, a conferência por SQL e a linha de diagnóstico: `PUT` do Studio em 422
`invalid_reference` com `visual artifact '…/contrato.json' of category 'modulo'`, ou sessão com
abas fechando em `markdown` com `deliverable_component_without_contract` no log, é corpus fora
do banco; o remédio é `alembic upgrade head`.

## 7. Critérios de aceite

Domínio (`tests/unit/admin/domain/test_rules.py`, novo):

- [ ] Layout `None` e layout válido: nenhum problema.
- [ ] `value` repetido; módulo em duas abas ou duas vezes na mesma (nomeado uma vez); cabeçalho
  repetido numa aba; grupo vazio (nomeado pela aba); slug ruim na aba e no cabeçalho; cabeçalho
  em branco: cada um com a mensagem exata.
- [ ] Um layout com vários defeitos devolve todos de uma vez pelo `validate_body`.

Rotas (`tests/unit/admin/interfaces/test_compat_routes.py`, `test_studio_squad_route.py`):

- [ ] Dado um layout com componentes semeados como `modulo`, o `PUT` grava e a ficha devolve.
- [ ] Dado um componente que não existe, 422 `invalid_reference` com o caminho do contrato e a
  categoria `modulo`.
- [ ] Dado um layout que quebra as regras de formato, 422 `invalid_body` com `problems`.
- [ ] `nome: "Impactos da crise"` volta na ficha; `nome: "  "` volta `null`.
- [ ] `GET /squad/v1/componentes`: dois `modulo` (um com `context_schema='{"x": 1}'`) e um
  `readout` semeados; a resposta são os dois, por slug, com `contrato`.
- [ ] `GET /squad/v1/templates` lista os `readout` que o acervo tem.
- [ ] `GET /squad/v1/methods`: método com `generates` o traz; sem, `[]`.
- [ ] `PUT /squad/studio/squads/{slug}` sem `deliverable_layout` mantém o atual; com, substitui.

Integração (Postgres):

- [ ] Resolvedor SQL e fake conferem os componentes da estrutura igual.
- [ ] `list_componentes` lista só os `modulo` publicados, por slug, com contrato (`{}` quando
  não é objeto).
- [ ] Banco recém-migrado até a head tem `readout` 7, `layout` 4, `partial` 2, `modulo` 40, e
  as rotas de templates e componentes devolvem 7 e 40.
- [ ] O seed depois da migration não escreve nada.
- [ ] Banco semeado à mão mantém as linhas; só um arquivo alterado ganha versão `max + 1`.
- [ ] O downgrade da `v4_0025` apaga só os layouts e volta o CHECK.
- [ ] Seed: contrato alterado ganha versão nova publicada; o mesmo pula; `ENV` não local
  recusa sem `--force-env`.
- [ ] Migração: os squads dos quatro templates compostos recebem a estrutura uma vez, a
  segunda execução não acha nada, o `--dry-run` não escreve, e a ficha migrada passa pelo
  `PUT` com as guardas; `ENV` não local recusa sem `--force-env`.
- [ ] O compositor, num banco recém-migrado sem squads publicados, propõe um template com os
  componentes do layout dele (teste e2e da nota 44, que depende de R15).
- [ ] Testes de integração que semeiam o próprio corpus esvaziam `visual_artifact` antes
  (fixture com o gatilho do INV-10 desligado na transação), porque a head já traz o corpus.

Unitários de scripts e corpus:

- [ ] `collect()` do corpus real: 7/4/2/40, todo layout tem o template irmão, todo `path`
  começa com `library/visual-artifacts/`, todo não partial tem `context_schema`.
- [ ] Pasta inexistente é `CorpusError`.
- [ ] O corpus do serviço e o antigo têm os mesmos digests (R11).
- [ ] `action`: hash igual pula; diferente ou ausente atualiza.
- [ ] `layout_para_o_banco`: três chaves no vocabulário do front, ordem e grupos preservados
  (cópias), `nome` ausente ou em branco vira `None`, sem cabeçalho ou sem abas recusa.
- [ ] `layouts_por_template` mapeia cada `path` de template para o layout; o corpus tem os
  quatro.
- [ ] `main` dos dois scripts expõe `--force-env`.

## 8. Deploy e operação

Sem variável de ambiente nova, sem dependência nova. No `Dockerfile`, depois do `COPY
scripts`: `COPY --chown=app:app corpus ./corpus`.

Ordem, por ambiente:

1. `alembic upgrade head` (do container: a imagem leva `migrations` e `corpus`). Inclui a
   `v4_0020` e a `v4_0025`. `alembic current` deve mostrar a head.
2. Uma vez, e só se houver squad de template composto sem estrutura:
   `python -m scripts.migrate_deliverable_layouts --dry-run --force-env`, ler a lista, rodar sem
   `--dry-run`. Precisa do passo 1, porque grava estruturas que o `PUT` confere contra os
   componentes. Idempotente.
3. Subir o serviço (e o web, na ordem de sempre).

Conferência:

```sql
SELECT va.category, count(*) FROM ai_crew.visual_artifact va
JOIN ai_crew.visual_artifact_version v ON v.id = va.published_version_id GROUP BY 1;
-- layout 4, modulo 40, partial 2, readout 7
```

- As guardas do `PUT` (R1, R2) e a carga do corpus (`v4_0025`) sobem juntas. Guarda sem corpus
  é 422 em todo salvamento de squad com estrutura (R5).
- `seed_readouts` fica para o local ou para um corpus mudado entre migrations
  (`--force-env` fora do local).
- Local: `make migrate` (ou `uv run alembic upgrade head`) já carrega o corpus; o seed é
  opcional.

## 9. Fora do escopo

- Identidade do componente no v4 (`origem`, `modes`, `requer`, `tipo`, `reconcilia`): o
  catálogo devolve só slug, caminho e contrato; o resto segue na fixture do front.
- Fase ligada a componente (`squad_phase` sabendo a aba).
- Proibir colisão de seção entre componentes da mesma estrutura.
- `_regras` dos contratos antigos.
- Desligar o `readout_template` dos squads migrados e tirar os templates exclusivos do
  `visual_artifact` (spec §4.2).
- Invalidar o cache do bundle quando um contrato ou um `deliverable_layout` muda por script: o
  bundle cacheado só vê a mudança depois do TTL ou de um publish.
- Atualizar o `content_hash` das versões migradas.
- `meta.forma` sempre, chat e RAG sobre o documento estruturado, `.md`/PDF por forma: nota 39
  §9.
- O compositor do Studio (prompt, modos, conferência da proposta): nota 44.
