# Spec: endpoint SSE de geração de entrevista com resultado final consolidado

> Status: **DRAFT — aguardando aprovação antes do Design/Tasks/Execute**
> Criado em 2026-06-24. Base: análise de fluxo em
> [`../quali-iniciar-pesquisa-fluxo/FLUXO.md`](../quali-iniciar-pesquisa-fluxo/FLUXO.md).

## 1. Contexto e problema

Hoje, o botão **"Iniciar pesquisa"** (`QualiFormsView`) dispara **três** chamadas
HTTP em sequência para chegar à tela de resultados (`/quali/research`):

1. `POST /personas/entrevistas/v2/iniciar` (SSE) — gera respostas; `done` retorna só `{ total, processadas }`.
2. `POST /personas/entrevistas/{id}/sintetizar` (SSE) — gera as sínteses; `done` retorna `{ sinteses, sinteses_perguntas }`.
3. `GET /personas/entrevistas/{id}/resultados` (JSON) — `ResearchView` busca o payload agregado para renderizar.

Isso gera três round-trips, três contratos de erro distintos e um estado
intermediário em que a tela de resultados precisa re-buscar tudo do zero.

## 2. Objetivo

Entregar **um único endpoint SSE** que:
- gera as respostas das personas e emite **progresso** em tempo real;
- (encadeado, sempre) gera as **sínteses por bloco/pergunta**, emitindo progresso;
- (encadeado, sempre) gera a **síntese geral** (`sintese_geral`) via LLM;
- ao final, emite no próprio stream o **payload completo de apresentação** —
  superconjunto do que `GET /personas/entrevistas/{id}/resultados` retorna hoje,
  **incluindo `sintese_geral`** — para que o frontend renderize `ResearchView`
  **sem requisição adicional** e sem depender de mocks.

Resultado esperado: o frontend passa de 3 chamadas para 1; a tela de resultados
recebe os dados prontos pelo evento final do stream.

> Decisões (rodada de discussão 2026-06-24): **Q1** = gerar `sintese_geral` no
> backend agora; **Q2** = síntese sempre encadeada (sem flag); **Q3** = endpoint
> novo `POST /v2/gerar`, mantendo os antigos.

## 3. Escopo

### Dentro do escopo
- Novo endpoint backend SSE `POST /personas/entrevistas/v2/gerar` em `apps/api-personas-sinteticas-quali`.
- Reuso de `iniciar_entrevista_v2_stream`, do fluxo de síntese e de
  `_agregar_resultados`/`resultados_entrevista` (`services/entrevista.py`).
- **Novo passo de geração de `sintese_geral`** via LLM (resposta ao objetivo,
  highlights, números, divergências, citação destaque) + **persistência** dela.
- Novo service/hook no frontend (`apps/web`) que consome o stream e popula o
  estado para `ResearchView`, dispensando o `GET /resultados`.

### Fora do escopo
- Dados do `ResearchDashboard` (`chipsByBlock`), que continuam mock.
- Alteração do schema das tabelas existentes de respostas/sínteses
  (`respostas_entrevista`, `sinteses_entrevista`, `sinteses_perguntas`) — exceto
  a **nova** persistência de `sintese_geral` (ver FR-07/Q1-design).
- Remoção dos endpoints antigos (`/v2/iniciar`, `/sintetizar`, `/resultados`) —
  permanecem para retrocompatibilidade.

## 4. Requisitos funcionais

