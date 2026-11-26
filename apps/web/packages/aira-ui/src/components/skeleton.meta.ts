import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Skeleton",
    tags: ["loading", "placeholder", "shimmer"],
    description: "Animated loading placeholder that matches the shape of content being loaded",
    cssClasses: [".aira-skeleton"],
    pattern: "function",
    exports: ["Skeleton"],
    props: [
      { name: "className", type: "string", description: "Define width/height/radius via Tailwind utilities (h-4 w-[200px] etc.) to imitate target content shape." },
    ],
    examples: [
      {
        tab: "All Variants",
        code: `<div className="flex flex-col gap-2">\n  <Skeleton className="h-4 w-[250px]" />\n  <Skeleton className="h-4 w-[200px]" />\n  <Skeleton className="h-10 w-[300px]" />\n</div>`,
      },
    ],
    accessibility: [
      "Para screen-reader, envolva o bloco de skeletons em um container com role='status' aria-busy='true' aria-live='polite' — leitor anuncia 'carregando'.",
      "@media (prefers-reduced-motion: reduce) desabilita o shimmer automaticamente (regra global do preset).",
      "Skeleton individual não recebe aria — é decorativo dentro do estado de loading.",
    ],
    dos: [
      "Use para preencher SHAPE do conteúdo final — alinhe largura/altura com o que vai aparecer.",
      "Use em listas longas onde latência é perceptível (>300ms); abaixo disso, prefira spinner único.",
      "Combine vários Skeletons para imitar o layout (avatar + 2 linhas de texto) — reduz layout shift.",
      "Use a classe .aira-skeleton diretamente em CSS puro se preferir não ir via componente.",
    ],
    donts: [
      "Não use skeleton para mais de ~3 segundos — vire para tela vazia com mensagem 'carregando' ou erro.",
      "Não anime via `animate-pulse` direto — use a classe .aira-skeleton (shimmer mais suave).",
      "Não exponha skeleton estaticamente sem aria-busy — leitor anuncia 'caixa vazia'.",
      "Não ajuste largura via inline style={width:'250px'} — use Tailwind class (consistente com DS).",
    ],
};

export default meta;
