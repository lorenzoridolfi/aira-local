# Engenharia Reversa — Backend Aira

> **Escopo:** inferir, a partir dos mocks e componentes do `new-ux-ui`, o contrato de dados, as regras de geração, os limites observáveis e os gaps do backend atual, para alimentar o planejamento da arquitetura de backend do MVP.
>
> **Fontes analisadas:** `src/mocks/*`, `src/features/{research,review,users,synthetic-users,audience,workspaces}/*`, `src/providers/ReviewContext.tsx`, `src/schemas/*`, `backend/{services,routes,schemas.py,templates/*.md}`, `docs/deep-research/*.md`.
>
> **Última atualização:** 2026-04-24.
>
> **Banner 2026-04-24:** este doc foi revisado pontualmente para refletir o estado atual do workspace — ver diffs marcados com 🔁. Para contratos HTTP enxutos, ver [`routes-map.md`](routes-map.md). Para schemas canônicos e divergências, ver [`schemas.md`](schemas.md). Para fluxos ponta-a-ponta FE→BE, ver [`flows.md`](flows.md). Para decisões abertas, ver [`decisoes-pendentes.md`](decisoes-pendentes.md) e [`plano-estrategico-backend.md`](plano-estrategico-backend.md) (várias decisões já têm proposta resolvida no estratégico).
>
> **Mudanças recentes (2026-04-21 → 2026-04-24):**
> - 🔁 Rotas aninhadas por fluxo: `/personas/briefing` + `/personas/selecao` (criação) e `/quali/setup` + `/quali/forms` + `/quali/research` (execução de pesquisa). A rota operativa entre setup e research é **`/quali/forms`** (guard `RequirePhase phase="audience"` em `App.tsx:50-52`); `/quali/audience` **não** é rota ativa — foi substituída por `/quali/forms`. Redirects de compat em `App.tsx:58-66`: `/home-personas`, `/home-quali`, `/briefing`, `/audience`, `/quali/audience`, `/research` apontam para as rotas atuais.
> - Nova fase `audience` entre `personas` e `interviews` (`ReviewContext.tsx:12-17`). Ordem atual: `attributes → processing → personas → audience → interviews`.
> - `ReviewState` ganhou `name`, `contextoProduto`, `template`, `contextFileNames`, `groupObjectives[]` (**array de 1 no MVP single-group**; forward-compat para multi-grupo), `questionnaireBlocks[]` (persistido no contexto, com `scope` = groupId) e `returnTo`. `ReviewGroup` ganhou `tags[]`.
> - **Escopo do MVP quali: single-group.** A pesquisa quali opera sobre exatamente **um** grupo por execução e **não cria grupos**; o grupo é escolhido entre os já gerados na jornada Personas. Estruturas `groupObjectives[]`/`scope` existem para forward-compat; UI do MVP expõe/valida apenas 1 grupo.
> - 🔁 Legacy `aira-personas-back-main` (porta 5801) **ainda está presente** em `D:/Git/aira-sandbox/aira-personas-back-main/` — a remoção descrita na versão original deste doc **não foi executada**. O sunset formal está registrado como intenção em `plano-estrategico-backend.md §10 (§3 pendência de escopo)`. Frontend atual **não consome** nenhuma rota do legacy; a única integração viva aponta para `new-ux-ui/backend/` em `:5802`.
> - Home dupla: `HomePersonasView` (`/personas`) lista grupos sintéticos; `HomeQualiView` (`/quali`) lista pesquisas quali. `HomeView` (`/`) é hero + PromptBar + espaços.

---

## 1. Sumário executivo

O Aira tem três famílias de outputs que o backend precisa gerar/servir:

1. **Personas sintéticas** — objetos ricos com 5 camadas (demografia, narrativa, personalidade OCEAN, axiomas, conhecimento). Geração parametrizada por `briefing + atributos`.
2. **Questionários por cluster** — blocos temáticos de perguntas abertas, plugados em templates de pesquisa (`teste-conceito`, `percepcao-marca`, etc.).
3. **Resultados de entrevista qualitativa** — síntese em três níveis: blocos narrativos com citações, síntese por pergunta com quantificação, respostas individuais alinhadas posicionalmente ao questionário.

O **backend Python atual** (`new-ux-ui/backend/`) cobre apenas a camada de **chat + RAG + templates + qualis shallow** (listar metadados). **Não há geração de personas, atributos, questionários ou síntese** — tudo isso é mock no frontend (`src/mocks/*`). É essa lacuna que o plano precisa endereçar.

**Frameworks acadêmicos implícitos** que o backend precisa reproduzir: Big Five / OCEAN (contínuo 0.0–1.0), valores universais de Schwartz (10 categorias), ABEP (classes A–E), timeline biográfica como narrativa coerente, axiomas como sistema de valores/anti-valores/princípios/prioridades.

---

## 2. Arquitetura atual (snapshot)

### 2.1 Frontend (`src/`)

- **React + Vite** com `ReviewContext` (`src/providers/ReviewContext.tsx:43-70`) orquestrando o fluxo de criação. Provider agora expõe `saveStatus` (`idle|saving|saved|error`) para feedback do auto-save.
- 🔁 Roteamento em `src/App.tsx:36-66`. Rotas top-level: `/`, `/chat`, `/personas`, `/personas/briefing`, `/personas/selecao`, `/quali`, `/quali/setup`, `/quali/forms`, `/quali/research`, `/workspaces`, `/workspaces/:id`, `/settings`, `/login`, `/forgot-password`.
- Estado volátil em `useState` + `sessionStorage` (chave `aira:review-state`, debounce 300ms). F5 na mesma aba restaura; troca de dispositivo ou sessão nova perde tudo. Seed via `MOCK_REVIEW_STATE` quando storage vazio.
- Todos os dados ricos (personas, entrevistas, questionários) vêm de `src/mocks/*` — 24 arquivos, ~200KB de dados semeados manualmente.
- `chat-service.ts` (`src/features/workspaces/services/chat-service.ts`) já tem cliente SSE que fala com Ollama/OpenAI se configurado; fallback em `mock-chat-responses.ts`.
- `PromptBar` apareceu também em `HomeView` (`/`) como hero interativo pós-refactor `home-hero-orbital` (2026-04-21).

### 2.2 Backend (`backend/`)

