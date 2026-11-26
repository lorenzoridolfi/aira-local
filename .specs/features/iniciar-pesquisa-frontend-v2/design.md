# Design — Iniciar Pesquisa (frontend) v2

**Spec**: `.specs/features/iniciar-pesquisa-frontend-v2/spec.md`
**Escopo**: P1 + P2 (P3 deferida). Somente `apps/web`.

## Visão geral

```
QualiFormsView.handleStartResearch()
        │ (monta roteiro do grupo ativo + persona_ids selecionados + nome)
        ▼
useIniciarPesquisa()  ── orquestra ──┐
   beginProcessing("interviews")     │
        │                            │
        ▼                            │
entrevistas-v2-sse.iniciarEntrevistaV2(formData, {token, signal})
   → fetch multipart → res.body.getReader() → async generator de eventos SSE
        │                            │
        ├─ evento "iniciada" ───────►│ setReview({...review, entrevistaId})
        ├─ evento "progress" ───────►│ updateProcessing(pct, meta)
        ├─ evento "done" ───────────►│ endProcessing() + navigate("/quali/research")
        └─ evento "error" / 422 / rede ► endProcessing() + toast(error)
```

Reuso máximo do que já existe: o parser de stream SSE (linha-a-linha `data:`) é idêntico ao de
`personas-sse.ts`; o único delta é o **corpo multipart** (FormData em vez de JSON) e o **shape dos
eventos** (carregam `type`).

---

## Componentes

### 1. Service: `features/research/services/entrevistas-v2-sse.ts` (novo) — IPF-03, IPF-08

Espelha `personas-sse.ts:streamSSE`, mas:
- `body: FormData` e **sem** header `Content-Type` (o browser define o boundary multipart).
- `Authorization: Bearer <token>` quando há token.
- Tipos de evento próprios (carregam `type`), conforme o backend (`services/entrevista.py`):

```ts
const API_BASE = (import.meta as any).env?.VITE_API_URL ?? "http://localhost:3000";

export type EntrevistaV2Event =
  | { type: "iniciada"; entrevista_id: string; perguntas_encontradas: number; blocos: string[]; total_personas: number }
  | { type: "progress"; persona_id?: string; persona_nome?: string | null; ok?: boolean; current: number; total: number; pct: number }
  | { type: "done"; total: number; processadas: number }
  | { type: "error"; detail: string };

export interface IniciarEntrevistaV2Opts { token: string | null; signal?: AbortSignal; }

export async function* iniciarEntrevistaV2(
  form: FormData,
  opts: IniciarEntrevistaV2Opts,
): AsyncGenerator<EntrevistaV2Event> {
  const headers: Record<string, string> = {};
  if (opts.token) headers["Authorization"] = `Bearer ${opts.token}`;

  const res = await fetch(`${API_BASE}/personas/entrevistas/v2/iniciar`, {
    method: "POST",
    headers,                 // <- NÃO setar Content-Type (multipart boundary automático)
    body: form,
    signal: opts.signal,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new ApiError(res.status, text || `iniciar v2 falhou: ${res.status}`); // 422 vem aqui
  }
  // ... parser linha-a-linha idêntico ao streamSSE de personas-sse.ts (getReader/TextDecoder/buffer)
  // yield JSON.parse(jsonStr) as EntrevistaV2Event;
}
```

> O parser SSE (getReader/TextDecoder/split por `\n`/prefixo `data:`) é **copiado** de `personas-sse.ts`.
> Decisão: **duplicar** o parser (≈30 linhas) em vez de extrair um helper compartilhado agora — mantém
> a entrega cirúrgica e sem tocar o fluxo de personas. Extração de helper comum fica como melhoria futura.
> Reusar `ApiError` de `@/lib/api` para o 422 preservar o `status`.

### 2. Mapper: `features/forms/lib/blocks-to-roteiro.ts` (novo) — IPF-01, IPF-02

Inverso do `roteiroToBlocks` existente (`entrevistas-api.ts:176-195`).

