import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "LabeledProgress",
  tags: ["data-display", "progress", "metric", "indicator"],
  description:
    "Progress bar com label à esquerda e meta opcional (resumo numérico) à direita. Encapsula o pattern recorrente de quota/consumo (seats, storage, tokens) com a tipografia AIRA padronizada.",
  pattern: "function",
  exports: ["LabeledProgress"],
  props: [
    {
      name: "label",
      type: "React.ReactNode",
      description: "Texto à esquerda — descreve a métrica.",
    },
    {
      name: "value",
      type: "number",
      description: "Percentual (0–100) repassado para o Progress interno.",
    },
    {
      name: "meta",
      type: "React.ReactNode",
      description:
        'Resumo numérico à direita (ex: "12 / 100 · 12%"). Tabular-nums + cor muted.',
    },
    {
      name: "progressClassName",
      type: "string",
      description:
        'Classes extras no Progress interno (ex: "h-1" para barra mais fina).',
    },
    {
      name: "labelClassName",
      type: "string",
      description: "Classes extras no label à esquerda.",
    },
    {
      name: "metaClassName",
      type: "string",
      description: "Classes extras no meta à direita.",
    },
    {
      name: "className",
      type: "string",
      description: "Classes extras no wrapper externo.",
    },
  ],
  examples: [
    {
      tab: "Quota",
      code: `<LabeledProgress\n  label="Assentos usados"\n  value={42}\n  meta="42 / 100 · 42%"\n/>`,
    },
    {
      tab: "Compact",
      code: `<LabeledProgress\n  label="Storage"\n  value={88}\n  meta="8.8 / 10 GB"\n  progressClassName="h-1"\n/>`,
    },
  ],
  accessibility: [
    "Progress interno carrega role='progressbar' + aria-valuenow do Radix por baixo — anunciado como progresso pelo SR.",
    "Label é puramente visual aqui; quando essencial para o SR, use aria-labelledby explícito apontando para o span do label.",
    "Cor não é a única affordance — label + meta carregam o significado textual.",
  ],
  dos: [
    "Use para indicar consumo/quota (seats, storage, tokens) em settings ou dashboards.",
    "Combine value + meta para dar contexto numérico — 42 sozinho diz pouco; '42 / 100 · 42%' diz tudo.",
    'Use progressClassName="h-1" em listagens densas para reduzir altura vertical sem perder a leitura.',
  ],
  donts: [
    "Não use para progresso de operação async curta — prefira Spinner ou Button isLoading.",
    "Não esconda o meta numérico em consumos críticos — usuário precisa saber o número absoluto, não só a barra.",
  ],
};

export default meta;