- **FastAPI + SQLite** (`backend/db.py`, `backend/main.py`) rodando na porta **5802**.
- Rotas existentes: `workspaces`, `messages` (streaming SSE), `sources`, `focus`, `creations`, `qualis` (apenas list shallow), `insights`, `jobs`, `templates`, `health`.
- 🔁 **Backend legacy `aira-personas-back-main`** (porta 5801, pipeline 5-camadas) **ainda está presente em disco** (`D:/Git/aira-sandbox/aira-personas-back-main/`). Frontend atual não consome nenhuma rota dele; sunset está registrado como intenção em `plano-estrategico-backend.md §10 (§3 pendência de escopo)`.
- **Chat service real** (`backend/services/chat_service.py:30-36`) com system prompt definido:
  ```
  Você é o AIRA, um assistente de pesquisa de público e marcas.
  Responda em português do Brasil de forma clara e objetiva.
  Quando houver contexto de fontes, baseie sua resposta nelas e cite
  quais você usou ao final no formato: '(fontes: nome1, nome2)'.
  Se não houver contexto suficiente, diga honestamente que falta informação.
  ```
- LLM via OpenAI-compatible (`_call_openai`, temperature 0.3, model padrão `gpt-4o-mini`), streaming em SSE (`send_message_stream`).
- RAG simples em `retrieval_service.build()` (Canal A = `focus_quali`, Canal B = `sources`).
- Insight extraction fire-and-forget pós-4-mensagens (`chat_service.py:355-422`) com prompt JSON que pede 0–3 insights acionáveis com tags.
- **Templates em markdown com frontmatter YAML** em `backend/templates/*.md`, consumidos via `template_service` (schema em `schemas.py:226-241`).
- Seeds em `seed_service.py` só insere 2 qualis e 1 radar — o resto dos mocks não chegou ao DB.

### 2.3 Gap central

| Capacidade | Frontend (mock) | Backend (real) | Gap |
|---|---|---|---|
| Chat + RAG | ✅ | ✅ | — |
| Templates de pesquisa | `quali-research/templates.ts` + `ObjectiveSheet` | ✅ (5 .md) | reconciliar slugs e servir `suggested_*` |
| Criação de grupos/personas | `ReviewContext` + mocks | ❌ | **falta tudo** |
| Geração de personas | 55 personas hard-coded | ❌ | **falta tudo** |
| Atributos por grupo | `AttributeChip[]` em mocks | ❌ | **falta tudo** |
| Questionário por grupo (MVP: 1; forward-compat multi) | `ReviewState.questionnaireBlocks[]` com `scope: groupId` | ❌ | **falta tudo** |
| Objetivo do grupo (MVP: 1; forward-compat multi) | `ReviewState.groupObjectives[]` com `contexto` livre | ❌ | **falta tudo** |
| Seleção de participantes | `QualiFormsView` tab Participantes | ❌ | **falta tudo** |
| Execução de entrevista | `RESULTADOS_POR_CLUSTER` | `jobs` route stub | **falta tudo** |
| Síntese de blocos + citações | mocks | ❌ | **falta tudo** |
| Export PDF/CSV/XLSX/JSON | client-side | ❌ | opcional server-side |

---

## 3. Shape dos outputs

### 3.1 `PersonaProfile` — persona individual

**Schema:** ver [`schemas.md §5`](schemas.md) para o contrato canônico (interface TypeScript). Esta seção complementa com **ranges e distribuições observadas** nos mocks (valores que o schema sozinho não expressa).

**Fontes:** `src/features/users/types.ts:16-75` + `src/mocks/personas-ouvintes-mundo-livre-mock-data.ts`.

#### Ranges de caracteres observados

| Campo | Range | Média |
|---|---|---|
| `resumo` | 90–460 chars | 285 |
| `narrativa.statusAtual` | 270–610 chars | 431 |
| `personalidade.tomBase` | 18–42 chars | — |
| `axiomas.visaoMundo` | 410–830 chars | 601 |
| `narrativa.timeline[].descricao` | 100–300 chars | — |
| `narrativa.timeline[].impacto` | 80–150 chars | — |
| `narrativa.relacionamentos[].dinamica` | 100–200 chars | — |
| **Total por persona** | — | **~3.500 chars narrativos** |

#### Contagens observadas em arrays

| Campo | Range | Nota |
|---|---|---|
| `narrativa.timeline` | 10–16 eventos | cobre 1962–2026 |
| `narrativa.relacionamentos` | 3–5 vínculos | — |
| `narrativa.referenciasCulturais` | 5–7 itens | — |
| `personalidade.comunicacao` | 5–7 tags | — |
| `personalidade.valoresSchwartz` | 5 itens | de 10 valores do catálogo — ver §4.3 |
| `axiomas.valoresCentrais` | 10–15 | — |
| `axiomas.antiValores` | 10–15 | espelha valoresCentrais |
| `axiomas.principiosEticos` | 8–10 | — |
| `axiomas.prioridadesVida` | 8–10 | — |
| `conhecimento.expertTopics` | 2–4 | coerentes com `profissao` |
| `conhecimento.intermediateTopics` | 2–4 | — |
| `conhecimento.ignorantTopics` | 2–4 | — |

#### Enums observados (além do que schemas.md declara)

- `sexo`: `"Masculino" | "Feminino"` (campo é string livre no schema, mas os mocks só usam esses dois valores).
- `classe`: ABEP `"D" | "C2" | "C1" | "B2" | "B1" | "A" | "A1" | "A2"`.
- `filhos`: `0..3` (nunca ≥4 nos mocks).
- `narrativa.geracao`: `"Baby Boomer" | "Geração X" | "Millennial" | "Geração Z"`.
- `personalidade.ocean.*`: contínuo 0.0–1.0, 2 casas decimais — ver §8.3 para distribuição.
- `personalidade.estiloDecisao`: `"Maximizador" | "Satisfeito"` (e variações contextuais).
- `personalidade.toleranciaRisco`: `"Baixa" | "Média" | "Alta"`.
- `personalidade.racionalidade`: `"Racional" | "Intuitivo" | "Misto"`.
- `conhecimento.velocidadeAprendizado`: `"Média" | "Alta"` (`"Baixa"` ausente dos mocks).
- `conhecimento.conscienciaMarca`: `"Casual" | "Usuário frequente" | "Conhecedor"`.
- `TimelineEvent.eventoTipo`: `"Personal" | "Educational" | "Professional" | "Life-Changing" | "Financial" | "Cultural" | "Relationship" | "Status" | "Current"`.
- `Relacionamento.relacao`: `"Mãe" | "Pai" | "Esposo(a)" | "Filho(a)" | "Amigo(a)" | "Colega" | "Cliente" | "Mentor"`.

### 3.2 `PersonaGroup` — grupo de personas

Fonte: `src/features/synthetic-users/types.ts:17-54` + `src/mocks/persona-groups-mock-data.ts:40-193`.

