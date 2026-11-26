# Tarefas: Exclusao de Personas (Integracao Frontend)

## Grafo de Dependencias

```
T1 ─┐
T2 ─┼─→ T3 ──→ T4 ──→ T5
    │
    └──────────────────→ T5
```

- T1 e T2 sao paralelas (mudancas de assinatura independentes)
- T3 depende de T1+T2 (propaga novos tipos pelo grid)
- T4 depende de T3 (conecta a confirmacao + chamada API correta na view pai)
- T5 depende de T3 (branch separado — modal explorer recebe exclusao)

---

## T1: Corrigir assinatura do callback de exclusao no `PersonaCard` [P]

**O que:** Alterar prop `onDelete` de `(ids: string[]) => Promise<void>` para `(cluster: PersonaGroup) => void`. Remover a chamada inline `[cluster.id].filter(Boolean)` — apenas passa o objeto cluster.

**Onde:** `apps/web/src/features/synthetic-users/components/PersonaCard.tsx`

**Depende de:** Nada

**Concluido quando:**
- Prop `onDelete` tipada como `(cluster: PersonaGroup) => void`
- Dropdown "Apagar" chama `onDelete(cluster)`
- Nenhum dialog de confirmacao neste componente (movido para o pai na T4)

**Verificacao:** `npx tsc --noEmit` passa (checagem de tipos)

---

## T2: Corrigir assinatura do callback de exclusao no `PersonaListItem` [P]

**O que:** Alterar prop `onDelete` de `(ids: string[]) => Promise<void>` para `(cluster: PersonaGroup) => void`. Remover o dialog de confirmacao inline e `handleConfirmDelete` — o pai ira tratar a confirmacao (T4).

**Onde:** `apps/web/src/features/synthetic-users/components/PersonaListItem.tsx`

**Depende de:** Nada

**Concluido quando:**
- Prop `onDelete` tipada como `(cluster: PersonaGroup) => void`
- Botao de exclusao chama `onDelete(cluster)` diretamente
- `ResponsiveAlertDialog` inline, estado `confirmOpen` e estado `isDeleting` removidos
- Imports limpos (remover ResponsiveAlertDialog* nao utilizados)

**Verificacao:** `npx tsc --noEmit` passa

---

## T3: Propagar nova assinatura pelo `SyntheticUsersGrid`

**O que:** Atualizar o tipo da prop `onDeleteRun` e conecta-la ao `PersonaCard` e `PersonaListItem`.

**Onde:** `apps/web/src/features/synthetic-users/components/SyntheticUsersGrid.tsx`

**Depende de:** T1, T2

**Mudancas:**
- Prop `onDeleteRun`: `(ids: string[]) => Promise<void>` → `(cluster: PersonaGroup) => void`
- No modo grid: `PersonaCard` `onDelete` recebe `onDeleteRun` diretamente
- No modo lista: `PersonaListItem` `onDelete` recebe `onDeleteRun` diretamente
- O `onDelete` do `RunGroupHeader` tambem precisa atualizacao — ele exclui todos os clusters de um grupo de disparo. Alterar para coletar os `persona_ids` de todos os clusters do grupo e chamar a API bulk.

**Concluido quando:**
- Tipos compilam sem erros
- `PersonaCard` e `PersonaListItem` recebem `onDelete` com tipo correto
- Exclusao do `RunGroupHeader` coleta `persona_ids` de todos os clusters do grupo e chama a API bulk

**Verificacao:** `npx tsc --noEmit` passa

---

## T4: Adicionar dialog de confirmacao de exclusao de grupo no `HomePersonasView`

**O que:** Mover o dialog de confirmacao para `HomePersonasView` (o dono dos dados). Quando `onDeleteRun(cluster)` e chamado, exibir um dialog de confirmacao informando quantas personas serao excluidas, depois chamar a API bulk-delete correta.

**Onde:** `apps/web/src/features/synthetic-users/components/HomePersonasView.tsx`

**Depende de:** T3

