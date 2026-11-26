# Design — Criar questionário via agente de IA

**Feature:** `quali-criar-questionario-ia`
**Status:** Aguardando aprovação para Execute

## Visão geral

```
ObjectivesStep ("Criar questionário")
   │ handleRun() — QualiResearchView.tsx
   ▼
useCriarQuestionario() ── useMutation ──► questionarioApi.gerar(token, payload)
   │ apiFetch POST /personas/questionarios/gerar          (1 chamada por groupObjective)
   ▼
API Gateway (3000) ── httpProxy /personas, rewritePrefix '' + headers x-user-sub ─►
   ▼
FastAPI api-personas (5802)  POST /questionarios/gerar      routes/questionarios.py
   │ Depends(get_current_user_id) + Depends(get_llm_provider)
   ▼
services/questionario.gerar_questionario(objetivo, grupo_nome, contexto, provider)
   │ make_camada(provider) → CamadaPsicografica
   │ _llm_structured(messages, RoteiroEstruturadoInput)   ← agente de IA (OpenAI/Azure)
   ▼
RoteiroEstruturadoInput { blocos: [{ titulo_bloco, perguntas[] }] }   (= bloco/pergunta de respostas_entrevista)
   ▲
   │ resposta JSON síncrona
front mapeia → QuestionnaireBlock[] (scope=groupId) → review.questionnaireBlocks → navigate("/quali/forms")
```

## Decisões de arquitetura

1. **Reuso do schema existente como contrato de saída.** O output é `RoteiroEstruturadoInput`
   (`schemas.py`), já usado pelo fluxo de entrevista v2 e normalizado por
   `utils/roteiro.perguntas_de_roteiro_estruturado()` para `[{bloco, pergunta}]` — a mesma
   granularidade das colunas `bloco`/`pergunta` da entidade `respostas_entrevista`. Não
   criamos um schema novo de saída.

2. **Structured output em vez de parsing manual.** Usamos
   `CamadaPsicografica._llm_structured(messages, RoteiroEstruturadoInput)`
   (`camada_psicografica.py:200`), que força o LLM a retornar JSON validado contra o Pydantic
   e já tem retry/refusal handling. Isso garante AC QUEST-08 (roteiro inválido → erro).

3. **Provider e auth reutilizados.** `Depends(get_llm_provider)` (OpenAI/Azure, modelo via DB
   setting) e `Depends(get_current_user_id)` (x-user-sub do gateway). Sem novas credenciais.

4. **Ordem de registro de rota.** `questionarios.router` deve ser incluído em `main.py`
   **antes** de `personas.router` (que tem o curinga `GET/DELETE /{persona_id}`). Como o path
   é `/questionarios/gerar` (2 segmentos) não colidiria com `/{persona_id}` (1 segmento), mas
   registrar antes evita qualquer ambiguidade futura e segue o comentário já existente.

5. **Efêmero por design.** Nenhuma escrita em DB. O endpoint é puro (objetivo → roteiro).

## Backend — componentes

### `schemas.py` (adição)

```python
class GerarQuestionarioPayload(BaseModel):
    objetivo: str = Field(..., min_length=1)
    grupo_id: Optional[str] = None      # rastreabilidade/escopo no front (não persiste)
    grupo_nome: Optional[str] = None    # contexto para o prompt
    contexto: Optional[List[str]] = None  # nomes de arquivos de contexto (apenas hint textual)
```

Saída: `RoteiroEstruturadoInput` (já existe).

### `services/questionario.py` (novo)

```python
from typing import List, Optional
from infra.llm_client import LLMProvider
from services.camada_helper import make_camada
from schemas import RoteiroEstruturadoInput

SYSTEM = (
    "Você é um especialista em pesquisa qualitativa. A partir de um objetivo de pesquisa, "
    "elabore um roteiro de entrevista em profundidade, organizado em blocos temáticos, cada "
    "um com perguntas abertas, claras e não-indutoras."
)

def _montar_user_prompt(objetivo: str, grupo_nome: Optional[str], contexto: Optional[List[str]]) -> str:
    partes = [f"OBJETIVO DA PESQUISA:\n{objetivo.strip()}"]
    if grupo_nome:
        partes.append(f"PÚBLICO/GRUPO: {grupo_nome}")
    if contexto:
        partes.append("MATERIAIS DE CONTEXTO: " + ", ".join(contexto))
    partes.append(
        "Gere um roteiro com 3 a 6 blocos temáticos. Cada bloco deve ter um título curto "
        "(titulo_bloco) e de 3 a 6 perguntas abertas. Não inclua respostas."
    )
    return "\n\n".join(partes)

def gerar_questionario(
    objetivo: str,
    grupo_nome: Optional[str],
    contexto: Optional[List[str]],
    *,
    provider: LLMProvider,
) -> RoteiroEstruturadoInput:
    camada = make_camada(provider)
    messages = [
        {"role": "system", "content": SYSTEM},
        {"role": "user", "content": _montar_user_prompt(objetivo, grupo_nome, contexto)},
    ]
    return camada._llm_structured(messages, RoteiroEstruturadoInput)
```

> Nota: `_llm_structured` retorna instância validada de `RoteiroEstruturadoInput`. Se o LLM
> recusar/retornar nulo após retries, levanta exceção → o endpoint converte em HTTP error.

### `routes/questionarios.py` (novo)

