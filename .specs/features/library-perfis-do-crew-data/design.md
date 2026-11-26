# Perfis da biblioteca vindos do crew_data — Design

**Spec:** `.specs/features/library-perfis-do-crew-data/spec.md`
**Decisões do usuário:** `context.md` (D-1 a D-4)
**Status:** Implementado — 2 divergências registradas no `SUMMARY.md`

---

## Architecture Overview

A aba **Perfis** deixa de ler `GET /squad/catalog/experts` (tabela `crew.experts`, seed do
mock) e passa a ler uma rota nova, `GET /squad/catalog/profiles`, que compõe **duas
fontes**: o corpus, pela porta `corpus_source` (única a decidir `CREW_CORPUS_SOURCE`), e a
vitrine — `crew.experts` — só para os campos de apresentação que o corpus não tem (D-3).

A composição é **do servidor**. O front não faz duas chamadas nem junta nada: recebe o tipo
`Expert` já pronto, como recebe hoje.

```mermaid
graph TD
    UI["ExpertsExplorer<br/>(aba Perfis)"] -->|GET /squad/catalog/profiles| R[routes/catalog.py]
    R --> CP[catalog_profiles.py<br/>composição + mapa de ícones]
    CP -->|perfis + instrumentos| CS[corpus_source<br/>PORTA]
    CP -.->|campos de vitrine<br/>best-effort em modo files| SC[store_catalog.py]
    CS -->|CREW_CORPUS_SOURCE=db| STC["store_corpus<br/>crew_agents / crew_agent_methods / crew_methods"]
    CS -->|CREW_CORPUS_SOURCE=files| CF["corpus_files<br/>crew_data/library/agents/*.md"]
    SC --> T["tabela crew.experts<br/>(seed do mock — intocada)"]

    UI2["SquadsExplorer / Canvas / Triagem"] -->|GET /squad/catalog/experts<br/>INTOCADO| R2[routes/catalog.py]
    R2 --> SC
```

O ponto de corte é deliberado: **nada** no caminho `experts` muda. Times, Canvas e Triagem
continuam resolvendo membros pelos 48 do seed, e os 12 squads "preview" não perdem membros
(D-1).

---

## Code Reuse Analysis

### Componentes existentes aproveitados

| Componente | Local | Como usar |
|---|---|---|
| Porta do corpus | `src/corpus_source.py` | Estender com `list_agent_profiles()` e registrar em `FUNCOES` — o `test_corpus_contract` passa a exigir a função nos dois adaptadores |
| Parser de agente | `src/corpus/parser.py::parse_agent` | Já devolve `(AgentDoc, [AgentMethodBinding], [AgentDossierBinding], [AgentTension])` — o adaptador de arquivo não reparseia nada |
| Parser de método | `src/corpus/parser.py::parse_method` | Nome e tipo do método no modo `files` |
| Guarda de 503 | `src/routes/_guard.py::guard` | Banco fora vira 503 na parte de vitrine (modo `db`) |
| Serialização camelCase | `src/store_catalog.py::_expert_dict` | Mesma convenção de shape e de omissão de campo ausente |
| Ícones das skills | `src/catalog_seed.py` | 36 dos 42 métodos já têm `SkillIconKey` atribuído — copiados uma vez para o mapa novo |
| Avatar DiceBear | `apps/web/.../lib/expert-avatar.ts` | Fallback já existente para perfil sem `avatarUrl` |
| Hook de leitura | `apps/web/src/hooks/use-fetch.ts` | Mesma dedup por chave que o `use-squad-catalog` usa (evita request duplicado sob StrictMode) |
| Dialog de perfil | `.../library/ExpertFormDialog.tsx` | `onDelete` já é opcional e o botão só renderiza quando presente (linha 166) — esconder Excluir não exige mudar o componente |

### Pontos de integração

| Sistema | Método |
|---|---|
| `crew_agents` + `crew_agent_methods` + `crew_methods` | Leitura via `store_corpus`, colunas seguras apenas |
| `crew_data/library/agents/*.md` | Leitura via `corpus_files` quando `CREW_CORPUS_SOURCE=files` |
| `crew.experts` (vitrine) | Leitura via `store_catalog.list_experts()`, indexada por id |
| `GET /squad/catalog/experts` | **Nenhuma** — permanece byte a byte como está |

### Concerns que o design mitiga

