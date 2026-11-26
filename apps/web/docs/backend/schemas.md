# Schemas canônicos — backend

Fonte de verdade: tipos e mocks do frontend (`src/features/**/types.ts`, `src/mocks/**`, `src/providers/*.tsx`). Quando o doc diverge do código, o código ganha.

Cada entidade tem:

1. Descrição e origem no frontend.
2. Schema em formato JSON Schema / Pydantic-like.
3. Exemplo JSON.
4. Divergência com `aira-personas-back-main/schemas.py` (quando aplicável).

O `schemas.py` legado tem apenas 4 modelos: `StatusResponse`, `SettingsPayload`, `PersonaSavePayload`, `GeradorPayload`. Todo o resto é gap.

> 🔁 **Nota 2026-04-24:** este doc é o **resumo das entidades canônicas** para handoff rápido. Para profundidade semântica (distribuições observadas nos mocks, vocabulários controlados, frameworks acadêmicos, ranges de caracteres por campo, regras R1-R10 de invariantes), ver [`engenharia-reversa-backend.md §3-§4`](engenharia-reversa-backend.md) — o doc de engenharia reversa é a fonte mais rica; este aqui cobre o contrato mínimo.
>
> O backend novo `new-ux-ui/backend/` (`:5802`) já tem `schemas.py` com modelos de `Workspace`, `Message`, `Source`, `Focus`, `Template`, etc. Divergências e extensões precisam ser reconciliadas — ver `Plano 02 — Template Reconciliation`, `Plano 05 — State Hydration`, `Plano 07 — Persona ID Unification`.

---

## 1. `User`

Consumido por `providers/AuthProvider.tsx:3` e `features/settings/types.ts:1` (`Member` tem forma similar).

```ts
interface User {
  id: string;                     // uuid, novo no backend
  full_name: string;
  email: string;
  app_role: "customer-admin" | "customer-member" | "mjv-admin" | "mjv-member";
  avatar_url?: string;
  tenant_id?: string;             // só pra customer-* (home fixo); mjv-* não tem tenant_id no token
  mjv_scope_tenants?: string[];   // só pra mjv-member — lista de tenants autorizados
  mjv_can_publish?: boolean;      // só pra mjv-member
  created_at: string;             // ISO 8601
}
```

> Naming canônico: kebab-case com prefixo de escopo. Decisões C3/C4 do design doc
> [`D:\Git\.tasks\roles-fe-rendering-and-access-design.md`](../../../../../.tasks/roles-fe-rendering-and-access-design.md):
> acting tenant **não vai no JWT** — header `X-Tenant-Id` validado pelo gateway.

**Divergência com frontend atual:** o FE não usa `id` nem `tenant_id`, mas precisa começar a usar para que o Admin MJV (pós-MVP) possa filtrar por cliente. O campo `avatarInitials` do `AuthProvider` é derivado (`full_name.substring(0,2)`), não precisa ir no schema.

**Legacy:** ausente.

---

## 2. `Workspace` / `CreateWorkspaceInput` / `Source`

Consumido por `features/workspaces/types/index.ts:6`.

```ts
interface Workspace {
  id: string;
  tenant_id: string;
  owner_id: string;              // id do criador
  name: string;                  // default "Sem título" se vazio (RN-E03)
  challenge?: string;
  description?: string;
  icon?: string;                 // nome do ícone lucide ou "MjvLogo"
  color: string;                 // hex "#6366f1"
  custom_instructions?: string;
  scope: "space_mjv" | "own";    // RN-E01/02
  mjv_variant?: "projetos" | "tendencias"; // só quando scope=space_mjv
  rag_status: "empty" | "has_artifacts" | "has_sources";
  focus_quali_id?: string | null;
  artifact_ids: string[];        // mantido para compat do FE; backend deve derivar
  created_at: string;
  updated_at: string;
}

interface CreateWorkspaceInput {
  name?: string;                 // vazio vira "Sem título"
  challenge?: string;
  description?: string;
  icon?: string;
  color?: string;
  custom_instructions?: string;
  scope?: "space_mjv" | "own";   // default "own" (só Admin MJV pode enviar "space_mjv")
  mjv_variant?: "projetos" | "tendencias";
  artifact_ids?: string[];
  focus_quali_id?: string | null;
}

interface Source {
  id: string;
  workspace_id: string;
  kind: "file" | "quali" | "radar" | "note";
  name: string;
  mime_type?: string;
  size_bytes?: number;
  storage_path?: string;
  origin: "mjv_original" | "user_added"; // RN-E07: originais bloqueiam delete para User/Admin
  ingest_status: "pending" | "indexed" | "failed";
  ingest_error?: string;
  chunks_count?: number;
  created_at: string;
  created_by: string;            // user_id
}
```

