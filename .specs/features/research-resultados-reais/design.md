# Design — /research com resultados reais

**Spec**: `.specs/features/research-resultados-reais/spec.md`
**Escopo**: backend (`apps/api-personas-sinteticas-quali`) + frontend (`apps/web`). Branch: `feature/iniciar-pesquisa-frontend-v2`.

## Fluxo ponta a ponta

```
Hook use-iniciar-pesquisa (stream da entrevista)
   ev "iniciada" → setEntrevistaId(id) [+ guarda id local]
   ev "done"     → NÃO encerra ainda:
        for await (s of sintetizarEntrevista(id)) {        // 2º SSE (POST /sintetizar)
           "progress" → updateProcessing(s.pct, {fase síntese})
           "done"     → break
           "error"    → toast (segue)
        }
        endProcessing(); navigate("/quali/research")
                                   │
                                   ▼
ResearchView (monta com review.entrevistaId)
   useEntrevistaResultados(entrevistaId):
        sem id  → { data: mockFallback, loading:false, error:null }
        com id  → GET /resultados → mapResultados() → { data, loading, error }
   loading → skeleton ; error → retry ; data → render (síntese + respostas reais)
```

`/sintetizar` roda **uma vez** por `done` (no hook), não a cada montagem da ResearchView (evita custo LLM repetido).

---

## Backend

### B1. Reformatar `resultados_entrevista` — `services/entrevista.py` (RES-01)

Trocar o retorno paginado pela forma **agregada por persona** (mesma de `resultados_por_persona`, sem
`status`/`criado_em`). Para evitar duplicação, extrair um helper privado e usá-lo nos dois serviços.

```python
def _agregar_resultados(entrevista_id: str, user_id: str) -> dict:
    row = db.get_entrevista(entrevista_id, user_id)
    if not row:
        raise HTTPException(status_code=404, detail="Entrevista não encontrada")
    total_respostas = db.count_respostas_entrevista(entrevista_id, user_id)
    blocos = db.get_blocos_entrevista(entrevista_id)
    perguntas_count = db.count_perguntas_distintas_entrevista(entrevista_id, user_id)
    respostas_rows = db.get_respostas_entrevista_por_persona(entrevista_id, user_id)
    sintese = db.get_sinteses_entrevista(entrevista_id, user_id)
    sintese_perguntas = db.get_sinteses_perguntas(entrevista_id, user_id)
    personas_dict = {}
    for rr in respostas_rows:
        pid = rr["persona_id"]
        if pid not in personas_dict:
            personas_dict[pid] = {"persona_id": pid, "nome": rr.get("persona_nome") or "Persona desconhecida",
                                  "info": _persona_info_from_dados(rr.get("persona_dados")), "respostas": []}
        personas_dict[pid]["respostas"].append({"bloco": rr["bloco"], "pergunta": rr["pergunta"], "resposta": rr["resposta"]})
    return {
        "row": row, "stats": {"personas": row.get("total_personas") or 0, "blocos": len(blocos),
                              "perguntas": perguntas_count, "respostas": total_respostas},
        "blocos": blocos, "sintese": sintese, "sintese_perguntas": sintese_perguntas,
        "personas": list(personas_dict.values()),
    }

def resultados_entrevista(entrevista_id: str, user_id: str) -> dict:
    agg = _agregar_resultados(entrevista_id, user_id)
    return {"nome": agg["row"]["nome"], "stats": agg["stats"], "blocos": agg["blocos"],
            "sintese": agg["sintese"], "sintese_perguntas": agg["sintese_perguntas"], "personas": agg["personas"]}
```

`resultados_por_persona` passa a reusar `_agregar_resultados` (mantendo `status`/`criado_em` no seu retorno) — refactor opcional, **sem alterar seu contrato**.

### B2. Rota `/resultados` — `routes/entrevistas.py` (RES-02)

```python
@router.get("/entrevistas/{entrevista_id}/resultados")
def resultados_entrevista(entrevista_id: str, user_id: str = Depends(get_current_user_id)):
    return entrevista_service.resultados_entrevista(entrevista_id, user_id)
```

> Remove os query params `bloco/page/per_page` (não mais paginado). 404 preservado (vem do service).

### B3. Testes backend

- Atualizar testes de `resultados_entrevista` (shape novo: `personas[]`, sem `respostas`/`page`/`per_page`).
- Casos: agregação por persona; `sintese`/`sintese_perguntas` vazios antes de sintetizar e populados depois; 404.