```ts
interface PersonaGroup {
  id: string;                        // "ouvintes-mundo-livre"
  label: string;                     // nome curto
  description: string;               // 290-400 chars, média 347
  participantes?: number;            // 4-20
  persona_ids?: number[];            // FKs para PersonaProfile.id
  sample_count?: number;
  generated_at?: string;             // ISO
  created_at?: string;
  updated_at?: string;
  briefing?: {
    name?: string;
    objetivos?: string;              // campo livre, 150-400 chars típico
    template?: string;               // slug de template
    contextFileNames?: string[];     // ["brief.pdf", ...]
  };
  attributes?: AttributeChip[];      // 10-20 atributos (ver §3.3)
}
```

**Nota:** o `briefing` do `PersonaGroup` foi parcialmente superseded pelo `ReviewState.groupObjectives[]` — ver §3.6. O briefing aninhado só é lido no seed (`persona-groups-mock-data.ts`). Em produção, o backend deve expor ambos os caminhos (um por grupo dentro do projeto, um por grupo dentro da pesquisa quali).

**Clusters com dados completos nos mocks:**

| Cluster | N personas | Span idade | Classes | Profissões únicas |
|---|---|---|---|---|
| `ouvintes-mundo-livre` | 20 | 22–55 | C2, C1, B2, B1, A | 8 |
| `nao-ouvintes-mundo-livre` | 19 | 20–65 | C2, C1, B2, B1, A | 6+ |
| `nao-ouvem-radio` | 6 | 19–52 | D, C2, C1, B2 | 6 |
| `donos-veiculos-vibra` | 4 | 29–63 | C1, B1, A | 4 |
| `mecanicos-vibra` | 6 | 27–55 | C2, B2, B1 | 6 |

### 3.3 `AttributeChip` — atributo revisável

Fonte: `src/features/review/types.ts:3-10`.

```ts
interface AttributeChip {
  id: string;                        // slug estável: "idade" | "classe" | "profissoes" | "momento-escuta"
  label: string;                     // humano: "Faixa etária"
  value: string;                     // display value: "22–55 anos" ou CSV "C2, C1, B2"
  type: "range" | "list" | "boolean" | "freetext";
  category: "demographic" | "behavioral" | "contextual";
  source: "schema" | "ai";           // fixo vs gerado
}
```

**Observações-chave para o backend:**
- `source: "schema"` = vocabulário controlado, deriva do template escolhido. `source: "ai"` = gerado a partir do briefing e precisa ser validado.
- `value` é **string** mesmo para `range` — parsing fica a cargo de quem consome.
- `category` alimenta a seção visual em `AttributeTable.tsx`.

### 3.4 `QuestionnaireBlock` / `ClusterQuestionnaire`

Fonte: `src/mocks/questionnaire-by-cluster.ts:23-36`, `src/mocks/ouvintes-questionnaire-mock-data.ts:7-11`, `ReviewState.questionnaireBlocks`.

```ts
interface QuestionnaireBlock {
  id: string;                        // "empatizacao" | "problem-solution-fit"
  label: string;                     // "Empatização"
  questions: string[];               // array flat de strings
  scope?: string;                    // groupId — MVP: sempre o único grupo; forward-compat p/ multi
}

interface ClusterQuestionnaire {
  blocks: QuestionnaireBlock[];      // 5-6 blocos
  objetivo: string;                  // 150-200 chars — contexto de pesquisa
}
```

**Escopo por grupo** (estrutura herdada do design spec `audience-research-multi-group` de 2026-04-16): o campo `scope = groupId` existe para permitir, no futuro, pesquisa quali multi-grupo. **No MVP, a pesquisa quali é single-group**, então `scope` vale sempre o id do único grupo selecionado. A UI de `/quali/forms` não expõe ação de "adicionar grupo". O seed inicial é feito pelo hook `use-ensure-group-questionnaire` ao montar `QualiFormsView`, derivando perguntas do `objetivo` do grupo.

**Contagens reais por cluster:**

| Cluster | Blocos | Perguntas | Distribuição |
|---|---|---|---|
| `ouvintes-mundo-livre` | 6 | 39 | [3, 10, 7, 3, 8, 8] |
| `donos-veiculos-vibra` | 5 | 21 | [5, 4, 4, 4, 4] |
| `mecanicos-vibra` | 5 | 23 | [4, 5, 4, 5, 5] |
| `mock genérico` | 3 | 9 | [3, 3, 3] |

### 3.5 `EntrevistaResultado` — síntese completa

Fonte: `src/features/users/types.ts:89-102` + `src/mocks/entrevista-mundo-livre-mock-data.ts`.

```ts
interface EntrevistaResultado {
  nome: string;
  stats: {                           // derivável, não input
    personas: number;
    blocos: number;
    perguntas: number;
    respostas: number;               // = personas × perguntas
  };
  blocos: SinteseBloco[];            // 3-6 blocos narrativos
  sintese: Record<string, string>;   // @deprecated, manter compat
  sintese_perguntas: {               // 1 entrada por pergunta do questionário
    bloco: string;                   // titulo do bloco pai
    pergunta: string;                // idêntica à do questionário
    sintese: string;                 // "N de M citam..." (80-300 chars)
  }[];
  personas: {
    persona_id: string;              // string aqui (diferente de PersonaProfile.id: number)
    nome: string;
    info: { genero: string; idade: number; ocupacao: string; cidade: string; };
    respostas: RespostaEntrevista[]; // posicionalmente alinhado a blocks.flatMap(questions)
  }[];
}

interface SinteseBloco {
  titulo: string;                    // 5-50 chars
  subtitulo: string;                 // 40-150 chars (frase-tese)
  texto: string;                     // 100-1.344 chars, média 250, mediana 130
  citacoes: SinteseCitacao[];        // 2-4 por bloco
}

interface SinteseCitacao {
  texto: string;                     // 60-200 chars, média 120
  persona_id: string;                // FK
}

interface RespostaEntrevista {
  bloco: string;
  pergunta: string;
  resposta: string;                  // 110-500 chars típico
}
```

**Métricas observadas nos mocks:**

| Campo | Mín | Máx | Média | Mediana |
|---|---|---|---|---|
| `SinteseBloco.texto` | 60 | 1.344 | 250 | 130 |
| `SinteseCitacao.texto` | 60 | 200 | 120 | 110 |
| `sintese_perguntas[i].sintese` | 80 | 300 | — | — |
| `RespostaEntrevista.resposta` (mundo-livre) | ~120 | ~500 | ~250 | — |
| `RespostaEntrevista.resposta` (mock curto) | 110 | 194 | 135 | 132 |

**Invariantes que o backend precisa garantir:**
- `stats.respostas === stats.personas * stats.perguntas` (sempre).
- `personas[p].respostas.length === stats.perguntas` (posicionamento fixo).
- `personas[p].respostas[q].pergunta === questionnaire.blocks.flatMap(b => b.questions)[q]`.
- `sintese_perguntas.length === stats.perguntas`.
- `sintese_perguntas[i].bloco` ∈ `blocos.map(b => b.titulo)`.
- `citacoes[c].persona_id` ∈ `personas.map(p => p.persona_id)`.
- **Tipo inconsistente**: `PersonaProfile.id: number` vs `EntrevistaResultado.personas[].persona_id: string`. O backend precisa decidir e alinhar (sugestão: string UUID/slug em toda API).

