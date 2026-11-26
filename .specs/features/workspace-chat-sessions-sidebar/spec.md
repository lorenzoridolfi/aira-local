# Workspace Chat — Sidebar de Sessões

**Escopo:** Medium (~4 arquivos frontend, 0 backend)
**Status:** Draft
**Data:** 2026-07-10
**Parent:** `.specs/features/workspace-chat/spec.md`
**Relacionado:** `.specs/features/workspace-chat-session-list/spec.md`

---

## Visao Geral

Criar uma **sidebar lateral direita** para listar as sessoes de chat do usuario no workspace atual. A sidebar e acessada por um icone de balao (chat bubble) no header do workspace, posicionado **ao lado esquerdo** do icone da Base de Conhecimento (Layers). A sidebar segue o mesmo padrao visual e de animacao do `KnowledgePanel` existente.

Dentro da sidebar, cada item de sessao exibe o **nome da sessao** e a **ultima mensagem** (preview truncado). Ao passar o mouse (hover) sobre um item, aparecem icones de **edicao (lapis)** e **exclusao (lixeira)**. Nesta fase, esses icones sao apenas visuais — nenhuma acao e implementada ao clica-los.

---

## Requisitos Funcionais

### RF-01: Icone de Acesso no Header

- Adicionar um `IconButton` com icone `MessageSquare` (lucide) no `WorkspaceHeader`
- Posicao: **a esquerda** do icone de Base de Conhecimento (`Layers`), no grupo de acoes do lado direito do header
- O icone deve ter tooltip "Conversas"
- Estado ativo (`isActive`) quando a sidebar estiver aberta
- Ao clicar, alterna (toggle) a visibilidade da sidebar

### RF-02: Sidebar com Listagem de Sessoes

- A sidebar abre do lado direito, empurrando o conteudo principal (mesmo comportamento do `KnowledgePanel`)
- Largura fixa: **400px** (identica ao `KnowledgePanel`)
- Animacao de abertura/fechamento com `motion` (spring, mesmos parametros do KnowledgePanel)
- Header da sidebar:
  - Titulo: "Conversas"
  - Botao de fechar (X) no canto superior direito
- Corpo: lista scrollavel de sessoes (usar `ScrollArea`)

### RF-03: Item de Sessao

Cada item da lista deve exibir:

| Campo | Regra |
|---|---|
| **Nome** | Nome customizado da sessao, ou fallback `Sessao DD/MM/AAAA - HH:MM` (mesma logica de `formatSessionName` existente) |
| **Preview** | Ultima mensagem da sessao, truncada em 1 linha com ellipsis. Se nao houver mensagens, exibir "Nenhuma mensagem ainda" em cor `muted-foreground` |

Layout do item:
- Icone `MessageSquare` (16px, muted) a esquerda
- Conteudo (nome + preview) no centro, com truncation
- Acoes (hover) a direita

### RF-04: Icones de Acao no Hover

- Ao passar o mouse sobre um item de sessao, exibir dois icones no lado direito:
  - **Lapis** (`Pencil` do lucide) — intencao: editar nome da sessao
  - **Lixeira** (`Trash2` do lucide) — intencao: excluir sessao
- Os icones aparecem com `opacity-0 group-hover:opacity-100` (mesmo padrao do `ChatSessionList` existente)
- Tamanho dos icones: `w-4 h-4`
- Botoes `variant="ghost"` `size="icon"` com `h-7 w-7`
- **Nenhuma acao** e implementada ao clicar nesses icones nesta fase (apenas `e.stopPropagation()` para nao selecionar a sessao)

### RF-05: Selecao de Sessao

- Ao clicar em um item (fora dos icones de acao), selecionar aquela sessao no chat
- Usar a funcao `selectSession` ja exposta pelo `useChatSessions`
- O item selecionado deve ter destaque visual (`bg-accent text-accent-foreground`)
- Apos selecionar, a sidebar permanece aberta (nao fecha automaticamente)

### RF-06: Botao Nova Conversa

- No topo da lista (abaixo do header da sidebar), exibir um botao "Nova conversa"
- Icone `Plus` + texto "Nova conversa"
- Ao clicar, chama `createSession()` do hook
- `variant="outline"` `size="sm"` com largura total (`w-full`)

### RF-07: Empty State

- Se o usuario nao possui sessoes neste workspace:
  - Icone `MessageSquare` grande (40px) em cor muted
  - Texto: "Nenhuma conversa ainda"
  - Sub-texto: "Inicie uma conversa usando o campo abaixo"
  - Botao "Nova conversa" centralizado

### RF-08: Exclusao Mutua com KnowledgePanel

- A sidebar de sessoes e o KnowledgePanel **nao podem estar abertos simultaneamente**
- Ao abrir a sidebar de sessoes, o KnowledgePanel deve ser fechado automaticamente (se estiver aberto)
- Ao abrir o KnowledgePanel, a sidebar de sessoes deve ser fechada automaticamente (se estiver aberta)
- Cada sidebar mantem seu proprio toggle no header, mas a abertura de uma dispara o fechamento da outra
- A animacao de transicao deve ser fluida: a sidebar que fecha anima sua saida enquanto a outra anima sua entrada

### RF-09: Dados — Ultima Mensagem

- O endpoint atual (`GET /app/workspaces/:id/chat/sessions`) retorna sessoes **sem** preview de mensagem
- Para esta fase, usar a propriedade `updatedAt` como indicador temporal, e exibir como preview: o texto "Ultima atividade: DD/MM HH:MM" formatado
- **Alternativa futura** (fora do escopo): incluir `lastMessage` no payload do endpoint

