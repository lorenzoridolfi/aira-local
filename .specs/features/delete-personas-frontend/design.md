# Design: Exclusao de Personas (Integracao Frontend)

## Analise do Estado Atual

**Bug descoberto:** O fluxo de exclusao de grupo esta quebrado:
- `PersonaCard` chama `onDelete([cluster.id])` — passa o **ID do grupo**
- `HomePersonasView` envia isso para `personasApi.deletePersonaBulk({ ids })`
- Mas o backend `POST /personas/bulk-delete` espera **IDs de personas**, nao IDs de grupo
- Resultado: ou falha silenciosamente ou nao exclui nada util

## Fluxo de Dados

### REQ-01: Excluir Grupo → Todas as Personas

```
Dropdown "Apagar" do PersonaCard
  → onDelete(cluster)  [passa o objeto cluster completo ao inves de apenas o ID]
  → Handler no HomePersonasView:
      1. Exibe dialog de confirmacao com contagem de personas
      2. Ao confirmar: personasApi.deletePersonaBulk(token, { ids: cluster.persona_ids })
      3. Em caso de sucesso: refetchGrupos() + toast
```

**Mudanca chave:** A assinatura do callback `onDelete` muda de `(ids: string[]) => Promise<void>` para `(cluster: PersonaGroup) => void` para que o componente pai possa ler `cluster.persona_ids`.

### REQ-02: Excluir Persona Individual pelo Modal Explorer

```
PersonaExplorerModal ProfileContent
  → Clique no IconButton de lixeira
  → Exibe dialog de confirmacao inline (ResponsiveAlertDialog)
  → Ao confirmar: personasApi.deletePersona(token, personaId)
  → Em caso de sucesso:
      a. Remove persona da lista lateral local
      b. Auto-seleciona proxima persona (ou anterior se for a ultima)
      c. Toast de confirmacao
      d. Se lista vazia → fecha modal + refetchGrupos()
```

## Mudancas nos Componentes

### 1. `PersonaCard.tsx` — Corrigir callback de exclusao

| Antes | Depois |
|-------|--------|
| `onDelete?: (ids: string[]) => Promise<void>` | `onDelete?: (cluster: PersonaGroup) => void` |
| Chama `onDelete([cluster.id])` | Chama `onDelete(cluster)` |

### 2. `PersonaListItem.tsx` — Mesma mudanca de assinatura

Espelha a mudanca do `PersonaCard` para consistencia no modo lista.

### 3. `SyntheticUsersGrid.tsx` — Propagar assinatura

Atualiza tipo da prop `onDeleteRun` e passa o objeto cluster adiante.

### 4. `HomePersonasView.tsx` — Confirmacao + exclusao correta

- Adiciona estado: `deletingCluster: PersonaGroup | null`
- No `onDeleteRun(cluster)`: define `deletingCluster = cluster`
- Renderiza um `ResponsiveAlertDialog` (mesmo padrao do `RunGroupHeader`)
- Ao confirmar: chama `deletePersonaBulk(token, { ids: cluster.persona_ids })`
- Sucesso/erro: toast + refetchGrupos()

### 5. `PersonaExplorerModal.tsx` — Adicionar icone de lixeira + fluxo de exclusao

- Adiciona prop: `onDeletePersona?: (personaId: string) => Promise<void>`
- No `ProfileContent`: adiciona `Trash2` IconButton ao lado do botao Download
- Adiciona estado local `deletingPersona: PersonaProfile | null`
- Renderiza `ResponsiveAlertDialog` inline para confirmacao
- Ao confirmar: chama `onDeletePersona(id)`, depois:
  - Filtra a persona da lista local `sidebarUsers`
  - Invalida a entrada no `detalheCache`
  - Auto-seleciona proxima/anterior persona
  - Se vazio → sinaliza ao pai para fechar

### 6. Conexao no componente pai (HomePersonasView / SyntheticUsersGrid)

- Passa prop `onDeletePersona` para o `PersonaExplorerModal`
- Implementacao: chama `personasApi.deletePersona(token, id)` seguido de `refetchGrupos()`

## Gerenciamento de Estado

Nenhum estado global novo. Todo estado de exclusao e local:

| Componente | Estado | Proposito |
|------------|--------|-----------|
| `HomePersonasView` | `deletingCluster: PersonaGroup \| null` | Controla dialog de confirmacao de exclusao de grupo |
| `PersonaExplorerModal` | `deletingPersona: PersonaProfile \| null` | Controla dialog de confirmacao de exclusao individual |

## Decisoes de UX

- **Confirmacao e obrigatoria** para ambos os fluxos (acao irreversivel)
- **Estado de loading no botao de confirmacao**: "Excluindo..." enquanto a chamada API esta em andamento
- **Sem atualizacao otimista**: aguarda sucesso da API antes de remover da UI (mais seguro para operacoes destrutivas)
- **Comportamento de auto-selecao**: apos excluir uma persona no modal, seleciona a proxima na lista; se a excluida era a ultima, seleciona a anterior
- **Tratamento de grupo vazio**: se todas as personas de um grupo forem excluidas individualmente, fecha o modal e o grupo desaparece no refetch (o backend retorna grupos vazios de forma diferente)
