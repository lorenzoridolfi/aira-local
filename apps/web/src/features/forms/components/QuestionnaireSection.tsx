import { useEffect, useRef, useState } from "react";
import { MoreVertical, Pencil, Plus, Trash2 } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@aira/ui/components/alert-dialog";
import { Button } from "@aira/ui/components/button";
import { Card } from "@aira/ui/components/card";
import { Chip, ChipActionButton } from "@aira/ui/components/chip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@aira/ui/components/dropdown-menu";
import { cn } from "@/lib/utils";
import { GroupQuestionsPanel } from "@/features/users/components/GroupQuestionsPanel";
import type { QuestionnaireBlock } from "@/mocks";

interface QuestionnaireSectionProps {
  blocks: QuestionnaireBlock[];
  /** Retorna um novo bloco (scope já preenchido pelo chamador). */
  createBlock: () => QuestionnaireBlock;
  onBlocksChange: (blocks: QuestionnaireBlock[]) => void;
  /** Mensagem quando não há nenhum bloco ainda. */
  emptyState: string;
  /** Congela edições do questionário (adicionar bloco + edições do painel). */
  disabled?: boolean;
}

export function QuestionnaireSection({
  blocks,
  createBlock,
  onBlocksChange,
  emptyState,
  disabled = false,
}: QuestionnaireSectionProps) {
  const [activeBlockId, setActiveBlockId] = useState<string | null>(blocks[0]?.id ?? null);

  // Mantém a seleção coerente quando a lista de blocos muda (add/remove/seed).
  useEffect(() => {
    if (blocks.length === 0) {
      if (activeBlockId !== null) setActiveBlockId(null);
      return;
    }
    if (!activeBlockId || !blocks.some((b) => b.id === activeBlockId)) {
      setActiveBlockId(blocks[0].id);
    }
  }, [blocks, activeBlockId]);

  const [renomeando, setRenomeando] = useState<string | null>(null);
  const [excluindo, setExcluindo] = useState<QuestionnaireBlock | null>(null);

  const activeBlock = blocks.find((b) => b.id === activeBlockId) ?? null;

  const handleAddBlock = () => {
    const newBlock = createBlock();
    onBlocksChange([...blocks, newBlock]);
    setActiveBlockId(newBlock.id);
  };

  // A seleção se acerta sozinha no efeito acima quando o bloco ativo sai.
  const handleRemoveBlock = (blockId: string) => {
    onBlocksChange(blocks.filter((b) => b.id !== blockId));
  };

  // Bloco vazio sai na hora; com perguntas, pergunta antes, que elas saem junto.
  const handlePedirExclusao = (block: QuestionnaireBlock) => {
    if (block.questions.length === 0) handleRemoveBlock(block.id);
    else setExcluindo(block);
  };

  const handleBlockLabelChange = (blockId: string, label: string) => {
    onBlocksChange(blocks.map((b) => (b.id === blockId ? { ...b, label } : b)));
  };

  const handleBlockQuestionsChange = (blockId: string, questions: string[]) => {
    onBlocksChange(blocks.map((b) => (b.id === blockId ? { ...b, questions } : b)));
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Os blocos ficam fora do card, logo abaixo das abas: escolhem o que o
          card mostra, como uma segunda linha de abas. */}
      <div className="flex flex-wrap items-center gap-1.5">
        {/* O bloco é um `Chip` com `revealAction`: em repouso abraça o nome, e no
            hover (ou no foco) cresce para a direita e revela o ⋮, com Renomear
            e Excluir. O nome é o botão que seleciona; o padding sai do chip
            para ele, para o clique valer na pílula inteira. Duplo clique também
            renomeia. */}
        {blocks.map((block) => {
          const ativo = block.id === activeBlockId;
          if (renomeando === block.id) {
            return (
              <NomeDoBloco
                key={block.id}
                inicial={block.label}
                onGravar={(label) => {
                  if (label && label !== block.label) handleBlockLabelChange(block.id, label);
                  setRenomeando(null);
                }}
                onDesistir={() => setRenomeando(null)}
              />
            );
          }
          return (
            <Chip
              key={block.id}
              variant="outline"
              action={disabled ? "none" : "custom"}
              revealAction
              actionSlot={
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <ChipActionButton label={`Mais opções do bloco ${block.label}`}>
                      <MoreVertical aria-hidden="true" />
                    </ChipActionButton>
                  </DropdownMenuTrigger>
                  {/* Sem devolver o foco ao ⋮ ao fechar: o campo do nome grava
                      no `blur`, e o foco de volta o fecharia antes da primeira
                      letra. */}
                  <DropdownMenuContent
                    size="xs"
                    align="start"
                    className="w-40"
                    onCloseAutoFocus={(e) => e.preventDefault()}
                  >
                    <DropdownMenuItem onSelect={() => setRenomeando(block.id)}>
                      <Pencil className="h-4 w-4 mr-2 text-muted-foreground" />
                      Renomear
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() => handlePedirExclusao(block)}
                      className="text-destructive focus:text-destructive focus:bg-destructive/10"
                    >
                      <Trash2 className="h-4 w-4 mr-2" />
                      Excluir
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              }
              className={cn(
                "h-7 px-0 font-medium",
                ativo
                  ? "border-primary/50 bg-primary/5 text-foreground hover:bg-primary/5"
                  : "bg-background text-muted-foreground hover:text-foreground",
              )}
            >
              <button
                type="button"
                onClick={() => setActiveBlockId(block.id)}
                onDoubleClick={disabled ? undefined : () => setRenomeando(block.id)}
                aria-pressed={ativo}
                className={cn(
                  "h-full px-2.5 outline-none transition-[padding] duration-200 ease-out",
                  !disabled &&
                    "group-hover/chip:pr-0 group-focus-within/chip:pr-0 group-has-[[data-state=open]]/chip:pr-0",
                )}
              >
                {block.label}
              </button>
            </Chip>
          );
        })}
        {!disabled && (
          <Button
            variant="ghost"
            size="icon"
            onClick={handleAddBlock}
            aria-label="Adicionar bloco"
            title="Adicionar bloco"
            className="size-7 text-muted-foreground hover:text-foreground"
          >
            <Plus className="size-3.5" />
          </Button>
        )}
      </div>

      <Card asChild className="p-5 gap-4">
      <section aria-label="Perguntas do bloco">

      {activeBlock ? (
        <GroupQuestionsPanel
          key={activeBlock.id}
          groupLabel={activeBlock.label}
          onGroupLabelChange={(label) => handleBlockLabelChange(activeBlock.id, label)}
          attributes={[]}
          questions={activeBlock.questions}
          onQuestionsChange={(qs) => handleBlockQuestionsChange(activeBlock.id, qs)}
          showHeader
          allowClearAll
          onDeleteGroup={() => handlePedirExclusao(activeBlock)}
          disabled={disabled}
        />
      ) : (
        <div className="flex items-center justify-center py-8">
          <p className="text-xs text-muted-foreground">{emptyState}</p>
        </div>
      )}
      <AlertDialog open={excluindo !== null} onOpenChange={(open) => !open && setExcluindo(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir o bloco {excluindo?.label}?</AlertDialogTitle>
            <AlertDialogDescription>
              {excluindo?.questions.length === 1
                ? "A pergunta dele sai do questionário."
                : `As ${excluindo?.questions.length} perguntas dele saem do questionário.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (excluindo) handleRemoveBlock(excluindo.id);
                setExcluindo(null);
              }}
            >
              Excluir bloco
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      </section>
    </Card>
    </div>
  );
}

/** O nome do bloco em edição, no lugar e na medida da pílula. Enter ou sair do
    campo grava; Esc desiste; vazio mantém o nome que estava. */
function NomeDoBloco({
  inicial,
  onGravar,
  onDesistir,
}: {
  inicial: string;
  onGravar: (label: string) => void;
  onDesistir: () => void;
}) {
  const [valor, setValor] = useState(inicial);
  const desistiu = useRef(false);
  return (
    <input
      autoFocus
      value={valor}
      size={Math.max(valor.length, 4)}
      aria-label="Nome do bloco"
      onFocus={(e) => e.target.select()}
      onChange={(e) => setValor(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          desistiu.current = true;
          onDesistir();
        }
      }}
      onBlur={() => {
        if (!desistiu.current) onGravar(valor.trim());
      }}
      className="h-7 rounded-[var(--radius-button-sm)] border border-primary/50 bg-background px-2.5 text-caption font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
    />
  );
}
