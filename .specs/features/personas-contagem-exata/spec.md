# Garantia de Contagem Exata de Personas Geradas

## Problem Statement

Na página `/personas/briefing`, o usuário informa quantas personas quer gerar (ex: 12, via slider 1–20). O sistema cria os atributos e depois gera as personas, mas entrega uma quantidade **diferente** da solicitada — e ainda reporta sucesso ("10 personas geradas com sucesso!") sem sinalizar a divergência.

**Causa raiz:** a geração dos perfis básicos é uma única chamada LLM com `response_model=ListaPersonasV3`, cujo schema (`personas: List[PersonaIndividualV3]`) **não tem constraint de tamanho**. A LLM pode devolver menos (ou mais) que `quantidade` por token limit / comportamento do modelo. O código então confia em `total = len(perfis)` e itera sobre o que veio, sem reconciliar com `quantidade`. O passo determinístico `_validar_e_corrigir_perfis` corrige aderência de atributos por persona, mas **nunca ajusta a contagem**.

## Goals

- [ ] O sistema gera **exatamente** `quantidade` personas (a solicitada pelo usuário), ou falha de forma explícita se não conseguir.
- [ ] O fix é aplicado num ponto único que cobre os dois fluxos SSE (`gerar_direto_sse` e `gerar_personas_sse`).
- [ ] A mensagem de conclusão reflete a contagem correta e nunca afirma sucesso com contagem divergente silenciosa.

## Out of Scope

| Feature | Reason |
| --- | --- |
| Mudar o slider/limites do frontend (1–20) | Comportamento de captura está correto; campo `participantes` → `quantidade` chega certo no backend |
| Refatorar o pipeline v3 / camada psicográfica | Bug é de contagem, não de qualidade do conteúdo das personas |
| Distribuição estatística (proporções de gênero/classe) | Já tratada em `_validar_e_corrigir_perfis`; fora do escopo deste fix |
| Paralelizar/otimizar latência da geração | Pode aumentar levemente a latência no caso de retry; aceitável (decisão do usuário) |

---

## User Stories

### P1: Receber exatamente a quantidade solicitada ⭐ MVP

**User Story**: Como usuário do briefing de personas, quero que o sistema gere exatamente o número de personas que informei, para que a amostra corresponda ao que pedi.

**Why P1**: É o bug reportado. Sem isso, a feature entrega resultado incorreto e silencioso.

**Decisão de produto (gray area resolvida):** **Garantir contagem exata com retry top-up.**
- Se a LLM devolver **mais** que `quantidade` → truncar para `quantidade`.
- Se devolver **menos** → re-chamar a geração pedindo apenas as faltantes e concatenar, repetindo até atingir `quantidade` ou esgotar um teto de tentativas.
- Se esgotar o teto sem completar → **falhar de forma explícita** (erro SSE), não entregar parcial silenciosamente.

**Acceptance Criteria**:

1. WHEN o usuário solicita N personas e a LLM retorna exatamente N THEN o sistema SHALL entregar as N personas sem chamadas extras.
2. WHEN a LLM retorna mais que N THEN o sistema SHALL truncar determinísticamente para as primeiras N.
3. WHEN a LLM retorna menos que N THEN o sistema SHALL re-chamar a geração pedindo somente a diferença (N − atual) e concatenar, até atingir N ou o teto de tentativas.
4. WHEN o teto de tentativas é atingido sem completar N THEN o sistema SHALL emitir um evento de erro SSE explícito (não um evento de conclusão com contagem menor).
5. WHEN a reconciliação de contagem termina THEN `_validar_e_corrigir_perfis` SHALL ser aplicado sobre o conjunto final de N perfis (aderência de atributos preservada).

**Independent Test**: Mockar `_llm_structured` para retornar 10 perfis quando pedidos 12; verificar que o resultado final tem 12 (com 1 top-up) e que a iteração/SSE usa 12.

---

### P1: Mensagem e progresso consistentes com a contagem solicitada

**User Story**: Como usuário, quero que o progresso e a mensagem final reflitam o número correto, para não ser informado de uma contagem errada.

**Why P1**: Mesmo com a reconciliação, `evento_concluido` ignora `total_personas` e usa `len(personas_salvas)`. Precisa ser consistente.

**Acceptance Criteria**:

1. WHEN a geração conclui com sucesso THEN o evento `concluido` SHALL reportar a quantidade solicitada (= N, igual ao total real após reconciliação).
2. WHEN `total = len(perfis)` é usado para dimensionar o loop de workers THEN ele SHALL ser igual a `quantidade` (garantido pela reconciliação no passo anterior).

**Independent Test**: Após geração de 12, o payload do evento `concluido` traz `quantidade: 12` e `len(personas) == 12`.

