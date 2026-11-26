import { useState, useMemo } from "react";
import { Pencil, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@aira/ui/components/input";
import { Button } from "@aira/ui/components/button";
import { Badge } from "@aira/ui/components/badge";
import { Heading } from "@aira/ui/components/heading";
import type { QuestionnaireBlock } from "@/mocks";

interface GroupHeaderProps {
  label: string;
  initialDescription?: string;
  personaCount: number;
  /**
   * Blocos do questionário (output-only). Espelham o que foi preenchido
   * em /audience → tab "Questionário". Quando ausente, o dropdown
   * de perguntas não aparece.
   */
  questionnaireBlocks?: QuestionnaireBlock[];
  editingLabel?: boolean;
  editLabelValue?: string;
  onEditLabelChange?: (value: string) => void;
  onEditLabelStart?: () => void;
  onEditLabelSave?: () => void;
  onEditLabelCancel?: () => void;
  /** Remove top border and reduce padding (for use inside bordered containers) */
  noBorder?: boolean;
  /** Oculta os dropdowns de contagem (personas + perguntas). Útil em blocos editáveis. */
  hideCounts?: boolean;
  /**
   * Quando fornecido, substitui o dropdown "{n} personas" por "Objetivo"
   * exibindo os dados correspondentes (tema, texto e arquivos de contexto).
   */
  objetivo?: string;
  templateText?: string;
  contextFileNames?: string[];
}

export function GroupHeader({
  label,
  initialDescription,
  personaCount,
  questionnaireBlocks,
  editingLabel,
  editLabelValue,
  onEditLabelChange,
  onEditLabelStart,
  onEditLabelSave,
  onEditLabelCancel,
  noBorder,
  hideCounts,
  objetivo,
  templateText,
  contextFileNames,
}: GroupHeaderProps) {
  const [expandedSide, setExpandedSide] = useState(false);
  const [expandedQuestions, setExpandedQuestions] = useState(false);
  const [activeBlockId, setActiveBlockId] = useState<string>(
    questionnaireBlocks?.[0]?.id ?? ""
  );

  const hasBlocks = !!questionnaireBlocks && questionnaireBlocks.length > 0;
  const hasObjective = objetivo !== undefined;

  const totalQuestions = useMemo(
    () => questionnaireBlocks?.reduce((sum, b) => sum + b.questions.length, 0) ?? 0,
    [questionnaireBlocks]
  );

  const activeIndex = useMemo(() => {
    if (!questionnaireBlocks?.length) return 0;
    const idx = questionnaireBlocks.findIndex((b) => b.id === activeBlockId);
    return idx >= 0 ? idx : 0;
  }, [questionnaireBlocks, activeBlockId]);

  const activeBlock = questionnaireBlocks?.[activeIndex];

  return (
    <>
    <div className={noBorder ? "pb-4" : "pt-8 pb-4"}>
      <div className="flex items-baseline justify-between">
        <div className="group/label">
          {editingLabel ? (
            <Input
              autoFocus
              value={editLabelValue}
              onChange={(e) => onEditLabelChange?.(e.target.value)}
              onBlur={onEditLabelSave}
              onKeyDown={(e) => {
                if (e.key === "Enter") onEditLabelSave?.();
                if (e.key === "Escape") onEditLabelCancel?.();
              }}
              placeholder="Nome do grupo..."
              className="h-9 text-lg font-semibold"
            />
          ) : (
            <button
              type="button"
              className="flex items-center gap-1.5 cursor-pointer appearance-none bg-transparent border-0 p-0 text-left"
              onClick={onEditLabelStart}
            >
              <Heading variant="h5" as="h2">{label}</Heading>
              <Pencil className="size-3 text-muted-foreground/50 opacity-0 group-hover/label:opacity-100 transition-opacity" />
            </button>
          )}
        </div>
        {!hideCounts && (
          <div className="flex items-center gap-1">
            {hasBlocks && (
              <Button
                variant="ghost"
                size="sm"
                className="gap-1 text-xs text-muted-foreground tabular-nums"
                onClick={() => setExpandedQuestions((prev) => !prev)}
              >
                {totalQuestions} {totalQuestions === 1 ? "pergunta" : "perguntas"}
                <ChevronDown className={`size-3.5 transition-transform duration-200 ${expandedQuestions ? "rotate-180" : ""}`} />
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              className="gap-1 text-xs text-muted-foreground tabular-nums"
              onClick={() => setExpandedSide((prev) => !prev)}
            >
              {hasObjective ? "Objetivo" : `${personaCount} personas`}
              <ChevronDown className={`size-3.5 transition-transform duration-200 ${expandedSide ? "rotate-180" : ""}`} />
            </Button>
          </div>
        )}
      </div>
      {expandedSide && hasObjective && (
        <div className="mt-4 rounded-lg border border-border bg-muted/30 px-4 py-3 animate-in fade-in slide-in-from-top-2 duration-200">
          <div className="flex flex-col gap-3">
            {templateText && (
              <div className="flex flex-col gap-1">
                <p className="text-[10px] font-medium tracking-wide text-muted-foreground">Tema</p>
                <p className="text-sm text-foreground/80 leading-relaxed">{templateText}</p>
              </div>
            )}
            <div className="flex flex-col gap-1">
              <p className="text-[10px] font-medium tracking-wide text-muted-foreground">Objetivo</p>
              {objetivo?.trim() ? (
                <p className="text-sm text-foreground/80 leading-relaxed whitespace-pre-line">{objetivo}</p>
              ) : (
                <p className="text-sm text-muted-foreground/70 italic leading-relaxed">Sem objetivo definido.</p>
              )}
            </div>
            {contextFileNames && contextFileNames.length > 0 && (
              <div className="flex flex-col gap-1">
                <p className="text-[10px] font-medium tracking-wide text-muted-foreground">Contexto</p>
                <div className="flex flex-col gap-0.5">
                  {contextFileNames.map((name) => (
                    <p key={name} className="text-sm text-foreground/80 leading-relaxed truncate">
                      {name}
                    </p>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      {expandedSide && !hasObjective && initialDescription && (
        <div className="mt-4 rounded-lg border border-border bg-muted/30 px-4 py-3 animate-in fade-in slide-in-from-top-2 duration-200">
          <p className="text-sm text-muted-foreground whitespace-pre-line">{initialDescription}</p>
        </div>
      )}
      {hasBlocks && expandedQuestions && activeBlock && (
        <div className="mt-4 rounded-lg border border-border bg-muted/30 px-3 py-3 animate-in fade-in slide-in-from-top-2 duration-200">
          {/* ── Tabs dos blocos ── */}
          <div className="flex flex-wrap items-center gap-1.5 mb-3">
            {questionnaireBlocks!.map((block) => {
              const isActive = activeBlockId === block.id;
              return (
                <button
                  key={block.id}
                  type="button"
                  onClick={() => setActiveBlockId(block.id)}
                  aria-pressed={isActive}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-all outline-none",
                    "focus-visible:ring-2 focus-visible:ring-ring/50",
                    isActive
                      ? "border-primary/50 bg-primary/10 text-foreground"
                      : "border-border bg-card text-muted-foreground hover:border-accent/40 hover:bg-accent/10 hover:text-foreground"
                  )}
                >
                  <span>{block.label}</span>
                  <Badge
                    variant="secondary"
                    className={cn(
                      "text-[10px] tabular-nums px-1.5 py-0 h-4",
                      isActive && "bg-primary/20 text-foreground"
                    )}
                  >
                    {block.questions.length}
                  </Badge>
                </button>
              );
            })}
          </div>

          {/* ── Perguntas do bloco ativo (output-only, text-xs) ── */}
          {activeBlock.questions.length > 0 ? (
            <div className="space-y-0.5">
              {activeBlock.questions.map((q, i) => (
                <div key={`${q}-${i}`} className="flex items-start gap-2 rounded-md px-2 py-1.5">
                  <span className="text-xs text-muted-foreground/50 w-5 shrink-0 tabular-nums leading-relaxed">
                    {i + 1}.
                  </span>
                  <span className="text-xs text-muted-foreground flex-1 whitespace-pre-line leading-relaxed">
                    {q}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="px-2 py-3">
              <p className="text-xs text-muted-foreground/60">Nenhuma pergunta neste bloco.</p>
            </div>
          )}
        </div>
      )}
    </div>
    </>
  );
}
