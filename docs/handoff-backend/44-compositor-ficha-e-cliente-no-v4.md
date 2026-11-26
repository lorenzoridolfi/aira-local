# 44. O Studio no v4: o compositor que propõe o squad, a ficha dos processos, a aba do cliente e o texto do dossiê

Spec de backend para o `apps/api-ai-squad` sobre a develop. Cobre cinco peças que o Studio
da Flint já chama e que o motor ainda não responde (ou responde pela metade):

| Peça | Rota | Front que consome |
|---|---|---|
| Compositor ("Sugerir squad") | `POST /squad/studio/propose` | `studio/plan/propose-motor.ts`, `studio/plan/squad-da-tela.ts` |
| Ficha dos processos publicados | `GET /squad/v1/processes` | `studio/lib/use-processos-do-banco.ts` |
| Aba do cliente, lado de leitura | `GET /squad/clients/{tenant}/layer/{resumo,preview,acervo,acervo/{dossie}/{arquivo}}` | `lib/use-client-layer.ts` |
| Texto de PDF/Office para o dossiê | `POST /squad/v1/rag/extract-text` | `studio/lib/dossiers-api.ts` (`extrairTexto`), `studio/knowledge/KnowledgeExplorer.tsx` |
| Ingestão das fatias publicadas | `scripts/ingest_ai_crew_dossiers.py` | operação |

Caminhos do motor relativos a `apps/api-ai-squad/`; do front, a
`apps/web/src/features/aira-squad/`. **Esta frente não tem migration.**

Dependências de outras notas: o catálogo de componentes (`list_componentes`) e a leitura das
abas (`layout_component_slugs`) são da nota 40; os componentes que o próprio layout do
template mostra (o compositor lê o layout do template) são da frente das notas 39/40; o
provedor e o ledger de LLM, da nota 45; a extração de documentos do espaço de trabalho no
`api-app` (outra rota, outro serviço) é da nota 46.

## 1. Objetivo

- No bloco 1 do plano, o autor descreve a decisão e clica **Sugerir squad**. O motor propõe
  assentos, fases e entregável escolhendo só peças que existem no banco, e a tela aplica a
  proposta no rascunho para o autor podar. Nada é gravado pela proposta.
- Quando o squad na tela já tem processo, o motor respeita o que o autor decidiu: preenche só
  os assentos vagos, ou devolve o squad como veio se não há vago.
- A loja e a lista de processos do Studio vêm do banco (uma chamada), não da fixture.
- A aba Cliente mostra o resumo da coluna, "Como o agente vê" e o acervo de dossiês que os
  squads do cliente leem.
- O autor sobe um PDF, DOCX, PPTX ou XLSX para um dossiê; o motor devolve o texto e o Studio o
  grava pelo `PUT` da fatia.

## 2. Ponto de partida na develop

O que existe e será estendido:

| Peça | Onde | Estado |
|---|---|---|
| Camada de compatibilidade do Studio | `app/modules/admin/interfaces/http/compat/router.py` (inclui `v3_router`, `participants_router`, `studio_squads_router`, `catalog_router`, `audience_router`, `client_layer_router`) | existe; falta incluir o router do compositor |
| Sugestão de elenco (`suggest-experts`) | `app/modules/admin/interfaces/http/compat/studio_squads_router.py`, `app/modules/admin/application/use_cases/cast.py`, `app/modules/admin/domain/cast.py` | existe; candidatos já vêm de `LibraryScope.shared()` |
| Conselheiro LLM do Studio | `CastAdvisor` em `app/modules/admin/application/ports/integrations.py`; `CastAdvisorBridge` em `app/bootstrap/admin_bridge.py` (papel `AUTHORING`, uma permissão do limitador) | existe; o compositor reusa |
| Leitor do acervo | `app/modules/admin/infrastructure/persistence/reader.py` (`list_readouts`, `cast_candidates`, `sheet`); porta em `app/modules/admin/application/ports/library.py` | existe; falta `composition_library` |
| Tabelas usadas | `app/modules/admin/infrastructure/persistence/tables.py`: `method_version.gera`, `expert_method`, `squad_phase`, `squad_visual_artifact` (`link_kind='readout_template'`), `squad_version.deliverable_layout` e `deliverable_modules`, `visual_artifact` | existem |
| Ficha v3 do squad | `GET /squad/v1/squad/{slug}` em `compat/v3_router.py` (`SquadSheetOut`), `list_all` em `compat/translate.py` | existe; falta a lista `processes` |
| Camada do cliente | `compat/client_layer_router.py` (`GET /{tenant}/layer`, `diretrizes`, `docs`, `docs/link`, `docs/{id}`, `refresh`), `use_cases/client_layer.py`, `domain/client_layer.py`, `infrastructure/persistence/client_layer.py` | existe; `?agent=` é ignorado (bug, ver R21) |
| Audiência do squad | `app/modules/admin/application/ports/audience.py` (`map()`), `app/modules/admin/domain/audience.py` (`SquadAudience`) | existe |
| Bloco do cliente no motor | `app/modules/orchestration/application/engine/client_layer.py` (`client_reference_block`, `DEFAULT_MAX_CHARS = 24_000`); ponte em `app/bootstrap/client_layer_bridge.py` (`ClientLayerBridge`, `_references`) | existe; falta o adaptador do preview |
| Rótulo do papel | `role_label` em `app/modules/admin/domain/catalog.py` | existe |
| RAG compat | `app/modules/dossiers/interfaces/http/rag_router.py` (`PREFIX="/squad/v1/rag"`, `BODY_LIMIT_EXEMPT`) | existe; falta `extract-text` |
| Extrator de anexo | `app/modules/dossiers/infrastructure/extraction/text_extractor.py` (PDF, DOCX, MD, TXT); `AttachmentType` em `app/modules/dossiers/domain/knowledge.py`; `sniff`, `_read_head`, `AttachmentStreamMeta` em `app/modules/dossiers/application/use_cases/attachments.py` | existe; falta PPTX e XLSX |
| Ledger de LLM | `app/shared/application/llm_usage.py` (`OP_STUDIO_EXPERTS`, `KNOWN_OPERATIONS`), `app/shared/application/llm_call_context.py` (`PURPOSE_BY_OPERATION`) | existe; falta `squad_studio_compose` |
| Gateway fake | `app/modules/orchestration/infrastructure/llm/fake_gateway.py` | responde o elenco; falta o `studio_propose` |
| Script de ingestão | `scripts/ingest_ai_crew_dossiers.py` | **quebrado**: `IngestDocument` (`use_cases/ingest_document.py`) pede `storage`, `extractor` e `summarizer` e o script não os passa (`TypeError`) |

