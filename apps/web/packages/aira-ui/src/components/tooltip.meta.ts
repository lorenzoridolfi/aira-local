import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Tooltip",
    tags: ["overlay", "hover", "help"],
    description: "Tooltip popup on hover — wraps Radix tooltip primitives",
    cssClasses: [".aira-tooltip-content"],
    radix: "@radix-ui/react-tooltip",
    pattern: "mixed",
    exports: ["Tooltip", "TooltipTrigger", "TooltipContent", "TooltipProvider"],
    props: [],
    examples: [
      {
        tab: "All Variants",
        code: `<TooltipProvider>\n  <Tooltip>\n    <TooltipTrigger asChild>\n      <Button variant="outline">Hover me</Button>\n    </TooltipTrigger>\n    <TooltipContent>\n      <p>Tooltip text</p>\n    </TooltipContent>\n  </Tooltip>\n</TooltipProvider>`,
      },
    ],
    accessibility: [
      "Radix aplica aria-describedby no trigger — leitor anuncia tooltip ao focar.",
      "Hover delay default 700ms; foco via teclado abre imediatamente (sem delay).",
      "ESC fecha; clique fora fecha; tab para próximo elemento fecha automaticamente.",
      "TooltipProvider é REQUIRED — envolver no nível da app (em main.tsx ou App) garante shared state e evita flickers.",
      "Não use para conteúdo crítico — tooltip é dispensável; informação essencial vai em label, helper text ou texto da UI.",
    ],
    dos: [
      "Use em ícones-only para revelar nome da ação (Button size='icon' com aria-label + Tooltip redundante para sighted users).",
      "Use para abreviações, atalhos de teclado (com <Kbd /> inline), ou explicações curtas.",
      "Mantenha conteúdo em 1-2 linhas; tooltip que precisa scrollar virou popover.",
      "Envolva o TooltipTrigger em asChild + componente focável (Button, a) — divs não foco abrem só no hover, sem teclado.",
    ],
    donts: [
      "Não use Tooltip para conteúdo interativo (link clicável, botão dentro). Use Popover ou HoverCard.",
      "Não esconda info crítica em tooltip ('clique aqui para deletar tudo' como tooltip do botão Reset). Põe na UI.",
      "Não esqueça TooltipProvider — sem ele, Radix loga warning e tooltip pode flickar.",
      "Não force delay=0 globalmente — gera ruído visual em listas com muitos triggers.",
    ],
};

export default meta;
