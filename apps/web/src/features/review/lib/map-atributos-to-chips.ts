import type { AttributeChip } from "../types";
import type { AtributosResponse } from "@/features/synthetic-users/services/personas-api";
import { juntarValores } from "./chip-values";

export const B2B_IDS = new Set([
  "setor_atividade",
  "porte_empresa",
  "cargo",
  "autoridade_decisao",
  "kpis_profissionais",
]);
const RANGE_IDS = new Set(["faixa_etaria", "renda", "renda_familiar"]);

function chipCategory(catId: string, attrId: string): AttributeChip["category"] {
  if (catId === "comportamentais") return "behavioral";
  if (B2B_IDS.has(attrId)) return "b2b";
  return "demographic";
}

function chipType(attrId: string, tags: string[]): AttributeChip["type"] {
  if (RANGE_IDS.has(attrId)) return "range";
  return tags.length > 1 ? "list" : "freetext";
}

/**
 * Converte a resposta de POST /personas/gerar-atributos (Fase 1 do v3) nos
 * chips editáveis do AttributesStep. O backend já devolve B2B ou B2C conforme
 * o tipo_publico enviado, então não filtramos por audience aqui.
 */
export function mapAtributosToChips(resp: AtributosResponse): AttributeChip[] {
  return (resp.categorias ?? []).flatMap((cat) =>
    (cat.atributos ?? []).map((a) => ({
      id: a.id,
      label: a.nome,
      value: juntarValores(a.tags ?? []),
      type: chipType(a.id, a.tags ?? []),
      category: chipCategory(cat.id, a.id),
      source: "ai" as const,
    })),
  );
}