O que NÃO existe: o domínio e o caso de uso do compositor, o modo "completar" do elenco, a
rota `processes`, o lado de leitura da aba Cliente (`resumo`, `preview`, `acervo`), a rota
`extract-text` e a leitura de PPTX/XLSX.

## 3. Contrato com o front

Todas as rotas desta nota: só `mjv-admin` (403 para os outros, 401 sem token), montadas na
raiz, fora do OpenAPI como o resto da camada compat. Erros em problem+json
(`type: "urn:aira:problem:<code>"`). Corpo inválido pelo pydantic: 422 `validation_error`.

### 3.1 `POST /squad/studio/propose`

Consumido por `studio/plan/propose-motor.ts` (`proporDoMotor`, `corpoDoPedido`) e
`studio/plan/squad-da-tela.ts` (`corpoDoSquad`, `modoDaTela`). Escopo pelo `x-customer-id`
(só para cobrar; o acervo é sempre o compartilhado, R3).

Entrada (`extra="forbid"` em todos os níveis):

```json
{
  "decisao": "Entrar ou não no mercado de seguros PME",
  "objetivo": "", "verdade": "", "contexto": "", "descricao": "",
  "squad": {
    "assentos": [{"agente": "analista-de-mercado", "foco": "Mercado", "arquetipo": "expert"},
                 {"agente": null, "foco": "Regulação", "arquetipo": ""}],
    "fases": [{"slug": "leitura", "nome": "Leitura", "primitiva": "parallel-inquiry", "participantes": [0, 1]}]
  }
}
```

| Campo | Tipo | Regra |
|---|---|---|
| `decisao` | string, obrigatório | `strip`; vazio → 422 |
| `objetivo`, `verdade`, `contexto`, `descricao` | string, default `""` | |
| `squad` | objeto, opcional | ausente = comportamento sem modo (R1) |
| `squad.assentos[]` | `{agente: string\|null, foco="", arquetipo=""}` | `agente` em branco vira `null` (vago); a posição é a identidade |
| `squad.fases[]` | `{slug, nome="", primitiva="", participantes: int[]}` | índice fora de `assentos` → 422 `participante fora dos assentos`; repetidos são deduplicados |

Saída 200 (`PropostaDoMotor` do front):

```json
{
  "resumo": "3 especialistas do acervo, 1 novo, processo de 4 fases",
  "baseadoEm": {"squad": "comite-de-crise", "nome": "Comitê de crise", "motivo": "..."},
  "assentos": [{"assento": "mercado", "foco": "Mercado", "arquetipo": "expert",
                "agente": "analista-de-mercado", "novo": null, "motivo": "..."},
               {"assento": "regulacao", "foco": "Regulação", "arquetipo": "expert",
                "agente": null, "novo": {"nome": "Regulação SUSEP", "descricao": "..."}, "motivo": "..."}],
  "fases": [{"slug": "leitura", "nome": "Leitura", "primitiva": "parallel-inquiry",
             "participantes": ["mercado", "regulacao"], "tarefa": "...", "motivo": "..."},
            {"slug": "sintese", "nome": "Síntese", "primitiva": "synthesis",
             "participantes": [], "tarefa": "...", "motivo": "..."}],
  "entregavel": {"template": "library/visual-artifacts/readout-crisis-committee.html",
                 "modulos": ["matriz-swot"], "abas": [{"nome": "Leitura", "modulos": ["matriz-swot"]}],
                 "motivo": "..."},
  "modo": "compor"
}
```

