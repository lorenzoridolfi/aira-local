import type { PersonaProfile } from "@/features/users/types";
import type { AttributeChip } from "@/features/review/types";
import type { BlockId } from "./blocks/types";
import { DemograficosBlock } from "./blocks/DemograficosBlock";
import { ContextuaisBlock } from "./blocks/ContextuaisBlock";
import { ComportamentaisBlock } from "./blocks/ComportamentaisBlock";

interface ResearchDashboardProps {
  activeBlock: BlockId;
  chipsByBlock: Record<BlockId, AttributeChip[]>;
  users: PersonaProfile[];
}

export function ResearchDashboard({ activeBlock, chipsByBlock, users }: ResearchDashboardProps) {
  const total = users.length;
  switch (activeBlock) {
    case "demographic":
      return <DemograficosBlock users={users} chips={chipsByBlock.demographic} />;
    case "contextual":
      return <ContextuaisBlock chips={chipsByBlock.contextual} total={total} />;
    case "behavioral":
      return <ComportamentaisBlock chips={chipsByBlock.behavioral} total={total} />;
  }
}