`/squad/*` é publicado pelo ALB sem auth. `crew_agents.model` e `crew_agents.persona` estão
no mesmo ORM que a rota nova vai ler. Mitigação **estrutural**, não por disciplina: o
`AgentProfile` que atravessa a porta **não tem os campos**, então nem um `.model_dump()`
acidental os alcança — mesma técnica que `engine.models.Agent` usa para `model`
(documentada em `store_corpus.load_agent`). Ver LPCD-12/13/14.

---

## Components

### `AgentProfile` / `AgentProfileMethod` (DTO da porta)

- **Purpose**: representar um agente do corpus **sem nada sensível**, no formato que os
  dois adaptadores devem produzir.
- **Location**: `apps/api-ai-squad/src/corpus_contract.py`
- **Por que aqui**: é exatamente o que o módulo existe para hospedar — tipo compartilhado
  pelas duas origens, sem uma depender da outra.
- **Interfaces**:
  ```python
  class AgentProfileMethod(BaseModel):
      slug: str
      name: str
      purpose: str = ""      # coluna "Para que serve" do vínculo
      modes: list[str] = []

  class AgentProfile(BaseModel):
      slug: str
      name: str
      archetype: str                    # expert|thinking-lens|stakeholder|evaluator|synthesizer
      description: str = ""
      methods: list[AgentProfileMethod] = []
  ```
- **Ausências deliberadas**: `persona`, `model`, `source_path`, `content_hash`. Comentário
  no código no mesmo tom do que já existe em `store_corpus.load_agent`.
- **Reusa**: `_CorpusModel` / `BaseModel` como as demais entidades do corpus.

### `store_corpus.list_agent_profiles()` (adaptador banco)

- **Purpose**: todos os agentes do corpus + seus métodos vinculados, em uma leitura.
- **Location**: `apps/api-ai-squad/src/store_corpus.py`
- **Interfaces**: `async def list_agent_profiles() -> list[AgentProfile]`, com o par
  `fetch_agent_profiles(s)` na sessão recebida — mesmo padrão `fetch_*`/`load_*` do módulo.
- **Query**: `select(CrewAgentORM.slug, .name, .archetype, .description)` — colunas
  **explícitas**, nunca a entidade inteira; e `select(CrewAgentMethodORM, CrewMethodORM.name)`
  com `join` em `crew_methods`, ordenado por `(agent_slug, ordinal)`.
- **Dependências**: `db.read` (blindagem de cancelamento por `asyncio.shield`).
- **Reusa**: `_jarr` para `modes` (JSON em Text).

### `corpus_files.list_agent_profiles()` (adaptador arquivo)

- **Purpose**: o mesmo, lendo `crew_data/library/agents/*.md`.
- **Location**: `apps/api-ai-squad/src/corpus_files.py`
- **Interfaces**: `def list_agent_profiles() -> list[AgentProfile]` (síncrona — a porta a
  põe em `asyncio.to_thread`, como as demais).
- **Como**: varre a pasta em ordem de `sorted(os.listdir(...))`, ignora `INDEX.md`, chama
  `parse_agent` e descarta `AgentDoc.persona`/`.model` na conversão. O `name` do método vem
  de `parse_method(<methods_dir>/<slug>.md).name`; método inexistente é **omitido e
  logado** (no modo banco a FK `RESTRICT` já impede o estado — LPCD edge case).
- **Dependências**: `config.CREW_SKILL_DIR`; pasta ausente → `CorpusError`, como
  `list_squads` já faz.

### `corpus_source.list_agent_profiles()` (porta)

- **Purpose**: ponto único de decisão da origem.
- **Location**: `apps/api-ai-squad/src/corpus_source.py`
- **Interfaces**: `async def list_agent_profiles() -> list[AgentProfile]`
- **Obrigatório**: adicionar `"list_agent_profiles"` à constante `FUNCOES`. É o que faz o
  `test_corpus_contract` provar que os dois adaptadores expõem a mesma superfície.

### `catalog_profiles.py` (composição + apresentação)

- **Purpose**: transformar `AgentProfile` no `Expert` do front, mesclando a vitrine e
  resolvendo ícones.
- **Location**: `apps/api-ai-squad/src/catalog_profiles.py` (novo)
- **Interfaces**: `async def list_profiles() -> list[dict]`
- **Algoritmo**:
  1. `perfis = await corpus_source.list_agent_profiles()`
  2. `vitrine = {e["id"]: e for e in await store_catalog.list_experts()}` (ver Erros)
  3. para cada perfil, montar o `Expert` conforme a tabela de mapeamento abaixo
