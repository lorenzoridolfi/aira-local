import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Aspect Ratio",
    tags: ["layout", "media", "image", "responsive"],
    description: "Container that maintains a fixed aspect ratio for media and embeds",
    radix: "@radix-ui/react-aspect-ratio",
    pattern: "function",
    exports: ["AspectRatio"],
    props: [
      { name: "ratio", type: "number", default: "1", description: "Width/height ratio (e.g. 16/9 = 1.777, 4/3 = 1.333, 1/1 = 1)." },
    ],
    accessibility: [
      "Container puro — sem semântica ARIA. Conteúdo dentro (img, video, iframe) carrega a a11y.",
      "Imagens dentro DEVEM ter alt; iframes embed DEVEM ter title.",
      "Para acessibilidade visual, evite ratios extremos (8:1) que truncam conteúdo importante.",
    ],
    dos: [
      "Use 16/9 para vídeos, banners hero; 4/3 para imagens 'tradicionais'; 1/1 para avatars/posts sociais.",
      "Combine com object-cover (img/video) para preencher sem distorção.",
      "Use para reservar espaço em layouts antes de imagem carregar (evita layout shift).",
    ],
    donts: [
      "Não use AspectRatio para texto — não é layout primitive, é container de mídia.",
      "Não combine com h-N w-N fixos no AspectRatio — anula o ponto.",
      "Não aninhe AspectRatio dentro de AspectRatio.",
    ],
};

export default meta;
