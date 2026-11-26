import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Sidebar",
    tags: ["navigation", "layout", "sidebar", "collapsible", "responsive"],
    description: "Full-featured collapsible sidebar with groups, menu items, badges, and mobile support",
    radix: "@radix-ui/react-slot",
    pattern: "function",
    exports: ["Sidebar", "SidebarContent", "SidebarFooter", "SidebarGroup", "SidebarGroupAction", "SidebarGroupContent", "SidebarGroupLabel", "SidebarHeader", "SidebarInput", "SidebarInset", "SidebarMenu", "SidebarMenuAction", "SidebarMenuBadge", "SidebarMenuButton", "SidebarMenuItem", "SidebarMenuSkeleton", "SidebarMenuSub", "SidebarMenuSubButton", "SidebarMenuSubItem", "SidebarProvider", "SidebarRail", "SidebarSeparator", "SidebarTrigger", "useSidebar"],
    props: [
      { name: "side (Sidebar)", type: '"left" | "right"', default: '"left"', description: "Lado da tela." },
      { name: "variant (Sidebar)", type: '"sidebar" | "floating" | "inset"', default: '"sidebar"', description: "Estilo de container." },
      { name: "collapsible (Sidebar)", type: '"offcanvas" | "icon" | "none"', default: '"offcanvas"', description: "Modo collapsed." },
      { name: "defaultOpen (Provider)", type: "boolean", default: "true", description: "Estado inicial em desktop." },
      { name: "open / onOpenChange", type: "boolean / fn", description: "Controlled state via SidebarProvider." },
    ],
    accessibility: [
      "SidebarMenuButton renderiza como Button — herda a11y de foco/teclado.",
      "Cmd/Ctrl+B abre/fecha por default (atalho global registrado pelo Provider).",
      "Mobile: collapsible='offcanvas' usa Sheet (Radix Dialog) com a11y completa.",
      "useSidebar() expõe state e helpers — use para integrações custom.",
    ],
    dos: [
      "Sempre envolva em SidebarProvider no layout root + SidebarInset para o conteúdo.",
      "Use SidebarTrigger no header para toggle visível.",
      "Use SidebarGroup + SidebarGroupLabel para agrupar nav semanticamente.",
      "SidebarMenuButton asChild + <Link> para SPA routing.",
    ],
    donts: [
      "Não monte Sidebar fora do SidebarProvider — useSidebar() vai falhar.",
      "Não combine Sidebar com NavigationMenu no mesmo header — confunde nav primária.",
      "Não force largura inline — Sidebar tem variáveis CSS internas (--sidebar-width).",
      "Não use Sidebar para conteúdo não-nav (toolbars, painéis de filtro) — esse é Sheet/Resizable.",
    ],
};

export default meta;