### 3.6 `ReviewState` + `GroupObjective` — estado do projeto

Fonte: `src/providers/ReviewContext.tsx:19-70`.

```ts
type ProjectPhase =
  | "attributes"
  | "processing"
  | "personas"
  | "audience"
  | "interviews";

interface ReviewGroup {
  id: string;
  label: string;
  description?: string;
  attributes?: { label: string; value: string }[];
  questions?: string[];
  tags?: string[];                   // catálogo persistido em localStorage via tags-store
}

interface GroupObjective {
  groupId: string;
  nome: string;
  objetivo: string;                  // campo livre — contexto da pesquisa quali do grupo
  contexto?: string;                 // texto livre usado quando template = "Outros"
  contextFileNames?: string[];       // @deprecated — upload descartava conteúdo
}

interface ReviewState {
  name?: string;                     // nome do projeto/pesquisa
  descricao: string;                 // perfil das personas (vem do briefing)
  objetivos: string;                 // LEGADO — espelha groupObjectives[0].objetivo
  contextoProduto?: string;          // preenchido em BriefingStep, aterriza personas em fatos concretos
  template?: string;                 // slug do template quali escolhido em TemplateStep
  contextFileNames?: string[];       // arquivos anexados (nomes apenas — upload futuro)
  groupObjectives?: GroupObjective[]; // MVP: 1 item (o grupo escolhido); forward-compat p/ multi
  participantes: number;             // slider 1-20, sincronizado no BriefingStep
  groups: ReviewGroup[];             // MVP quali: 1 item; MVP personas: 1..n (jornada A)
  questionnaireBlocks?: QuestionnaireBlock[]; // compartilhado entre /quali/forms e /quali/research
  phase: ProjectPhase;
  returnTo?: string;                 // rota para onde voltar após flow cross-view
}
```

**Persistência atual:**
- `sessionStorage["aira:review-state"]` com debounce 300ms em `ReviewContext.tsx:115-132`.
- `SavingIndicator` no `AppLayout` consome `saveStatus` (`idle|saving|saved|error`).
- `tags-store.ts` mantém catálogo global de tags em `localStorage` (independente do sessionStorage do review).

**Invariantes esperados do backend** (ver Plano 05 para hidratação):
- MVP quali single-group: `groups.length === 1` e `groupObjectives.length === 1` durante toda a jornada `/quali/*`.
- `groupObjectives[0].groupId === groups[0].id`.
- `questionnaireBlocks[i].scope`, se presente, `=== groups[0].id` no MVP.
- `phase` só avança para `audience` quando há 1 grupo selecionado, 1 template escolhido e 1 objetivo preenchido.
- `phase` só avança para `interviews` quando `questionnaireBlocks` não está vazio e há participantes selecionados (`QualiFormsView` validation block).

---

## 4. Vocabulários controlados

### 4.1 Demografia

| Campo | Valores observados |
|---|---|
| `sexo` | `Masculino`, `Feminino` (binário nos mocks; campo é string) |
| `classe` | `D`, `C2`, `C1`, `B2`, `B1`, `A` (ABEP; A1/A2 reservado no schema) |
| `escolaridade` | `Ensino Fundamental Completo`, `Ensino Médio Completo`, `Ensino Técnico Completo`, `Superior Incompleto`, `Superior Completo`, `Pós-graduação Completa`, `Mestrado Completo`, `Doutorado` |
| `estadoCivil` | `Solteiro`, `Casado`, `Divorciado`, `Separado`, `Viúvo`, `União estável` |
| `geracao` | `Baby Boomer`, `Geração X`, `Millennial`, `Geração Z` (derivada de `idade`) |

### 4.2 Comportamental

| Campo | Valores observados |
|---|---|
| `estiloDecisao` | `Maximizador` (~60%), `Satisfeito` (~40%); extensível (`Analítico`, `Impulsivo`, `Pragmático`) |
| `toleranciaRisco` | `Baixa`, `Moderada`, `Média`, `Alta` |
| `racionalidade` | `Racional`, `Intuitivo`, `Misto`, `Emocional` |
| `comunicacao` | vocabulário aberto de tags: `direto`, `técnico`, `acessível`, `empático`, `observador`, `culturalmente sensível`, `didático`, `seletivo`... |

### 4.3 Valores Schwartz (10)

`Autodireção`, `Estimulação`, `Hedonismo`, `Realização`, `Poder`, `Segurança`, `Conformidade`, `Tradição`, `Benevolência`, `Universalismo`.

Cada persona carrega subset de ~5. Padrões observados (com amostra pequena):
- Classe alta + profissões criativas → `Estimulação`, `Autodireção`, `Universalismo`.
- Classe média-baixa + trabalho prático → `Segurança`, `Conformidade`, `Realização`.
- Profissões de cuidado/acadêmicas → `Benevolência`, `Universalismo`, `Autodireção`.

### 4.4 Tipos e categorias de atributo

| Enum | Valores |
|---|---|
| `AttributeChip.type` | `range`, `list`, `boolean`, `freetext` |
| `AttributeChip.category` | `demographic`, `behavioral`, `contextual` (schema) — UI de `AttributeTable` suporta também `attitudinal`, `conteudos`, `situacional` |
| `AttributeChip.source` | `schema`, `ai` |

### 4.5 Fases do projeto (`ReviewContext`)

Fonte: `src/providers/ReviewContext.tsx:12-17` + `src/providers/ReviewContext.tsx:189-205`.

```
attributes → processing → personas → audience → interviews
```

- **Phase `audience`** (nova em 2026-04): entre `personas` e `interviews`, cobre `/quali/setup` (wizard) + `/quali/forms` (participantes + questionário).
- **Regras de navegação** (`getReachablePhases`): tabs desabilitam retroativamente seguindo `ORDER = ["attributes", "personas", "audience", "interviews"]`. `phase="audience"` habilita até "audience"; `phase="interviews"` habilita todas.
- **Tabs do `AppLayout`** mudam por fluxo:
  - Em `/personas/*` → tabs Briefing + Personas (grupo "creation").
  - Em `/quali/*` → tabs Setup + Participantes + Resultado (grupo "research").
  - Fora desses fluxos → sem header tabs.
- **Persistência atual:** `sessionStorage["aira:review-state"]` + seed mock (`MOCK_REVIEW_STATE`). Debounce 300ms em toda mutação. **Perde-se entre sessões** — gargalo conhecido, ver Plano 05 (`plans/05-state-hydration-from-backend.md`).

---