**Divergência com frontend:**

- FE hoje não diferencia `scope`/`mjv_variant`; ícones `"MjvLogo"` marcam implicitamente Space MJV nos seeds de `workspace-service.ts:48`. O backend deve explicitar os dois campos.
- `artifact_ids` no FE é apenas uma lista de strings (`"persona-1"`, `"interview-1"`); no backend precisa virar `sources[]` com metadados completos. Mantém compat via propriedade derivada.

**Legacy:** ausente.

---

## 3. `Message` / `SourceUsed` / `ResponseMode`

Consumido por `features/workspaces/types/index.ts:59` e parsead direto do SSE em `chat-service.ts:92-126`.

```ts
type ResponseMode = "auto" | "sources" | "ignore";
type ResolvedMode = "sources" | "ignore";
type SourceKind = "file" | "quali" | "radar" | "note";

interface SourceUsed {
  ref_id: string;                // id do Source, ou do Quali, etc.
  kind: SourceKind;
  name: string;                  // label exibido na citação
  origin: "focus" | "source";    // "focus" = workspace.focus_quali_id; "source" = source do RAG
}

interface Message {
  id: string;                    // uuid; primeiro chunk pode usar id temporário no FE
  role: "user" | "assistant" | "system";
  content: string;
  sources_used: SourceUsed[];    // array (nunca null; pode ser [])
  resolved_mode?: ResolvedMode;  // só em mensagens de assistant
  mode_preference?: ResponseMode;// registra o que o usuário pediu
  workspace_id?: string;         // ausente no chat global
  conversation_id: string;
  attachments?: unknown[];       // reservado; não é usado hoje
  created_at: string;
}
```

**Exemplo `Message` do assistant:**

```json
{
  "id": "msg_01HN...",
  "role": "assistant",
  "content": "Segundo o relatório Q2, 68% dos millennials...",
  "sources_used": [
    {
      "ref_id": "src_abc",
      "kind": "file",
      "name": "relatorio-q2-2026.pdf",
      "origin": "source"
    }
  ],
  "resolved_mode": "sources",
  "mode_preference": "auto",
  "workspace_id": "ws-demo-1",
  "conversation_id": "conv_xyz",
  "created_at": "2026-04-24T14:03:22Z"
}
```

**Formato do stream SSE:** ver `routes-map.md §3`. O FE exige exatamente `event: meta`, `event: chunk`, `event: done` — qualquer outro nome de evento é descartado (`chat-service.ts:113-121`).

---

## 4. `PersonaGroup`

Consumido por `features/synthetic-users/types.ts:18`.

```ts
interface PersonaGroup {
  id: string;
  tenant_id: string;             // novo no backend
  owner_id: string;              // novo no backend
  label: string;                 // "Nome" do wizard
  description: string;           // "Perfil das personas"
  participantes: number;         // slider (1–20, default 12, RN-P01/02)
  persona_ids: number[];         // FK para Persona
  sample_count?: number;         // override opcional (default = persona_ids.length)
  briefing?: {
    name?: string;               // nome do briefing (pode divergir do label)
    objetivos?: string;
    template?: string;
    contextFileNames?: string[];
  };
  attributes?: AttributeChip[];  // pré-preenchidos em /personas/briefing (AttributesStep)
  tags?: string[];               // catálogo compartilhado
  generated_at?: string;
  created_at: string;
  updated_at: string;
}

interface AttributeChip {
  id: string;
  label: string;                 // "Faixa etária"
  value: string;                 // "22–55 anos" ou "Feminino, Masculino (54%)"
  type: "range" | "list" | "boolean" | "freetext";
  category: "demographic" | "contextual" | "behavioral" | string;
  source: "schema" | "ai";
}
```

**Exemplo (recortado de `mocks/persona-groups-mock-data.ts:41`):**