```python
from fastapi import APIRouter, Depends, HTTPException
from infra.llm_client import LLMProvider, get_llm_provider
from auth_dependency import get_current_user_id
from schemas import GerarQuestionarioPayload, RoteiroEstruturadoInput
from services import questionario as questionario_service

router = APIRouter()

@router.post("/questionarios/gerar", response_model=RoteiroEstruturadoInput)
def gerar_questionario(
    payload: GerarQuestionarioPayload,
    provider: LLMProvider = Depends(get_llm_provider),
    user_id: str = Depends(get_current_user_id),
):
    try:
        return questionario_service.gerar_questionario(
            payload.objetivo,
            payload.grupo_nome,
            payload.contexto,
            provider=provider,
        )
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Falha ao gerar questionário: {e}")
```

### `main.py` (alteração)

```python
from routes import health, settings, perguntas, processar, personas, entrevistas, questionarios
...
app.include_router(questionarios.router, dependencies=_auth)   # antes de personas.router
app.include_router(personas.router,      dependencies=_auth)
```

## Frontend — componentes

### `services/questionario-api.ts` (novo)

```typescript
import { apiFetch } from "@/lib/api";

export interface GerarQuestionarioPayload {
  objetivo: string;
  grupo_id?: string;
  grupo_nome?: string;
  contexto?: string[];
}

export interface RoteiroBloco { titulo_bloco: string; perguntas: string[] }
export interface RoteiroEstruturado { blocos: RoteiroBloco[] }

export const questionarioApi = {
  gerar: (token: string | null, payload: GerarQuestionarioPayload): Promise<RoteiroEstruturado> =>
    apiFetch<RoteiroEstruturado>("/personas/questionarios/gerar", {
      token,
      method: "POST",
      body: JSON.stringify(payload),
    }),
};
```

### `hooks/use-criar-questionario.ts` (novo)

```typescript
import { useAuth } from "@/providers/AuthProvider";
import { useMutation } from "@/hooks/use-mutation";
import { questionarioApi, type GerarQuestionarioPayload } from "../services/questionario-api";

export function useCriarQuestionario() {
  const { accessToken } = useAuth();
  return useMutation({
    mutationFn: async (payload: GerarQuestionarioPayload) => {
      if (!accessToken) throw new Error("Não autenticado");
      return questionarioApi.gerar(accessToken, payload);
    },
    errorMessage: "Não foi possível gerar o questionário. Tente novamente.",
  });
}
```

### `QualiResearchView.tsx` — `handleRun` (alteração)

Substitui a simulação de 3s + seed mock por:

```typescript
const criar = useCriarQuestionario();

const handleRun = async () => {
  if (!review) return;
  const objectives = review.groupObjectives ?? [];

  // 1 chamada por grupo, scope = groupId
  const results = await Promise.all(
    objectives.map((o) =>
      criar.mutate({
        objetivo: o.objetivo,
        grupo_id: o.groupId,
        grupo_nome: o.nome,
        contexto: o.contextFileNames,
      }).then((r) => ({ groupId: o.groupId, roteiro: r })),
    ),
  );

  if (results.some((r) => !r.roteiro)) return; // erro já tratado pelo toast do useMutation

  const blocks = results.flatMap(({ groupId, roteiro }) =>
    (roteiro!.blocos ?? []).map((b, i) => ({
      id: `${groupId}-${i}-${slug(b.titulo_bloco)}`,
      label: b.titulo_bloco,
      questions: b.perguntas,
      scope: groupId,
    })),
  );

  setReview({
    ...review,
    questionnaireBlocks: blocks,
    objetivos: objectives[0]?.objetivo ?? "",
    contextFileNames: objectives.flatMap((o) => o.contextFileNames ?? []),
    phase: "audience",
  });

  startProcessing(() => navigate("/quali/forms"), "research");
};
```

> Detalhe de implementação a resolver no Execute: `useMutation.mutate` é por-instância; para
> N grupos em paralelo, ou usamos uma única instância com `Promise.all` (estado `isPending`
> compartilhado é suficiente para o botão) ou movemos a iteração para dentro de uma
> `mutationFn` que faz os N `apiFetch`. A segunda opção é mais limpa para o estado de loading
> — decidir na task BE/FE de wiring. Recomendado: `mutationFn` recebe `objectives[]` e faz
> `Promise.all` internamente, retornando `QuestionnaireBlock[]` já mapeado.

### `ObjectivesStep.tsx` (alteração)

Botão "Criar questionário": adicionar `isLoading`/`disabled` a partir do `isProcessing` já
existente + estado de pending da mutation (propagado por prop, mantendo o padrão atual de
`onRun`/`isProcessing`).

## Impacto no fluxo `/quali/forms`

`useEnsureGroupQuestionnaire` só semeia quando **não** há bloco com `scope === groupId`. Como
`handleRun` agora popula `review.questionnaireBlocks` com `scope = groupId` antes de navegar,
o seed mock **não dispara** (fallback preservado para grupos sem geração). Nenhuma mudança
estrutural em `/quali/forms` é necessária.

## Riscos / observações

- **Discrepância de doc:** STACK.md/INTEGRATIONS.md dizem "Anthropic"; o código real usa
  OpenAI/Azure (`infra/llm_client.py`). O design segue o **código real** (`get_llm_provider`).
  Atualizar os docs é item separado (fora de escopo aqui).
- **Latência:** geração síncrona por grupo. Com vários grupos em `Promise.all`, o tempo total
  ~ maior chamada. Aceitável para o MVP; o `startProcessing` já cobre a transição visual.
- **`_llm_structured` exige modelo com suporte a structured output.** O default `gpt-4o`
  suporta. Se o setting `llm_model` apontar para modelo sem suporte, cair para `_llm_chat` +
  `_parse_json_response` + `RoteiroEstruturadoInput.model_validate` é o plano B (anotar na task).
</content>