- `modo` (`"compor" | "completar" | "completo"`) só aparece quando o pedido trouxe `squad`.
  Sem `squad`, a chave **não existe** na resposta (não é `null`).
- Nos modos `completar` e `completo`, `assento` é `assento-N` (posição + 1) e
  `participantes` das fases usam esses ids.
- Nenhum campo nomeia provedor, modelo ou deployment.

Erros:

| Status | `code` | Quando |
|---|---|---|
| 422 | `validation_error` | sem `decisao`, chave desconhecida, participante fora dos assentos |
| 403 / 401 | `forbidden` / `unauthorized` | não `mjv-admin` / sem token |
| 502 | `bad_gateway` | acervo sem agente (`detail: "acervo sem agentes"`), antes da LLM; falha do modelo (`detail: "não foi possível propor um squad agora"`) |

O front cai no stub local quando o modo é `compor` e o motor falha ou volta vazio
(`comReserva`); nos outros modos, a falha chega à tela e o rascunho fica como está.

### 3.2 `GET /squad/v1/processes`

Consumido por `studio/lib/use-processos-do-banco.ts` (`PROCESSOS_DO_BANCO`). Responde um array
nu, na ordem dos slugs, cada item exatamente o corpo de `GET /squad/v1/squad/{slug}`
(`SquadSheetOut`, com `slug`, `name`, `status`, `phases`, `members`…). Entram só squads ativos
com versão publicada, lidos no acervo compartilhado. Erros: 401, 403. Falha não quebra a tela:
o front fica com o que a loja tem.

### 3.3 Aba do cliente — `GET /squad/clients/{tenant}/layer/*`

Consumido por `lib/use-client-layer.ts` (`useClientLayerResumo`, `useClientLayerPreview`,
`useClientLayerAcervo`, `useDocumentoDoAcervo`). `tenant` é path de 1 a 200 caracteres.

**`GET /{tenant}/layer/resumo`** → `ClientLayerResumo`:

```json
{"diretrizes": true, "documentos": 2,
 "squads": [{"slug": "comite-de-crise", "nome": "Comitê de crise", "diretrizes": false, "documentos": 1}],
 "agentes": [{"slug": "analista-de-mercado", "nome": "Analista de mercado", "papel": "Especialista",
              "squads": ["comite-de-crise"], "diretrizes": false}]}
```

**`GET /{tenant}/layer/preview[?squad=<slug>]`** → `ClientLayerPreview`:
`{"system": "<bloco do cliente>", "catalogo": []}`. `system` vazio quando nenhuma camada tem
corpo; `catalogo` é sempre `[]` (o v4 põe os documentos dentro do bloco).

**`GET /{tenant}/layer/acervo`** → `{"documentos": DocumentoDoAcervo[]}`:

```json
{"documentos": [{"ref": "mercado-pme/panorama.md", "dossie": "mercado-pme", "arquivo": "panorama.md",
                 "purpose": "Tamanho do mercado", "complemento": false,
                 "leitores": [{"slug": "analista-de-mercado", "nome": "Analista de mercado"}]}]}
```

**`GET /{tenant}/layer/acervo/{dossie}/{arquivo}`** → `DetalheDoAcervo` (camelCase):
`{"ref", "dossie", "arquivo", "markdown": string|null, "complemento": null, "blocoDoAgente": ""}`.
`markdown` é `null` quando a fatia saiu do acervo ou o cliente não vê o dossiê (200, não 404).

Erros comuns: 401, 403, e **422** `validation_error` com `detail` "A camada do agente ainda não
existe nesta versão: use a do cliente ou a do squad." quando vier `?agent=` (em todas as rotas
da camada, inclusive as que já existem; R21).

### 3.4 `POST /squad/v1/rag/extract-text?filename=<nome>`

Consumido por `studio/lib/dossiers-api.ts` (`EXTRAIR_TEXTO`, `extrairTexto`, `erroDaExtracao`).
Corpo: os bytes crus do arquivo (`Content-Type: application/octet-stream`; multipart pelo
gateway chega vazio). `filename` obrigatório (`min_length=1`).

Saída 200: `{"filename": "Deck.pptx", "text": "## Slide 1\n\nTítulo…"}`. Nada é gravado.

| Status | `code` | Quando (frase do front) |
|---|---|---|
| 415 | `unsupported_media_type` | extensão/tipo fora de PDF, DOCX, PPTX, XLSX, MD, TXT; primeiros bytes que não batem com o tipo |
| 413 | `payload_too_large` | `Content-Length` declarado ou bytes contados acima de `ATTACHMENT_MAX_BYTES` |
| 422 | `validation_error` | arquivo vazio, ilegível (`não conseguimos ler este arquivo`) ou sem texto (`não encontramos texto neste arquivo`) |
| 401 / 403 | | sem token / não `mjv-admin` |

