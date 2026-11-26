import { useRef } from "react";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { Input } from "@aira/ui/components/input";
import { Label } from "@aira/ui/components/label";
import { PageHeader } from "@aira/ui/patterns/page-header";
import { TagPicker } from "@/features/review/components/TagPicker";
import { cn } from "@/lib/utils";
import { TEMPLATES } from "../templates";
import { useReview } from "@/providers/ReviewContext";
import { toast } from "sonner";

interface TemplateStepProps {
  onContinue: () => void;
}

export function TemplateStep({ onContinue }: TemplateStepProps) {
  const { review, setReview } = useReview();
  const projectName = review?.name ?? "";
  const selectedTemplate = review?.template;
  const nameInputRef = useRef<HTMLInputElement>(null);

  const updateName = (value: string) => {
    if (!review) return;
    setReview({ ...review, name: value });
  };

  const selectTemplate = (label: string) => {
    if (!review) return;
    if (!projectName.trim()) {
      toast.error("Informe o nome da pesquisa antes de escolher o foco.", {
        id: "quali-nome-obrigatorio",
      });
      nameInputRef.current?.focus();
      return;
    }
    setReview({ ...review, template: label, name: projectName });
    onContinue();
  };

  return (
    <ScrollArea className="flex-1 h-0 min-h-0">
      <div className="px-4 sm:px-8 pt-8 pb-20">
        <PageHeader title="Pesquisa Quali" subtitle={undefined} />

        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="project-name" className="font-normal text-secondary-foreground">
              Nome da pesquisa
            </Label>
            <div className="flex items-start gap-2">
              <Input
                ref={nameInputRef}
                id="project-name"
                value={projectName}
                onChange={(e) => updateName(e.target.value)}
                placeholder="Sem título"
                className="flex-1 min-w-0"
              />
              <TagPicker
                value={review?.tags ?? []}
                onChange={(next) => {
                  if (!review) return;
                  setReview({ ...review, tags: next });
                }}
                className="shrink-0 pt-0.5"
              />
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <p className="text-xs text-muted-foreground">
              Escolha o foco da pesquisa
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              {TEMPLATES.map(({ label, icon: Icon, hoverClass }) => {
                const isSelected = selectedTemplate === label;
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => selectTemplate(label)}
                    aria-pressed={isSelected}
                    className={cn(
                      "group flex flex-col items-start gap-3 rounded-lg border bg-card p-3 text-left text-xs font-medium text-foreground/80 leading-relaxed transition-all duration-200 outline-none min-w-0",
                      "hover:bg-accent/10 hover:border-accent/30 focus-visible:ring-2 focus-visible:ring-ring/50",
                      isSelected ? "border-primary/50 bg-primary/5" : "border-border",
                    )}
                  >
                    <Icon
                      className={cn("shrink-0 text-muted-foreground transition-all duration-300", hoverClass)}
                      size={24}
                      strokeWidth={1.5}
                    />
                    <span className="break-words hyphens-auto w-full">{label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </ScrollArea>
  );
}