```json
{
  "id": "ouvintes-mundo-livre",
  "label": "Ouvintes Mundo Livre",
  "description": "Curitibanos que sintonizam a Mundo Livre FM...",
  "participantes": 20,
  "persona_ids": [301, 302, 303, "..."],
  "sample_count": 20,
  "tags": ["Mundo Livre"],
  "briefing": {
    "name": "Mundo Livre FM — Ouvintes fiéis (Curitiba)",
    "objetivos": "Entender por que essas pessoas sintonizam a Mundo Livre no dia a dia...",
    "contextFileNames": ["brief-mundo-livre-q2-2026.pdf"]
  },
  "attributes": [
    { "id": "idade", "label": "Faixa etária", "value": "22–55 anos", "type": "range", "category": "demographic", "source": "schema" }
  ],
  "generated_at": "2026-04-24T14:00:00Z",
  "created_at": "2026-04-24T14:00:00Z",
  "updated_at": "2026-04-24T14:00:00Z"
}
```

**Divergência com `schemas.py`:** `GeradorPayload` tem só `quantidade` + `instrucoes`. O `label`, `description`, `briefing`, `attributes`, `tags` não existem. O fluxo atual do frontend precisa de todos eles. Aplicando a sugestão de [`archive/backend-review.md`](archive/backend-review.md), o payload do `POST /persona-groups` vira:

```json
{
  "label": "Ouvintes Mundo Livre",
  "description": "Curitibanos que sintonizam a Mundo Livre FM...",
  "participantes": 20,
  "briefing": { "objetivos": "...", "template": "descoberta_segmentos" },
  "attributes": [ ... ],
  "tags": ["Mundo Livre"]
}
```

---

## 5. `PersonaProfile`

Consumido por `features/users/types.ts:16`. Este é o schema **mais rico** da base — qualquer backend novo precisa mantê-lo intacto ou o detalhe em `/personas/selecao` quebra (Accordion de dados pessoais, narrativa, personalidade OCEAN, axiomas, conhecimento).

```ts
interface PersonaProfile {
  id: number;                    // legacy usa string UUID — ver divergência
  cluster_id?: string;           // PersonaGroup.id (backend: FK)
  nome: string;
  idade: number;
  sexo: string;
  classe: string;                // "A" | "B1" | ... | "E"
  escolaridade: string;
  estadoCivil: string;
  filhos: number;
  profissao: string;
  cidade: string;
  resumo: string;                // "descricao" curta (1–2 frases)
  // Extended
  bairro: string;
  cargo: string;
  rendaFamiliar: string;
  idadeFilhos: string;           // "8, 12" ou "" (join para UI)
  // Narrativa
  narrativa: {
    statusAtual: string;
    timeline: TimelineEvent[];   // 5–8 eventos por adulto
    relacionamentos: Relacionamento[];
    geracao: string;             // "Millennial" | "Gen X" | ...
    referenciasCulturais: string[];
  };
  // Personalidade (Big Five + estilo)
  personalidade: {
    ocean: {
      openness: number;          // 0.0–1.0
      conscientiousness: number;
      extraversion: number;
      agreeableness: number;
      neuroticism: number;
    };
    tomBase: string;
    estiloDecisao: string;
    toleranciaRisco: string;
    racionalidade: string;
    comunicacao: string[];
    valoresSchwartz: string[];
  };
  // Axiomas
  axiomas: {
    visaoMundo: string;
    valoresCentrais: string[];
    antiValores: string[];
    principiosEticos: string[];
    prioridadesVida: string[];
  };
  // Conhecimento
  conhecimento: {
    expertTopics: string[];
    intermediateTopics: string[];
    ignorantTopics: string[];
    velocidadeAprendizado: string;
    conscienciaMarca: string;
  };
}

interface TimelineEvent {
  ano: number;
  eventoTipo: string;            // "Life-Changing" | "Professional" | "Personal" | "Financial"
  descricao: string;
  impacto?: string;
}

interface Relacionamento {
  nome: string;
  relacao: string;               // "Esposa" | "Sócio" | "Mãe" | ...
  dinamica: string;
}
```

**Exemplo mínimo:**