## 5. Cruzamentos de dados — fluxo input → output

### 5.1 Pipeline completo

Dois fluxos independentes, unidos por `ReviewContext`:

**Fluxo A — Criação de grupo de personas (`/personas/*`):**

```
┌─────────────────────────┐
│ /personas (home)        │  (features/synthetic-users/HomePersonasView.tsx)
│   lista grupos          │
│   "+" → /personas/briefing
└──────────┬──────────────┘
           │
           ▼
┌─────────────────────────┐
│ /personas/briefing      │  (features/review/ReviewView + ReviewAttributesView)
│   Step 1: BriefingStep  │    name, descricao, contextoProduto, participantes, tags
│   Step 2: AttributesStep│    AttributeChip[] editáveis (globais + por grupo)
└──────────┬──────────────┘
           │  setReview({ ..., phase:"processing" })  →  startProcessing(3s)
           │  →  phase:"personas"  →  navigate("/personas/selecao")
           ▼
┌─────────────────────────┐
│ /personas/selecao       │  (features/users/UsersView)
│   PersonaProfile[]      │  ← grid + detalhe; hoje mocks
│   PersonaGroup          │
│   "Salvar selecionados" → /personas com state.selectedGroupIds
└──────────┬──────────────┘
           │  usuário seleciona 1 grupo → "Iniciar Pesquisa Quali" (MVP single-group)
           │  navigate("/quali/setup", { state: { preSelectedGroupIds, startAt: "template" } })
           ▼
       (fluxo B)
```

**Fluxo B — Execução de pesquisa quali (`/quali/*`):**

```
┌─────────────────────────┐
│ /quali (home)           │  (features/synthetic-users/HomeQualiView.tsx)
│   lista pesquisas quali │
│   "+" → /quali/setup
└──────────┬──────────────┘
           │
           ▼
┌─────────────────────────┐
│ /quali/setup (wizard)   │  (features/quali-research/QualiResearchView.tsx)
│   Step 1: PersonasStep  │    escolhe 1 grupo existente (MVP single-group)
│   Step 2: TemplateStep  │    escolhe template → review.template
│   Step 3: ObjectivesStep│    1 objetivo em groupObjectives[0]
└──────────┬──────────────┘
           │  handleRun → startProcessing → navigate("/quali/forms")
           ▼
┌─────────────────────────┐
│ /quali/forms         │  (features/audience/QualiFormsView.tsx)
│   Tab Questionário      │    QuestionnaireBlock[] do grupo único
│   Tab Participantes     │    UserCardGrid + checkbox por persona do grupo
│   "Iniciar pesquisa"    │    validação: ≥1 participante + ≥1 pergunta
└──────────┬──────────────┘
           │  startProcessing → navigate("/quali/research")  →  phase:"interviews"
           ▼
┌─────────────────────────┐
│ /quali/research         │  (features/research/ResearchView.tsx)
│   EntrevistaResultado   │
│   (blocos + citações +  │
│    sintese_perguntas +  │
│    personas.respostas)  │
└─────────────────────────┘
```

**Redirects de compat** em `App.tsx:53-57`: `/home-personas`→`/personas`, `/home-quali`→`/quali`, `/briefing`→`/personas/briefing`, `/audience`→`/quali/forms`, `/research`→`/quali/research`, `*`→`/`.

### 5.2 Mapeamento input → campos de persona

| Input (briefing/atributos) | Campos gerados na persona | Relação |
|---|---|---|
| `PersonaGroup.briefing.objetivos` | `narrativa.referenciasCulturais`, `narrativa.timeline[eventoTipo="Current"]`, `axiomas.visaoMundo` | objetivo tem que aparecer no life-context da persona |
| atributo `idade: 22–55 anos` | `PersonaProfile.idade` | amostra uniforme dentro do range |
| atributo `classe: C2, C1, B2, B1, A` | `PersonaProfile.classe`, `rendaFamiliar`, `bairro` | class-coerente (renda e bairro derivam de classe + cidade) |
| atributo `profissoes: [CSV]` | `PersonaProfile.profissao`, `cargo`, `conhecimento.expertTopics` | expertTopics coerentes com profissão |
| atributo contextual `momento-escuta` | `narrativa.timeline`, `narrativa.statusAtual`, `referenciasCulturais` | comportamento aparece na narrativa |
| `participantes` | quantidade de personas no grupo | exata |
| `ReviewGroup.questions[]` | `ClusterQuestionnaire.blocks[].questions[]` | perguntas customizadas do usuário precisam ser preservadas |

### 5.3 Mapeamento persona → entrevista

| Persona | Entrevista |
|---|---|
| `PersonaProfile.nome, idade, profissao, cidade, sexo` | `EntrevistaResultado.personas[].info.{ocupacao,idade,cidade,genero}` |
| `PersonaProfile.{narrativa,axiomas,personalidade}` | guia geração de `respostas[]` (coerência de voz) |
| `PersonaProfile.personalidade.comunicacao[]` | define tom das respostas |
| `PersonaProfile.axiomas.{valoresCentrais,antiValores}` | influenciam posições nas respostas (quando divergir do grupo, usar anti-valores como ancora) |

### 5.4 Mapeamento respostas → síntese

```
respostas[persona][pergunta]
       │
       ├──[agregação por pergunta]──▶ sintese_perguntas[pergunta].sintese
       │                                ("N de M citam X")
       │
       └──[seleção de citações]────▶ blocos[bloco].citacoes[]
                                        (2-4 por bloco, representativas)
                                          │
                                          ▼
                                    blocos[bloco].texto
                                    (análise em prosa, 100-1000 chars)
                                          │
                                          ▼
                                    blocos[bloco].subtitulo
                                    (frase-tese do bloco)
```

Regra observada: `80%+ das respostas devem contribuir para a síntese`; citações são **representativas**, não outliers; sempre vindas de `persona_id` existentes.

---

## 6. Frameworks acadêmicos implícitos

Fontes: `docs/deep-research/*.md` + shape de `PersonaProfile`.

| Framework | Onde aparece | Representação |
|---|---|---|
| **Big Five / OCEAN** | `personalidade.ocean` | 5 floats 0.0–1.0, 2 casas decimais |
| **Schwartz (Universal Values)** | `personalidade.valoresSchwartz` | subset de 5 valores de 10 canônicos |
| **ABEP (Associação Brasileira de Empresas de Pesquisa)** | `classe` | D → A escala de consumo |
| **Timeline biográfica** | `narrativa.timeline` | 10-16 eventos com tipos enumerados |
| **Axiomas (Weltanschauung)** | `axiomas` | 5 dimensões: visão de mundo, valores, anti-valores, princípios, prioridades |
| **Algorithmic fidelity** (Argyle et al. 2023) | `docs/deep-research/Deep Research_...md` | target ~85% paridade com humanos |
| **Benchmarks** (GSS, ANES, WVS-7) | docs deep-research | eval harness futuro |

