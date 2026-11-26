# 39. Contrato por componente no v4: a síntese montada pelas abas do squad

> **Numeração das migrations revista em 16/11/2026** (nota 42 §2): a `v4_0018` e a `v4_0019` da develop são `slice_description` e `run_paused`, e a cadeia da Flint foi deslocada em +2. Os números abaixo já são os novos.

Spec de backend sobre a develop. Continua a nota 38 (o que o motor antigo fazia) e implementa
a metade de motor da spec `docs/superpowers/specs/2026-10-26-entregavel-mora-no-squad-design.md`
(§3.2). A nota 40 completa esta frente: a estrutura do entregável no `PUT`, o catálogo de
componentes, a migração do acervo e o corpus carregado pela migration `v4_0025`. A ordem de
deploy das duas está na nota 40 §8.

Caminhos do motor relativos a `apps/api-ai-squad/`; os da orquestração, a
`app/modules/orchestration/`; os do front, a `apps/web/src/features/aira-squad/`.

## 1. Objetivo

O squad declara as abas do entregável (`squad_version.deliverable_layout`) e cada componente
dessas abas tem o seu pedaço do contrato da síntese. O motor passa a montar o exemplo que a
síntese preenche a partir desses pedaços, e não mais só do `context_schema` do template. Com
isso, um componente que o template não conhece sai com dado na sala, e o squad sem template
passa a ter entregável: o documento estruturado, sem HTML. A sessão guarda a forma usada
(`meta.forma`), para que mudar o squad depois não redesenhe uma sessão antiga.

## 2. Ponto de partida na develop

| Peça | Onde está | O que falta |
|---|---|---|
| Abas do squad | `squad_version.deliverable_layout` (JSONB, `v4_0013`); `DeliverableLayoutIn` em `app/modules/admin/interfaces/http/schemas.py:712`; o motor as lê em `infrastructure/persistence/ai_crew_models.py:93` e o detalhe da sessão as devolve (`interfaces/http/compat_session_run_router.py`, `deliverable_layout`) | o motor não as usa para montar a síntese |
| Artefato visual | `ai_crew.visual_artifact` + `visual_artifact_version` (`context_schema` texto, `html`, `content_hash`, `published_version_id`); o CHECK `ck_visual_artifact_category` do schema `ai_crew` aceita `method`, `readout`, `partial` | categoria do componente |
| Carga do corpus | `scripts/seed_readouts.py`: só `ENV=local`, só templates e partials, lê `apps/api-ai-squad-old/crew_data`, nunca atualiza um `path` que já existe | componentes (a nota 40 troca a carga inteira) |
| Contratos de componente | já estão no repositório: `apps/api-ai-squad/corpus/library/visual-artifacts/modulos/<slug>/contrato.json` (40) e a cópia em `apps/api-ai-squad-old/crew_data/library/visual-artifacts/modulos/` | nada os lê |
| Catálogo do entregável | `infrastructure/persistence/deliverable_catalog.py:98`, `SqlAlchemyDeliverableCatalog.load`: sem `readout_template` devolve `None` | montar pelas abas; bundle sem template |
| Bundle | `domain/readout_bundle.py:41`, `ReadoutBundle.entry: str`, `templates` obrigatório | `entry` opcional, `forma` |
| Cache do bundle | `infrastructure/cache/deliverable_codec.py:13`, `DELIVERABLE_CODEC_VERSION = "d1"` | `d2` |
| Serviço do entregável | `application/engine/deliverable/service.py:334`: sempre chama o renderer; erro vira `RENDER_FAILED` | não renderizar quando não há template |
| Meta | `domain/deliverable/contexto.py:30`, `build_meta(..., recipe=None)` | `forma` |
| Fim da sessão | `domain/session_stream.py:517`, `_graph_ended`: `html` ou `markdown`; `_ended_data` (linha 579) | `readout_format="modulos"` |

Não existe ainda: a categoria `modulo`, o módulo `app/shared/domain/deliverable.py`, a montagem
por componentes (`domain/deliverable/componentes.py`) nem o formato `modulos`.

## 3. Contrato com o front

Nenhuma rota nova nesta nota. Mudam o fim do stream e o detalhe da sessão, que o front já lê.

**Quadro `ended` do `GET /squad/v1/session/{session_id}/stream`** e **`GET
/squad/v1/session/{session_id}`** (detalhe), numa sessão `graph` concluída cujo squad declarou
abas com componentes e não tem `readout_template`:

