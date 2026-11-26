import { Button } from "@aira/ui/components/button";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogTitle,
} from "@/components/shared/responsive-modal";
import { GroupQuestionsPanel } from "./GroupQuestionsPanel";

interface GroupQuestionsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groupLabel: string;
  attributes: { label: string; value: string }[];
  questions: string[];
  onQuestionsChange: (questions: string[]) => void;
}

export function GroupQuestionsModal({
  open,
  onOpenChange,
  groupLabel,
  attributes,
  questions,
  onQuestionsChange,
}: GroupQuestionsModalProps) {
  const rotuloPerguntas = questions.length === 1 ? "pergunta" : "perguntas";

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent
        className="max-w-[560px] sm:max-w-[560px] max-h-[85vh] flex flex-col overflow-hidden gap-0 p-0"
        mobileClassName="max-h-[88vh] flex flex-col gap-0 p-0"
      >
        {/* sr-only title para acessibilidade — o título visível vem do Panel */}
        <ResponsiveDialogTitle className="sr-only">Questionário — {groupLabel}</ResponsiveDialogTitle>

        <ScrollArea className="flex-1 min-h-0">
          <div className="px-6 pt-6">
            <GroupQuestionsPanel
              groupLabel={groupLabel}
              attributes={attributes}
              questions={questions}
              onQuestionsChange={onQuestionsChange}
            />
          </div>
        </ScrollArea>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-border flex items-center justify-between">
          <p className="text-xs text-muted-foreground">
            {questions.length > 0
              ? `${questions.length} ${rotuloPerguntas}`
              : "Nenhuma pergunta"
            }
          </p>
          <Button size="sm" onClick={() => onOpenChange(false)}>Fechar</Button>
        </div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