---

## Frontend

### F1. Service `sintetizarEntrevista` (SSE) — `features/research/services/entrevistas-sintetizar-sse.ts` (novo) (RES-03)

Espelha o parser SSE de `entrevistas-v2-sse.ts`; **POST sem body**.

```ts
export type SintetizarEvent =
  | { type: "progress"; step: "bloco" | "pergunta"; bloco?: string; pergunta?: string; current: number; total: number; pct: number }
  | { type: "done"; sinteses: Record<string,string>; sinteses_perguntas: { bloco: string; pergunta: string; sintese: string }[] }
  | { type: "error"; detail: string };

export async function* sintetizarEntrevista(
  entrevistaId: string, opts: { token: string | null; signal?: AbortSignal },
): AsyncGenerator<SintetizarEvent> {
  const headers: Record<string,string> = {};
  if (opts.token) headers["Authorization"] = `Bearer ${opts.token}`;
  const res = await fetch(`${API_BASE}/personas/entrevistas/${entrevistaId}/sintetizar`, { method: "POST", headers, signal: opts.signal });
  if (!res.ok) throw new ApiError(res.status, await res.text().catch(() => ""));
  // ... parser linha-a-linha `data:` idêntico (getReader/TextDecoder)
}
```

### F2. Fetch + mapper de resultados — `features/research/services/entrevistas-api.ts` (RES-05)

```ts
export interface ResultadosApi {
  nome: string;
  stats: { personas: number; blocos: number; perguntas: number; respostas: number };
  blocos: string[];
  sintese: Record<string, string>;
  sintese_perguntas: { bloco: string; pergunta: string; sintese: string }[];
  personas: { persona_id: string; nome: string;
    info: { genero?: string|null; idade?: number|null; ocupacao?: string|null; cidade?: string|null };
    respostas: { bloco: string; pergunta: string; resposta: string }[] }[];
}

export function fetchResultados(id: string, token: string | null, customerId?: string | null): Promise<ResultadosApi> {
  return apiFetch<ResultadosApi>(`/personas/entrevistas/${id}/resultados`, { token, headers: tenantHeaders(customerId) });
}

export function mapResultados(api: ResultadosApi): EntrevistaResultado {
  return {
    nome: api.nome,
    stats: api.stats,
    sintese_geral: undefined,                              // backend não fornece
    blocos: api.blocos.map((titulo) => ({
      titulo, subtitulo: "", texto: api.sintese?.[titulo] ?? "", citacoes: [],
    })),
    sintese: api.sintese ?? {},                            // campo deprecated (não usado p/ render)
    sintese_perguntas: api.sintese_perguntas ?? [],
    personas: api.personas.map((p) => ({
      persona_id: p.persona_id, nome: p.nome,
      info: { genero: p.info.genero ?? "", idade: p.info.idade ?? 0, ocupacao: p.info.ocupacao ?? "", cidade: p.info.cidade ?? "" },
      respostas: p.respostas,
    })),
  };
}
```

### F3. Hook do `done` dispara sintetizar — `features/forms/hooks/use-iniciar-pesquisa.ts` (RES-04)

```ts
let entrevistaId: string | null = null;
for await (const ev of iniciarEntrevistaV2(body, { token: accessToken, signal: controller.signal })) {
  if (ev.type === "iniciada") { entrevistaId = ev.entrevista_id; setEntrevistaId(ev.entrevista_id); }
  else if (ev.type === "progress") { updateProcessing(ev.pct, { ... }); }
  else if (ev.type === "done") {
    // fase de síntese — mantém o loading
    if (entrevistaId) {
      try {
        for await (const s of sintetizarEntrevista(entrevistaId, { token: accessToken, signal: controller.signal })) {
          if (s.type === "progress") updateProcessing(s.pct, { subEtapaLabel: "Sintetizando respostas…" });
          else if (s.type === "error") toast.error("Não foi possível gerar a síntese. Os resultados estão disponíveis.");
        }
      } catch (e) { if (!controller.signal.aborted) toast.error("Falha ao gerar a síntese."); }
    }
    endProcessing();
    navigate("/quali/research");
  }
  else if (ev.type === "error") { endProcessing(); toast.error(ev.detail); }
}
```

> O `catch` externo do hook já cobre 422/rede da entrevista. O `/sintetizar` tem try/catch **interno**
> (não bloqueia a navegação se a síntese falhar). `updateProcessing` pode ser reiniciado p/ a fase de síntese.