- **Dependências**: `corpus_source`, `store_catalog`, `config.CORPUS_SOURCE`
- **Reusa**: convenção de camelCase e de omissão de opcional do `store_catalog._expert_dict`

### `GET /squad/catalog/profiles` (rota)

- **Purpose**: superfície HTTP.
- **Location**: `apps/api-ai-squad/src/routes/catalog.py`
- **Interfaces**: `async def list_profiles()` → `list[Expert]`
- **Público** (sem identidade), como as demais rotas de catálogo.
- **Rodapé de aviso** no arquivo, no mesmo tom do de `routes/squads.py`: não adicionar campo
  aqui sem revisar `tests/test_nao_vaza_llm.py`.

### `use-library-profiles.ts` (hook do front)

- **Purpose**: carregar os perfis para a biblioteca.
- **Location**: `apps/web/src/features/aira-squad/lib/use-library-profiles.ts` (novo)
- **Interfaces**: `useLibraryProfiles(): { profiles: Expert[]; loading: boolean; error: Error | null }`
- **Por que hook próprio e não um 5º fetch no `SquadCatalogProvider`**: o `loading` do
  provider é tudo-ou-nada e ele monta no Canvas e na Triagem. Um 5º endpoint ali atrasaria
  o boot do Canvas por um dado que só a biblioteca usa.
- **Reusa**: `useFetch` (dedup por chave — o mesmo motivo documentado no
  `use-squad-catalog.tsx` para não usar `useEffect` cru).

### `LibraryView.tsx` (integração)

- **Purpose**: usar a coleção nova só na aba Perfis.
- **Mudanças**:
  - estado novo `profiles: Expert[]`, semeado do hook com o mesmo `seededRef` que já semeia
    `experts` (uma vez, após carregar)
  - `<ExpertsExplorer experts={profiles} …/>` — **nenhuma prop nova**; o filtro por
    `kind ?? "expert"` que ele já faz continua valendo
  - `<SquadsExplorer experts={experts} …/>` — inalterado
  - `handleSaveExpert` (criação) empurra o perfil novo para **as duas** coleções: em
    `profiles` para aparecer na aba, em `experts` para o time em que ele foi marcado
    conseguir resolvê-lo (LPCD-15)
  - `onDelete` do dialog vira `editingExpert && isCustom(editingExpert.id) ? handleDeleteExpert : undefined`

---

## Data Models

### Mapeamento `AgentProfile` (+ vitrine) → `Expert`

| Campo do `Expert` | Origem | Fallback quando não há vitrine |
|---|---|---|
| `id` | `AgentProfile.slug` | — |
| `name` | corpus | — |
| `description` | corpus | — |
| `archetype` | corpus | — |
| `kind` | `"stakeholder"` se `archetype == "stakeholder"`, senão `"expert"` | — |
| `skills` | `AgentProfile.methods` (ver abaixo) | — |
| `role` | vitrine | **rótulo do arquétipo** ("Especialista", "Stakeholder", "Lente de pensamento", "Avaliador", "Sintetizador") |
| `traits` | vitrine | `[]` |
| `group` | vitrine | omitido |
| `avatarUrl` | vitrine | omitido → o front cai no DiceBear |
| `sexo` | vitrine | `"Feminino"` se `hash(slug)` par, senão `"Masculino"` |
| `idade` | vitrine | `35` |
| `tone` | vitrine | `TONES[hash(slug) % 6]` |
| `recipeRole` | vitrine | omitido |
| `knowledgeIds` | vitrine | omitido |

`role` **não** cai em string vazia de propósito: `SkillView` monta a prosa com
`expert.role.toLowerCase()` e "no contexto de ." é pior que o rótulo do arquétipo. Atende
LPCD-03 ("sem campo obrigatório vazio").

O hash de `sexo`/`tone` reproduz o `hashString` do `LibraryView` — o avatar de fallback fica
estável e determinístico por slug, como já é para os experts criados pelo usuário.

### Mapeamento `AgentProfileMethod` → `ExpertSkill`

| Campo | Origem |
|---|---|
| `id` | `method.slug` |
| `name` | `crew_methods.name` |
| `description` | `purpose` do vínculo (a coluna "Para que serve" da tabela do agente) |
| `icon` | `METHOD_ICONS[slug]`, senão `"analysis"` |
| `airaNative` | omitido |
| `files` / `folders` | `[]` / `[]` — o corpus não tem o conceito de anexo da skill; a árvore do explorer trata nó sem filhos naturalmente |

