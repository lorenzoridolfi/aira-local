import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Menubar",
    tags: ["navigation", "menu", "desktop", "application"],
    description: "Desktop-app-style menubar with keyboard navigation, submenus, and radio items",
    radix: "@radix-ui/react-menubar",
    pattern: "function",
    exports: ["Menubar", "MenubarPortal", "MenubarMenu", "MenubarTrigger", "MenubarContent", "MenubarGroup", "MenubarSeparator", "MenubarLabel", "MenubarItem", "MenubarShortcut", "MenubarCheckboxItem", "MenubarRadioGroup", "MenubarRadioItem", "MenubarSub", "MenubarSubTrigger", "MenubarSubContent"],
    props: [
      { name: "value / onValueChange", type: "string / fn", description: "Controlled active menu (qual MenubarMenu está aberto)." },
      { name: "loop", type: "boolean", default: "false", description: "Setas ←→ envolvem do último para o primeiro." },
    ],
    accessibility: [
      "Radix aplica role='menubar' + role='menu' nos submenus + items semânticos.",
      "Setas ←→ navegam entre Menubar items; ↑↓ dentro do menu aberto; Enter/Space ativa.",
      "Alt foca no menubar (convenção desktop); ESC fecha; Tab leva foco para fora.",
      "Sub-menus suportam ↦ para abrir, ↤ para voltar.",
    ],
    dos: [
      "Use em apps desktop-style (editor, IDE, painel admin) onde menu hierárquico é esperado.",
      "Mantenha 5-7 items no menubar raiz; mais que isso vira seleção múltipla difícil.",
      "Use MenubarShortcut para mostrar atalhos do teclado.",
    ],
    donts: [
      "Não use Menubar em mobile — UX de teclado/desktop não traduz.",
      "Não use para nav primária web — esse é NavigationMenu ou Sidebar.",
      "Não anin sub-menus além de 2 níveis.",
    ],
};

export default meta;