**Correlações psicométricas observadas** (são critérios de coerência):

- alta `conscientiousness` ↔ baixa `neuroticism`
- alta `openness` ↔ classe social mais alta / profissões criativas
- alta `extraversion` ↔ profissões sociais
- alta `agreeableness` ↔ profissões de cuidado

Backend deve **validar** essas correlações antes de retornar o grupo — são o núcleo do "o gerador não clonou uma distribuição plana".

---

## 7. Prompts, templates e regras de geração

### 7.1 System prompts (backend real)

**Chat principal** — `backend/services/chat_service.py:30-36`:

```
Você é o AIRA, um assistente de pesquisa de público e marcas.
Responda em português do Brasil de forma clara e objetiva.
Quando houver contexto de fontes, baseie sua resposta nelas e cite
quais você usou ao final no formato: '(fontes: nome1, nome2)'.
Se não houver contexto suficiente, diga honestamente que falta informação.
```

**Extração de insights** — `backend/services/chat_service.py:393-400`:

```
Analise esta conversa e extraia 0-3 insights acionáveis sobre o público pesquisado.
Cada insight deve ser:
- Uma frase concisa e auto-contida (sem referência à conversa)
- Útil para pesquisas futuras sobre o mesmo público
Retorne JSON: [{"content": "...", "tags": ["tag1", "tag2"]}]
Se não houver insights relevantes, retorne [].
```
- temperature `0.2`, `response_format: json_object`, trigger: `≥4 mensagens` e `OPENAI_API_KEY` presente.

**Chat alternativo frontend** — `src/features/workspaces/services/chat-service.ts:144-156`:

```
Você é a AIRA, uma assistente de inteligência estratégica especializada em análise de personas e pesquisa de mercado.
Responda sempre em Português do Brasil. Seja concisa, precisa e estratégica.
Use o contexto dos artefatos quando disponível. Se não souber algo com certeza, diga claramente.
Nunca invente dados ou fontes.
```
- compõe com `customInstructions` e `artifactContext` injetáveis.

### 7.2 Templates de pesquisa (backend)

Fonte: `backend/templates/*.md` (5 arquivos, frontmatter YAML + `body_md`). Schema em `backend/schemas.py:226-241`.

| Slug | Categoria | `default_participants` | Perguntas | Objetivos sugeridos |
|---|---|---|---|---|
| `teste-conceito` | validacao | 8 | 6 | "Entender a reação inicial ao conceito", "Identificar pontos de atrito e dúvidas", "Mapear disposição de adoção" |
| `percepcao-marca` | — | 10 | 6 | "Mapear atributos associados à marca", "Comparar percepção com concorrentes", "Identificar gaps de posicionamento" |
| `jornada-compra` | — | 8 | 6 | "Mapear touchpoints", "Identificar fatores de decisão", "Entender canais digitais vs físicos" |
| `satisfacao-produto` | — | — | — | (não lido) |
| `exploratoria-livre` | — | — | — | (não lido) |

Cada template declara: `suggested_objectives[]`, `suggested_attributes[{label,category}]`, `suggested_questions[]`, `default_participants`.

**Frontend espelho** — `src/features/quali-research/templates.ts` + wizard `TemplateStep` (`steps/TemplateStep.tsx`). O antigo `ObjectiveModal` foi absorvido por `ObjectiveSheet` (`features/quali-research/ObjectiveSheet.tsx`) — mesmo catálogo, UI diferente (Sheet de canto em vez de Dialog):

```ts
// features/quali-research/templates.ts (shape)
const TEMPLATES = [
  { slug: "percepcao-marca", label: "Percepção de marca", ... },
  { slug: "teste-conceito", label: "Teste de proposta de valor / conceito", ... },
  { slug: "jornada-compra", label: "Comportamento de consumo / jornada", ... },
  { slug: "descoberta-segmentos", label: "Descoberta de segmentos comportamentais", ... },
  { slug: "outros", label: "Outros", ... },
];
```

⚠️ **Inconsistência pendente:** o slug `descoberta-segmentos` (frontend) não existe no backend; `satisfacao-produto` e `exploratoria-livre` existem no backend mas não no frontend. Plano 02 (`plans/02-template-reconciliation.md`) endereça.

### 7.3 Perguntas default do questionário

O antigo `GroupQuestionsModal` foi absorvido pela tab **Questionário** em `/quali/forms` (`QualiFormsView` → `QuestionnaireTabContent`). O seed inicial é feito pelo hook `use-ensure-group-questionnaire` ao montar — quando não há blocos persistidos no `ReviewState.questionnaireBlocks` com `scope = groupId`, o hook cria um esqueleto derivado do `objetivo` do grupo.

Perguntas genéricas de fallback (quando não há `objetivo`):

1. Qual a sua principal motivação de compra?
2. Com que frequência você utiliza produtos similares?
3. Quais canais de comunicação você mais utiliza?
4. O que mais influencia sua decisão de compra?
5. Como você avalia sua experiência com marcas concorrentes?
6. Qual o principal problema que você gostaria de resolver?

⚠️ **Sem relação com template.** Backend pode (e deve) substituir por `template.suggested_questions[]` + perguntas geradas a partir do `objetivo` do grupo — ver Plano 03.

### 7.4 Placeholders dinâmicos do chat

Fonte: `src/features/workspaces/components/PromptBar.tsx:26-32`:

```
- Quais padrões emergem das entrevistas realizadas?
- Resuma os principais insights das personas...
- Compare os perfis de consumo identificados.
- Que oportunidades surgem dos dados coletados?
- Crie um plano de ação baseado nas personas.
```

### 7.5 Regras implícitas de geração (não-codificadas)

Derivadas da análise dos mocks — o backend precisa aplicar:

| # | Regra | Evidência |
|---|---|---|
| R1 | Variedade demográfica dentro do cluster: nenhum par `(nome, idade, profissão, classe)` duplicado | 20 personas Mundo Livre, todas distintas |
| R2 | Cada `expertTopic` coerente com `profissao` | 55 personas, zero anomalias observadas |
| R3 | `classe` determina faixa de `rendaFamiliar` e tende a correlacionar com `bairro` | "Mercês (B2, R$ 8.300)" vs "Ceilândia Sul (C1, R$ 3.600)" |
| R4 | `narrativa.timeline` deve citar objetivo/contexto do grupo em pelo menos 1 evento `Current` | Aline (301): evento 2019 menciona "Mundo Livre" |
| R5 | `axiomas.valoresCentrais` deve ressoar com OCEAN + Schwartz da mesma persona | psicóloga: openness 0.86, agreeableness 0.81 → valores "cuidado", "escuta profunda" |
| R6 | `axiomas.antiValores` é espelho negativo dos valores (não contradição, **rejeição** declarada) | "responsabilidade profissional" ↔ "irresponsabilidade" |
| R7 | `referenciasCulturais` deve cruzar cidade + geração + briefing | Curitibana Gen X + Mundo Livre |
| R8 | `sintese_perguntas[].sintese` tem forma `"N de M citam X"` com percentual implícito | "5 de 5...", "4 de 5..." |
| R9 | `citacoes` são frases completas, 60-200 chars, voz autêntica, não-outlier | inspecionar mocks |
| R10 | 80%+ das respostas individuais devem contribuir para `bloco.texto` (mesmo sem serem citadas) | cobertura observada |