```json
{
  "id": 301,
  "cluster_id": "ouvintes-mundo-livre",
  "nome": "Aline Ribeiro",
  "idade": 34,
  "sexo": "Feminino",
  "classe": "B1",
  "escolaridade": "Superior Completo",
  "estadoCivil": "Casada",
  "filhos": 1,
  "profissao": "Arquiteta",
  "cidade": "Curitiba",
  "resumo": "Ouve rádio no trajeto escola→escritório; reconhece vozes da Mundo Livre como companhia diária.",
  "bairro": "Batel",
  "cargo": "Associada",
  "rendaFamiliar": "R$ 18.000",
  "idadeFilhos": "6",
  "narrativa": {
    "statusAtual": "Divide tempo entre escritório e obra; rotina estruturada em blocos de 90min.",
    "timeline": [
      { "ano": 2008, "eventoTipo": "Professional", "descricao": "Formou-se em arquitetura pela UFPR" }
    ],
    "relacionamentos": [
      { "nome": "Marcelo", "relacao": "Marido", "dinamica": "Arquiteto também; trocam referências musicais." }
    ],
    "geracao": "Millennial",
    "referenciasCulturais": ["shows no parque barigui", "ciclovia aos sábados"]
  },
  "personalidade": {
    "ocean": { "openness": 0.82, "conscientiousness": 0.71, "extraversion": 0.55, "agreeableness": 0.68, "neuroticism": 0.34 },
    "tomBase": "Prático, cordial",
    "estiloDecisao": "Maximizador",
    "toleranciaRisco": "Média",
    "racionalidade": "Misto",
    "comunicacao": ["claro", "conciso"],
    "valoresSchwartz": ["autonomia", "benevolência"]
  },
  "axiomas": {
    "visaoMundo": "...",
    "valoresCentrais": ["autenticidade", "qualidade"],
    "antiValores": ["superficialidade"],
    "principiosEticos": ["..."],
    "prioridadesVida": ["..."]
  },
  "conhecimento": {
    "expertTopics": ["arquitetura residencial", "cultura de Curitiba"],
    "intermediateTopics": ["design de interiores", "música brasileira"],
    "ignorantTopics": ["finanças pessoais avançadas"],
    "velocidadeAprendizado": "Alta",
    "conscienciaMarca": "Usuário frequente"
  }
}
```

**Divergência com `schemas.py` / legacy:**

- `PersonaSavePayload = { nome, dados: dict }` — `dados` é genérico; o legacy guarda no SQLite como JSON opaco. Precisa ser tipado no backend novo.
- `id` no FE é `number`, mas o legacy usa UUID string (retorno de `persona_service.listar_personas`). O backend novo deve decidir: ou padroniza UUID em todas as rotas (e o FE converte ao receber), ou migra o FE para string.
- Os 5 subobjetos (`narrativa`, `personalidade`, `axiomas`, `conhecimento` + o bloco raiz) correspondem às 5 camadas de `camada_psicografica.py` (prompts 2.1–2.5 em `docs/backend/prompts.md`). O mapeamento é:
  - 2.1 Demografia → campos raiz (idade, classe, escolaridade, bairro, renda, estadoCivil, filhos, idadeFilhos).
  - 2.2 Narrativa → `narrativa`.
  - 2.3 Personalidade → `personalidade`.
  - 2.4 Axiomas → `axiomas`.
  - 2.5 Conhecimento → `conhecimento`.

---

## 6. `EntrevistaResultado` (resultado da pesquisa quali)

Consumido por `features/users/types.ts:149`.

```ts
interface EntrevistaResultado {
  nome: string;
  stats: {
    personas: number;
    blocos: number;
    perguntas: number;
    respostas: number;
  };
  sintese_geral?: SinteseGeral;  // onepage executivo (RN-Q06)
  blocos: SinteseBloco[];        // síntese temática com verbatins
  sintese: Record<string, string>; // @deprecated, kept for compat
  sintese_perguntas: { bloco: string; pergunta: string; sintese: string }[];
  personas: EntrevistaPersona[]; // transcrições integrais
}

interface SinteseGeral {
  resposta_objetivo: string;     // 1–2 frases, máx ~280 chars
  highlights: SinteseHighlight[];// 3–5 achados
  divergencias?: string[];       // opcional, só com tensão entre perfis
  citacao_destaque?: SinteseCitacao;
  numeros?: SinteseNumero[];     // só quando deriváveis de respostas
}

interface SinteseHighlight {
  texto: string;                 // 60–90 chars
  bloco_origem?: string;         // título de SinteseBloco — âncora clicável
}

interface SinteseNumero {
  valor: string;                 // "78%", "4 em 5", "3.2h/dia"
  rotulo: string;
  icone?: "clock" | "users" | "percent" | "currency" | "chart" | "check";
}

interface SinteseBloco {
  titulo: string;
  subtitulo: string;             // 1 frase de resumo
  texto: string;                 // 2–4 parágrafos
  citacoes: SinteseCitacao[];
}

interface SinteseCitacao {
  texto: string;
  persona_id: string;            // string (legacy já usa string; ver cross-reference abaixo)
}

interface EntrevistaPersona {
  persona_id: string;
  nome: string;
  info: { genero: string; idade: number; ocupacao: string; cidade: string };
  respostas: { bloco: string; pergunta: string; resposta: string }[];
}
```

