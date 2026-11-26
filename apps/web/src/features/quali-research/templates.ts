import { Award, Lightbulb, ShoppingCart, Ellipsis, type LucideIcon } from "lucide-react";
import type { FocoPesquisa } from "./services/questionario-api";

interface TemplateOption {
  label: string;
  /** A chave que o backend lê para escolher o processo do roteiro. */
  foco: FocoPesquisa;
  icon: LucideIcon;
  hoverClass: string;
}

export const TEMPLATES: TemplateOption[] = [
  { label: "Percepção de marca", foco: "percepcao_marca", icon: Award, hoverClass: "group-hover:rotate-12 group-hover:scale-110 group-hover:text-primary" },
  { label: "Teste de proposta de valor", foco: "proposta_valor", icon: Lightbulb, hoverClass: "group-hover:-rotate-12 group-hover:scale-110 group-hover:text-warning" },
  { label: "Comportamento de consumo", foco: "comportamento_consumo", icon: ShoppingCart, hoverClass: "group-hover:translate-x-0.5 group-hover:scale-105 group-hover:text-success" },
  { label: "Exploração livre", foco: "exploracao_livre", icon: Ellipsis, hoverClass: "group-hover:scale-125 group-hover:text-foreground" },
];

/**
 * A review guarda o rótulo do card (é o que a sidebar e o passo de objetivo
 * mostram); o backend precisa da chave. Rótulo desconhecido, ou pesquisa de
 * antes dos focos, não manda foco e recebe o roteiro genérico.
 */
export function focoDoTemplate(label: string | undefined): FocoPesquisa | undefined {
  return TEMPLATES.find((t) => t.label === label)?.foco;
}

// @mock — prefill por template; remover quando backend sugerir em tempo real
export const TEMPLATE_PREFILLS: Record<string, { name: string; objetivo: string }> = {
  "Teste de proposta de valor": {
    name: "Aderência Auto-Resolve",
    objetivo:
      "validar se a centralização de produtos e serviços no Auto-Resolve resolve a ineficiência da manutenção tradicional, testando a aceitação do modelo on-demand (onde o serviço vai até o cliente) como solução definitiva para a falta de tempo e a fragmentação do mercado automotivo.",
  },
};
