import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Separator",
    tags: ["divider", "layout", "visual"],
    description: "Horizontal or vertical visual divider with semantic role support",
    cssClasses: [".aira-separator", ".aira-separator-vertical"],
    radix: "@radix-ui/react-separator",
    pattern: "function",
    exports: ["Separator"],
    props: [
      { name: "orientation", type: '"horizontal" | "vertical"', default: '"horizontal"', description: "Direction of the separator" },
      { name: "decorative", type: "boolean", default: "true", description: "When true, hidden from accessibility tree" },
    ],
    examples: [
      {
        tab: "All Variants",
        code: `<div>\n  <p>Above the line</p>\n  <Separator className="my-4" />\n  <p>Below the line</p>\n</div>\n\n<div className="flex items-center gap-4">\n  <span>Left</span>\n  <Separator orientation="vertical" className="h-6" />\n  <span>Right</span>\n</div>`,
      },
    ],
    accessibility: [
      "decorative=true (default) — Radix esconde de screen-reader (role='none'). Use quando é apenas visual.",
      "decorative=false adiciona role='separator' — usuário de leitor anuncia divisão semântica.",
      "Vertical exige altura definida pelo container ou className — não tem altura intrínseca.",
    ],
    dos: [
      "Use decorative=false em listas/menus onde a separação tem significado semântico (categorias).",
      "Para vertical entre itens em flex, defina altura via className='h-6' ou similar.",
      "Combine com gap- (vez de margin) para ritmo consistente em lists.",
    ],
    donts: [
      "Não use Separator decorativo dentro de DropdownMenu/Select — eles têm seus próprios *Separator com role correto.",
      "Não force cor/espessura via className arbitrário — usa --border do tema; mudar quebra dark mode.",
      "Não use Separator para decoração sobre imagem — borda é o caminho certo para essa intenção.",
    ],
};

export default meta;