| ID | Requisito |
|----|-----------|
| **FR-01** | Expor um novo endpoint `POST /personas/entrevistas/v2/gerar` que retorna `StreamingResponse` `text/event-stream`. Body do `/v2/iniciar` atual **acrescido de `objetivo`** (necessário para `sintese_geral.resposta_objetivo`): `{ nome, objetivo, questionario: { blocos: [{ titulo_bloco, perguntas[] }] }, persona_ids[] }`. |
| **FR-02** | Autenticação e escopo idênticos ao fluxo atual: `Bearer` token + resolução de `user_id`/`tenant_id` (mesmas dependências de `routes/entrevistas.py`). |
| **FR-03** | Persistir a entrevista (RDS) e emitir o evento `iniciada` com `{ entrevista_id, perguntas_encontradas, blocos[], total_personas }` antes de iniciar o processamento. |
| **FR-04** | Durante a **geração** das respostas, emitir eventos `progress` por persona: `{ fase: "geracao", persona_id?, persona_nome?, ok?, current, total, pct }`. |
| **FR-05** | Após a geração, encadear a **síntese por bloco/pergunta** e emitir eventos `progress`: `{ fase: "sintese", step: "bloco"\|"pergunta", bloco?, pergunta?, current, total, pct }`. |
| **FR-06** | Após a síntese, gerar a **`sintese_geral`** via LLM a partir do `objetivo` + respostas + sínteses, emitindo `progress` `{ fase: "sintese_geral", pct }`, e **persistir** o resultado para reuso por `GET /resultados`. Schema/forma de persistência definidos no Design. |
| **FR-07** | Ao concluir, emitir **um evento final** `resultado` cujo `data` é o payload completo de apresentação (ver §6) — superconjunto de `ResultadosApi` **incluindo `sintese_geral`** preenchida. |
| **FR-08** | Em qualquer falha, emitir evento `error` com `{ fase, detail }`. Falhas de **síntese** ou **síntese geral** NÃO devem abortar a entrega do resultado: emitir `error` com a `fase` correspondente e ainda assim emitir `resultado` com o que houver (sínteses vazias / `sintese_geral` ausente), preservando o comportamento tolerante atual. |
| **FR-09** | Garantir cancelamento limpo: se o cliente desconecta (`request.is_disconnected`), interromper o processamento sem deixar threads órfãs. |
| **FR-10** | Frontend: novo service async-generator (espelhando `entrevistas-v2-sse.ts`) + hook que consome o stream, atualiza progresso no `ReviewContext` (`beginProcessing`/`updateProcessing`/`endProcessing`) e, no evento `resultado`, popula o estado consumido por `ResearchView` (mapeado via `mapResultados` → `EntrevistaResultado`). |
| **FR-11** | Frontend: `handleStartResearch` passa a usar o novo fluxo único; `ResearchView` renderiza a partir do payload recebido pelo stream **sem** disparar `GET /resultados` quando os dados já vieram do stream. |
| **FR-12** | Preservar `setEntrevistaId(entrevista_id)` no evento `iniciada`, mantendo `RequirePhase phase="interviews"` e a navegação para `/quali/research`. |

## 5. Requisitos não-funcionais

| ID | Requisito |
|----|-----------|
| **NFR-01** | Sem regressão de latência percebida: o progresso deve aparecer no mesmo ritmo do fluxo atual (eventos `progress` por persona/bloco). |
| **NFR-02** | Reuso máximo — não duplicar a lógica de geração/síntese/agregação; orquestrar funções existentes em `services/entrevista.py`. |
| **NFR-03** | Contrato SSE versionado e documentado (linha `data: {json}` newline-delimited, como os streams atuais). |
| **NFR-04** | Resiliência: timeouts e retries de LLM herdados do fluxo atual; sem novos limites hardcoded sem log. |

## 6. Contrato do evento final (`resultado`)

Superconjunto do retorno de `GET /personas/entrevistas/{id}/resultados`
(consumido por `ResearchView` via `mapResultados`), **agora com `sintese_geral`**:

```typescript
{
  nome: string;
  stats: { personas: number; blocos: number; perguntas: number; respostas: number };
  blocos: string[];
  sintese: Record<string, string>;            // { "Bloco X": "texto…" }
  sintese_perguntas: Array<{ bloco: string; pergunta: string; sintese: string }>;
  personas: Array<{
    persona_id: string;
    nome: string;
    info: { genero: string | null; idade: number | null; ocupacao: string | null; cidade: string | null };
    respostas: Array<{ bloco: string; pergunta: string; resposta: string }>;
  }>;
  sintese_geral?: {                            // gerada via LLM (FR-06); ausente só em falha tolerada
    resposta_objetivo: string;                 // 1–2 frases (~max 280 chars)
    highlights: Array<{ texto: string; bloco_origem?: string }>;   // 3–5 achados
    divergencias?: string[];                   // 1–2 tensões entre perfis
    citacao_destaque?: { texto: string; persona_id: string };
    numeros?: Array<{ valor: string; rotulo: string; icone?: "clock"|"users"|"percent"|"currency"|"chart"|"check" }>;
  };
}
```

> `sintese_geral` segue o tipo `SinteseGeral` já existente no frontend
> (`apps/web/src/features/users/types.ts`), hoje preenchido só por mocks.

