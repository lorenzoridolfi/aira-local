import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Carousel",
    tags: ["slideshow", "gallery", "scroll", "embla"],
    description: "Embla-powered carousel with previous/next controls and dot indicators",
    pattern: "function",
    exports: ["Carousel", "CarouselContent", "CarouselItem", "CarouselPrevious", "CarouselNext"],
    props: [
      { name: "opts", type: "EmblaOptionsType", description: "Embla carousel options (axis, loop, align...)" },
      { name: "orientation", type: '"horizontal" | "vertical"', default: '"horizontal"', description: "Scroll axis" },
      { name: "plugins", type: "EmblaPluginType[]", description: "Plugins do Embla (autoplay, classNames, etc.)" },
      { name: "setApi", type: "(api: CarouselApi) => void", description: "Callback para acesso à API do Embla (próximo, anterior, ir para slide)." },
    ],
    accessibility: [
      "CarouselPrevious/CarouselNext renderizam Button com aria-label automático ('Previous slide', 'Next slide').",
      "Setas ←→ no teclado navegam entre slides quando o Carousel tem foco.",
      "CarouselContent envolve role='region' aria-roledescription='carousel'; cada CarouselItem tem aria-label='N of M'.",
      "Para autoplay, FORNEÇA controle pause — usuário com motion-sensitivity precisa parar.",
      "@media (prefers-reduced-motion) deve desabilitar autoplay; configure em opts.",
    ],
    dos: [
      "Use para galerias de produtos, depoimentos, hero rotativo, walkthrough.",
      "Combine com plugin Autoplay + pause-on-hover/focus para UX confortável.",
      "Para mobile, oferece swipe nativo via Embla — sem config extra.",
      "Use orientation='vertical' para lists com scroll vertical natural (less common).",
    ],
    donts: [
      "Não use Carousel para conteúdo crítico — usuário pode não ver slides 2+.",
      "Não autoplay sem controle de pause/skip.",
      "Não esconda CarouselPrevious/Next em desktop — perde acessibilidade.",
      "Não use mais de 7 slides sem indicador de progresso (dots).",
    ],
};

export default meta;
