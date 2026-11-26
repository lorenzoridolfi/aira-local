import { useState } from "react";
import { Plus, Pencil, Trash2, Check, X } from "lucide-react";

import { Button } from "@aira/ui/components/button";
import { Input } from "@aira/ui/components/input";
import { Badge } from "@aira/ui/components/badge";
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
import { cn } from "@/lib/utils";
import { exibirValores } from "@/features/review/lib/chip-values";

interface GroupQuestionsPanelProps {
  /** Nome do grupo — exibido no header (opcional; oculto quando não informado). */
  groupLabel?: string;
  /** Torna o título editável quando informado (click → input + save/cancel). */
  onGroupLabelChange?: (label: string) => void;
  /** Atributos do grupo renderizados como badges no topo. */
  attributes: { label: string; value: string }[];
  /** Lista de perguntas do questionário. */
  questions: string[];
  onQuestionsChange: (questions: string[]) => void;
  /** Mostra o cabeçalho ("Questionário" + subtítulo). Default: true. */
  showHeader?: boolean;
  /** Congela todas as edições (editar/remover/adicionar/renomear) — usado durante o disparo da pesquisa. */
  disabled?: boolean;
  /** Põe "Apagar perguntas" na ponta direita do título, com confirmação. */
  allowClearAll?: boolean;
  /** Põe a lixeira ao lado do lápis do título; quem chama decide se confirma. */
  onDeleteGroup?: () => void;
}

/**
 * Conteúdo reutilizável do questionário de um grupo — sem Dialog wrapper.
 * Usado tanto em {@link GroupQuestionsModal} (dentro de Dialog) quanto
 * inline em /audience na aba "Questionário".
 */
