import { Empty, EmptyTitle, EmptyDescription } from "@aira/ui/components/empty";
import { COPY } from "@/lib/ui/copy";
import type { AttributeChip } from "@/features/review/types";
import { DimensionChart } from "../DimensionChart";
import { CrossChartSlot } from "./CrossChartSlot";

interface ContextuaisBlockProps {
  chips: AttributeChip[];
  total: number;
}

export function ContextuaisBlock({ chips, total }: ContextuaisBlockProps) {
  if (chips.length === 0) {
    return (
      <Empty variant="compact" className="rounded-xl border border-dashed border-border">
        <EmptyTitle>{COPY.empty.noAttributes("contextual").title}</EmptyTitle>
        <EmptyDescription>{COPY.empty.noAttributes("contextual").body}</EmptyDescription>
      </Empty>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <CrossChartSlot chipIds={[]} />
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {chips.map((chip) => (
          <DimensionChart key={chip.id} chip={chip} total={total} />
        ))}
      </div>
    </div>
  );
}