### F4. ResearchView usa dados reais — `features/research/hooks/use-entrevista-resultados.ts` (novo) + `ResearchView.tsx` (RES-06)

Hook:
```ts
export function useEntrevistaResultados(entrevistaId: string | undefined, mockFallback: EntrevistaResultado) {
  const { accessToken } = useAuth();
  const { customerId } = useTenant?.() ?? { customerId: null };   // se houver provider de tenant
  const [data, setData] = useState<EntrevistaResultado | null>(entrevistaId ? null : mockFallback);
  const [loading, setLoading] = useState(!!entrevistaId);
  const [error, setError] = useState<string | null>(null);
  // useEffect: se entrevistaId → fetchResultados → mapResultados → setData; trata erro; cancela em cleanup.
  // refetch() para o botão "tentar novamente".
  return { data, loading, error, refetch };
}
```

ResearchView:
- Substituir `const data = (activeClusterId && RESULTADOS_POR_CLUSTER[...]) || MOCK` por:
  ```ts
  const mockFallback = (activeClusterId && RESULTADOS_POR_CLUSTER[activeClusterId]) || MOCK_RESULTADOS_MUNDO_LIVRE;
  const { data: realData, loading, error, refetch } = useEntrevistaResultados(review?.entrevistaId, mockFallback);
  const data = realData ?? mockFallback;
  ```
- `loading` → render de skeleton (header + área); `error` → card com mensagem + botão `refetch`.
- Demais consumidores (`activeUsers`/dashboard) seguem mock (fora de escopo) — sem mudança.

### F5. Testes frontend
- `entrevistas-sintetizar-sse.test.ts`: mock fetch SSE → emite progress/done; 422/!ok → ApiError; POST sem body.
- `entrevistas-api` (mapper): `mapResultados` mapeia blocos→SinteseBloco (texto da `sintese`), defaults de `info`, `sintese_geral=undefined`.
- `use-iniciar-pesquisa.test.tsx`: ajustar — no `done`, chama `sintetizarEntrevista` antes de navegar; `error` no sintetizar → navega mesmo assim.
- `use-entrevista-resultados.test.tsx`: sem id → mock; com id → fetch+map; erro → estado de erro + refetch.
- `ResearchView`: smoke de loading/erro/mock (se houver teste; senão, leve).

---

## Arquivos

| Arquivo | Ação | Req |
|---|---|---|
| `api-personas/services/entrevista.py` | editar — `_agregar_resultados` + reshape `resultados_entrevista` | RES-01 |
| `api-personas/routes/entrevistas.py` | editar — rota `/resultados` sem query params | RES-02 |
| `api-personas/tests/...resultados...` | editar — novo shape | RES-01 |
| `web/.../services/entrevistas-sintetizar-sse.ts` | novo — SSE sintetizar | RES-03 |
| `web/.../services/entrevistas-api.ts` | editar — `fetchResultados` + `mapResultados` | RES-05 |
| `web/.../forms/hooks/use-iniciar-pesquisa.ts` | editar — disparo sintetizar no done | RES-04 |
| `web/.../research/hooks/use-entrevista-resultados.ts` | novo — data hook | RES-06 |
| `web/.../research/ResearchView.tsx` | editar — usa hook + loading/erro | RES-06 |

## Decisões de design

1. **Reusar agregação** (`_agregar_resultados`) entre `/resultados` e `/resultados-por-persona` — sem duplicar; contrato do por-persona inalterado.
2. **`/resultados` deixa de paginar** — a página não usa; simplifica o contrato.
3. **Sintetizar no hook (uma vez por done)** — não na montagem da ResearchView (evita re-disparo e custo LLM).
4. **Falha de síntese não bloqueia** — navega e mostra resultados sem síntese (degrade).
5. **Mock como fallback** quando não há `entrevistaId` — preserva jornadas/dev.
6. **Lista de personas/dashboard seguem mock** — fora de escopo; só `data` (síntese+respostas) vira real.

## Riscos

- **Breaking no `/resultados`** (paginado→agregado): sem consumidores hoje (front é mock); seguro. Atualizar testes backend.
- **Custo de LLM** no sintetizar a cada `done`: aceito (uma vez por pesquisa).
- **Match fuzzy persona** (lista mock × `data.personas` real): pode desalinhar respostas; documentado, fora de escopo.
- **Tenant header**: confirmar no Execute se há provider de `customerId` no front (usar `tenantHeaders`); senão omitir.
</content>
