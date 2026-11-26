import type { AttributeChip } from "@/features/review/types";
import {
  findOrdinalSet,
  hasCount,
  hasPercent,
  parsePercentList,
} from "./chip-parsers";

type ChartKind =
  | "card"
  | "range-bar"
  | "percent-bar"
  | "ordinal-bar"
  | "plain-list-bar"
  | "tag-badges"
  | "bool-donut";

export function resolveChartKind(chip: AttributeChip): ChartKind {
  switch (chip.type) {
    case "freetext":
      return "card";
    case "range":
      return "range-bar";
    case "boolean":
      return "bool-donut";
    case "list":
      if (hasPercent(chip.value)) {
        const labels = parsePercentList(chip.value).map((p) => p.label);
        return findOrdinalSet(labels) ? "ordinal-bar" : "percent-bar";
      }
      if (hasCount(chip.value)) return "tag-badges";
      return "plain-list-bar";
    default:
      return "card";
  }
}