**Exemplo resumido:**

```json
{
  "nome": "Ouvintes Mundo Livre — Pesquisa quali",
  "stats": { "personas": 20, "blocos": 6, "perguntas": 28, "respostas": 560 },
  "sintese_geral": {
    "resposta_objetivo": "A Mundo Livre funciona como marcador de identidade urbana curitibana — o vínculo vem da curadoria e da locução, não só da música.",
    "highlights": [
      { "texto": "Curadoria é citada como diferencial em 17 de 20 entrevistas.", "bloco_origem": "Mundo Livre FM" },
      { "texto": "Locução próxima sustenta escuta no carro em horário de pico.", "bloco_origem": "Entretenimento via rádio" }
    ],
    "numeros": [
      { "valor": "85%", "rotulo": "citam curadoria como razão de fidelidade", "icone": "percent" }
    ],
    "citacao_destaque": { "texto": "A Mundo Livre virou parte do meu trajeto.", "persona_id": "301" }
  },
  "blocos": [
    {
      "titulo": "Mundo Livre FM",
      "subtitulo": "Afinidade vem da curadoria e da locução, mais do que do repertório.",
      "texto": "Dezessete em vinte...",
      "citacoes": [{ "texto": "Eu reconheço as vozes.", "persona_id": "302" }]
    }
  ],
  "sintese_perguntas": [
    { "bloco": "Mundo Livre FM", "pergunta": "O que te faz sair da Mundo Livre?", "sintese": "Propaganda longa é o principal motivo..." }
  ],
  "personas": [
    {
      "persona_id": "301",
      "nome": "Aline Ribeiro",
      "info": { "genero": "Feminino", "idade": 34, "ocupacao": "Arquiteta", "cidade": "Curitiba" },
      "respostas": [
        { "bloco": "Empatização", "pergunta": "Profissão?", "resposta": "Sou arquiteta, sócia de escritório." }
      ]
    }
  ],
  "sintese": {}
}
```

**Divergência com legacy:**

- O legacy tem tabelas `sinteses_entrevista` e `sinteses_perguntas` separadas, mas **não** tem `sintese_geral` nem `blocos[].citacoes`. O backend novo precisa adicionar:
  - Tabela `sinteses_gerais (entrevista_id, resposta_objetivo, highlights JSON, divergencias JSON, citacao_destaque JSON, numeros JSON)`.
  - Tabela `citacoes_bloco (id, entrevista_id, bloco, persona_id, texto)`.
- `persona_id` é `string` no schema do FE (inclusive em mocks). Qualquer persistência nova deve seguir.
- Campo `sintese: Record<string, string>` é explicitamente deprecated no FE — backend novo pode ignorar.

---

## 7. `QuestionnaireBlock` e templates

Consumido por `providers/ReviewContext.tsx:68` (via `review.questionnaireBlocks`) e definido em `src/mocks/ouvintes-questionnaire-mock-data.ts:7`.

```ts
interface QuestionnaireBlock {
  id: string;
  label: string;                 // "Empatização", "Transformação digital"
  questions: string[];
  scope: "global" | string;      // "global" = para toda a review; groupId = só esse grupo
}

interface Template {
  id: "percepcao_marca" | "teste_valor_conceito" | "comportamento_consumo" | "descoberta_segmentos" | "outros";
  label: string;
  description?: string;          // resumo curto exibido no card de template
  hint_blocks?: string[];        // títulos sugeridos de blocos (para preview no seed)
}
```

**Divergência com legacy:** `GET /api/perguntas` retorna "27 templates" — escopo diferente (são prompts para entrevistas, não templates da UI MVP). Não confundir. O endpoint novo `GET /quali/templates` traz **5 opções do MVP** (RN-Q04/Q04b).

---

## 8. `ReviewState` / `ReviewGroup` / `GroupObjective`

Consumido por `providers/ReviewContext.tsx:47`. **Este é estado de sessão do wizard**, não precisa virar entidade persistente no backend — mas o backend precisa aceitar os campos do `ReviewState` como payload ao concluir cada fase (criar grupo, iniciar quali).