```ts
import type { QuestionnaireBlock } from "@/mocks";
import type { RoteiroEstruturado } from "@/features/quali-research/services/questionario-api";

/** Blocos do grupo ativo → roteiro estruturado { blocos:[{titulo_bloco, perguntas}] }. */
export function blocksToRoteiro(blocks: QuestionnaireBlock[], scope: string): RoteiroEstruturado {
  return {
    blocos: blocks
      .filter((b) => b.scope === scope)
      .map((b) => ({ titulo_bloco: b.label, perguntas: b.questions })),
  };
}

/** Serializa o roteiro como File .json para o campo multipart `arquivo`. */
export function roteiroToFile(roteiro: RoteiroEstruturado): File {
  return new File([JSON.stringify(roteiro)], "roteiro.json", { type: "application/json" });
}
```

> O backend detecta conteúdo estruturado por `{blocos:[...]}` (ou nome `.json`); enviar `roteiro.json`
> garante o caminho estruturado e evita o fallback regex.

### 3. Hook: `features/forms/hooks/use-iniciar-pesquisa.ts` (novo) — IPF-04..07, IPF-09..12

Orquestra a chamada e o processing. Reusa `useAuth` (token), `useReview` (begin/update/end + setReview),
`useNavigate`, `toast` (sonner).

```ts
export function useIniciarPesquisa() {
  const { accessToken } = useAuth();
  const { review, setReview, beginProcessing, updateProcessing, endProcessing } = useReview();
  const navigate = useNavigate();
  const abortRef = useRef<AbortController | null>(null);
  const runningRef = useRef(false);                       // IPF-11: guard anti-duplo-disparo

  // IPF-12: aborta ao desmontar
  useEffect(() => () => abortRef.current?.abort(), []);

  const iniciar = useCallback(async (args: {
    blocks: QuestionnaireBlock[]; scope: string; nome: string; personaIds: string[];
  }) => {
    if (runningRef.current) return;                        // IPF-11
    runningRef.current = true;
    const controller = new AbortController();
    abortRef.current = controller;

    const roteiro = blocksToRoteiro(args.blocks, args.scope);
    const form = new FormData();
    form.append("arquivo", roteiroToFile(roteiro));        // IPF-01
    form.append("nome", args.nome);
    form.append("persona_ids", args.personaIds.join(","));

    beginProcessing("interviews");                          // IPF-04
    try {
      for await (const ev of iniciarEntrevistaV2(form, { token: accessToken, signal: controller.signal })) {
        if (ev.type === "iniciada") {
          setReview({ ...review!, entrevistaId: ev.entrevista_id });   // IPF-05
        } else if (ev.type === "progress") {
          updateProcessing(ev.pct, {                                   // IPF-06
            personaAtual: ev.current, totalPersonas: ev.total, personaNome: ev.persona_nome ?? null,
          });
        } else if (ev.type === "done") {
          endProcessing();                                             // IPF-07
          navigate("/quali/research");
        } else if (ev.type === "error") {
          endProcessing(); toast.error(ev.detail);                     // IPF-10
        }
      }
    } catch (e) {
      if (controller.signal.aborted) return;               // desmontagem silenciosa (IPF-12)
      endProcessing();                                     // IPF-09
      toast.error(mensagemDeErro(e));                      // 422 → mensagem amigável
    } finally {
      runningRef.current = false;
    }
  }, [accessToken, review, setReview, beginProcessing, updateProcessing, endProcessing, navigate]);

  return { iniciar };
}
```

> **Detalhe**: `review` no closure pode ficar stale entre eventos. Como só usamos `review` no `iniciada`
> (primeiro evento) e logo após o usuário não edita, é aceitável; para robustez, usar o updater funcional
> via um setter dedicado (ver Componente 4) ou capturar `review` no momento do disparo. A task vai usar a
> abordagem mais segura (setter dedicado `setEntrevistaId`).

### 4. `ReviewContext` — campo `entrevistaId` + setter — IPF-05

- `ReviewState` ganha `entrevistaId?: string` (entrevista **criada** — distinto de `editingEntrevistaId`,
  que aciona o modo edição/PUT do wizard).
- Para evitar closure stale e não exigir o objeto `review` inteiro, expor um setter pontual:
  `setEntrevistaId(id: string)` no contexto, que faz `setReviewInternal(prev => prev ? {...prev, entrevistaId:id} : prev)`.