```json
{
  "status": "done",
  "readout": "## Síntese\n…",
  "readout_format": "modulos",
  "degraded": false, "panel_ok": 4, "panel_total": 4,
  "data": {"meta": {"squad": "…", "forma": {"…": "abaixo"}}, "recomendacao": {"…": "…"}}
}
```

- `readout` é o markdown da síntese (o mesmo `synthesis_readout` do formato `markdown`).
- `deliverable` no detalhe: `{"html": null, "data": {...}, "degraded", "panel_ok",
  "panel_total"}`. `html: null` com `data` preenchido não é falha.
- Com template e abas declaradas, nada muda no formato: `readout_format` segue `html`, e o
  `data` passa a ter os campos dos componentes e o `meta.forma`.

**`data.meta.forma`**, gravada em toda sessão cujo squad declarou abas com componente com
contrato, com ou sem template (chaves do `FormaDoEntregavel` do front, `valor`/`rotulo`):

```json
{
  "template": "library/visual-artifacts/readout-crisis-committee.html",
  "cabecalho": "cabecalho-da-crise",
  "abas": [
    {"valor": "recomendacao", "rotulo": "Recomendação", "modulos": ["recomendacao-estrategica"]},
    {"valor": "mapa", "rotulo": "Mapa de impactos", "modulos": [["mapa-de-impactos", "leitura-transversal"]]}
  ],
  "origem": "squad"
}
```

`template` é `null` no squad sem template. Aba sem componente não entra.

Quem consome:

| Campo | Arquivo do front |
|---|---|
| `readout_format: "modulos"` | `lib/squad-engine.ts` (`ReadoutFormat`, `temEntregavel`, linhas 2172 e 2176), `CanvasView.tsx` |
| `data.meta.forma` | `components/SquadSessionCanvas.tsx` (a forma da sessão vence o `deliverable_layout` atual do squad; sessão sem forma segue as abas do squad) |

## 4. Modelo de dados e migrations

**Revision `v4_0020_visual_artifact_modulo`**, `down_revision = "v4_0019_run_paused"`
(arquivo sugerido `migrations/versions/20261029_v4_0020_visual_artifact_modulo.py`).

- `upgrade`: troca o `ck_visual_artifact_category` por `CHECK (category IN ('method',
  'readout', 'partial', 'modulo'))`.
- `downgrade`: zera `published_version_id` dos `modulo`, apaga as versões deles com o gatilho
  `trg_visual_artifact_version_imutavel` (INV-10) desligado **só dentro da transação** (como a
  `v4_0007` faz com o `DISABLE TRIGGER`), religa o gatilho, apaga os `visual_artifact` de
  `modulo` e volta o CHECK de três categorias. Sem desligar o gatilho o downgrade falha assim
  que existir um componente publicado.

Sem tabela nem coluna nova. O componente é uma linha de `visual_artifact`:

| Coluna | Valor |
|---|---|
| `visual_artifact.path` | `library/visual-artifacts/modulos/<slug>/contrato.json` |
| `visual_artifact.category` | `modulo` |
| `visual_artifact_version.filename` | `contrato.json` |
| `visual_artifact_version.context_schema` | o texto do `contrato.json` |
| `visual_artifact_version.html` | `''` |
| `visual_artifact_version.content_hash` | sha256 dos bytes do `contrato.json` |

O admin não escreve artefato visual (AD-25): a carga é da migration `v4_0025` (nota 40) e do
`scripts/seed_readouts.py`. O caminho e a categoria moram num lugar só, novo
`app/shared/domain/deliverable.py`:

- `COMPONENT_CATEGORY = "modulo"`
- `component_contract_path(slug: str) -> str`

Admin, orquestração e scripts importam dali (a orquestração pode reexportar com nomes do
corpus, `CATEGORIA_MODULO` e `caminho_do_contrato`).

**Seed dos contratos.** Os 40 contratos são os de `apps/api-ai-squad/corpus/library/visual-artifacts/modulos/`,
iguais aos do `apps/web/src/mocks/modulos-corpus.json`, a versão contra a qual o registro do
front (`readout-modules/registro.ts`) foi escrito. Nenhum componente de PoC. A carga e as
regras de atualização (hash igual pula, diferente vira versão `max + 1` publicada) estão na
nota 40 §4; se esta nota for implementada antes da 40, o `seed_readouts` precisa ao menos
carregar `modulos/*/contrato.json` com `category='modulo'`.

## 5. Regras de comportamento

Módulo novo e puro `domain/deliverable/componentes.py`; o catálogo e o serviço o chamam.