### `METHOD_ICONS`

Mapa explícito de 42 entradas em `catalog_profiles.py`, **não** derivado de
`catalog_seed.py` em runtime — o seed é a fonte que esta feature está tirando do caminho, e
uma dependência viva o manteria vivo para sempre. As 36 atribuições existentes são copiadas
uma vez, resolvidas por **maioria** quando o mesmo slug de método aparece com ícones
diferentes em experts distintos do seed (4 dos 36 têm mais de um valor: `business-model-canvas`
[`market` 6× vs `finance` 1×], `customer-experience-map` [`observation` 2× vs `empathy` 1×],
`iceberg-model` [`analysis` 3× vs `systems` 2×], `technology-impact-assessment` [`tech` 4× vs
`systems` 1×] — venceu o mais frequente nos quatro casos).

⚠ Medição corrigida durante a implementação: a contagem inicial deste documento (feita por
regex sobre o texto de `catalog_seed.py`) errou o pareamento id→ícone quando um `id` de
EXPERT (sem campo `icon` próprio) ficava colado ao primeiro ícone de dentro do seu array de
skills. Reimportando o módulo como dado Python (`import catalog_seed`) e iterando
`expert["skills"]` — em vez de regex sobre o texto — a contagem real bate com a original: 36
métodos com ícone existente, 6 sem. Mas dois dos seis novos abaixo mudaram por causa da
correção: o "irmão" que cada um cita realmente usa o ícone que segue, não o que a versão
anterior deste documento presumia.

| Método | Ícone | Por quê |
|---|---|---|
| `affinity-diagram` | `organize` | agrupa material bruto |
| `backcasting` | `scenarios` | parte de um futuro e volta |
| `balancing-feedback-loop` | `patterns` | par do `reinforcing-feedback-loop`, que usa `patterns` (não `systems` — corrigido) |
| `design-fiction` | `vision` | artefato de futuro especulativo |
| `experience-map` | `observation` | irmão do `customer-experience-map`, cujo ícone majoritário é `observation` (não `empathy` — corrigido) |
| `sensorial-brainstorming` | `brainstorm` | variação do `brainstorming` |

Todas as seis chaves já existem em `SkillIconKey` — nenhum ícone novo no front.

---

## Números que o design assume (medidos em 2026-07-31)

| Fato | Valor |
|---|---|
| Agentes no corpus | 22 (`INDEX.md` fora) |
| Arquétipo `stakeholder` | 7 |
| Agentes **sem** método vinculado | 5 — `cliente-usuario`, `diretor-financeiro`, `lider-de-operacoes`, `parceiro-comercial`, `regulador-compliance` (`methods:` ausente no frontmatter) |
| Vínculos agente→método | 100, em 17 agentes |
| Métodos distintos vinculados | 42 |
| Perfis sem entrada na vitrine | os **mesmos 5** acima — também são os 5 sem `.webp` de avatar |

Os 5 perfis novos são, portanto, o pior caso do design de uma vez: sem vitrine, sem avatar e
sem habilidade. Precisam renderizar bem — é o teste de LPCD-03.

---

## Error Handling Strategy

| Cenário | Tratamento | Impacto no usuário |
|---|---|---|
| Corpus indisponível (banco fora, modo `db`) | `_guard` → **503** | Estado de erro do provider; sem fallback para o seed (LPCD-05) |
| Corpus vazio (sem ingestão) | `200` com `[]` | Lista vazia com mensagem — não cai no seed |
| Pasta `crew_data/` ausente (modo `files`) | `CorpusError` → 500 barulhento | Erro explícito; nada de degradar em silêncio |
| **Vitrine indisponível, modo `files`** | Perfis retornam **sem** os campos de vitrine + `WARNING` no log | Sem avatar oficial e sem traits; é o modo de iteração local sem Postgres, e derrubá-lo mataria o propósito da flag |
| **Vitrine indisponível, modo `db`** | `_guard` → **503** | Em produção o corpus e a vitrine moram no mesmo banco: se um caiu, o outro caiu |
| Método vinculado inexistente (modo `files`) | Habilidade omitida + `WARNING` | Perfil aparece com uma habilidade a menos |
| `archetype` desconhecido | Classificado como expert + `WARNING` | Perfil aparece na aba Experts (LPCD-08) |

