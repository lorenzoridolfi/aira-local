import type { AttributeChip } from "../types";
import type {
  AtributoGerado,
  CategoriaAtributos,
} from "@/features/synthetic-users/services/personas-api";
import { B2B_IDS } from "./map-atributos-to-chips";
import { lerValores } from "./chip-values";

interface CategoriaMeta {
  id: string;
  nome: string;
}

/**
 * Mapeia um chip para a categoria do backend. É o inverso de `chipCategory` em
 * map-atributos-to-chips.ts. Chips "demographic" e B2B padrão (id ∈ B2B_IDS)
 * voltam para "demograficos" — o backend infere B2B pelos ids dos atributos.
 * Chips "b2b" customizados (id ∉ B2B_IDS) preservam sua identidade em
 * "firmograficos".
 */
function categoriaFor(chip: AttributeChip): CategoriaMeta {
  if (chip.category === "behavioral") {
    return { id: "comportamentais", nome: "Comportamentais" };
  }
  if (chip.category === "b2b" && !B2B_IDS.has(chip.id)) {
    return { id: "firmograficos", nome: "Firmográficos" };
  }
  return { id: "demograficos", nome: "Demográficos" };
}

/**
 * Converte os chips editáveis do AttributesStep de volta para a estrutura
 * `{ categorias }` consumida pelo backend (gerador_personas.py espera
 * `atributos["categorias"][].atributos[].tags`). É o inverso de
 * `mapAtributosToChips`. Não cria categorias vazias.
 */
export function mapChipsToAtributos(chips: AttributeChip[]): {
  categorias: CategoriaAtributos[];
} {
  const ordem: string[] = [];
  const porCategoria = new Map<string, CategoriaAtributos>();

  for (const chip of chips) {
    const meta = categoriaFor(chip);
    let categoria = porCategoria.get(meta.id);
    if (!categoria) {
      categoria = { id: meta.id, nome: meta.nome, atributos: [] };
      porCategoria.set(meta.id, categoria);
      ordem.push(meta.id);
    }
    const atributo: AtributoGerado = {
      id: chip.id,
      nome: chip.label,
      tags: lerValores(chip.value),
    };
    categoria.atributos.push(atributo);
  }

  return { categorias: ordem.map((id) => porCategoria.get(id)!) };
}