- **R1. Declaração.** O squad declarou abas quando `deliverable_layout` tem ao menos uma aba
  com componente. `{"cabecalho": "c", "abas": []}`, abas só com `modulos: []` ou layout `NULL`
  não são declaração: o squad fica com o template, como hoje.
- **R2. Ordem.** Os componentes da síntese são o cabeçalho e depois os `modulos` das abas, na
  ordem das abas, com os grupos achatados, cada slug uma vez (o primeiro lugar vence).
  Exemplo: cabeçalho `c`, abas `[["matriz","criterios"],"plano"]` e `["plano","riscos","c"]`
  dão `c, matriz, criterios, plano, riscos`.
- **R3. Leitura dos contratos.** `load` lê, para esses slugs, a versão publicada de cada
  `visual_artifact` de `category='modulo'` no caminho `component_contract_path(slug)`.
  - Slug sem linha publicada: fica fora, log `deliverable_component_without_contract`
    (`extra={"component": slug}`).
  - `context_schema` que não é JSON válido: fica fora, log
    `deliverable_component_contract_invalid`. Nunca derruba o entregável.
  - Contrato `{}`: componente conhecido sem nada a acrescentar; entra como `{}`, sem log.
- **R4. Mescla** (`montar_contratos(slugs, contratos)`), na ordem de R2, por chave de topo:
  - chave nova entra com cópia do valor;
  - valor objeto sobre um objeto já presente entra **dentro** dele, mantendo a ordem de
    inserção (`decisao.matriz` e depois `decisao.criterios` dão `decisao: {matriz, criterios}`);
  - qualquer outro caso substitui a seção inteira (o último vence);
  - `_opcionais` de todos são somados e vão à frente do dict; sem nenhum, a chave não existe;
  - `_regras` sai (os dentes do v4 são os embutidos);
  - a mescla nunca escreve no contrato lido.
- **R5. Escolha entre componentes e template.** Se algum contrato lido for não vazio, o
  `context_example` do bundle é a mescla de R4 e `forma` é a de R7. Se todos forem `{}` ou
  ausentes, vale o `context_schema` do template, como hoje, e `forma` é `None`. Sem template e
  sem contrato não vazio, `load` devolve `None` (sem entregável, como hoje).
- **R6. Bundle sem template.** `ReadoutBundle.entry: str | None`, `templates` com padrão `{}`,
  campo novo `forma: Mapping | None`, propriedade `renders` (`entry is not None`). Sem template
  os partials não são lidos. O renderer Jinja recusa um bundle sem `entry` (`ValueError`); o
  serviço nunca o chama nesse caso.
- **R7. `meta.forma`.** `forma_do_layout(layout, template=path|None)` devolve `{template,
  cabecalho, abas: [{valor, rotulo, modulos}], origem: "squad"}`, convertendo `value`/`label`
  do banco para `valor`/`rotulo`, copiando os grupos e tirando as abas sem componente. Sem
  cabeçalho ou sem aba com componente, `None`. `build_meta(..., forma=None)` grava
  `meta["forma"]` como **última** chave, só quando houver; sem forma o meta fica byte a byte o
  de hoje.
- **R8. Serviço.** `DeliverableService` passa `bundle.forma` ao `build_meta` e só chama o
  renderer quando `bundle.renders`; sem template, `html=None` e o resto (estruturação, juiz,
  reparo, degradação) segue igual sobre o `context_example`. `DeliverableArtifactContent`
  ganha `structured` (`data is not None`).
- **R9. Fim da sessão.** Em `_graph_ended`: com `html`, `readout_format="html"` como hoje;
  sem `html` e com `data`, `readout_format="modulos"`, `readout` = markdown da síntese,
  `deliverable` = o artefato; senão `markdown`. Constante `MODULOS_FORMAT = "modulos"` em
  `domain/session_stream.py`. O plano da sessão mostra a fase Entregável sempre que `load`
  devolve bundle (o `_deliverable_tail` de `application/use_cases/session_stream.py` já se
  guia por ele).
- **R10. Cache.** `DELIVERABLE_CODEC_VERSION = "d2"`: `entry` pode ser `null` e `forma` entra
  no payload; `forma` que não seja objeto no cache é erro de decodificação. Bundles `d1` em
  cache são descartados pela troca de versão.
- **R11. A forma é da sessão.** `meta.forma` é copiada no momento da sessão. O front prefere a
  forma da sessão ao `deliverable_layout` atual do squad; sessão antiga sem forma segue as abas
  do squad.

## 6. Decisões de arquitetura

