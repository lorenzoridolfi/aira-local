# [US-030B] Design — Progresso Linear na Geração de Personas

## Decisão Arquitetural

**Abordagem:** Substituição in-place do cálculo em `calcular_progresso()` — sem novos módulos, sem novos endpoints, sem mudança de contrato SSE (apenas adição de campos).

**Justificativa:** O sistema já funciona end-to-end (backend emite → frontend consome). A mudança é puramente algorítmica no ponto de cálculo, com propagação trivial dos 2 campos novos.

## Algoritmo Linear

### Fórmula atual (baseada em pesos)

```python
# Para múltiplas personas:
fator_persona_completa = (persona_atual / total_personas) * 100
fator_sub_etapa = (1 / total_personas) * (acumulado_antes / peso_total) * 100
progresso = fator_persona_completa + fator_sub_etapa
```

Problema: pesos variáveis (2 a 15) causam saltos irregulares. "narrativa" (peso 15) avança ~15% de uma vez; "voz" (peso 2) avança ~2%.

### Fórmula nova (linear por contagem)

```python
etapas_por_persona = len(etapas)              # 11 (padrão) | 10 (sem perfis) | 12 (arquivo)
total_etapas = total_personas * etapas_por_persona
etapa_global_atual = (persona_atual * etapas_por_persona) + posicao_sub_etapa
progresso_percentual = (etapa_global_atual / total_etapas) * 100
```

Cada etapa tem peso idêntico: `100 / total_etapas` por cento.

### Exemplos de progressão

**2 personas, fluxo padrão (11 etapas cada = 22 total):**

| Persona | Sub-etapa | etapa_global | progresso% |
|---------|-----------|-------------|-----------|
| 0 | perfis (pos=0) | 0 | 0.0% |
| 0 | narrativa (pos=1) | 1 | 4.5% |
| 0 | personalidade (pos=2) | 2 | 9.1% |
| 0 | ... | ... | ... |
| 0 | prompt (pos=10) | 10 | 45.5% |
| 1 | narrativa (pos=1) | 12 | 54.5% |
| 1 | ... | ... | ... |
| 1 | prompt (pos=10) | 21 | 95.5% |
| — | concluido | — | 100% |

**3 personas, confirmar-preview (10 etapas cada = 30 total):**
- Cada etapa = 3.33%
- Persona 2, etapa "resumo" (pos=8): global = 2*10 + 8 = 28 → 93.3%

## Mudanças no Código

### 1. `services/progress.py` — `calcular_progresso()`

```python
def calcular_progresso(
    persona_atual: int,
    total_personas: int,
    sub_etapa_key: str,
    persona_nome: Optional[str] = None,
    *,
    skip_perfis: bool = False,
    modo_arquivo: bool = False,
) -> dict:
    # Seleciona lista de etapas (sem mudança)
    if modo_arquivo:
        etapas = ETAPAS_ARQUIVO
        index = _INDEX_ARQUIVO
    elif skip_perfis:
        etapas = _ETAPAS_SEM_PERFIS
        index = _INDEX_SEM_PERFIS
    else:
        etapas = ETAPAS_PADRAO
        index = _INDEX_PADRAO

    info = index.get(sub_etapa_key)
    etapas_por_persona = len(etapas)
    total_etapas = total_personas * etapas_por_persona

    # Cálculo linear
    posicao = info["posicao"] if info else 0
    etapa_global_atual = (persona_atual * etapas_por_persona) + posicao
    progresso = (etapa_global_atual / total_etapas) * 100 if total_etapas > 0 else 0
    progresso = round(min(progresso, 99.9), 1)

    return {
        # Campos existentes (mantidos)
        "tipo": "progresso",
        "etapa": "perfis" if sub_etapa_key == "perfis" else "persona",
        "progresso_percentual": progresso,
        "persona_atual": persona_atual,
        "total_personas": total_personas,
        "persona_nome": persona_nome,
        "sub_etapa": sub_etapa_key,
        "sub_etapa_label": info["label"] if info else sub_etapa_key,
        "sub_etapa_atual": posicao,
        "total_sub_etapas": etapas_por_persona,
        "atual": persona_atual,
        "total": total_personas,
        # Campos novos
        "etapa_global_atual": etapa_global_atual,
        "total_etapas": total_etapas,
    }
```

### 2. `services/progress.py` — cleanup

- Remover variáveis `peso_total`, `acumulado_antes` do retorno (ficam na estrutura `_INDEX_*` mas não são usados no cálculo)
- O campo `"peso"` em `ETAPAS_PADRAO` permanece na tupla (não quebra nada, pode ser útil para ETA ponderado futuro)
- A função `_build_index()` permanece — ainda provê `posicao` e `label`

### 3. Frontend — `SSEChunk` interface

```typescript
export interface SSEChunk {
  // ... campos existentes ...
  etapa_global_atual?: number;
  total_etapas?: number;
}
```

### 4. Frontend — `ProcessingMeta` interface

```typescript
export interface ProcessingMeta {
  personaAtual?: number;
  totalPersonas?: number;
  personaNome?: string | null;
  subEtapaLabel?: string | null;
  isSimulated?: boolean;
  // Novos
  etapaGlobalAtual?: number;
  totalEtapas?: number;
}
```

### 5. Frontend — `ReviewAttributesView.tsx` (propagação)

```typescript
updateProcessing(progress, {
  personaAtual: chunk.persona_atual,
  totalPersonas: chunk.total_personas,
  personaNome: chunk.persona_nome,
  subEtapaLabel: chunk.sub_etapa_label,
  etapaGlobalAtual: chunk.etapa_global_atual,
  totalEtapas: chunk.total_etapas,
});
```

## Fluxo de Dados (sem mudança estrutural)

```
Backend (persona.py)         Backend (progress.py)         Frontend
─────────────────────       ──────────────────────       ─────────
_worker_persona()    ──→    calcular_progresso()    ──→   SSE chunk
  _emit("narrativa")          formula linear              ↓
                               + campos novos         updateProcessing()
                                                         ↓
                                                    ProcessingMeta
                                                    { etapaGlobalAtual, totalEtapas }
```

## Considerações

1. **Backward compat:** Se algum consumer antigo depender de `progresso_percentual` ser baseado em pesos, ele verá valores diferentes. Isso é intencional — o valor antigo era incorreto/confuso.

2. **Pulse timer no frontend:** O `PULSE_MAX = 7` pode colidir com o progresso real do primeiro evento (que agora será exatamente `0%` ou `4.5%` para 2 personas). O `Math.max` existente no `updateProcessing` já garante que o progresso real substitui o simulado — sem mudança necessária.

3. **Evento "concluida" emitido por `_worker_persona`:** Esse evento manual (linha 303-314 do persona.py) emite `progresso_percentual: ((i+1)/total)*100`. Esse valor agora pode divergir do linear por etapa. **Decisão:** manter como está — é um evento de "persona X concluída" (milestone) e o frontend pode usá-lo como confirmação visual. O progresso real já terá chegado a ~(i+1)*etapas_por_persona/total_etapas*100 via o último `_emit("prompt")`.

4. **Testes:** Refatorar `test_progress.py` para validar linearidade em vez de pesos acumulados.
