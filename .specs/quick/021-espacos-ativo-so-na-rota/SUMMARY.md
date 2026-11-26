# 021 — "Espaços" ativo só na rota de espaços

**Pedido**: no sidebar, a opção Espaços deve estar ativa apenas quando a página
de espaços estiver aberta.

## Causa

O card "Espaços" tem três formatos. O **colapsado** já usava
`isActive("/workspaces")` e estava correto. Os dois formatos **expandidos**
(card "Nenhum selecionado" e o gatilho do dropdown com espaço selecionado) são
`<button>` cru, não `SidebarMenuButton` — o estado ativo não vem do design
system, e o preenchimento `border-sidebar-border bg-sidebar-accent/40` era
**fixo**. Resultado: o card parecia selecionado em qualquer página.

## Mudança

`AppSidebarMVP.tsx` — `renderWorkspacesCard` calcula `ativo` uma vez e dele
derivam:
- as classes do card: preenchido quando ativo, `border-transparent
  bg-transparent` quando não (o `hover` continua em ambos);
- o título: `font-semibold text-accent-foreground` quando ativo, senão o normal
  — o **mesmo par de tokens** que o `SidebarMenuButton` aplica em
  `data-[active=true]`, para o card não inventar linguagem própria;
- `aria-current="page"` quando ativo, que é o sinal que os testes leem e o que
  um leitor de tela anuncia.

`/workspaces/:id` conta como ativo: o detalhe é a mesma área.

## Ajuste posterior (mesma sessão)

A primeira versão marcava o ativo com **preenchimento + texto em destaque**. Por
decisão do autor, passou a usar **a mesma marcação dos demais itens do menu**:
sem preenchimento em estado nenhum, só cor e peso do texto. As classes espelham
o `SidebarMenuButton` de `packages/aira-ui/src/components/sidebar.tsx` — base
`text-secondary-foreground/70` + `hover:bg-accent/10`; ativo
`text-accent-foreground` + `font-semibold` + `hover:bg-transparent` (item já
selecionado não reage ao hover). A cor vive no botão e o título a herda, como o
design system faz.

⚠ O `ClientesCard` continua com `bg-sidebar-accent/40`. Os dois cards do sidebar
agora divergem: Espaços segue a linguagem dos itens de menu, Clientes segue a de
card preenchido. Não foi tocado por não ter sido pedido.

## Verificação

`AppSidebarMVP.test.tsx` 18 → 25 (+7): um por rota (`/`, `/personas`,
`/workspaces`, `/workspaces/:id`, `/workspacesXYZ`) mais dois sobre a marcação —
ativo sem preenchimento e inativo na cor base. Os de rota leem `aria-current`,
que independe de tema; os dois de marcação leem classe de propósito, porque a
decisão de produto é justamente "sem fundo" e uma volta do preenchimento tem de
falhar. `src/components/shared` 101 em 9 arquivos · `tsc -b` limpo.
