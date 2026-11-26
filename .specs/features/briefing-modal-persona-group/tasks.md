# Briefing Estruturado — Grupo de Personas [US-030A] Tasks

**Spec**: `.specs/features/briefing-modal-persona-group/spec.md`
**Status**: Draft

---

## Execution Plan

### Phase 1: Validação Inline (Sequential)

```
T1 → T2
```

### Phase 2: Persistência de Rascunho (Sequential)

```
T3 → T4
```

### Phase 3: Integração (Sequential)

```
T4 → T5
```

---

## Task Breakdown

### T1: Adicionar estado de erros e validação on-submit no BriefingStep

**What**: Adicionar state `errors` (Record com chaves `name` e `descricao`) ao `BriefingStep`. No handler do botão "Continuar", validar campos obrigatórios antes de chamar `onContinue`. Exibir mensagens de erro inline abaixo dos campos inválidos.
**Where**: `apps/web/src/features/review/steps/BriefingStep.tsx`
**Depends on**: None
**Reuses**: Pattern existente de `text-destructive text-xs` usado em outros formulários do projeto
**Requirement**: BPGP-01, BPGP-02, BPGP-03

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] State `errors` declarado com tipo `{ name?: string; descricao?: string }`
- [ ] Função `validate()` retorna erros ou objeto vazio
- [ ] Botão "Continuar" (ambos: desktop no header e mobile no bottom bar) chama `validate()` antes de `onContinue`
- [ ] Se `validate()` retorna erros, `onContinue` não é chamado e mensagens aparecem
- [ ] Mensagem "Nome do grupo é obrigatório" exibida em `<span className="text-destructive text-xs">` abaixo do Input de Nome quando vazio
- [ ] Mensagem "Perfil das personas é obrigatório" exibida abaixo do Textarea de Perfil quando vazio
- [ ] Focus é colocado no primeiro campo inválido (Nome tem prioridade)
- [ ] Gate check passes: `cd apps/web && npx tsc --noEmit`

**Tests**: none (visual/interaction — sem testes unitários existentes para BriefingStep)
**Gate**: build

---

### T2: Limpar erros on-change (validação reativa)

**What**: Ao alterar o valor de um campo que tem erro ativo, remover a mensagem de erro imediatamente.
**Where**: `apps/web/src/features/review/steps/BriefingStep.tsx` (modificar)
**Depends on**: T1
**Reuses**: Lógica existente de `setField` no componente
**Requirement**: BPGP-04

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] Quando `setField("name", ...)` é chamado e `errors.name` existe, limpa `errors.name`
- [ ] Quando `setField("descricao", ...)` é chamado e `errors.descricao` existe, limpa `errors.descricao`
- [ ] Mensagem desaparece visualmente no mesmo render (sem delay)
- [ ] Gate check passes: `cd apps/web && npx tsc --noEmit`

**Tests**: none
**Gate**: build

---

### T3: Criar hook `useBriefingDraft` para persistência em sessionStorage

**What**: Criar hook customizado que encapsula a lógica de salvar/restaurar/limpar rascunho do briefing em sessionStorage com debounce de 500ms.
**Where**: `apps/web/src/features/review/hooks/use-briefing-draft.ts` (novo arquivo)
**Depends on**: None
**Reuses**: Pattern de sessionStorage do `ReviewContext` (chave `aira:review-state-v2`, try/catch de JSON parse)
**Requirement**: BPGP-05, BPGP-06, BPGP-08, BPGP-09

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] Hook exporta `{ initialDraft, saveDraft, clearDraft, hasDraft }`
- [ ] `initialDraft`: lê sessionStorage key `aira:briefing-draft`, retorna `BriefingData | null`
- [ ] `saveDraft(data: BriefingData)`: salva com debounce de 500ms (useRef para timer)
- [ ] `clearDraft()`: remove a chave do sessionStorage
- [ ] `hasDraft`: boolean indicando se havia rascunho no mount
- [ ] Try/catch em toda operação de storage (graceful degradation)
- [ ] JSON inválido é descartado silenciosamente (retorna null)
- [ ] Gate check passes: `cd apps/web && npx tsc --noEmit`

**Tests**: unit
**Gate**: quick (`cd apps/web && npx vitest run src/features/review/hooks/use-briefing-draft.test.ts`)

---

### T4: Integrar `useBriefingDraft` no ReviewAttributesView

