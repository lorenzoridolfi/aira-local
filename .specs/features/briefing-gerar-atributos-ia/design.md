# Design — Briefing gera atributos via IA

> Spec: [spec.md](./spec.md) · Status: **aguardando aprovação para Execute**

## Decisões de design (resolvem DSGN-01..03 da spec)

- **DSGN-01 (fallback em erro)** → **toast + bloquear avanço**. Não usar mock como
  fallback silencioso (mascararia a falha — anti-padrão já registrado no projeto). O usuário
  permanece no `BriefingStep` e pode tentar de novo.
- **DSGN-02 (loading)** → estado `isGeneratingAttrs` no `ReviewAttributesView`, propagado ao
  `BriefingStep` via prop `isSubmitting`; o botão **Continuar** (header + bottom bar mobile)
  fica `disabled` com spinner enquanto a IA gera.
- **DSGN-03 (mapeador)** → função pura `mapAtributosToChips` em
  `apps/web/src/features/review/lib/map-atributos-to-chips.ts`, com teste vitest em
  `features/review/lib/__tests__/` (espelha `features/research/lib/__tests__/chip-parsers.test.ts`).
- **DSGN-04 (novo — sync B2B/B2C)** → o `useEffect` de sync de audience
  (`ReviewAttributesView.tsx:110`) injeta `MOCK_B2B_ATTRIBUTES`. Como o mapeador já produz
  chips `category="b2b"` quando `tipo_publico=B2B`, e a troca de audience só ocorre no
  `BriefingStep` (antes da geração, que regera tudo — D3), o efeito permanece relevante apenas
  para o **edit flow** (`startAt="attributes"`, sem geração). Mantemos o efeito; a tarefa de
  verificação (T6) confirma que não há bloco "Profissional" duplicado após gerar em B2B.

## Fluxo alvo (to-be)

```
BriefingStep (Continuar) ──onContinue──▶ ReviewAttributesView.handleBriefingContinue (async)
                                              │
                                              │ 1. setIsGeneratingAttrs(true)
                                              │ 2. personasApi.gerarAtributos(token, payload)
                                              │      payload = {
                                              │        quantidade: participantes,
                                              │        instrucoes: descricao,
                                              │        tipo_publico: audience==='b2b'?'B2B':'B2C',
                                              │        nome_grupo: name,
                                              │        perfil_personas: descricao,
                                              │        contexto_produto: contexto?.trim() || null,
                                              │      }
                                              │ 3. chips = mapAtributosToChips(resp, audience)
                                              │ 4. cria grupo (state) + setGroupAttrs(grupo.id, chips)
                                              │ 5. setReview({...phase:'attributes'}); setCurrentStep('attributes')
                                              │ 6. erro → toast.error + permanece no briefing
                                              │ 7. finally → setIsGeneratingAttrs(false)
                                              ▼
                                        AttributesStep (chips gerados por IA)
```

> Observação: o estado de atributos hoje é duplo (global `attributes` + por grupo
> `groupAttributes`). Como `handleBriefingContinue` cria o **primeiro grupo**, os chips
> gerados são gravados em `setGroupAttrs(firstGroup.id, ...)`. O `AttributesStep` já resolve
> via `getGroupAttrs(groups[0].id)` quando há grupos. Manter coerência com `handleGenerate`
> (`effectiveAttributes = groups.length>0 ? getGroupAttrs(groups[0].id) : attributes`).

## Backend — mudança mínima (FR-07)

`gerador_personas._gerar_atributos` e `schemas.AtributosPayload` **já suportam** os campos.
Só o serviço/rota precisam repassá-los:

```python
# services/persona.py
def gerar_atributos(quantidade, instrucoes, tipo_publico=None,
                    nome_grupo=None, perfil_personas=None, contexto_produto=None,
                    *, provider):
    camada = make_camada(provider)
    gerador = GeradorPersonas(camada)
    return gerador._gerar_atributos(
        instrucoes, quantidade, tipo_publico=tipo_publico,
        nome_grupo=nome_grupo, perfil_personas=perfil_personas,
        contexto_produto=contexto_produto,
    )

# routes/personas.py — no handler:
return persona_service.gerar_atributos(
    payload.quantidade, payload.instrucoes,
    tipo_publico=payload.tipo_publico,
    nome_grupo=payload.nome_grupo,
    perfil_personas=payload.perfil_personas,
    contexto_produto=payload.contexto_produto,
    provider=provider,
)
```

## Frontend — tipos (FR-08)

```ts
// personas-api.ts
export interface AtributosPayload {
  quantidade: number;
  instrucoes: string;
  tipo_publico?: string | null;
  nome_grupo?: string | null;
  perfil_personas?: string | null;
  contexto_produto?: string | null;
}

export interface AtributoGerado { id: string; nome: string; tags: string[]; }
export interface CategoriaAtributos { id: string; nome: string; atributos: AtributoGerado[]; }
export interface AtributosResponse {
  tipo_publico: string;
  nome_grupo: string;
  resumo_grupo: string;
  resumo_contexto_produto: string;
  categorias: CategoriaAtributos[];
}
// gerarAtributos: Promise<AtributosResponse>
```

## Frontend — mapeador (DSGN-03)

```ts
// features/review/lib/map-atributos-to-chips.ts
const B2B_IDS = new Set(["setor_atividade","porte_empresa","cargo","autoridade_decisao","kpis_profissionais"]);
const RANGE_IDS = new Set(["faixa_etaria","renda","renda_familiar"]);

function chipCategory(catId: string, attrId: string): AttributeChip["category"] {
  if (catId === "comportamentais") return "behavioral";
  if (B2B_IDS.has(attrId)) return "b2b";
  return "demographic";
}
function chipType(attrId: string, tags: string[]): AttributeChip["type"] {
  if (RANGE_IDS.has(attrId)) return "range";
  return tags.length > 1 ? "list" : "freetext";
}
export function mapAtributosToChips(resp: AtributosResponse): AttributeChip[] {
  return resp.categorias.flatMap((cat) =>
    cat.atributos.map((a) => ({
      id: a.id,
      label: a.nome,
      value: (a.tags ?? []).join(", "),
      type: chipType(a.id, a.tags ?? []),
      category: chipCategory(cat.id, a.id),
      source: "ai" as const,
    })),
  );
}
```

> Não filtrar por audience no mapeador: o backend já devolve B2B **ou** B2C conforme
> `tipo_publico` enviado. Os ids B2B só aparecem quando o backend os gerou.

## Frontend — BriefingStep (FR-02)

Adicionar prop opcional `isSubmitting?: boolean`. Botão Continuar (header md+ e bottom bar):
`disabled={!canContinue || isSubmitting}` + spinner (`<Loader2 className="animate-spin"/>`
de `lucide-react`) + label "Gerando…" quando `isSubmitting`.

## Riscos / atenções

- **Tempo do LLM**: 10–30s. O loading bloqueia a UI do briefing — aceitável; sem timeout
  custom no front além do default do `apiFetch`.
- **Range B2C de quantidade**: `participantes` já é 1–20 (slider). Sem risco de 400.
- **Compat de chamadores**: novos params do serviço backend são `None` por default (NFR-03).