A linha em negrito é a única concessão à regra "nunca degradar em silêncio", e ela é
**condicionada ao modo `files`** — que não existe em produção. Degrada apresentação, nunca
conteúdo, e é logada. Se preferir 503 uniforme, é uma linha a menos no código.

---

## Tech Decisions

| Decisão | Escolha | Racional |
|---|---|---|
| Rota nova × alterar `/catalog/experts` | Rota nova | D-1: `experts` alimenta Times/Canvas/Triagem; trocá-lo apagaria os membros dos 12 squads "preview" em silêncio (o `expertsOf` filtra membro não resolvido) |
| DTO próprio × reusar `engine.models.Agent` | DTO próprio (`AgentProfile`) | `Agent` carrega `persona`. Um `.model_dump()` numa rota pública publicaria o system prompt |
| Composição no servidor × no front | Servidor | O front receberia dois shapes e teria de juntar; e a regra de fallback ficaria duplicada nos testes dos dois lados |
| `METHOD_ICONS` explícito × derivado do seed | Explícito | Derivar manteria `catalog_seed.py` vivo como dependência de runtime justamente da feature que o aposenta |
| Hook próprio × 5º fetch no provider | Hook próprio | O `loading` do provider é tudo-ou-nada e ele monta no Canvas; a biblioteca não deve atrasar o boot do Canvas |
| Excluir perfil do corpus | **Botão escondido** para perfis do corpus | Excluir em memória algo que volta no reload é mentira de UI. Alternativa (deixar sumir na sessão) foi descartada; editar segue como hoje, porque já era em memória para os 48 do seed e mudar isso seria regressão de escopo |
| Corpo real do método na `SkillView` | **Fora de escopo** | `crew_methods.body` existe e substituiria o markdown fabricado do `buildSkillMarkdown`, mas é onda de UI própria; anotar como dívida |

---

## Verificação (como cada requisito se prova)

| ID | Prova |
|---|---|
| LPCD-01 | Teste de rota: 22 itens; contém `cliente-usuario`; não contém `especialista-de-governanca-de-portfolio` |
| LPCD-02 | Teste de composição: `design-thinker` sai com `avatarUrl` e `traits` da vitrine e `description` do corpus |
| LPCD-03 | Teste de composição: `cliente-usuario` sai sem `avatarUrl`, com `role` = rótulo do arquétipo e `skills: []` |
| LPCD-04 | Teste com `CREW_CORPUS_SOURCE=files` sobre um `crew_data` temporário com um agente a mais |
| LPCD-05 | Teste: `OperationalError` no corpus → 503, e o corpo não traz nenhum expert do seed |
| LPCD-06/07/08 | Teste parametrizado por arquétipo → `kind` esperado; arquétipo inválido → `expert` |
| LPCD-09 | Teste: `design-thinker` sai com 11 habilidades na ordem do `ordinal` |
| LPCD-10/11 | Teste: os 42 slugs têm entrada em `METHOD_ICONS`; slug desconhecido → `analysis` |
| LPCD-12/13/14 | `tests/test_nao_vaza_llm.py`: rota nova na fixture parametrizada `db`/`files`; asserção **estrutural** (ausência das chaves `model`/`persona`/`sourcePath`/`contentHash` em qualquer nível) além do grep de `PISTAS` — substring sozinha não pegaria o valor `haiku` |
| LPCD-15 | Teste do `LibraryView`: criar stakeholder e vê-lo na aba Stakeholders; e um squad que o inclui continua resolvendo-o |
| LPCD-16 | Teste do `LibraryView`: aba Times com a mesma contagem de membros por squad de antes |

---

## Arquivos tocados

**`apps/api-ai-squad`** — `src/corpus_contract.py`, `src/store_corpus.py`,
`src/corpus_files.py`, `src/corpus_source.py`, `src/catalog_profiles.py` (novo),
`src/routes/catalog.py`, `tests/test_nao_vaza_llm.py`, testes novos.

**`apps/web`** — `src/features/aira-squad/lib/squad-catalog.ts`,
`src/features/aira-squad/lib/use-library-profiles.ts` (novo),
`src/features/aira-squad/LibraryView.tsx`, testes.

**Intocados de propósito**: `src/catalog_seed.py`, `src/store_catalog.py`, a rota
`/catalog/experts`, `use-squad-catalog.tsx`, `ExpertsExplorer.tsx`,
`ExpertFormDialog.tsx`, `SquadsExplorer.tsx`.