---

## 8. Critérios de qualidade (tabela consolidada)

### 8.1 Campos textuais — limites observados

| Campo | Mín | Máx | Média | Desvio |
|---|---|---|---|---|
| `PersonaProfile.resumo` | 92 | 457 | 285 | 89 |
| `PersonaProfile.narrativa.statusAtual` | 267 | 612 | 431 | 108 |
| `PersonaProfile.axiomas.visaoMundo` | 413 | 831 | 601 | 126 |
| `PersonaGroup.description` | 289 | 402 | 347 | 45 |
| `SinteseBloco.texto` | 60 | 1.344 | 250 | — |
| `SinteseBloco.subtitulo` | 40 | 150 | — | — |
| `SinteseCitacao.texto` | 60 | 200 | 120 | — |
| `sintese_perguntas[].sintese` | 80 | 300 | — | — |
| `RespostaEntrevista.resposta` | 110 | ~500 | 135-250 | — |

### 8.2 Campos vetoriais — contagens observadas

| Campo | Mín | Máx | Média |
|---|---|---|---|
| `narrativa.timeline[]` | 10 | 16 | 12.8 |
| `narrativa.relacionamentos[]` | 3 | 5 | 4.2 |
| `narrativa.referenciasCulturais[]` | 5 | 7 | 6.3 |
| `axiomas.valoresCentrais[]` | 10 | 15 | 12.3 |
| `axiomas.antiValores[]` | 10 | 15 | 12.8 |
| `axiomas.principiosEticos[]` | 8 | 10 | 9.1 |
| `axiomas.prioridadesVida[]` | 8 | 10 | 9.2 |
| `personalidade.comunicacao[]` | 5 | 7 | 6.1 |
| `personalidade.valoresSchwartz[]` | ~5 | ~5 | 5 |
| `conhecimento.expertTopics[]` | 2 | 4 | 3 |
| `SinteseBloco.citacoes[]` | 2 | 4 | 3 |

### 8.3 OCEAN — distribuição observada

| Traço | Mín | Máx | Média | Correlações fortes |
|---|---|---|---|---|
| openness | 0.42 | 0.82 | 0.59 | ↔ classe/criatividade |
| conscientiousness | 0.68 | 0.91 | 0.81 | ↔ estabilidade profissional |
| extraversion | 0.34 | 0.78 | 0.50 | bimodal por profissão |
| agreeableness | 0.51 | 0.78 | 0.65 | ↔ profissões de cuidado |
| neuroticism | 0.29 | 0.61 | 0.41 | ↔ estabilidade de vida |

### 8.4 Checklist de validação do output

```
EntrevistaResultado
[ ] stats.respostas === stats.personas * stats.perguntas
[ ] blocos.length === stats.blocos
[ ] Cada bloco.texto ∈ [100, 1200] chars (warn fora do range)
[ ] Cada bloco.subtitulo ∈ [40, 150] chars
[ ] Cada bloco.citacoes.length ∈ [2, 4]
[ ] Cada citacao.texto ∈ [60, 200] chars
[ ] Cada citacao.persona_id ∈ personas[]
[ ] sintese_perguntas.length === stats.perguntas
[ ] Cada sintese_perguntas[i].bloco ∈ blocos[*].titulo
[ ] personas[p].respostas.length === stats.perguntas (para todo p)
[ ] personas[p].respostas[q].pergunta === questionnaire.flatQuestions[q]

PersonaGroup + PersonaProfile[]
[ ] personas.length === group.participantes (+/- 0)
[ ] Todas idades ∈ range do AttributeChip "idade"
[ ] Todas classes ∈ list do AttributeChip "classe"
[ ] Toda profissão ∈ list do AttributeChip "profissoes" (se fechada)
[ ] Nenhum par (nome, idade, profissão, classe) duplicado
[ ] OCEAN scores ∈ [0.0, 1.0], 2 casas decimais
[ ] axiomas.antiValores espelha axiomas.valoresCentrais (semântica oposta)
[ ] Timeline tem evento "Current" que referencia contexto do briefing
[ ] expertTopics coerente com profissão (heurística LLM-as-judge)
```

---

## 9. Arquitetura de backend recomendada

### 9.1 Modelo de domínio (novas entidades)

```
Project (= Study, jornada Personas)
  id, name, descricao, contextoProduto, participantes_total,
  context_files[], status (attributes|processing|personas),
  created_at, updated_at

Group (antes: ReviewGroup, PersonaGroup) — criado dentro de Project
  id, project_id, label, description, tags[],
  participantes, briefing.objetivos, briefing.template,
  created_at, updated_at

Attribute (= AttributeChip)
  id, group_id, slug, label, value (jsonb),
  type (range|list|boolean|freetext),
  category (demographic|behavioral|contextual|attitudinal),
  source (schema|ai)

Persona (= PersonaProfile)
  id (uuid ou bigint), group_id, cluster_id (=group.id),
  [demographic fields...], narrativa (jsonb),
  personalidade (jsonb, inclui ocean),
  axiomas (jsonb), conhecimento (jsonb),
  created_at

# --- Pesquisa Quali (MVP single-group) ---
# NOTA: QualiResearch NÃO cria Group. Tem FK obrigatória group_id para
# um grupo já existente (vindo da jornada Personas). Multi-grupo é futuro.

QualiResearch (novo — entidade do MVP quali)
  id, group_id (FK obrigatória), template_slug, objetivo, contexto?,
  status (setup|audience|running|interviews),
  created_at, finished_at

Questionnaire — 1 por QualiResearch (MVP)
  id, quali_research_id, objetivo

QuestionnaireBlock
  id, questionnaire_id, ordem, label, slug,
  scope (FK group_id, reservado p/ multi futuro — MVP sempre = quali_research.group_id)

Question
  id, block_id, ordem, texto

Interview
  id, quali_research_id, status, started_at, finished_at

Response
  id, interview_id, persona_id, question_id, texto, ordem

SynthesisBlock
  id, interview_id, ordem, titulo, subtitulo, texto

SynthesisCitation
  id, synthesis_block_id, persona_id, texto

SynthesisPerQuestion
  id, interview_id, question_id, sintese
```

