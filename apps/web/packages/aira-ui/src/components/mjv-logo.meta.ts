import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "MJV Logo",
    tags: ["brand", "logo", "svg", "mjv"],
    description: "Marca da MJV (a empresa). Texto MJV em currentColor — adapta ao foreground do contexto.",
    pattern: "function",
    exports: ["MjvLogo"],
    props: [
      { name: "onClick", type: "MouseEventHandler", description: "Quando fornecido, aplica hover/active opacity + cursor pointer" },
      { name: "className", type: "string", description: "Default: h-6 w-auto" },
    ],
    examples: [
      {
        tab: "All Variants",
        code: `<MjvLogo />\n<MjvLogo className="h-10 w-auto text-primary" />\n<MjvLogo onClick={() => navigate("/")} />`,
      },
    ],
    accessibility: [
      "Texto MJV em currentColor — adapta ao --foreground do contexto sem intervenção.",
      "Quando onClick é fornecido, adicione aria-label='MJV home' (ou similar) para screen-reader.",
      "Sem <title> automático no SVG — use role='img' aria-label se renderizar fora de link semântico.",
    ],
    dos: [
      "Use no footer institucional, créditos, e onde o produto Aira é apresentado como pertencente à MJV.",
      "Aplique text-primary, text-foreground, text-muted-foreground via className para harmonizar com o contexto.",
      "Em headers cobrand (Aira + MJV), use AiraLogo full no topo + MjvLogo discreto no footer.",
    ],
    donts: [
      "Não use MjvLogo onde a marca esperada é Aira (produto) — confunde branding.",
      "Não force cor literal (color='#000') — currentColor é o ponto.",
      "Não escale abaixo de 24px de altura — texto perde legibilidade.",
    ],
};

export default meta;
