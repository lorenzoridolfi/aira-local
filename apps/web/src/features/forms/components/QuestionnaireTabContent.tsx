import { useMemo } from "react";
import { QuestionnaireSection } from "./QuestionnaireSection";
import type { QuestionnaireBlock } from "@/mocks";

interface QuestionnaireTabContentProps {
  groupId: string;
  allBlocks: QuestionnaireBlock[];
  onBlocksChange: (blocks: QuestionnaireBlock[]) => void;
  /** Congela edições do questionário (durante o disparo da pesquisa). */
  disabled?: boolean;
}

function makeBlockId(prefix: string) {
  return `${prefix}-${Date.now()}`;
}

export function QuestionnaireTabContent({
  groupId,
  allBlocks,
  onBlocksChange,
  disabled = false,
}: QuestionnaireTabContentProps) {
  const groupBlocks = useMemo(
    () => allBlocks.filter((b) => b.scope === groupId),
    [allBlocks, groupId],
  );

  const handleBlocksChange = (next: QuestionnaireBlock[]) => {
    const rest = allBlocks.filter((b) => b.scope !== groupId);
    onBlocksChange([...rest, ...next]);
  };

  return (
    <QuestionnaireSection
      blocks={groupBlocks}
      emptyState="Nenhum bloco criado ainda."
      createBlock={() => ({
        id: makeBlockId(groupId),
        label: `Novo bloco ${groupBlocks.length + 1}`,
        questions: [],
        scope: groupId,
      })}
      onBlocksChange={handleBlocksChange}
      disabled={disabled}
    />
  );
}
