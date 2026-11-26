# Spec: Seleção e Alocação de Personas ao Grupo

**Feature:** personas-selection-allocation  
**Rota:** `/personas/selection`  
**Componente:** `UsersView.tsx`  
**Escopo:** Large — envolve UI de seleção, chamadas de API para alocação e exclusão em bulk  
**Branch:** `feat/personas_selection`

---

## 1. Objetivo

Após a geração de personas sintéticas, o usuário precisa:
1. **Visualizar** as personas recém-geradas na tela de seleção
2. **Selecionar/deselecionar** individualmente quais personas devem compor o grupo
3. Ao clicar "Concluir":
   - **Alocar** as personas selecionadas ao grupo recém-criado (persistência no backend)
   - **Excluir** as personas não selecionadas (remoção no backend)

---

## 2. Informações Disponíveis (o que já existe)

### 2.1 Tipos / Modelos

| Entidade | Tipo | Arquivo | Campos-chave |
|----------|------|---------|--------------|
| Persona individual | `PersonaProfile` | `features/users/types.ts` | `id`, `clusterId`, `nome`, `idade`, `sexo`, `classe`, `profissao` |
| Grupo de personas | `PersonaGroup` | `features/synthetic-users/types.ts` | `id`, `label`, `description`, `persona_ids[]`, `participantes` |
| Grupo no ReviewContext | `ReviewGroup` | `providers/ReviewContext.tsx` | `id`, `label`, `description`, `personaIds[]` |

### 2.2 APIs disponíveis (`personas-api.ts`)

| Endpoint | Método | Payload | Uso na feature |
|----------|--------|---------|----------------|
| `/personas` | GET | — | Listar todas as personas |
| `/personas/grupos` | GET | — | Listar grupos |
| `/personas/{id}` | DELETE | — | Excluir persona individual |
| `/personas/bulk-delete` | POST | `{ ids: string[] }` | **Excluir personas não selecionadas** |
| `/personas/{id}/grupo` | PATCH | `{ grupo: string \| null }` | Atribuir persona a um grupo |
| `/personas/bulk-grupo` | POST | `{ ids: string[], grupo: string \| null }` | **Alocar personas selecionadas ao grupo** |
| `/personas/preview` | GET | — | Listar personas em preview (pré-confirmação) |

### 2.3 Hooks disponíveis (`use-personas.ts`)

| Hook | Retorno | Usado para |
|------|---------|------------|
| `usePersonaGrupos()` | `{ grupos, loading, error, refetch }` | Carregar grupos |
| `usePersonas(grupoId?)` | `{ personas, loading, error, refetch }` | Carregar personas (filtra por `clusterId`) |
| `usePersonaPreview()` | `{ previews, loading, error, refetch }` | Carregar preview de personas |

### 2.4 Componentes existentes

| Componente | Funcionalidade |
|------------|---------------|
| `UsersView.tsx` | Página atual — já exibe grid, checkbox, drag-and-drop entre grupos |
| `ItemCard` (UI lib) | Card com avatar, title, subtitle, meta, checkbox |
| `PersonaExplorerModal` | Modal de detalhes ao clicar na persona |
| `SelectionToolbar` | Barra de seleção com contagem |
| `PageHeader` | Header com título, subtítulo e ações |
| `GroupHeader` | Header de grupo com edição de label e contagem |

### 2.5 Fluxo atual no `UsersView.tsx`

1. Carrega personas via `usePersonas()` e filtra pelas que pertencem a `review.groups`
2. Inicializa `selectedIds` com **todas** as personas (tudo selecionado por padrão)
3. Permite toggle individual de seleção via checkbox
4. `handleConcluir`:
   - Salva `personaIds` no `ReviewContext` (apenas front-end, sessionStorage)
   - Navega de volta para `/personas`
   - **NÃO persiste no backend** (não chama bulk-grupo nem bulk-delete)

---

## 3. Informações Faltantes / Gaps

### 3.1 Gap Crítico: Persistência no backend ao "Concluir"

| # | Gap | Impacto | Solução proposta |
|---|-----|---------|------------------|
| G-01 | `handleConcluir` apenas atualiza o ReviewContext local — não chama API | Personas não são de fato alocadas ao grupo no backend | Chamar `personasApi.updateGrupoBulk()` com as IDs selecionadas |
| G-02 | Personas não selecionadas não são excluídas | Ficam "órfãs" no sistema sem grupo | Chamar `personasApi.deletePersonaBulk()` com as IDs não selecionadas |
| G-03 | Não há tratamento de erro/loading durante a operação de "Concluir" | UX quebrada se falhar | Adicionar estado `isSaving` + toast de erro |

### 3.1b Bug: Cards não aparecem (dados não sincronizam)

| # | Gap | Impacto | Solução |
|---|-----|---------|---------|
| G-09 | `useState(relevantUsers)` captura valor inicial vazio (fetch assíncrono) e nunca sincroniza quando dados chegam | Grid fica vazio — nenhum card renderiza | Adicionar `useEffect` que sincroniza `users`, `selectedIds` e `groupUserMap` quando `relevantUsers` carrega |

### 3.2 Gap de UX (baseado no layout de referência)

| # | Gap | Estado atual | Layout de referência |
|---|-----|--------------|---------------------|
| G-04 | Header mostra "X perfis selecionados" mas **não** mostra o nome do grupo sendo criado | Título genérico "Personas Sintéticas" | Mostrar nome do grupo como título do heading da seção (ex: "Corretores sintéticos de seguros") |
| G-05 | Falta indicador de "N personas" no canto superior direito da seção de grupo | Ausente | "10 personas ∨" (dropdown ou label) |
| ~~G-06~~ | ~~Falta breadcrumb/tabs "Briefing / Personas" no topo~~ | ✅ **Resolvido** — já implementado em `AppLayout.tsx` (`CREATION_TABS`) | — |