export function GroupQuestionsPanel({
  groupLabel,
  onGroupLabelChange,
  attributes,
  questions,
  onQuestionsChange,
  showHeader = true,
  disabled = false,
  allowClearAll = false,
  onDeleteGroup,
}: GroupQuestionsPanelProps) {
  const [confirmandoLimpar, setConfirmandoLimpar] = useState(false);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editValue, setEditValue] = useState("");
  const [adding, setAdding] = useState(false);
  const [addValue, setAddValue] = useState("");
  const [editingLabel, setEditingLabel] = useState(false);
  const [labelDraft, setLabelDraft] = useState("");

  const handleStartLabelEdit = () => {
    setLabelDraft(groupLabel ?? "");
    setEditingLabel(true);
  };

  const handleSaveLabel = () => {
    const trimmed = labelDraft.trim();
    if (trimmed && trimmed !== groupLabel) onGroupLabelChange?.(trimmed);
    setEditingLabel(false);
  };

  const handleStartEdit = (index: number) => {
    setEditingIndex(index);
    setEditValue(questions[index]);
  };

  // Vazio não salva: sai da edição e a pergunta fica como estava.
  const handleSaveEdit = () => {
    if (editingIndex === null) return;
    const trimmed = editValue.trim();
    if (trimmed && trimmed !== questions[editingIndex]) {
      const updated = [...questions];
      updated[editingIndex] = trimmed;
      onQuestionsChange(updated);
    }
    setEditingIndex(null);
  };

  // O campo cresce com o texto, para a pergunta longa não virar uma linha cortada.
  const ajustarAltura = (el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  };

  const handleDelete = (index: number) => {
    onQuestionsChange(questions.filter((_, i) => i !== index));
    if (editingIndex === index) setEditingIndex(null);
  };

  const handleAdd = () => {
    if (!addValue.trim()) return;
    onQuestionsChange([...questions, addValue.trim()]);
    setAddValue("");
    setAdding(false);
  };

  // Rodapé da lista: o campo de nova pergunta, o botão de adicionar, ou nada.
  const renderRodape = () => {
    if (adding) {
      return (
        <div className="flex items-center gap-2 border-t border-border px-3 py-3 -mx-3">
          <span className="text-xs font-medium text-muted-foreground/50 tabular-nums mt-0.5 w-5 shrink-0 text-right">{questions.length + 1}.</span>
          <Input
            autoFocus
            value={addValue}
            onChange={(e) => setAddValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleAdd();
              if (e.key === "Escape") { setAdding(false); setAddValue(""); }
            }}
            placeholder="Nova pergunta..."
            className="h-8 text-sm flex-1"
          />
          <Button variant="ghost" size="sm" className="h-7 w-7 p-0 shrink-0" onClick={handleAdd}>
            <Check className="size-3.5 text-primary" />
          </Button>
          <Button variant="ghost" size="sm" className="h-7 w-7 p-0 shrink-0" onClick={() => { setAdding(false); setAddValue(""); }}>
            <X className="size-3.5 text-muted-foreground" />
          </Button>
        </div>
      );
    }
    if (!disabled) {
      return (
        // Tracejado e centrado, como as ações de criar das bibliotecas: diz que
        // ali cabe mais uma pergunta, sem parecer uma linha da lista.
        <Button
          variant="dashed"
          size="sm"
          className="mt-3 w-full justify-center gap-1.5"
          onClick={() => setAdding(true)}
        >
          <Plus className="size-3.5" />
          Adicionar pergunta
        </Button>
      );
    }
    return null;
  };

  return (
    <div className="flex flex-col">
      {showHeader && (groupLabel || attributes.length > 0) && (
        <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {groupLabel && (
            editingLabel ? (
              <div className="flex items-center gap-2">
                <Input
                  autoFocus
                  value={labelDraft}
                  onChange={(e) => setLabelDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleSaveLabel();
                    if (e.key === "Escape") setEditingLabel(false);
                  }}
                  className="h-8 text-base font-normal max-w-xs"
                />
                <Button variant="ghost" size="sm" className="h-7 w-7 p-0 shrink-0" onClick={handleSaveLabel}>
                  <Check className="size-3.5 text-primary" />
                </Button>
                <Button variant="ghost" size="sm" className="h-7 w-7 p-0 shrink-0" onClick={() => setEditingLabel(false)}>
                  <X className="size-3.5 text-muted-foreground" />
                </Button>
              </div>
            ) : (
              <div className="group/label inline-flex items-center gap-1.5">
                {/* S1082 — atalho de mouse redundante. A mesma ação
                    (handleStartLabelEdit) já é alcançável por teclado pelo botão logo
                    abaixo, que tem aria-label="Editar nome do bloco". Dar tabIndex a
                    este <h4> criaria uma segunda parada de tabulação para a mesma ação,
                    piorando a navegação. O marcador precisa ficar na MESMA linha da
                    tag de abertura — é ali que o Sonar ancora o achado. */}
                <h4 // NOSONAR
                  className={cn(
                    "text-base font-semibold tracking-tight text-foreground",
                    onGroupLabelChange && !disabled && "cursor-text"
                  )}
                  onClick={onGroupLabelChange && !disabled ? handleStartLabelEdit : undefined}
                  title={onGroupLabelChange && !disabled ? "Clique para editar" : undefined}
                >
                  {groupLabel}
                </h4>
                {onGroupLabelChange && !disabled && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 w-6 p-0 opacity-0 group-hover/label:opacity-100 transition-opacity"
                    onClick={handleStartLabelEdit}
                    aria-label="Editar nome do bloco"
                  >
                    <Pencil className="size-3 text-muted-foreground" />
                  </Button>
                )}
                {onDeleteGroup && !disabled && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 w-6 p-0 text-muted-foreground opacity-0 group-hover/label:opacity-100 focus-visible:opacity-100 transition-opacity hover:bg-destructive/10 hover:text-destructive"
                    onClick={onDeleteGroup}
                    aria-label="Excluir bloco"
                  >
                    <Trash2 className="size-3" />
                  </Button>
                )}
              </div>
            )
          )}
          {attributes.length > 0 && (
            <div className={cn("flex flex-wrap gap-1.5", groupLabel && "mt-3")}>
              {attributes.map((attr) => (
                <Badge key={attr.label} variant="secondary" className="text-[11px]">
                  {attr.label}: {exibirValores(attr.value)}
                </Badge>
              ))}
            </div>
          )}
        </div>
        {allowClearAll && !disabled && questions.length > 0 && (
          <Button
            variant="ghost"
            size="xs"
            className="shrink-0 text-muted-foreground hover:text-destructive"
            onClick={() => setConfirmandoLimpar(true)}
          >
            <Trash2 />
            Apagar perguntas
          </Button>
        )}
        </div>
      )}

      <AlertDialog open={confirmandoLimpar} onOpenChange={setConfirmandoLimpar}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {questions.length === 1
                ? `Apagar a pergunta de ${groupLabel}?`
                : `Apagar as ${questions.length} perguntas de ${groupLabel}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              O bloco continua no questionário, vazio. Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setEditingIndex(null);
                onQuestionsChange([]);
              }}
            >
              Apagar perguntas
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <div className="py-4 flex flex-col gap-1">
        {/* Lista vazia não tem aviso: o "Adicionar pergunta" logo abaixo já é o convite. */}
        {questions.map((q, i) => (
          <div
            key={`${q}-${i}`}
            className={cn(
              "group/item flex items-start gap-2 border-t border-border transition-colors px-3 py-3 -mx-3",
              editingIndex === i ? "bg-accent/10" : "hover:bg-accent/10",
            )}
          >
            <span className="text-xs font-medium text-muted-foreground/50 tabular-nums mt-0.5 w-5 shrink-0 text-right">{i + 1}.</span>
            {editingIndex === i ? (
              <>
                {/* Edição no lugar: mesma tipografia do texto em repouso. Enter ou
                    clicar fora salva; Esc descarta. */}
                <textarea
                  autoFocus
                  rows={1}
                  ref={ajustarAltura}
                  value={editValue}
                  aria-label={`Editar pergunta ${i + 1}`}
                  onChange={(e) => {
                    setEditValue(e.target.value);
                    ajustarAltura(e.target);
                  }}
                  onFocus={(e) => {
                    const fim = e.target.value.length;
                    e.target.setSelectionRange(fim, fim);
                  }}
                  onBlur={handleSaveEdit}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      handleSaveEdit();
                    }
                    if (e.key === "Escape") setEditingIndex(null);
                  }}
                  className="flex-1 resize-none overflow-hidden bg-transparent p-0 text-sm text-foreground leading-relaxed outline-none"
                />
                <div className="flex items-center gap-0.5 shrink-0">
                  {/* mouseDown sem default: o clique não tira o foco do campo, senão
                      o blur salvaria antes de excluir. */}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 w-7 p-0"
                    aria-label={`Excluir pergunta ${i + 1}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleDelete(i)}
                  >
                    <Trash2 className="size-3 text-destructive" />
                  </Button>
                </div>
              </>
            ) : (
              <>
                {/* S1082 — atalho de mouse redundante, como no título do bloco: o
                    botão de lápis ao lado faz o mesmo e é a parada de teclado. */}
                <p // NOSONAR
                  className={cn("text-sm text-foreground leading-relaxed flex-1", !disabled && "cursor-text")}
                  onClick={!disabled ? () => handleStartEdit(i) : undefined}
                >
                  {q}
                </p>
                {!disabled && (
                  <div className="flex items-center gap-0.5 opacity-0 group-hover/item:opacity-100 transition-opacity shrink-0">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 w-7 p-0"
                      onClick={() => handleStartEdit(i)}
                    >
                      <Pencil className="size-3 text-muted-foreground" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 w-7 p-0"
                      onClick={() => handleDelete(i)}
                    >
                      <Trash2 className="size-3 text-destructive" />
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>
        ))}

        {renderRodape()}
      </div>
    </div>
  );
}