### Sequência de eventos SSE
```
iniciada   → { entrevista_id, perguntas_encontradas, blocos[], total_personas }
progress*  → { fase: "geracao", persona_id?, persona_nome?, ok?, current, total, pct }
progress*  → { fase: "sintese", step, bloco?, pergunta?, current, total, pct }
progress   → { fase: "sintese_geral", pct }
resultado  → { ...ResultadosApi, sintese_geral }   // payload de apresentação completo
error?     → { fase, detail }                       // tolerante p/ sintese e sintese_geral (FR-08)
```

## 7. Critérios de aceitação

- **AC-01** (FR-01..FR-07): chamar `POST /v2/gerar` com body válido produz, na ordem,
  os eventos `iniciada` → `progress(geracao)*` → `progress(sintese)*` →
  `progress(sintese_geral)` → `resultado`; o `resultado` traz respostas, sínteses
  e `sintese_geral` preenchida.
- **AC-02** (FR-08): forçando erro na síntese OU na síntese geral, o stream emite
  `error` com a `fase` correspondente e mesmo assim emite `resultado` com
  `personas[]` preenchido (sínteses/`sintese_geral` ausentes conforme a falha).
- **AC-03** (FR-11): após "Iniciar pesquisa", a aba Network mostra **uma** requisição
  ao backend de geração; `ResearchView` renderiza `SinteseGeralCard`, `SinteseBlocos`
  e respostas **sem** chamada a `/resultados`.
- **AC-04** (FR-09): desconectar o cliente no meio da geração faz o servidor
  **parar de emitir/consumir** o stream (best-effort); as threads de persona já
  submetidas concluem em background — não há cancelamento hard (decisão R1).
- **AC-05** (NFR-02): nenhuma lógica de geração/síntese/agregação duplicada — diff
  do backend orquestra funções já existentes (exceto o passo novo de `sintese_geral`).
- **AC-06** (FR-06): `sintese_geral` é persistida; um `GET /resultados` posterior à
  geração também a retorna (não é exclusiva do stream).

## 8. Questões abertas (decidir no Design)

Resolvidas na discussão de 2026-06-24: ~~Q1~~ (gerar no backend), ~~Q2~~ (sempre
encadeada), ~~Q3~~ (novo `POST /v2/gerar`). Restam decisões de **Design**:

- **D1 — Persistência de `sintese_geral`:** nova tabela `sinteses_gerais_entrevista`
  (1 linha por entrevista, campos JSON) vs. coluna JSON em `entrevistas`. Definir no Design.
- **D2 — Origem do `objetivo`:** confirmar que o frontend envia
  `review.groupObjectives[groupId]` no novo campo `objetivo` do body.
- **D3 — Prompt/modelo da `sintese_geral`:** definir prompt, schema Pydantic de
  saída e modelo (reuso do `llm_model` de DB) que produzem highlights/números/citação
  ancorados em `persona_id` reais (para o lookup de avatar no frontend).

## 9. Arquivos impactados (previsão)

**Backend** (`apps/api-personas-sinteticas-quali`)
- `routes/entrevistas.py` — nova rota.
- `services/entrevista.py` — orquestração (reuso de `iniciar_entrevista_v2_stream`, síntese e `_agregar_resultados`).

**Frontend** (`apps/web`)
- `src/features/research/services/` — novo service SSE (espelho de `entrevistas-v2-sse.ts`).
- `src/features/forms/hooks/use-iniciar-pesquisa.ts` — consumir o stream único + popular resultado.
- `src/features/forms/QualiFormsView.tsx` — `handleStartResearch`.
- `src/features/research/ResearchView.tsx` / `hooks/use-entrevista-resultados.ts` — consumir resultado do estado em vez de `GET /resultados` quando disponível.

## 10. Rastreabilidade

| Requisito | Origem |
|-----------|--------|
| FR-01..FR-06, FR-12 | Fluxo atual §2–§4 do FLUXO.md (iniciar v2 + SSE) |
| FR-05, FR-08 | Fluxo de síntese §3.3 do FLUXO.md |
| FR-06, §6 | Mapeamento `ResultadosApi`/`EntrevistaResultado` da tela `/quali/research` |
| FR-10, FR-11 | `useIniciarPesquisa`, `ResearchView`, `use-entrevista-resultados` |
