import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Date Picker",
    tags: ["date", "calendar", "popover", "range", "form"],
    description: "Date selection with calendar popover — supports single date and date range variants",
    pattern: "function",
    exports: ["DatePicker", "DateRangePicker"],
    props: [
      { name: "value", type: "Date | undefined", description: "Controlled selected date" },
      { name: "onChange", type: "(date: Date | undefined) => void", description: "Selection change callback" },
      { name: "placeholder", type: "string", default: '"Pick a date"', description: "Trigger placeholder text" },
      { name: "format", type: "string", default: '"PPP"', description: "Formato de display (date-fns format string)." },
      { name: "disabled (Date)", type: "Matcher", description: "Datas desabilitadas (passa direto para Calendar)." },
    ],
    accessibility: [
      "Composição Popover + Calendar — herda a11y de ambos (combobox de data via teclado).",
      "Trigger é um Button com aria-label refletindo a data atual ou placeholder.",
      "Setas dentro do popover navegam dia-a-dia; PageUp/Down trocam mês.",
      "ESC fecha o popover; foco volta ao trigger.",
    ],
    dos: [
      "Use DatePicker para single date (form submit, agendamento simples).",
      "Use DateRangePicker para booking, filtro de período em relatórios.",
      "Defina disabled para bloquear datas inválidas (passado, fim de semana, feriados).",
      "Localize com locale={ptBR} de date-fns para PT.",
    ],
    donts: [
      "Não substitua DatePicker por Input type='date' — a11y inferior e visual nativo destoa.",
      "Não esconda o ícone Calendar do trigger — affordance crítica.",
      "Não force formato 'dd/mm/yyyy' em locale en — confunde usuário.",
    ],
};

export default meta;
