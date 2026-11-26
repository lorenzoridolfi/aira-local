# Context: Seleção e Alocação de Personas

Decisões do PO/Designer capturadas em 2026-06-18.

---

## Decisões

### D-01: Confirmação antes de excluir não selecionados

**Decisão:** Não exibir dialog de confirmação separado. A exclusão ocorre apenas ao clicar "Concluir" — o ato de desselecionar já é intencional e o botão "Concluir" é o trigger explícito.

### D-02: Comportamento com todas desselecionadas

**Decisão:** Permitir. Ao desselecionar TODAS as personas e clicar "Concluir", o sistema irá excluir todas as personas do grupo. O botão "Concluir" permanece habilitado sempre.

**Implicação:** O grupo ficará sem personas alocadas (vazio). O `deletePersonaBulk` será chamado com todos os IDs.

### D-03: Tabs "Briefing / Personas"

**Decisão:** Não implementar — já estão implementadas no `AppLayout.tsx` (linhas 19-22):
```ts
const CREATION_TABS = [
  { value: "briefing", label: "Briefing", path: "/personas/briefing" },
  { value: "personas", label: "Personas", path: "/personas/selection" },
] as const;
```

**Verificação:** Tabs habilitam progressivamente conforme `phase` do ReviewContext. A tab "Personas" só fica clicável quando `phase >= "personas"` (guardada por `RequirePhase` na rota).

---

## Impacto nas regras de negócio

| Cenário | Comportamento esperado |
|---------|----------------------|
| Todas selecionadas → Concluir | `updateGrupoBulk(all)` + nenhum delete |
| Algumas selecionadas → Concluir | `updateGrupoBulk(selected)` + `deletePersonaBulk(unselected)` |
| Nenhuma selecionada → Concluir | Nenhum `updateGrupoBulk` + `deletePersonaBulk(all)` |
