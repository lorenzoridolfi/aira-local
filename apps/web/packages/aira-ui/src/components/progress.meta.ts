import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Progress",
    tags: ["feedback", "loading", "bar", "percentage"],
    description: "Progress bar with ARIA support for showing completion percentage",
    cssClasses: [".aira-progress", ".aira-progress-indicator"],
    radix: "@radix-ui/react-progress",
    pattern: "function",
    exports: ["Progress"],
    props: [
      { name: "value", type: "number", description: "Current progress value (0–100)" },
      { name: "max", type: "number", default: "100", description: "Maximum progress value" },
    ],
    examples: [
      {
        tab: "All Variants",
        code: `<Progress value={33} />\n<Progress value={66} />\n<Progress value={100} />`,
      },
    ],
    accessibility: [
      "Radix aplica role='progressbar' + aria-valuenow + aria-valuemax automaticamente.",
      "Para indicar progresso indeterminado (carregando, % desconhecido), passe value={null} — Radix renderiza estado loading semântico.",
      "Adicione aria-label descritivo ao Progress: 'Upload do arquivo X' — leitor anuncia 'progressbar 33%, Upload do arquivo X'.",
      "Combine com texto visível ('33% concluído') para usuários sighted — não dependa só do bar.",
    ],
    dos: [
      "Use para upload, processamento, gravação — operações com % conhecido e duração >2s.",
      "Mantenha aria-label estável durante toda a operação; não troque label entre frames.",
      "Para múltiplos progress (lista de uploads), use região agrupada com role='region' + aria-label.",
      "Ao concluir (value=100), continue mostrando por ~500ms antes de remover — feedback de finish.",
    ],
    donts: [
      "Não use Progress para timer/countdown — semântica errada; use texto + role='timer'.",
      "Não anime value={66} indefinidamente fingindo progresso real — quebra confiança.",
      "Não esconda Progress sem anunciar finalização — leitor fica esperando atualização.",
      "Não use cor diferente de --primary sem motivo (variant warning para 'devagar' etc) — quebra padrão visual.",
    ],
};

export default meta;