### 9.2 Contrato de endpoints (MVP)

Ver [`routes-map.md`](routes-map.md) para a API-spec canônica por feature (método, path, body, response, status). As rotas aqui sugeridas pelo esboço original foram consolidadas nesse arquivo; divergências de nomenclatura (ex.: `/projects/:id/groups` vs. `/persona-groups`) foram harmonizadas em favor do mapa canônico.

### 9.3 Pipelines e prompts

Os pipelines de geração (personas e síntese de entrevista) e os prompts sugeridos foram portados para os planos detalhados:

- Pipeline de personas (5 camadas): ver [`plans/01-persona-generation-pipeline.md`](plans/01-persona-generation-pipeline.md).
- Pipeline de síntese de entrevista (respostas → agregação → blocos com citações): ver [`plans/04-interview-synthesis-pipeline.md`](plans/04-interview-synthesis-pipeline.md).
- Prompts do pipeline legado (referência): ver [`prompts.md`](prompts.md).
- Atributos AI-generated com vocabulário controlado: ver [`plans/06-ai-attribute-suggestions.md`](plans/06-ai-attribute-suggestions.md).

### 9.4 Persistência e versionamento

- **Postgres + jsonb** para os campos ricos (`narrativa`, `personalidade`, `axiomas`, `conhecimento`, `attribute.value`). SQLite atual não escala a isso.
- Imutabilidade: uma vez gerada uma persona/entrevista, não deve ser mutada em lugar — novas edições criam novas versões (`version` int). Habilita rollback e audit.
- `job_id` é FK em toda entidade gerada. Permite rastrear "esta persona veio da tentativa X do prompt Y na versão Z".

### 9.5 Eval harness

Detalhado em [`plans/08-eval-harness.md`](plans/08-eval-harness.md) com DeepEval + Evidently + golden Nemotron-Personas-Brazil + LLM-as-judge calibrado. Métricas derivadas deste doc (diversidade, coerência OCEAN↔valores, fidelidade ao briefing, mode collapse, cobertura narrativa, validação psicométrica) alimentam o harness.

---

## 10. Gaps prioritários a endereçar

| Prioridade | Gap | Impacto | Onde |
|---|---|---|---|
| P0 | Geração real de personas + grupos | sem isso, produto não existe | novo service |
| P0 | Reconciliar template slugs frontend↔backend | onboard quebrado | `src/features/quali-research/templates.ts` + `TemplateStep` ↔ `backend/templates/` |
| P0 | Questionário por grupo persistido (com blocks) | síntese depende disso | novo schema + rota |
| P0 | Síntese de entrevista (blocos, citações, sintese_perguntas) | MVP de valor | novo service |
| P1 | `ReviewContext` hidratado via backend ao invés de sessionStorage | F5 hoje derruba tudo | `GET /projects/:id` + carregamento no boot |
| P1 | Atributos AI-generated | Produto depende disso para briefings custom | `POST /groups/:id/attributes/suggest` |
| P1 | Tipo unificado de `persona_id` (string vs number) | débito de contrato | migração |
| P1 | Eval harness mínimo (diversidade + coerência OCEAN) | sem isso, qualidade é opaca | nova rota `/jobs/:id/eval` |
| P2 | Export server-side (PDF, CSV, XLSX, JSON) | hoje é client-side com mocks | novo service |
| P2 | Insight extraction ampliado (hoje só pós-chat de 4 msgs) | funcionalidade subutilizada | reuso em entrevistas |
| P3 | Prompt caching + streaming de geração de personas | UX + custo | otimização |
| P3 | Benchmarks acadêmicos (GSS/ANES/WVS) | differentiation vs competidores | V2 |

---

## 11. Próximos passos sugeridos

Ver [`plano-estrategico-backend.md §2`](plano-estrategico-backend.md) para o roadmap em fases (Fase 0–4) e [`plans/README.md`](plans/README.md) para a ordem de execução dos 10 planos.

---

## 12. Referências cruzadas

### Arquivos-chave do frontend

- Router: `src/App.tsx` (rotas aninhadas + redirects) + `src/layouts/AppLayout.tsx` (tabgroup creation/research).
- Types: `src/features/users/types.ts`, `src/features/review/types.ts`, `src/features/synthetic-users/types.ts`, `src/features/quali-research/types.ts`.
- Contexto: `src/providers/ReviewContext.tsx`.
- Mocks de persona: `src/mocks/personas-*-mock-data.ts`, `src/mocks/persona-groups-mock-data.ts`.
- Mocks de entrevista: `src/mocks/entrevista-*-mock-data.ts`, `src/mocks/respostas-mundo-livre-mock-data.ts`.
- Questionários: `src/mocks/*-questionnaire-mock-data.ts`, `src/mocks/questionnaire-by-cluster.ts`.
- Fluxo Personas: `src/features/synthetic-users/components/HomePersonasView.tsx`, `src/features/review/{ReviewView,ReviewAttributesView}.tsx`, `src/features/review/steps/{BriefingStep,AttributesStep}.tsx`, `src/features/users/UsersView.tsx`.
- Fluxo Quali: `src/features/synthetic-users/components/HomeQualiView.tsx`, `src/features/quali-research/QualiResearchView.tsx`, `src/features/quali-research/steps/{PersonasStep,TemplateStep,ObjectivesStep}.tsx`, `src/features/forms/QualiFormsView.tsx`.
- Componentes de visualização: `src/features/research/ResearchView.tsx`, `src/features/research/components/{SinteseBlocos,RespostasView,ResearchDashboard,SinteseGeralCard}.tsx`.

### Arquivos-chave do backend atual (`new-ux-ui/backend/`)

- `backend/schemas.py` — Pydantic contracts.
- `backend/services/chat_service.py` — chat + RAG + insights.
- `backend/services/retrieval_service.py` — RAG dual-channel.
- `backend/services/template_service.py` — loader de `.md`.
- `backend/templates/*.md` — 5 templates MVP.
- `backend/routes/{workspaces,messages,qualis,templates,jobs,insights}.py`.

### Docs internos

- [`README.md`](README.md) — índice + trilhas por caso de uso.
- [`plano-estrategico-backend.md`](plano-estrategico-backend.md) — roadmap e stack recomendada.
- [`plans/*.md`](plans/) — 10 planos detalhados por gap.
- [`archive/backend-review.md`](archive/backend-review.md) — referência histórica do legado.

---

*Documento gerado por engenharia reversa dos mocks, componentes e backend atuais — serve como input para o planejamento de arquitetura, não como especificação final. Inspeção inicial em 2026-04-20, refactor de rotas em 2026-04-23, revisão de consistência em 2026-04-24.*
