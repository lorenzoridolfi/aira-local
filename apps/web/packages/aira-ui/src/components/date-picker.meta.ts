import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "DatePicker",
  tags: ["date", "picker", "input", "form", "calendar"],
  description:
    "Input com popover Calendar pra seleção de uma única data. Trafega ISO 'YYYY-MM-DD' externamente; renderiza dd/MM/yyyy em ptBR por default.",
  pattern: "function",
  exports: ["DatePicker"],
  props: [
    { name: "value", type: "string", description: "ISO 'YYYY-MM-DD'. Empty string = sem valor." },
    { name: "onChange", type: "(iso: string) => void", description: "Disparado a cada seleção. Empty string quando o usuário desfaz a seleção." },
    { name: "id", type: "string", description: "ID do trigger button. Use pra vincular <Label htmlFor>." },
    { name: "disabled", type: "boolean", description: "Bloqueia interação no trigger e no calendar." },
    { name: "minIso", type: "string", description: "ISO — bloqueia datas anteriores no calendar." },
    { name: "maxIso", type: "string", description: "ISO — bloqueia datas posteriores no calendar." },
    { name: "placeholder", type: "string", default: '"—"', description: "Texto exibido quando value=''." },
    { name: "locale", type: "Locale", default: "ptBR", description: "Locale (date-fns) pros nomes de mês/dia e formatação." },
    { name: "formatStr", type: "string", default: '"dd/MM/yyyy"', description: "Format string aplicado no display." },
    { name: "className", type: "string", description: "Aplica ao <button> trigger (mantém estilo de Input)." },
    { name: "aria-label", type: "string", description: "Rotular pra leitores quando não houver <Label>." },
  ],
  accessibility: [
    "Trigger é <button> com keyboard padrão (Enter/Space abrem popover).",
    "Popover devolve foco pro trigger ao fechar (handled pelo Radix).",
    "Calendar interno herda a11y do componente Calendar (setas, PageUp/Down).",
    "disabled propaga via aria-disabled e bloqueia interação visual + funcional.",
    "Popover ganha data-no-row-toggle pra evitar bubble em tables expansíveis.",
  ],
  dos: [
    "Use pra forms onde o usuário escolhe UMA data (start, due, birth).",
    "Vincule sempre a um <Label htmlFor={id}> ou aria-label.",
    "Use minIso/maxIso pra forçar coerência entre datas (ex: data fim ≥ data início).",
    "Trafegue ISO 'YYYY-MM-DD' no estado pai (timezone-safe).",
  ],
  donts: [
    "Não use pra range — use Calendar mode='range' direto.",
    "Não armazene Date objects no estado do consumer — passe ISO 'YYYY-MM-DD'.",
    "Não desabilite via input HTML disabled em wrapper — use a prop `disabled`.",
    "Não combine com <Input type='date'> nativo no mesmo form (UX inconsistente).",
  ],
};

export default meta;