Registrar em `apps/api-ai-squad/docs/decisions.md` como **AD-36: com abas declaradas, o
contrato da síntese é montado pelos componentes, e o entregável existe sem template.**
Conteúdo: o problema (as abas só chegavam à sala, componente fora do template saía sem dado);
o componente como `visual_artifact` de `category='modulo'` fora da escrita do admin (AD-25); a
montagem e a mescla de R2 a R5, com `_regras` fora; o bundle sem `entry`, o
`readout_format="modulos"` e o codec `d2`; `meta.forma` copiada na sessão; o que fica fora
(§9).

Em `apps/api-ai-squad/docs/schema-mapping.md`, no parágrafo das tabelas de lacuna: o contrato
de cada componente é um `visual_artifact` de `category='modulo'` (CHECK alargado na `v4_0020`),
com o contrato em `visual_artifact_version.context_schema` e `html` vazio.

## 7. Critérios de aceite

Domínio puro (`componentes.py`):

- [ ] Dado o layout do exemplo de R2, quando se pedem os slugs, então `c, matriz, criterios,
  plano, riscos`.
- [ ] Dado layout `None`, sem abas, ou só com abas vazias, então nenhum slug.
- [ ] Dados contratos com `_opcionais`, `_regras` e subchaves de `decisao`, quando mesclados,
  então as chaves saem `_opcionais, titulo, lead, decisao, plano`, `decisao` tem `matriz` e
  `criterios` nessa ordem, e o contrato de origem não muda.
- [ ] Dado contrato sem `_opcionais`, então a chave não aparece.
- [ ] `forma_do_layout` usa `valor`/`rotulo`, tira aba vazia, `origem: "squad"`; sem cabeçalho
  devolve `None`.
- [ ] `component_contract_path("veredito")` é `library/visual-artifacts/modulos/veredito/contrato.json`.

Serviço do entregável (harness com catálogo fake que aprende componentes e `deliverable_layout`):

- [ ] Dado squad com template e abas cujos componentes têm contrato, então o exemplo é a
  mescla, o HTML é renderizado e `meta.forma` está no `data`.
- [ ] Dado squad sem template e com abas, então não há chamada ao renderer, `html` é `None`,
  `data` vem preenchido e não há degradação por render.
- [ ] Dado squad com template e abas cujos componentes não têm contrato, então vale o contrato
  do template e não há `meta.forma`.

Fim da sessão e cache:

- [ ] Dada sessão `graph` concluída com `data` e sem `html`, então o `ended` traz
  `readout_format="modulos"`, o markdown da síntese e o `data`.
- [ ] Um bundle sem template e com `forma` passa ida e volta pelo codec `d2`.

Catálogo contra o Postgres (o mesmo teste roda no fake e no SQL):

- [ ] Dadas abas declaradas e contratos publicados, então o bundle traz a mescla e a forma.
- [ ] Dadas abas sem contrato publicado e sem template, então `load` devolve `None`.
- [ ] Dado um componente com contrato `{}`, então ele não gera log (use `caplog`); só o slug
  sem linha gera `deliverable_component_without_contract`.
- [ ] A migration `v4_0020` sobe e desce num banco com componentes publicados.

## 8. Deploy e operação

- Sem variável de ambiente nova, sem dependência nova.
- `alembic upgrade head` até a `v4_0020` antes de subir o serviço. Sem contratos no banco, o
  comportamento é o de hoje (R5); com a nota 40, os contratos chegam pela `v4_0025`.
- Ao subir com o codec `d2`, os bundles `d1` no Redis viram miss e são relidos.
- Log a acompanhar: `deliverable_component_without_contract` em sessão real indica corpus fora
  do banco (nota 40 §8).

## 9. Fora do escopo

- A guarda do `PUT` que recusa componente inexistente, o catálogo de componentes, a migração do
  acervo e a carga do corpus pela migration: nota 40.
- `meta.forma` também quando as abas vêm do layout do template (`origem: "template"`).
- Indexar o documento estruturado no RAG da sessão: o `index_session` segue indexando o
  markdown das fases.
- `.md` e PDF percorrendo `meta.forma`: o exportador de cada formato fica como está.
- Colisões de seção entre componentes da mesma estrutura: a mescla deixa o último vencer.
- Fase ligada a componente (`squad_phase` sabendo qual aba preenche).
- Invalidar o cache do bundle quando um contrato muda: o cache só vê o contrato novo depois do
  TTL ou de um publish.
- Chat da sessão sobre `deliverable.data` e `meta.forma`: notas 41 e 43.
