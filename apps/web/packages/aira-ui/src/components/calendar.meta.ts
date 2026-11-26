import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Calendar",
    tags: ["date", "picker", "month", "schedule"],
    description: "Full-featured calendar grid built on react-day-picker with range selection support",
    pattern: "function",
    exports: ["Calendar"],
    props: [
      { name: "mode", type: '"single" | "multiple" | "range"', default: '"single"', description: "Selection mode" },
      { name: "selected", type: "Date | Date[] | DateRange", description: "Controlled selected date(s)" },
      { name: "onSelect", type: "function", description: "Selection change callback" },
      { name: "disabled", type: "Matcher | Matcher[]", description: "Datas desabilitadas (Date, range, função, before/after)." },
      { name: "fromDate / toDate", type: "Date", description: "Limita range selecionável." },
      { name: "locale", type: "Locale (date-fns)", description: "Locale para nomes de meses/dias (default: en-US)." },
    ],
    accessibility: [
      "react-day-picker fornece role='grid' + role='gridcell' nas datas + aria-label completo ('1 de janeiro de 2026, segunda-feira').",
      "Setas navegam entre datas; PageUp/Down trocam mês; Shift+PageUp/Down trocam ano.",
      "Foco fica visível com ring; data hoje recebe aria-current='date'.",
      "Datas selecionadas: aria-selected='true'; fora do mês: aria-disabled='true'.",
      "Para localização PT-BR, importe locale ptBR de date-fns/locale.",
    ],
    dos: [
      "Use diretamente quando UI inline (date selection visível na página).",
      "Para input com popover de data, use DatePicker (wrapper pronto Calendar + Popover + Input).",
      "Defina disabled={{ before, after }} em forms de booking, agendamento, planejamento.",
      "Localize com locale={ptBR} em apps em português.",
    ],
    donts: [
      "Não use Calendar para single date sem mode='single' — ambíguo.",
      "Não force largura fixa <300px — quebra grid de 7 colunas.",
      "Não esconda os controles de mês/ano — perde navegação rápida.",
      "Não combine mode='range' com onSelect single-handler — type mismatch.",
    ],
};

export default meta;
