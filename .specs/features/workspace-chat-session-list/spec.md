# Workspace Chat — Tela Inicial de Sessões

**Escopo:** Medium (UI flow change, ~3 arquivos frontend, 0 backend)
**Status:** Draft
**Data:** 2026-07-10
**Parent:** `.specs/features/workspace-chat/spec.md`

---

## Visão Geral

Ao entrar na tela de um espaço (workspace), o usuário deve ver uma **listagem de sessões de chat centralizada na tela** antes de qualquer conversa ser exibida. A seleção de sessão é explícita: o usuário escolhe qual conversa deseja continuar. Só após clicar em uma sessão as mensagens são carregadas.

---

## Requisitos Funcionais

### RF-01: Listagem Centralizada de Sessões ao Entrar

- Ao acessar um workspace, se o usuário possui sessões existentes, exibir uma lista centralizada na área principal (não sidebar, não modal)
- A lista deve aparecer no lugar da área de mensagens/empty state atual
- Nenhuma sessão é pré-selecionada automaticamente

### RF-02: Nome Padrão de Sessão por Data/Hora

- Se a sessão não possui nome customizado (nome é "Nova conversa" ou vazio), exibir:
  - Formato: `Sessão DD/MM/AAAA - HH:MM`
  - Derivado do campo `createdAt` da sessão
  - Exemplo: `Sessão 10/07/2026 - 14:30`
- Se a sessão possui nome customizado, exibir o nome customizado

### RF-03: Seleção de Sessão com Carregamento de Mensagens

- Ao clicar em uma sessão da lista, carregar as mensagens daquela sessão
- A lista de sessões é substituída pela área de chat (mensagens + prompt bar)
- O carregamento de mensagens usa o endpoint existente (`GET /chat/sessions/:id/messages`)

### RF-04: Empty State — Sem Sessões

- Se o usuário não possui nenhuma sessão no workspace, exibir o empty state atual:
  - Ícone + texto convidativo ("Inicie uma conversa...")
  - O prompt bar continua visível para o usuário iniciar direto

### RF-05: Nova Sessão a Partir da Lista

- A tela de listagem deve ter um botão "Nova conversa" para criar uma sessão diretamente
- Alternativamente, o prompt bar visível permite ao usuário digitar sem selecionar sessão (cria sessão automaticamente, comportamento já existente)

### RF-06: Exceção — Initial Prompt via Navegação

- Quando o usuário chega ao workspace via navegação com `initialPrompt` (ex: criação de workspace com mensagem pré-definida), o fluxo atual se mantém:
  - Cria sessão automaticamente
  - Envia a mensagem
  - Não exibe a lista de sessões

---

## Requisitos Não-Funcionais

### RNF-01: Performance

- A listagem de sessões deve aparecer em < 200ms (dados já carregados pelo `useChatSessions`)
- Transição da lista para a tela de chat deve ser imediata (sem flash de loading entre estados)

### RNF-02: Responsividade

- A lista centralizada deve funcionar tanto em desktop quanto em mobile
- Em mobile, a lista ocupa a área inteira disponível

---

## Componentes Afetados

| Arquivo | Mudança |
|---|---|
| `WorkspaceView.tsx` | Remover auto-select de sessão; adicionar render condicional (lista vs chat) |
| `ChatSessionList.tsx` | Adaptar/criar variante centralizada (hoje é formato sidebar) |
| `use-chat-sessions.ts` | Nenhuma mudança (hook já retorna tudo necessário) |

---

## Decisões de Design

| # | Decisão | Justificativa |
|---|---|---|
| D1 | Lista na área principal, não sidebar | Requisito explícito do usuário; sidebar existe no `WorkspaceChat.tsx` mas não é usada na view principal |
| D2 | Formato "Sessão DD/MM/AAAA - HH:MM" | Nome provisório até funcionalidade de renomear ser exposta ao usuário |
| D3 | Reutilizar componentes existentes (`Button`, `ScrollArea`, `MessageSquare`) | Manter consistência visual sem criar componentes novos |
| D4 | Manter o prompt bar visível mesmo na tela de lista | Permite ao usuário iniciar conversa nova sem clicar "Nova conversa" primeiro |

---

## Fora do Escopo

- Renomear sessões a partir desta tela (funcionalidade futura)
- Excluir sessões a partir desta tela (pode ser adicionada depois)
- Busca/filtro de sessões
- Paginação da lista de sessões (improvável ter volume que exija isso na v1)

---

## Critérios de Aceite

1. Ao entrar no workspace com sessões existentes, a lista de sessões é exibida centralizada (não a área de mensagens)
2. Nenhuma sessão é selecionada automaticamente ao carregar
3. Sessões sem nome customizado mostram "Sessão DD/MM/AAAA - HH:MM"
4. Ao clicar em uma sessão, as mensagens são carregadas e a lista é substituída pelo chat
5. Sem sessões existentes, o empty state convida a iniciar conversa
6. Navegação com `initialPrompt` bypassa a lista e vai direto pro chat
7. Botão "Nova conversa" visível na tela de listagem