---

## Requisitos Nao-Funcionais

### RNF-01: Performance

- A sidebar deve abrir em < 100ms (animacao spring, dados ja em memoria via `useChatSessions`)
- Nenhuma chamada de API adicional e feita ao abrir a sidebar — usa os dados ja carregados

### RNF-02: Consistencia Visual

- Seguir os mesmos padroes de spacing, tipografia e cores do `KnowledgePanel`
- Border-radius do container: `rounded-2xl`
- Background: `bg-card`
- Borda: `border border-border`

### RNF-03: Acessibilidade

- Itens da lista devem ser `role="button"` com `tabIndex={0}`
- Icones de acao devem ter `aria-label` ("Editar conversa", "Excluir conversa")
- Suporte a navegacao por teclado (Enter/Space para selecionar)

---

## Componentes Afetados

| Arquivo | Mudanca |
|---|---|
| `WorkspaceHeader.tsx` | Adicionar prop `isChatPanelOpen` + `onToggleChatPanel`; renderizar novo `IconButton` com `MessageSquare` |
| `WorkspaceView.tsx` | Adicionar state `isChatPanelOpen`; implementar exclusao mutua com `isKnowledgePanelOpen` (abrir um fecha o outro); passar props ao Header; renderizar `ChatSessionsPanel` no layout |
| **`ChatSessionsPanel.tsx`** (NOVO) | Componente da sidebar — lista de sessoes, hover actions, animacao |
| `use-chat-sessions.ts` | Nenhuma mudanca (hook ja expoe tudo necessario) |

---

## Estrutura do Componente `ChatSessionsPanel`

```tsx
interface ChatSessionsPanelProps {
  sessions: ChatSession[];
  selectedSessionId: string | null;
  onSelectSession: (id: string) => void;
  onCreateSession: () => void;
  onClose: () => void;
}
```

### Hierarquia de Renderizacao

```
motion.aside (400px, animacao spring)
  div (container interno)
    header (titulo + botao X)
    Button "Nova conversa" (border-b abaixo)
    ScrollArea (lista de sessoes)
      SessionItem[] (group hover -> acoes)
    [empty state se sessions.length === 0]
```

---

## Decisoes de Design

| # | Decisao | Justificativa |
|---|---|---|
| D1 | Sidebar ao inves de dropdown/popover | Consistencia com KnowledgePanel; permite lista longa com scroll |
| D2 | Posicao do icone: esquerda do KB icon | Agrupa acoes contextuais do workspace; KB (Layers) fica como ultimo item (mais proximo da borda) |
| D3 | Sidebars com exclusao mutua | Evita sobreposicao e excesso de compressao do conteudo principal; melhora foco do usuario em uma tarefa por vez |
| D4 | Preview com `updatedAt` ao inves de buscar mensagem | Evita N+1 queries; endpoint nao retorna preview. Melhoria futura no backend |
| D5 | Icones de acao sem funcionalidade nesta fase | Entrega incremental — prioriza o layout e interacao visual antes das acoes destrutivas |
| D6 | Largura 400px (igual ao KB) | Consistencia dimensional entre sidebars; mesmo espaco de animacao e impacto no layout principal |

---

## Fora do Escopo

- Acao de renomear sessao (sera implementada em fase posterior)
- Acao de excluir sessao (sera implementada em fase posterior)
- Campo de busca/filtro de sessoes
- Drag-and-drop para reordenar
- Paginacao ou infinite scroll (volume de sessoes esperado e baixo)
- Incluir `lastMessage` no payload da API (requer mudanca no backend)

---

## Wireframe (ASCII)

```
+----------------------------------------------------------+
| [icon] Workspace Name        [MSG] [KB] [Settings]       |  <- Header
+----------------------------------------------------------+
|                              |                            |
|   Area de Chat               |  +----------------------+ |
|   (empurrada pra esquerda    |  | Conversas        [X] | |
|    quando sidebar abre)      |  +----------------------+ |
|                              |  | [+ Nova conversa   ] | |
|                              |  +----------------------+ |
|                              |  | MSG  Sessao 10/07   | |
|                              |  |      Ultima ativ... | |
|                              |  |--------------------| |
|                              |  | MSG  Pesquisa de.. [P][T] <- hover |
|                              |  |      Ultima ativ... | |
|                              |  |--------------------| |
|                              |  | MSG  Sessao 09/07   | |
|                              |  |      Ultima ativ... | |
|                              |  +----------------------+ |
|                              |                            |
+----------------------------------------------------------+
```

Legenda: `[MSG]` = icone MessageSquare, `[KB]` = icone Layers, `[P]` = Pencil, `[T]` = Trash2

---

## Criterios de Aceite

1. Icone de balao (MessageSquare) aparece no header, a esquerda do icone de KB
2. Ao clicar no icone, a sidebar abre com animacao spring do lado direito
3. Sidebar lista todas as sessoes do usuario naquele workspace
4. Cada item mostra nome da sessao + preview temporal (ultima atividade)
5. Ao hover em um item, icones de lapis e lixeira aparecem com transicao de opacidade
6. Clicar nos icones de acao nao dispara nenhuma acao (apenas stopPropagation)
7. Clicar no item (fora das acoes) seleciona a sessao e carrega mensagens
8. Item selecionado tem destaque visual
9. Botao "Nova conversa" cria sessao via hook existente
10. Empty state exibido quando nao ha sessoes
11. Ao abrir a sidebar de sessoes, o KnowledgePanel fecha automaticamente (e vice-versa)
12. Icone no header fica com estado ativo quando sidebar esta aberta