**What**: Usar o hook no `ReviewAttributesView` para inicializar o briefing a partir do rascunho (quando aplicável) e persistir alterações automaticamente. Exibir toast ao restaurar.
**Where**: `apps/web/src/features/review/ReviewAttributesView.tsx` (modificar)
**Depends on**: T3
**Reuses**: `toast` do sonner (já importado no arquivo), lógica de `startAt` existente
**Requirement**: BPGP-05, BPGP-06, BPGP-07, BPGP-08, BPGP-10

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `useBriefingDraft()` chamado no topo do componente
- [ ] Inicialização de `briefing` state segue prioridade: ReviewContext (quando `startAt !== "briefing"`) > rascunho (quando `startAt === "briefing"` e draft existe) > defaults
- [ ] `toast.info("Rascunho restaurado")` exibido quando rascunho é usado
- [ ] `saveDraft(briefing)` chamado dentro de useEffect que observa mudanças no `briefing` (apenas quando `currentStep === "briefing"`)
- [ ] `clearDraft()` chamado dentro de `handleBriefingContinue` (após sucesso)
- [ ] Edit flow (startAt !== "briefing" ou revisita via sidebar) não usa rascunho
- [ ] Gate check passes: `cd apps/web && npx tsc --noEmit`

**Tests**: none (integração visual — testado via gate + typecheck)
**Gate**: build

---

### T5: Verificação fim-a-fim do fluxo

**What**: Rodar typecheck completo e confirmar que o fluxo existente (Continuar → Attributes → Gerar) não regrediu.
**Where**: `apps/web/` (inteiro)
**Depends on**: T1, T2, T3, T4
**Reuses**: Scripts existentes do package.json
**Requirement**: Todos (verificação cruzada)

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `cd apps/web && npx tsc --noEmit` passa sem erros
- [ ] `cd apps/web && npx vitest run` passa (todos os testes existentes)
- [ ] Nenhum import quebrado ou export faltando

**Tests**: none (meta-task de verificação)
**Gate**: full (`cd apps/web && npx tsc --noEmit && npx vitest run`)

---

## Parallel Execution Map

```
Phase 1 (Sequential — validação):
  T1 ──→ T2

Phase 2 (Sequential — draft):
  T3 ──→ T4

Phase 3 (Verification):
  T1, T2, T3, T4 complete → T5

Note: Phase 1 e Phase 2 podem rodar em paralelo entre si,
mas dentro de cada phase a ordem é sequencial.
Representação real:

  ┌→ T1 → T2 ─┐
  │            ├──→ T5
  └→ T3 → T4 ─┘
```

**Parallelism note:** T1/T2 e T3/T4 operam em arquivos diferentes (`BriefingStep.tsx` vs `use-briefing-draft.ts` + `ReviewAttributesView.tsx`). T4 modifica `ReviewAttributesView.tsx` que T1/T2 não tocam. São genuinamente paralelos.

---

## Task Granularity Check

| Task | Scope | Status |
| ---- | ----- | ------ |
| T1: Estado de erros + validação on-submit | 1 arquivo, 1 feature coesa | ✅ Granular |
| T2: Clear on-change | 1 arquivo, 1 comportamento | ✅ Granular |
| T3: Hook useBriefingDraft | 1 arquivo novo, 1 hook | ✅ Granular |
| T4: Integração do hook | 1 arquivo, wiring | ✅ Granular |
| T5: Verificação fim-a-fim | Meta-task | ✅ OK |

---

## Diagram-Definition Cross-Check

| Task | Depends On (body) | Diagram Shows | Status |
| ---- | ----------------- | ------------- | ------ |
| T1 | None | Nenhuma seta entrando | ✅ Match |
| T2 | T1 | T1 → T2 | ✅ Match |
| T3 | None | Nenhuma seta entrando | ✅ Match |
| T4 | T3 | T3 → T4 | ✅ Match |
| T5 | T1, T2, T3, T4 | T2 → T5, T4 → T5 | ✅ Match |

---

## Test Co-location Validation

| Task | Code Layer Created/Modified | Matrix Requires | Task Says | Status |
| ---- | --------------------------- | --------------- | --------- | ------ |
| T1 | React component (UI) | none (sem testes pré-existentes p/ BriefingStep) | none | ✅ OK |
| T2 | React component (UI) | none | none | ✅ OK |
| T3 | Custom hook (logic) | unit (hook testável isoladamente) | unit | ✅ OK |
| T4 | React component (wiring) | none | none | ✅ OK |
| T5 | Meta-verification | full gate | full | ✅ OK |

**Nota:** O projeto não possui TESTING.md formal. A decisão de testar T3 unitariamente vem do fato de ser um hook de lógica pura (sessionStorage + debounce) facilmente testável com vitest + jsdom. Os componentes React (T1, T2, T4) seguem o pattern do projeto que não tem testes unitários para steps de formulário.