A rota entra em `BODY_LIMIT_EXEMPT` (como o upload de anexo): o limite dela é o do anexo, não o
`MAX_REQUEST_BODY_BYTES`.

## 4. Modelo de dados e migrations

Nenhuma migration. Tudo é leitura de tabelas que a develop já tem (`ai_crew`): `expert_*`,
`method_version.gera`, `expert_method`, `squad_identity/version`, `squad_phase`,
`squad_visual_artifact`, `visual_artifact`, `dossier_*` e as tabelas da camada do cliente
(v4_0014). Nenhuma env nova.

Constantes novas:
- `OP_STUDIO_COMPOSE = "squad_studio_compose"` em `llm_usage.py`, em `KNOWN_OPERATIONS`, com o
  propósito "Propor um squad no Estúdio" em `PURPOSE_BY_OPERATION`. O nome é estável (alimenta
  `llm_usage_events.operation` no `api-app`).
- Nome do schema de saída estruturada: `studio_propose`.

## 5. Regras de comportamento

### Compositor — modo

- **R1.** O modo vem do `squad` recebido: sem `squad` ou sem fases → `compor`; com fases e algum
  assento sem agente → `completar`; com fases e nenhum vago → `completo`.
- **R2.** `completo`: responde 200 com o squad como veio (assentos `assento-N` com os campos da
  tela, fases com os participantes convertidos), `resumo` "Não há assento vago para completar:
  o squad fica como está.", `entregavel` `{template: null, modulos: [], abas: [], motivo: "O
  entregável fica como está."}`, `baseadoEm: null`. Sem LLM e sem ler o banco.

### Compositor — acervo

- **R3.** O acervo é sempre o compartilhado (`LibraryScope.shared()`), qualquer que seja o
  `x-customer-id` (um squad senta agentes do acervo compartilhado; é onde o `PUT` resolve as
  referências). O cliente só decide quem paga (R12).
- **R4.** Ler o acervo numa unidade de trabalho que **fecha antes** da chamada à LLM. Nova porta
  `LibraryReader.composition_library(scope) -> ComposeLibrary` com:
  - `agents`: os candidatos de `cast_candidates` (ativos, visíveis, versão atual, um por slug
    com o do cliente antes do compartilhado), cada um com `slug`, `name`, `archetype`,
    `description`, `methods` (slugs do repertório em `expert_method.ordinal`) e `brings` (a
    união ordenada, sem repetir, do `gera` da versão atual de cada método). Nunca `persona`
    nem `model`: o que entra no prompt pode voltar em `motivo`, que chega ao cliente.
  - `components`: slugs de `list_componentes()` (nota 40).
  - `readouts`: cada caminho de `list_readouts()`, com `modules` = componentes do layout do
    próprio template (frente 39/40) seguidos dos componentes que os squads publicados que usam
    esse template mostram, sem repetir.
  - `squads`: squads ativos com versão publicada, nessa versão: `slug`, `name`, `description`,
    `template` (o `visual_artifact.path` do vínculo `readout_template`, o primeiro por path) e
    `phases` (`name`, `primitive` em `squad_phase.ordinal`). O que cada squad "mostra" é
    `layout_component_slugs(deliverable_layout)` e, se vazio, `deliverable_modules`.
  - `method_components`: a união do `gera` dos métodos ativos e visíveis (versão atual).
- **R5.** Acervo sem agente → 502 "acervo sem agentes", sem chamar a LLM.
- **R6.** Primitivas fixas no domínio do admin (o admin não importa `orchestration`):
  `frame-challenge` (inquiry, opening), `parallel-inquiry` (inquiry), `parallel-diverge`
  (divergence), `anonymous-peer-review` (critique), `converge-cluster` (convergence,
  synthesis), `converge-decision-matrix` (convergence), `synthesis` (synthesis). Arquétipos:
  `expert`, `thinking-lens`, `stakeholder`, `evaluator`, `synthesizer`.

### Compositor — pedido à LLM (`compor`)

- **R7.** System prompt em PT-BR com as regras, nesta ordem: começar pela decisão (cada assento
  muda a decisão, 3 a 6 assentos); o contexto escolhe o domínio; só slugs do acervo, reaproveitar
  antes de criar, lacuna declarada (`agente: null` + `novo{nome, descricao}`) vale mais que
  sentar alguém parecido; forma obrigatória do processo (abre lendo, passa por confronto ou
  convergência, a última fase é `synthesis` sem participantes, 3 a 7 fases tiradas dos verbos
  do pedido, cada uma com tarefa que cita a decisão); partir de um squad existente quando
  servir (`baseado_em`); o entregável só mostra o que o elenco traz ou o template mostra; uma
  aba por item pedido, na ordem; `motivo` de uma frase; responder só o JSON.
