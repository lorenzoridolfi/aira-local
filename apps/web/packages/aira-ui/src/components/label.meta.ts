import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Label",
    tags: ["form", "accessibility", "text"],
    description: "Rótulo acessível de campo — 12px em font-medium text-foreground, o peso e a cor que o separam do texto de apoio; associa ao controle por htmlFor",
    radix: "@radix-ui/react-label",
    pattern: "function",
    exports: ["Label"],
    props: [
      { name: "htmlFor", type: "string", description: "Associa label ao Input id (HTML nativo)." },
      { name: "className", type: "string", description: "Override de cor/peso (default: text-caption font-medium text-foreground)." },
    ],
    accessibility: [
      "Renderiza <label> via Radix — clique no label foca o Input associado.",
      "Suporta nesting: <Label><Checkbox/> Texto</Label> também funciona sem htmlFor.",
      "Não use Label apenas para texto decorativo — perde semântica.",
    ],
    dos: [
      "Sempre htmlFor + Input id em forms.",
      "Use Field/FormLabel para padrão completo de form com error/description.",
      "Use nesting (Label envolvendo o controle) quando a checkbox/radio é inline e curta — htmlFor fica implícito.",
      "Texto de apoio abaixo ou ao lado do campo é text-caption text-muted-foreground: mesmo tamanho do Label, sem o peso e sem a cor cheia.",
    ],
    donts: [
      "Não substitua placeholder por Label invisível — placeholder some no foco.",
      "Não force fontSize via inline style — use className text-* ou tokens.",
      "Não redeclare font-normal text-muted-foreground no className: era o default até 10/09 e volta a achatar a hierarquia contra o texto de apoio.",
    ],
};

export default meta;