---

## Edge Cases

- WHEN `quantidade == 1` THEN o sistema SHALL gerar exatamente 1 (sem distribuição round-robin obrigatória).
- WHEN a LLM retorna 0 perfis (exceção/fallback `perfis = []`) THEN o retry top-up SHALL tentar novamente; se esgotar, erro explícito.
- WHEN o top-up sucessivamente devolve menos que o pedido (LLM "teimosa") THEN o teto de tentativas SHALL evitar loop infinito.
- WHEN a quantidade pedida é o máximo (20) THEN o comportamento de truncar/top-up SHALL valer igualmente.
- WHEN o top-up gera perfis "a mais" numa rodada (pediu 2, vieram 3) THEN o resultado final SHALL ser truncado para N.

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| PCNT-01 | P1: Contagem exata (truncar excesso) | Execute | Verified |
| PCNT-02 | P1: Contagem exata (top-up faltantes) | Execute | Verified |
| PCNT-03 | P1: Falha explícita ao esgotar tentativas | Execute | Verified |
| PCNT-04 | P1: `_validar_e_corrigir_perfis` sobre conjunto final N | Execute | Verified |
| PCNT-05 | P1: `evento_concluido`/progresso consistentes com N | Execute | Verified |

**Coverage:** 5 total, 5 implementadas e cobertas por testes, 0 sem cobertura.

## Implementação (Execute — concluído)

- `gerador_personas.py`: `PersonaCountError` + `PERSONA_TOPUP_MAX_TENTATIVAS = 3`; `_gerar_perfis_basicos` reescrito com helper interno `_gerar_lote(qtd)` + laço de reconciliação (top-up das faltantes → truncar excesso → erro explícito ao esgotar teto). Ponto único cobre ambos os SSE.
- `schemas_personas.py`: `ListaPersonasV3.personas` com `min_length=1` + descrição reforçando "gere EXATAMENTE a quantidade" (nudge secundário).
- `services/persona.py`: `total = quantidade` nos dois fluxos; `PersonaCountError` capturada → evento `{tipo: 'erro', mensagem}` (consumido pelo front em `ReviewAttributesView.tsx:254`).
- `services/progress.py`: `evento_concluido` agora inclui `total_personas`.
- Testes: `tests/test_persona_count_reconciliation.py` (7 casos: exato/trunca/top-up/multi-rodada/teto-esgotado/qtd=1) + asserção `total_personas` em `tests/test_progress.py`. **43 passed.**

---

## Success Criteria

- [ ] Solicitar 12 personas resulta em exatamente 12 salvas/retornadas, em runs repetidos.
- [ ] Nenhum evento `concluido` reporta contagem diferente da solicitada.
- [ ] Falha controlada (erro SSE) quando impossível atingir N, sem entrega parcial silenciosa.
- [ ] Ambos os fluxos (`gerar_direto_sse` e `gerar_personas_sse`) cobertos pelo mesmo ponto de reconciliação.

---

## Pontos de Código (causa raiz confirmada)

Diretório real do build: `apps/api-personas-sinteticas-quali` (NÃO `api-personas-tmp`/`_old`).

| Ponto | Arquivo | Linha aprox. | Observação |
| --- | --- | --- | --- |
| Schema sem `min/max_length` | `schemas_personas.py` | 447–448 | `ListaPersonasV3.personas: List[...]` |
| Geração single-shot da lista | `gerador_personas.py` | 647–693 | `_gerar_perfis_basicos` → `_llm_structured(response_model=ListaPersonasV3)`; **ponto único ideal p/ reconciliação** |
| Correção determinística (não mexe em contagem) | `gerador_personas.py` | 433–582, 680 | `_validar_e_corrigir_perfis` |
| `total = len(perfis)` (direto) | `services/persona.py` | ~428 | `gerar_direto_sse` |
| `total = len(perfis)` (preview) | `services/persona.py` | ~364 | `gerar_personas_sse` |
| Mensagem final ignora `total_personas` | `services/progress.py` | 136–143 | `evento_concluido` usa `len(personas_salvas)` |
| Validação 1–20 (correta) | `routes/personas.py` | 141, 146–193 | `MAX_PERSONAS_POR_REQUISICAO = 20` |

**Abordagem recomendada:** centralizar a reconciliação (truncar + top-up + teto + erro) **dentro de `_gerar_perfis_basicos`** (ou um wrapper que ele chame), de modo que ambos os fluxos SSE recebam sempre uma lista de tamanho N. Assim `total = len(perfis)` passa a ser trivialmente == `quantidade`, e `evento_concluido` fica consistente ao alinhar com `quantidade`.
