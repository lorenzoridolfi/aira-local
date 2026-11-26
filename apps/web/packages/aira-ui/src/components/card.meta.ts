import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Card",
    tags: ["layout", "container", "surface"],
    description: "Card container with header, title, description, content, action, footer slots",
    cssClasses: [".aira-card-interactive"],
    pattern: "function",
    exports: ["Card", "CardHeader", "CardTitle", "CardDescription", "CardAction", "CardContent", "CardFooter", "cardVariants"],
    props: [
      { name: "className", type: "string", description: "Additional CSS classes" },
      {
        name: "variant",
        type: '"default" | "ghost"',
        description:
          "default = border + bg-card; ghost = sem border + bg-transparent (uso em layouts onde o page background já provê a superfície, ex: tela de login).",
      },
      {
        name: "asChild",
        type: "boolean",
        description:
          "Usa Radix Slot pra preservar a tag do filho — permite <section>/<li>/<article> sob o styling do Card sem perder landmarks ou semântica de lista.",
      },
    ],
    examples: [
      {
        tab: "All Variants",
        code: `<Card>\n  <CardHeader>\n    <CardTitle>Card Title</CardTitle>\n    <CardDescription>Card description text</CardDescription>\n  </CardHeader>\n  <CardContent>\n    <p>Card content goes here.</p>\n  </CardContent>\n  <CardFooter>\n    <Button>Save</Button>\n  </CardFooter>\n</Card>`,
      },
    ],
    accessibility: [
      "Composição semântica neutra — slots não impõem ARIA. CardTitle vira <h4> por padrão (use heading do Aira UI ou troque com asChild se a hierarquia da página exigir h2/h3).",
      "Para card inteiro clicável, prefira .aira-card-interactive como wrapper de <a> ou <button> — herda focus-ring do DS, não invente onClick em <div>.",
      "CardDescription usa text-muted-foreground; mantenha contraste auditado em ambos os temas.",
    ],
    dos: [
      "Use Card como container para grupos relacionados (form section, painel de métricas, item de lista).",
      "Prefira CardHeader+CardContent+CardFooter para ritmo vertical consistente (gap-2 default).",
      "Use .aira-card-interactive em listas onde o item inteiro é uma ação.",
      "Componha com Badge/Button/Separator dentro — todos seguem o DS.",
    ],
    donts: [
      "Não adicione shadow-md/shadow-lg em Card — DS é flat (DESIGN.md §6).",
      "Não use Card só para cor de fundo — bg-muted resolve sem o overhead semântico.",
      "Não envolva o card todo em <button> ao usar inputs/links dentro — nesting interativo quebra a11y.",
      "Não force radius/borda diferente do --radius-lg padrão — vai destoar dos outros cards.",
    ],
};

export default meta;