### 3.3 Gap de Fluxo

| # | Gap | Descrição |
|---|-----|-----------|
| G-07 | Qual é o `grupo` (ID) ao qual alocar? | Quando vem do `gerarDireto`, o `grupo` é passado como `groups[0]?.id` no payload de geração. Precisa confirmar que o backend já cria o grupo com esse ID ou se precisamos criá-lo antes de alocar. |
| G-08 | Confirmação antes de excluir os não selecionados? | Não há dialog de confirmação — excluir é destrutivo e irreversível. Precisamos de um confirm dialog ou a exclusão silenciosa é aceitável? |

---

## 4. Requisitos Funcionais

| ID | Requisito | Prioridade |
|----|-----------|------------|
| RF-01 | Ao abrir `/personas/selection`, exibir todas as personas recém-geradas do grupo em cards com: avatar, nome, profissão, idade, classe social | Must |
| RF-02 | Todas as personas devem iniciar selecionadas (checkbox marcado) | Must |
| RF-03 | O usuário pode desselecionar individualmente personas que não quer manter | Must |
| RF-04 | Exibir contagem de selecionados no header (ex: "10 perfis selecionados") | Must |
| RF-05 | Ao clicar "Concluir", chamar `updateGrupoBulk({ ids: selectedIds, grupo: groupId })` para alocar as selecionadas | Must |
| RF-06 | Ao clicar "Concluir", chamar `deletePersonaBulk({ ids: unselectedIds })` para remover as não selecionadas | Must |
| RF-07 | Mostrar loading state durante a operação de concluir | Must |
| RF-08 | Exibir toast de sucesso e navegar para `/personas` após conclusão | Must |
| RF-09 | Exibir toast de erro se alguma operação falhar | Must |
| RF-10 | O nome do grupo deve aparecer como título da seção de cards (conforme layout de referência) | Should |
| RF-11 | Exibir contagem total de personas na seção (ex: "10 personas") | Should |

---

## 5. Requisitos Não-Funcionais

| ID | Requisito |
|----|-----------|
| RNF-01 | Operações de bulk (delete + grupo) devem ocorrer em paralelo (`Promise.all`) para minimizar latência |
| RNF-02 | Se uma das operações falhar, a outra deve ser rollback-safe (ideal: alocar primeiro, deletar depois) |
| RNF-03 | Não bloquear a UI com mais de 3 segundos sem feedback visual |

---

## 6. Fluxo Proposto (Happy Path)

```
[Geração concluída] → navega para /personas/selection
         │
         ▼
┌─────────────────────────────────────────────┐
│  UsersView carrega personas do grupo via    │
│  usePersonas(grupoId) — todas selecionadas  │
└────────────────────┬────────────────────────┘
                     │
         ┌───────────▼───────────┐
         │  Usuário desseleciona │
         │  personas indesejadas │
         └───────────┬───────────┘
                     │
              Clica "Concluir"
                     │
         ┌───────────▼───────────┐
         │ 1. updateGrupoBulk()  │──▶ Aloca selecionadas ao grupo
         │ 2. deletePersonaBulk()│──▶ Remove não selecionadas
         └───────────┬───────────┘
                     │
              ┌──────▼──────┐
              │  Sucesso?   │
              ├─Yes─────────┼─No────────┐
              │             │            │
              ▼             │            ▼
    toast.success +         │    toast.error
    navigate("/personas")   │    (manter na tela)
                            │
```

---

## 7. Decisões Resolvidas

| # | Pergunta | Decisão |
|---|----------|---------|
| D-01 | Exibir dialog de confirmação antes de excluir os não selecionados? | **Não.** A exclusão ocorre ao clicar "Concluir" — o ato de desselecionar já é intencional. |
| D-02 | O que acontece se o usuário desselecionar TODAS as personas? | **Permitir.** "Concluir" exclui todas as personas — botão sempre habilitado. |
| D-03 | As tabs "Briefing / Personas" já estão implementadas? | **Sim.** Implementadas em `AppLayout.tsx` (CREATION_TABS). Sem trabalho necessário. |

> Ver decisões detalhadas em [context.md](context.md)

---

## 8. Mapeamento com Layout de Referência

| Elemento do layout | Componente existente | Status |
|--------------------|---------------------|--------|
| Título "Personas Sintéticas" + "10 perfis selecionados" | `PageHeader` | ✅ Existe |
| Botão "Concluir" | `Button` no `PageHeader.actions` | ✅ Existe (falta lógica de API) |
| Seção com nome do grupo ("Corretores sintéticos de seguros") | `GroupHeader` | ✅ Existe |
| Indicador "10 personas ∨" | `GroupHeader.personaCount` | ✅ Existe |
| Grid de cards com avatar + nome + profissão + idade/classe + checkbox | `ItemCard` | ✅ Existe |
| Tabs "Briefing / Personas" no topo | `AppLayout.tsx` CREATION_TABS | ✅ Já implementado |
| Ícone de filtro (à esquerda de Concluir) | Não implementado | ⚠️ Baixa prioridade |

---

## 9. Arquivos Impactados

| Arquivo | Mudança esperada |
|---------|-----------------|
| `apps/web/src/features/users/UsersView.tsx` | Adicionar lógica de API no `handleConcluir` |
| `apps/web/src/features/synthetic-users/services/personas-api.ts` | Nenhuma — endpoints já existem |
| `apps/web/src/features/synthetic-users/hooks/use-personas.ts` | Nenhuma — hooks já existem |
| `apps/web/src/providers/ReviewContext.tsx` | Nenhuma — já provê `groups[].id` |
