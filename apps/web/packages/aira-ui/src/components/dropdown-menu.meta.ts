import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Dropdown Menu",
    tags: ["overlay", "menu", "navigation", "context", "actions"],
    description: "Dropdown menu with submenus, checkbox and radio items, shortcuts, and separators",
    cssClasses: [".aira-dropdown-content", ".aira-dropdown-item", ".aira-dropdown-separator", ".aira-dropdown-label"],
    radix: "@radix-ui/react-dropdown-menu",
    pattern: "forwardRef",
    exports: ["DropdownMenu", "DropdownMenuPortal", "DropdownMenuTrigger", "DropdownMenuContent", "DropdownMenuGroup", "DropdownMenuLabel", "DropdownMenuItem", "DropdownMenuCheckboxItem", "DropdownMenuRadioGroup", "DropdownMenuRadioItem", "DropdownMenuSeparator", "DropdownMenuShortcut", "DropdownMenuSub", "DropdownMenuSubTrigger", "DropdownMenuSubContent"],
    props: [
      { name: "open", type: "boolean", description: "Controlled open state (uncontrolled if omitted)" },
      { name: "onOpenChange", type: "(open: boolean) => void", description: "Callback when open state changes" },
      { name: "modal", type: "boolean", default: "true", description: "Whether the menu is modal (blocks interaction with rest of page)" },
    ],
    examples: [
      {
        tab: "All Variants",
        code: `<DropdownMenu>\n  <DropdownMenuTrigger asChild>\n    <Button variant="outline">Open Menu</Button>\n  </DropdownMenuTrigger>\n  <DropdownMenuContent>\n    <DropdownMenuLabel>My Account</DropdownMenuLabel>\n    <DropdownMenuSeparator />\n    <DropdownMenuItem>Profile</DropdownMenuItem>\n    <DropdownMenuItem>Settings</DropdownMenuItem>\n    <DropdownMenuSeparator />\n    <DropdownMenuItem>Log out</DropdownMenuItem>\n  </DropdownMenuContent>\n</DropdownMenu>`,
      },
    ],
    accessibility: [
      "Radix aplica role='menu' + items role='menuitem'; navegação por setas, ativação com Enter/Space, ESC fecha.",
      "Foco volta ao trigger ao fechar; tab para fora também fecha.",
      "Sub-menus suportam ↦ (Right) para abrir, ↤ (Left) para voltar.",
      "DropdownMenuShortcut é só visual — implemente o handler do atalho global separadamente.",
      "modal=true (default) bloqueia scroll — desligue para menus contextuais não-modais.",
    ],
    dos: [
      "Use para ações secundárias do contexto (overflow menu, kebab '⋮' em listas).",
      "Agrupe ações relacionadas com DropdownMenuLabel + DropdownMenuSeparator.",
      "Para ação destrutiva, mostre por último e estilize com text-destructive.",
      "Use DropdownMenuShortcut quando o atalho realmente existe globalmente.",
    ],
    donts: [
      "Não aninhe submenus além de 2 níveis — usuário se perde.",
      "Não use para navegação primária do app — esse é o papel de NavigationMenu/Sidebar.",
      "Não bloqueie itens críticos com disabled — esconda em vez de mostrar inalcançável.",
      "Não use DropdownMenuShortcut sem registrar o keybinding real — mentira visual.",
    ],
};

export default meta;
