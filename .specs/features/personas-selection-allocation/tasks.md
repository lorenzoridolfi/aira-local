# Tasks: Seleção e Alocação de Personas ao Grupo

**Feature:** personas-selection-allocation  
**Arquivo principal:** `apps/web/src/features/users/UsersView.tsx`  
**Referências:** [spec.md](spec.md) · [context.md](context.md)

---

## Task 1: Adicionar estado de loading ao handleConcluir

| Campo | Valor |
|-------|-------|
| **What** | Criar estado `isSaving` para controlar o loading do botão "Concluir" durante as chamadas de API |
| **Where** | `apps/web/src/features/users/UsersView.tsx` |
| **Depends on** | — |
| **Reuses** | Pattern existente de `useState<boolean>` no mesmo arquivo |
| **Done when** | Estado `isSaving` existe, botão "Concluir" mostra loading spinner quando `true`, botão fica desabilitado durante saving |
| **Tests** | Manual — verificar que botão desabilita e mostra indicador visual |
| **Gate** | `npx tsc --noEmit` passa |
| **Traces** | RF-07, RNF-03 |

---

## Task 2: Implementar lógica de alocação + exclusão no handleConcluir

| Campo | Valor |
|-------|-------|
| **What** | Reescrever `handleConcluir` para: (1) calcular `selectedIds` e `unselectedIds`; (2) chamar `updateGrupoBulk` com as selecionadas (se houver); (3) chamar `deletePersonaBulk` com as não selecionadas (se houver); (4) manter atualização do ReviewContext existente |
| **Where** | `apps/web/src/features/users/UsersView.tsx` — função `handleConcluir` (linha ~175) |
| **Depends on** | Task 1 (usa `isSaving`) |
| **Reuses** | `personasApi.updateGrupoBulk()`, `personasApi.deletePersonaBulk()` de `personas-api.ts`; `useAuth().accessToken` já importado |
| **Done when** | handleConcluir chama APIs corretas com os IDs certos conforme cenários: (1) todas selecionadas → apenas bulk-grupo, sem delete; (2) parcial → bulk-grupo + bulk-delete; (3) nenhuma selecionada → apenas bulk-delete |
| **Tests** | Manual — gerar personas, desselecionar algumas, clicar Concluir, verificar no backend que alocação e exclusão ocorreram |
| **Gate** | `npx tsc --noEmit` passa |
| **Traces** | RF-05, RF-06, RNF-01, RNF-02 |

**Lógica detalhada:**
```ts
const handleConcluir = async () => {
  setIsSaving(true);
  try {
    const groupId = resolvedGroups[0]?.id;
    const allIds = users.map(u => u.id);
    const selected = allIds.filter(id => selectedIds.has(id));
    const unselected = allIds.filter(id => !selectedIds.has(id));

    const promises: Promise<unknown>[] = [];

    if (selected.length > 0 && groupId) {
      promises.push(personasApi.updateGrupoBulk(accessToken, { ids: selected, grupo: groupId }));
    }
    if (unselected.length > 0) {
      promises.push(personasApi.deletePersonaBulk(accessToken, { ids: unselected }));
    }

    await Promise.all(promises);

    // Atualizar ReviewContext (lógica existente)
    if (review) { ... }

    toast.success("Personas salvas!");
    navigate("/personas", { state: { selectedGroupIds: ... } });
  } catch {
    toast.error("Erro ao salvar seleção de personas");
  } finally {
    setIsSaving(false);
  }
};
```

---

## Task 3: Feedback visual — toast de sucesso/erro e navegação

| Campo | Valor |
|-------|-------|
| **What** | Garantir que (1) toast de sucesso aparece após operação bem-sucedida com mensagem adequada; (2) toast de erro aparece em caso de falha sem navegar; (3) navegação para `/personas` acontece apenas no sucesso |
| **Where** | `apps/web/src/features/users/UsersView.tsx` — dentro do try/catch do `handleConcluir` |
| **Depends on** | Task 2 |
| **Reuses** | `toast` de `sonner` já importado; `navigate` já importado |
| **Done when** | Sucesso → toast.success + navigate; Falha → toast.error + permanece na tela |
| **Tests** | Manual — simular erro (ex: offline) e verificar que toast de erro aparece sem navegar |
| **Gate** | `npx tsc --noEmit` passa |
| **Traces** | RF-08, RF-09 |

---

## Task 4: Tornar handleConcluir async e ajustar botão mobile

| Campo | Valor |
|-------|-------|
| **What** | (1) O botão CTA mobile (bottom bar) também precisa respeitar `isSaving`; (2) ambos os botões (desktop no PageHeader + mobile na bottom bar) devem ficar disabled + loading durante a operação |
| **Where** | `apps/web/src/features/users/UsersView.tsx` — botões nas linhas ~211 e ~302 |
| **Depends on** | Task 1 |
| **Reuses** | Prop `disabled` do `Button`; pode usar ícone `Loader2` de lucide-react para spinner |
| **Done when** | Ambos os botões mostram loading state e ficam disabled durante `isSaving` |
| **Tests** | Manual — testar tanto em viewport desktop quanto mobile |
| **Gate** | `npx tsc --noEmit` passa |
| **Traces** | RF-07 |

---

## Resumo de Dependências

```
Task 1 (loading state) ─┬─→ Task 2 (lógica API) ──→ Task 3 (feedback)
                         └─→ Task 4 (botão mobile)
```

Tasks 3 e 4 são paralelas — ambas dependem de 1 e 2, mas não dependem entre si.

---

## Checklist de Validação Final

- [ ] Gerar personas via briefing → chega em `/personas/selection`
- [ ] Todas iniciam selecionadas (checkbox azul)
- [ ] Desselecionar 3 personas → counter atualiza
- [ ] Clicar "Concluir" → botão mostra loading
- [ ] Backend recebe `bulk-grupo` com as selecionadas + `bulk-delete` com as 3
- [ ] Toast de sucesso aparece
- [ ] Navega para `/personas`
- [ ] Cenário: desselecionar TODAS → Concluir → `bulk-delete` com todos os IDs, sem `bulk-grupo`
- [ ] Cenário: manter todas selecionadas → Concluir → `bulk-grupo` com todos, sem `bulk-delete`
- [ ] Cenário: erro de rede → toast de erro, permanece na tela