- Atualizar a interface `ReviewContextValue` e o `value` do provider.

### 5. `QualiFormsView` — wiring — IPF-01, IPF-03

Trocar `handleStartResearch` para usar o hook:

```ts
const { iniciar } = useIniciarPesquisa();
const handleStartResearch = () => {
  if (!validation.ok) return;
  if (review) setReview({ ...review, phase: "interviews" });   // mantém: libera tab Resultado
  iniciar({
    blocks: questionnaireBlocks,
    scope: group.id,
    nome: review?.name ?? group.label,                          // fallback de nome
    personaIds: [...selectedParticipants],
  });
};
```

> Remove a dependência de `startProcessing` neste handler (o hook usa `beginProcessing`). O botão já é
> desabilitado por `!validation.ok`; o guard `runningRef`/`isProcessing` cobre o duplo-clique (IPF-11).

---

## Contrato de eventos (backend → front)

| Evento backend (`type`) | Campos usados | Ação no front |
|---|---|---|
| `iniciada` | `entrevista_id` | `setEntrevistaId(id)` |
| `progress` | `pct`, `current`, `total`, `persona_nome` | `updateProcessing(pct, meta)` |
| `done` | — | `endProcessing()` + `navigate("/quali/research")` |
| `error` | `detail` | `endProcessing()` + `toast.error(detail)` |
| HTTP 422 (sem stream) | corpo de erro | `throw ApiError(422)` → catch → `toast.error` |

---

## Arquivos

| Arquivo | Ação | Req |
|---|---|---|
| `features/research/services/entrevistas-v2-sse.ts` | **novo** — service SSE multipart | IPF-03, IPF-08 |
| `features/forms/lib/blocks-to-roteiro.ts` | **novo** — mapper + serialização File | IPF-01, IPF-02 |
| `features/forms/hooks/use-iniciar-pesquisa.ts` | **novo** — hook orquestrador | IPF-04..07, IPF-09..12 |
| `providers/ReviewContext.tsx` | **editar** — `entrevistaId` + `setEntrevistaId` | IPF-05 |
| `features/forms/QualiFormsView.tsx` | **editar** — wiring do handler | IPF-01, IPF-03 |

## Decisões de design

1. **Duplicar o parser SSE** (não extrair helper agora) — entrega cirúrgica, zero-toque no fluxo de personas.
2. **`entrevistaId` separado de `editingEntrevistaId`** — semânticas distintas (resultado novo vs. modo edição).
3. **Setter pontual `setEntrevistaId`** — evita closure stale do `review` dentro do loop de eventos.
4. **Sem upload de arquivo do usuário** — `roteiro.json` é gerado a partir do questionário em memória.
5. **`ApiError` reusado** — preserva o `status` 422 para mensagem de erro adequada.

## Testes (ver TESTING.md — Vitest + Testing Library)

- `blocks-to-roteiro.test.ts` — unit puro: filtra por scope, mapeia label→titulo_bloco, preserva ordem; `roteiroToFile` gera `.json`.
- `entrevistas-v2-sse.test.ts` — unit: mock `fetch` com ReadableStream de chunks `data:` → generator emite eventos na ordem; 422 → `ApiError`.
- `use-iniciar-pesquisa.test.tsx` — unit/integration leve: mock do service → verifica `beginProcessing`/`updateProcessing`/`endProcessing`/`navigate`/`setEntrevistaId` e o caminho de erro (toast).
- `QualiFormsView.test.tsx` — ajustar/estender: clique dispara `iniciar` com payload correto; sem regressão na validação/disable.

## Riscos

- **`apiFetch` não serve p/ multipart** (força `application/json`) → por isso o service novo usa `fetch` cru. ✔ mitigado.
- **CORS/headers do gateway** — a chamada passa pelo gateway (porta 3000 / `VITE_API_URL`); headers `x-user-*` são injetados pelo gateway a partir do Bearer (já é assim no GET /personas). Sem ação no front.
- **Closure stale do `review`** — mitigado pelo setter pontual (decisão 3).
</content>