**Mudancas:**
- Adicionar estado: `deletingCluster: PersonaGroup | null`
- Handler `onDeleteRun`: `setDeletingCluster(cluster)`
- Renderizar `ResponsiveAlertDialog`:
  - Titulo: "Excluir grupo?"
  - Descricao: "**{cluster.label}** e suas **{cluster.persona_ids.length}** personas serao removidas permanentemente."
  - Cancelar: "Cancelar"
  - Confirmar (destrutivo): "Sim, excluir" / "Excluindo..." durante loading
- Ao confirmar: `personasApi.deletePersonaBulk(accessToken, { ids: cluster.persona_ids })`
- Sucesso: `refetchGrupos()` + `toast.success("Grupo excluido")` + `setDeletingCluster(null)`
- Erro: `toast.error("Erro ao excluir grupo")` + manter dialog aberto

**Concluido quando:**
- Clicar em "Apagar" em um card exibe confirmacao com contagem de personas
- Confirmar chama bulk-delete com `persona_ids` (nao `cluster.id`)
- Grid atualiza apos exclusao bem-sucedida
- AC-01.1 ate AC-01.6 satisfeitos

**Verificacao:** `npx tsc --noEmit` passa + teste manual

---

## T5: Adicionar icone de lixeira + fluxo de exclusao no `PersonaExplorerModal`

**O que:** Adicionar um botao `Trash2` no header do perfil do modal que permite ao usuario excluir a persona atualmente visualizada. Inclui dialog de confirmacao, chamada API e UX pos-exclusao (auto-selecao da proxima, fechar se vazio).

**Onde:** `apps/web/src/features/synthetic-users/components/PersonaExplorerModal.tsx`

**Depende de:** T3 (precisa do refetch funcionando apos exclusao)

**Mudancas:**
- Adicionar prop: `onDeletePersona?: (personaId: string) => Promise<void>`
- No `ProfileContent`: adicionar `Trash2` IconButton a esquerda do botao Download
- Adicionar estado no modal: `deletingPersona: PersonaProfile | null`
- Ao clicar na lixeira: `setDeletingPersona(selectedUser)`
- Renderizar `ResponsiveAlertDialog`:
  - Titulo: "Excluir persona?"
  - Descricao: "**{nome}** sera removida permanentemente da lista."
  - Confirmar (destrutivo): "Sim, excluir"
- Ao confirmar:
  1. Chamar `onDeletePersona(persona.id)`
  2. Remover do `detalheCache`
  3. Calcular proxima selecao: proximo na lista ou anterior; se nenhum → fechar modal
  4. Toast: "Persona excluida"
- Em caso de erro: toast de erro, manter persona visivel
- Conectar no pai (`SyntheticUsersGrid` ou `HomePersonasView`):
  ```tsx
  onDeletePersona={async (id) => {
    await personasApi.deletePersona(accessToken, id);
    refetchGrupos();
  }}
  ```

**Concluido quando:**
- Icone de lixeira visivel ao lado do Download no modal
- Clicar exibe confirmacao com nome da persona
- Apos exclusao: proxima persona auto-selecionada, sidebar atualiza
- Se ultima persona excluida: modal fecha, grupo desaparece no refetch
- AC-02.1 ate AC-02.7 satisfeitos

**Verificacao:** `npx tsc --noEmit` passa + teste manual

---

## Resumo

| Tarefa | Escopo | Arquivos | Paralela? |
|--------|--------|----------|-----------|
| T1 | Correcao de assinatura | PersonaCard.tsx | [P] com T2 |
| T2 | Correcao de assinatura + remocao de dialog | PersonaListItem.tsx | [P] com T1 |
| T3 | Propagacao de tipos | SyntheticUsersGrid.tsx | Apos T1+T2 |
| T4 | Dialog de confirmacao + correcao de API | HomePersonasView.tsx | Apos T3 |
| T5 | Icone de lixeira + UX de exclusao | PersonaExplorerModal.tsx + conexao no pai | Apos T3 |