```ts
type ProjectPhase = "attributes" | "processing" | "personas" | "audience" | "interviews";

interface ReviewState {
  name?: string;
  tags?: string[];
  descricao: string;
  objetivos: string;             // legado — espelha groupObjectives[0].objetivo
  template?: string;
  contextFileNames?: string[];
  groupObjectives?: GroupObjective[];
  participantes: number;
  groups: ReviewGroup[];
  questionnaireBlocks?: QuestionnaireBlock[];
  phase: ProjectPhase;
  returnTo?: string;
}

interface ReviewGroup {
  id: string;
  label: string;
  description?: string;
  attributes?: { label: string; value: string }[];
  questions?: string[];
  tags?: string[];
  personaIds?: number[];
}

interface GroupObjective {
  groupId: string;
  nome: string;
  objetivo: string;
  contextFileNames?: string[];   // @deprecated
}
```

Esses tipos **não** precisam virar modelos Pydantic; são consumidos pelo FE e traduzidos em payloads de rotas concretas (`POST /persona-groups`, `POST /quali-research`).

---

## 9. `LibraryFile`

Consumido por `features/library/types.ts:2`. Schema já alinhado com Supabase.

```ts
interface LibraryFile {
  id: string;
  owner_id: string;
  parent_id: string | null;      // null = raiz
  name: string;
  type: "file" | "folder";
  mime_type: string | null;
  size_bytes: number | null;
  storage_path: string | null;
  thumbnail_url: string | null;
  is_deleted: boolean;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}
```

**Legacy:** ausente.

---

## 10. `Member` / `Execution` / `AIModel` (settings)

Consumido por `features/settings/types.ts:1-25`.

```ts
interface Member {
  id: string;
  tenant_id: string;             // backend-only
  full_name: string;
  email: string;
  role: "customer-admin" | "customer-member";  // members dentro do tenant cliente; mjv-* não aparece aqui
  avatar_url?: string;
  invited_at?: string;           // backend-only
  joined_at?: string;            // backend-only
}

interface Execution {
  id: string;
  tenant_id: string;
  study_name: string;
  date: string;                  // ISO
  duration: string;              // "2h 15min" — string formatada; backend pode devolver `duration_seconds` e UI formata
  status: "concluido" | "erro" | "em_andamento";
}

interface AIModel {
  id: string;
  tenant_id: string;
  provider: "OpenAI" | "Anthropic" | "Google" | string;
  name: string;
  api_key: string;               // ⚠️ retorno parcial: backend deve mascarar ("sk-proj-...abc")
  base_url: string;
  max_tokens: number;
  enabled: boolean;
  created_at: string;
  updated_at: string;
}

interface TenantSlots {
  admin_used: number;
  admin_max: number;             // hoje hard-coded = 3 (MembersTab.tsx:13)
  user_used: number;
  user_max: number;              // hoje hard-coded = 7 (MembersTab.tsx:14)
}
```

**Divergência com legacy:** `SettingsPayload = { api_key, model, base_url }` cobre um único provider. O schema novo de `AIModel` permite múltiplos providers/modelos simultâneos (lista). O `ModelFormDialog` do FE (`features/settings/components/`) espera essa lista.

---

## 11. Resumo de migração

| Entidade | Existe no legacy? | Ação |
|---|---|---|
| `User` | ❌ | Criar. |
| `Workspace` + `Source` | ❌ | Criar. Decisões de storage (S3? FS?) e RAG (pgvector? chroma?) em [`plano-estrategico-backend.md §10 (§2, §12)`](plano-estrategico-backend.md). |
| `Message` + `SourceUsed` | ❌ | Criar. Manter contrato SSE descrito em `routes-map.md §3`. |
| `PersonaGroup` | ❌ | Criar. Preservar `persona_ids` como FK para `Persona`. |
| `PersonaProfile` | 🟨 persistido como JSON opaco em `personas.dados` | Tipar. Schema do FE (§5) é canônico. |
| `EntrevistaResultado` (`sintese_geral`, `blocos[].citacoes`) | 🟨 parcial | Estender com `sintese_geral` + `citacoes` por bloco. |
| `QuestionnaireBlock` + `Template` | ❌ | Criar. Template é enum fechado (5 + "outros"). |
| `LibraryFile` | ❌ | Criar. Compatível com Supabase Storage. |
| `Member` / `Execution` / `AIModel` / `TenantSlots` | 🟨 `SettingsPayload` cobre 3 campos | Criar os demais. |