- **R8.** User prompt: os campos do bloco 1 que vieram preenchidos (rótulos "Decisão que o squad
  ajuda a tomar", "Objetivo maior", "O que precisa ser verdade ao final", "Contexto (domínio,
  situação, vocabulário)", "Descrição do squad"); se a tela trouxe agentes sentados, uma seção
  "Agentes que a pessoa já sentou (obrigatórios…)" com `- slug [arquétipo]: foco`; e o acervo
  em seções `### Agentes (slug — nome [arquétipo]: descrição · traz: componentes)`,
  `### Componentes do entregável`, `### Templates (caminho: componentes que mostra)`,
  `### Primitivas`, `### Squads que já existem`. Descrições cortadas em 220 caracteres com
  "…". O formato das linhas de agente e template é contrato com o gateway fake (R14).
- **R9.** Saída estruturada estrita (`studio_propose`: todas as propriedades obrigatórias,
  `additionalProperties: false`, opcionais como união com `null`): `resumo`,
  `baseado_em{squad, motivo}|null`, `assentos[{assento, foco, arquetipo, agente|null,
  novo{nome, descricao}|null, motivo}]`, `fases[{slug, nome, primitiva, participantes[],
  tarefa, motivo}]`, `entregavel{template|null, modulos[], abas[{nome, modulos[]}], motivo}`.
- **R10.** Leitura tolerante: campo ausente ou de tipo errado vira o default; item de lista que
  não é objeto é pulado. Resposta inutilizável não é erro: a conferência (R11) produz a forma
  obrigatória.

### Compositor — conferência (`compor`)

- **R11.** Assentos:
  - id do assento = slug (sem acento, `[^a-z0-9]+ → -`) de `assento`, senão de `foco`, senão
    `assento`; únicos com sufixo `-2`, `-3`…
  - agente desconhecido ou já sentado em outro assento → lacuna: `agente: null`, `novo` com o
    nome do modelo, senão o foco, senão o assento, e descrição do modelo, senão
    "Proposto para: <decisão>".
  - arquétipo: o do modelo se válido, senão o do agente, senão `expert`.
  - nenhum assento válido → três lacunas genéricas `assento-1..3` ("Lente N sobre: <decisão>").
  - agentes sentados pela tela: contam como conhecidos mesmo fora do acervo (nunca viram
    lacuna). Os que o modelo esqueceu voltam **no início**, na ordem da tela, com `motivo`
    "Já estava na mesa.", e entram como primeiros participantes de toda fase que não é a
    síntese.
- **R12.** Fases: primitiva desconhecida → `parallel-inquiry`; participantes só ids de assento
  existentes (comparados pelo slug); vazio → todos os assentos; na `synthesis`, sempre vazio;
  slug único a partir de `slug`/`nome`/`fase`; tarefa vazia → a decisão. O que vem depois da
  síntese sai; sem síntese, ela é acrescentada ("Síntese", "Fechar a decisão: …"); sem fase
  nenhuma, nascem "Leitura por lente" (`parallel-inquiry`, todos) e a síntese.
- **R13.** Entregável: template só se está em `readouts`. Um componente é aceito se está no
  catálogo **e** (algum agente sentado o traz **ou** o template o mostra **e** ele não está em
  `method_components`) — componente de método só entra pelo elenco. Sem módulo válido e com
  template, vale o que o template mostra e passa nessa regra. Abas ficam só com módulos
  aceitos, sem repetir; aba vazia sai; nome vazio → "Aba". Motivo vazio → "O que os métodos do
  elenco geram e o template mostra." ou "Nenhum método do elenco gera componente.".
  `baseadoEm` só se o slug está em `squads`, com o nome de lá. `resumo` vazio → "N
  especialista(s) do acervo, M novo(s), processo de K fases".
- **R14.** Custo: `usage_scope(tenant_id = x-customer-id ou o tenant do admin, user_id do sub,
  operation = squad_studio_compose)` e `call_context(user_name)`. Chamada pelo `CastAdvisor`
  (papel `AUTHORING`). Falha do provedor → log `studio_propose_failed` com o erro, 502 com a
  frase fixa (o erro do provedor pode citar endpoints e modelos).

### Compositor — `completar`

- **R15.** Caminho único com o `suggest-experts`: extrair de `SuggestCastUseCase` uma função
  `choose_cast(advisor, principal, scope, *, brief, seats, candidates, seated=(), process=(),
  failure, squad=None)` que usa o prompt e o schema `studio_cast` existentes, tira dos candidatos
  os agentes já sentados, chama a LLM uma vez (cobrada como `squad_studio_experts`, papel
  `AUTHORING`) e aplica `validate_choices` (slug desconhecido vira lacuna). O `suggest-experts`
  passa a mandar também os sentados e o processo do squad salvo.
- **R16.** O prompt do elenco ganha duas seções opcionais: "Assentos já ocupados pela pessoa
  (não mude e não repita esses agentes)" (`- assento N: slug — nome`) e "Fases do processo
  (fase [primitiva]: assentos)". Os vagos são numerados pela posição na tela.
- **R17.** Candidatos de `cast_candidates(LibraryScope.shared())`; vazio → 502 "acervo sem
  agentes" antes da LLM.
- **R18.** Resposta: assentos ocupados e fases voltam como vieram (`assento-N`); cada vago recebe
  o agente escolhido (arquétipo da tela, senão do agente se válido, senão `expert`) ou uma
  lacuna declarada — também quando o modelo não citou o assento ("O assistente não escolheu
  ninguém para este assento; a lacuna fica declarada."). Nenhum assento volta vago.
  `entregavel` vazio com "O entregável fica como está."; `resumo` "N assento(s)
  preenchido(s) com o acervo[, M lacuna(s)]; fases e assentos ocupados ficam como estão".
- **R19.** Os vagos da tela são os papéis do processo de origem que o rascunho não ocupa (o
  front calcula; processo autorado do zero não tem vago). O servidor só confia na posição.

### Processos

- **R20.** `GET /squad/v1/processes`: percorre a lista de squads compartilhados (todas as
  páginas), fica com os de status `published` e lê a ficha de cada um; um squad arquivado entre
  a lista e a ficha (404) é pulado, não erro. N+1 aceito pelo tamanho do acervo.

### Aba do cliente

- **R21.** `?agent=` em qualquer rota de `/squad/clients/{tenant}/layer*` → 422. O v4 não tem
  camada por agente; ignorar o parâmetro servia e **sobrescrevia** as diretrizes do próprio
  cliente na tela do agente. Implementar como dependência do router.
- **R22.** Squads que o cliente roda: ativos, com audiência "Geral" (`all_clients`) ou que
  inclui o tenant, e com versão atual publicada (ficha lida no acervo compartilhado). Squad
  "Interno" ou sem linha de audiência não é do cliente. Ordem por slug.
- **R23.** Agentes e dossiês são lidos primeiro no acervo do cliente e depois no compartilhado
  (o do cliente vence no slug); dossiê de outro cliente nunca é lido.
- **R24.** `resumo`: `diretrizes`/`documentos` da camada do cliente; por squad, a camada
  `(tenant, squad)`; agentes sentados em ordem de squad e assento, cada um uma vez, com os
  squads em que senta, nome (o do agente, senão o slug) e `papel = role_label(arquétipo)` (do
  agente, senão do assento). `diretrizes` do agente é sempre `false`.
- **R25.** Fatias que um assento lê (como o motor faz no `session_catalog`): vínculo do agente
  com fatias escolhidas dá essas fatias com o `purpose`; vínculo sem fatias, ou o dossiê do
  próprio assento, dá o dossiê inteiro (por `ordinal`, `filename`). Dossiê invisível/arquivado
  ou fatia escolhida que o dossiê não tem mais ficam de fora. `acervo` lista cada fatia uma vez
  (ordem por dossiê e arquivo), com todos os leitores na ordem em que aparecem, e o primeiro
  `purpose` não vazio. `ref = "<dossie>/<arquivo>"`.
- **R26.** `acervo/{dossie}/{arquivo}`: o `body` da fatia de mesmo `filename` na versão atual do
  dossiê visível; senão `markdown: null`. `complemento: null`, `blocoDoAgente: ""` (o v4 ainda
  não guarda complemento por fatia).
- **R27.** `preview`: o bloco do cliente **exatamente** como o motor injeta num squad que
  personaliza, teto incluído (`DEFAULT_MAX_CHARS`). O formato é do motor: nova porta no admin
  `ClientPreviewRenderer.render(client, squad|None) -> str`, implementada na raiz de composição
  (`ClientPreviewBridge` em `app/bootstrap/client_layer_bridge.py`) com `_references` +
  `client_reference_block`. O admin não importa `orchestration`. Com `?squad=`, soma a camada do
  squad para o cliente.

### Texto do dossiê

- **R28.** `ExtractFileText` (caso de uso novo no módulo `dossiers`): `require_mjv_admin`; tipo
  por `AttachmentType.detect(filename, content-type)`; `Content-Length` declarado acima do limite
  → 413 sem ler o corpo; lê a cabeça, vazia → 422; `sniff` (assinatura dos primeiros bytes,
  PPTX e XLSX são `PK\x03\x04` como DOCX) → 415 se não bate; grava num arquivo temporário
  contando bytes (413 ao passar do limite), extrai, apaga o temporário sempre; erro do extrator
  → 422 "não conseguimos ler este arquivo"; texto vazio → 422 "não encontramos texto neste
  arquivo". Devolve o texto com `strip`. Não toca no bucket nem agenda ingestão: funciona onde
  o storage de anexos não está configurado.
- **R29.** `AttachmentType` ganha `PPTX` e `XLSX` (mime OOXML e sufixos `.pptx`, `.xlsx`); a
  mensagem de 415 passa a citar os seis formatos. O upload de anexo da home passa a aceitar os
  dois também (mesmo extrator).
- **R30.** PPTX e XLSX com a biblioteca padrão (`zipfile` + `xml.etree`), sem dependência nova:
  pacote que infla acima de 200 MiB é recusado antes de ler qualquer parte. PPTX: uma seção
  `## Slide N` por `ppt/slides/slideN.xml` em ordem numérica, um parágrafo (`a:p`) por linha.
  XLSX: uma seção `## <nome da planilha>` por planilha (resolvida pelo `workbook.xml.rels`, alvo
  relativo a `xl/` ou absoluto), uma linha por `row` com as células não vazias unidas por
  ` | `; strings compartilhadas e `inlineStr` resolvidas. Pacote quebrado → `ExtractionError`
  (só o tipo do erro no log). O formato `## Slide N` é o mesmo do `api-app` (nota 46).

### Gateway fake

- **R31.** O fake responde `studio_propose` de forma determinística, lendo o user prompt: os
  três primeiros agentes da seção `### Agentes` em assentos "Lente 1..3", fases `leitura`
  (`parallel-inquiry`), `decisao` (`converge-decision-matrix`) e `sintese`; template = o
  primeiro de `### Templates`; módulos = o que os três trazem mais o que o template mostra,
  numa aba "Entregável". A proposta passa na própria conferência. O `completar` já é atendido
  pelo `_cast` do fake, que precisa tolerar as seções novas do prompt do elenco (R16).

## 6. Decisões de arquitetura a registrar

Em `apps/api-ai-squad/docs/decisions.md`:

- **Compositor do Studio no v4.** `POST /squad/studio/propose` na camada compat, só
  `mjv-admin`; acervo do `ai_crew` numa unidade de trabalho fechada antes da LLM; prompt com as
  regras da skill `create-squad`; saída estruturada estrita `studio_propose`, leitura tolerante
  e conferência no domínio do admin (`domain/composition.py`, puro); nada gravado; 502 sem
  agente e com frase fixa na falha do modelo; papel `AUTHORING`, operação
  `squad_studio_compose`. Desvio do motor antigo: sem `origem` dos módulos no banco, a regra
  "módulo de método só pelo elenco, do orquestrador e do sistema só se o template mostra"
  vira "componente gerado pelo elenco, ou mostrado pelo template e não gerado por método
  nenhum" (`gera` como origem). Não existe o 503 de acervo ilegível. Sem migration nem env.
- **O compositor recebe o squad da tela e tem três modos.** `compor` mantém os sentados (nunca
  troca por lacuna, mesmo fora do acervo); `completar` é o mesmo caminho do `suggest-experts`
  (`choose_cast`, cobrado como `squad_studio_experts`) e só mexe nos vagos; `completo` não chama
  nada. Sem `squad`, a resposta é a de antes, chave por chave (sem `modo`). Os candidatos são do
  acervo compartilhado nos dois casos de uso (D-9).
- **Ficha dos processos numa chamada.** `GET /squad/v1/processes` no formato da ficha v3,
  só publicados, para a loja e a lista de processos saírem do banco.
- **Aba do cliente lê no v4.** `resumo`, `preview`, `acervo` na camada compat; o preview usa o
  formatador do motor por uma porta adaptada na raiz de composição; `?agent=` é 422 até existir
  camada por agente; `complemento` e `blocoDoAgente` vazios até existir complemento por fatia.
- **Texto do dossiê extraído no servidor.** `POST /squad/v1/rag/extract-text`, sem gravar,
  fora do limite de corpo, limite do anexo; PPTX/XLSX pela biblioteca padrão com teto de
  descompactação. A fatia segue sendo texto (`dossier_slice_version.body`), gravada pelo `PUT`.

Em `docs/vault/10-entidades/compositor.md` e `camada-do-cliente.md` o comportamento já está
descrito do ponto de vista do produto.

## 7. Critérios de aceite

Compositor (domínio):
- [ ] O prompt leva os campos preenchidos do bloco 1 e o acervo; campo vazio não aparece.
- [ ] O system prompt tem as regras do `create-squad`; o schema é estrito e se chama `studio_propose`.
- [ ] `slugify` tira acento e símbolo.
- [ ] Parse tolera campo ausente/de tipo errado; parse de nada é proposta vazia.
- [ ] Proposta válida mantém as escolhas; agente desconhecido ou repetido vira lacuna.
- [ ] Arquétipo desconhecido cai no do agente e depois em `expert`.
- [ ] Sem assento → três lacunas genéricas.
- [ ] Primitiva desconhecida → `parallel-inquiry`; síntese sem participantes; o que vem depois
  dela sai; sem síntese, ela é acrescentada; sem fases nascem leitura e síntese.
- [ ] Módulo só do catálogo e alcançável; template desconhecido cai; escolha vazia usa o template.
- [ ] Componente de método exige o elenco mesmo que o template o mostre.
- [ ] `baseadoEm` só com squad existente; resumo padrão quando vazio.

Compositor (modos):
- [ ] O modo sai da tela (sem squad/sem fases, vago, nenhum vago).
- [ ] O pedido do elenco numera os vagos pela posição.
- [ ] `completar` muda só os vagos; lacuna declarada é mantida; vago não citado vira lacuna.
- [ ] `completo` devolve o squad sem chamar a LLM nem ler o banco.
- [ ] `compor` diz ao modelo quem está sentado; põe de volta o sentado esquecido (primeiro, em
  toda fase menos a síntese); mantém o assento que o modelo deu ao sentado.

Compositor (caso de uso e rota):
- [ ] Dado um cliente no `x-customer-id`, o acervo lido é o compartilhado; o custo vai ao cliente
  com `squad_studio_compose`; sem cliente, ao tenant do admin.
- [ ] `completar` é cobrado como `squad_studio_experts`; `completar` sem agentes → 502 antes da LLM.
- [ ] Só `mjv-admin` em todos os modos (403 member, 401 sem token).
- [ ] Sem agente → 502 antes do modelo; falha do modelo → 502 com frase fixa.
- [ ] A resposta tem o contrato do Studio e nunca nomeia o provedor.
- [ ] Sem decisão, com chave desconhecida, ou com participante fora dos assentos → 422.
- [ ] Sem `squad`, a resposta não tem `modo`; com `squad` em `compor`, tem `"modo": "compor"`.
- [ ] `suggest-experts`: o agente sentado e o processo vão ao prompt, e o sentado não é
  candidato ao vago.
- [ ] Ponta a ponta: criar do zero → propor → gravar pelo `PUT` → publicar; um banco recém
  migrado propõe um template com os componentes dele.
- [ ] Fake: a proposta do fake passa na conferência; o fake completa o squad da tela.

Processos:
- [ ] Dados `alfa` e `beta` publicados, um rascunho e um arquivado, quando `GET /squad/v1/processes`,
  então `[alfa, beta]`, todos `published`, com `phases` e `members`; member → 403; sem token → 401.

Aba do cliente:
- [ ] Cliente roda squad Geral ou associado, nunca Interno nem sem audiência.
- [ ] Fatia escolhida leva o `purpose`; vínculo sem fatias dá o dossiê inteiro; dossiê do
  assento soma sem repetir; dossiê invisível ou fatia removida fica de fora.
- [ ] O acervo lista cada fatia uma vez, com todos os leitores em ordem.
- [ ] O resumo conta as camadas e lista o elenco uma vez.
- [ ] O acervo lê dossiês próprios e compartilhados, nunca de outro cliente.
- [ ] Documento do acervo devolve o texto atual ou `null` quando saiu.
- [ ] O preview junta a camada do cliente e a do squad; `catalogo` vazio.
- [ ] `?agent=` → 422 nas rotas da camada (inclusive `GET /layer` e `PUT diretrizes`).
- [ ] Só `mjv-admin`.

Texto do dossiê:
- [ ] PPTX devolve `{filename, text}` e não grava nada nem agenda ingestão.
- [ ] Member → 403; arquivo de 7 MiB passa (fora do limite de corpo).
- [ ] `.ods` → 415; `.pdf` que não começa com `%PDF-` → 415; vazio → 422; acima do limite,
  declarado ou contado → 413; ilegível ou sem texto → 422.
- [ ] Extrator: PPTX slide a slide em ordem; XLSX planilha a planilha em linhas; pacote Office
  quebrado → `ExtractionError`; os casos antigos (PDF de várias páginas, DOCX com tabela, TXT
  cp1252, PDF com senha vazia, arquivo corrompido) continuam.

Script:
- [ ] `python -m scripts.ingest_ai_crew_dossiers` (dry run) e `--apply` rodam sem `TypeError`.

## 8. Deploy e operação

- Sem migration, sem env nova, sem dependência nova (PPTX/XLSX pela biblioteca padrão).
- Ordem: a nota 40 (catálogo de componentes e `layout_component_slugs`) antes do compositor;
  a frente do layout do template (39/40) antes de o compositor oferecer os componentes do
  próprio template. Sem ela, o template mostra só o que os squads publicados mostram.
- `ATTACHMENT_MAX_BYTES` (default 50 MiB) vale também para o `extract-text`. O gateway precisa
  repassar `POST /squad/v1/rag/extract-text` ao motor com o corpo cru (como o upload de anexo).
- Com `LLM_PROVIDER=fake` o Studio compõe offline (R31).
- `scripts/ingest_ai_crew_dossiers.py`: montar o `IngestDocument` com `storage=None`,
  `extractor=LibraryTextExtractor()` e um `summarizer` que levanta erro se chamado (as fatias
  já são Markdown: sem original guardado e sem resumo). Uso: `python -m
  scripts.ingest_ai_crew_dossiers` (dry run) e `--apply`.

## 9. Fora do escopo

- Complemento do cliente por fatia (`PUT/DELETE …/acervo/{dossie}/{arquivo}/complemento`) e o
  `blocoDoAgente`.
- Camada por agente (`?agent=`).
- Busca na web da camada, comportamentos por squad, anexos do cliente (mapa 00).
- Gravar a proposta: o Studio aplica no rascunho e grava pelo `PUT` do painel.
- A extração de documentos do espaço de trabalho no `api-app` (nota 46).
