import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Avatar",
    tags: ["user", "profile", "image", "fallback"],
    description: "Avatar with image and automatic fallback initials when image fails to load",
    cssClasses: [".aira-avatar", ".aira-avatar-fallback"],
    radix: "@radix-ui/react-avatar",
    pattern: "function",
    exports: ["Avatar", "AvatarImage", "AvatarFallback"],
    props: [
      { name: "className", type: "string", description: "Avatar root accepts size override via h-N w-N classes; default is size-10." },
      { name: "src (AvatarImage)", type: "string", description: "Image URL." },
      { name: "alt (AvatarImage)", type: "string", description: "Accessible alt text — describe the user (e.g. \"Foto de Alice\")." },
      { name: "delayMs (AvatarImage)", type: "number", description: "Wait N ms before showing fallback if image fails to load (Radix prop)." },
    ],
    examples: [
      {
        tab: "All Variants",
        code: `<Avatar>\n  <AvatarImage src="https://github.com/shadcn.png" alt="User" />\n  <AvatarFallback>CN</AvatarFallback>\n</Avatar>\n\n<Avatar>\n  <AvatarImage src="/broken.png" alt="User" />\n  <AvatarFallback>AB</AvatarFallback>\n</Avatar>`,
      },
    ],
    accessibility: [
      "AvatarImage requer alt — descreva o usuário ('Foto de Alice'); evite redundância como 'avatar de'.",
      "AvatarFallback exibe iniciais quando imagem falha; suficiente como aria-label substituto via alt do AvatarImage.",
      "Para listas de avatares (stacked group), envolva em role='list' com aria-label e cada Avatar em <li>.",
    ],
    dos: [
      "Sempre forneça AvatarFallback — imagem pode falhar (404, offline) e <Avatar> sem fallback fica vazio.",
      "Iniciais 2 chars (AB, CN) são padrão; nomes longos (José Carlos) → JC.",
      "Use size custom via className h-N w-N — Radix não impõe; default é size-10 (40px).",
      "Para grupos overlapping, use -ml-2 + ring-2 ring-background no segundo+ avatares.",
    ],
    donts: [
      "Não use sem AvatarFallback — quebra layout em estado de erro.",
      "Não use 3+ caracteres em fallback — overflow visual em sizes pequenos.",
      "Não pinte fallback bg manualmente — bg-muted do DS já contrasta nos dois temas.",
      "Não use Avatar para logo/ícone genérico — semântica é 'representa pessoa/entidade'.",
    ],
};

export default meta;
