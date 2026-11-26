import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Navigation Menu",
    tags: ["navigation", "header", "mega-menu", "link"],
    description: "Animated navigation menu with dropdown panels for site-level navigation",
    radix: "@radix-ui/react-navigation-menu",
    pattern: "function",
    exports: ["NavigationMenu", "NavigationMenuList", "NavigationMenuItem", "NavigationMenuContent", "NavigationMenuTrigger", "NavigationMenuLink", "NavigationMenuIndicator", "NavigationMenuViewport", "navigationMenuTriggerStyle"],
    props: [
      { name: "value / onValueChange", type: "string / fn", description: "Controlled active menu." },
      { name: "delayDuration", type: "number", default: "200", description: "Delay (ms) antes de abrir no hover." },
    ],
    accessibility: [
      "Radix aplica role='menubar'/role='menu' + foco consistente ao navegar.",
      "Setas ←→ navegam entre triggers do nível raiz; ↑↓ dentro do menu aberto.",
      "ESC fecha; foco volta ao trigger.",
      "NavigationMenuLink renderiza <a> nativo — preserva a11y de link.",
    ],
    dos: [
      "Use para nav primária de sites (header de marketing, docs, app shell).",
      "Combine com asChild + <Link> para SPA routing.",
      "Mega-menus com grid de 2-4 colunas em NavigationMenuContent funcionam bem.",
    ],
    donts: [
      "Não use NavigationMenu para menu de ações (Edit/Delete/...) — esse é DropdownMenu.",
      "Não esconda triggers em mobile — dê fallback (Sheet/Drawer) com mesmo conteúdo.",
      "Não anin NavigationMenu dentro de NavigationMenu.",
    ],
};

export default meta;
