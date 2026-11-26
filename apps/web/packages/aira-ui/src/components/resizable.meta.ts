import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Resizable",
    tags: ["layout", "panel", "drag", "split"],
    description: "Drag-to-resize panel groups with horizontal and vertical splitting",
    pattern: "function",
    exports: ["ResizablePanelGroup", "ResizablePanel", "ResizableHandle"],
    props: [
      { name: "direction", type: '"horizontal" | "vertical"', description: "Split axis for the panel group" },
      { name: "defaultSize (Panel)", type: "number", description: "Tamanho inicial em %." },
      { name: "minSize / maxSize (Panel)", type: "number", description: "Limites de redimensionamento." },
      { name: "withHandle (Handle)", type: "boolean", default: "false", description: "Mostra grip visual no handle." },
    ],
    accessibility: [
      "ResizableHandle aplica role='separator' + aria-orientation conforme direction.",
      "Setas ←→ (horizontal) ou ↑↓ (vertical) ajustam tamanho via teclado.",
      "Home/End vão para minSize/maxSize.",
      "aria-valuenow é atualizado em tempo real durante drag.",
    ],
    dos: [
      "Use em IDE-like layouts (sidebar | content | preview).",
      "Defina minSize razoável para cada panel — evita panels colapsando totalmente.",
      "Use withHandle quando o split não é óbvio visualmente.",
    ],
    donts: [
      "Não use Resizable em mobile sem fallback responsive — drag handle some.",
      "Não combine com max-w-* fixo no PanelGroup — anula o ponto.",
      "Não force size= via state externo desnecessariamente — Resizable mantém estado interno.",
    ],
};

export default meta;
