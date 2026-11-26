// src/features/review/components/AttributeTable.tsx
import { useRef, useState } from "react";
import { Check, Plus, X, Pencil, Lightbulb } from "lucide-react";
import { toast } from "sonner";

import { Chip, ChipActionButton } from "@aira/ui/components/chip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@aira/ui/components/dropdown-menu";

import { cn } from "@/lib/utils";
import type { AttributeChip } from "../types";
import { groupAttributesByCategory } from "../lib/attribute-categories";
import { juntarValores, lerDigitados, lerValores, semRepetidos } from "../lib/chip-values";
import { suggestionsFor } from "../lib/attribute-suggestions";
import { AttributeAddPopover } from "./AttributeAddPopover";

interface AttributeTableProps {
  attributes: AttributeChip[];
  onUpdate: (id: string, value: string) => void;
  onUpdateLabel: (id: string, label: string) => void;
  onRemove: (id: string) => void;
  onRestore: (chip: AttributeChip) => void;
  onAdd: (chip: AttributeChip) => void;
}

/**
 * O chip aberto para digitar: o mesmo na edição de um valor e no valor novo. Check,
 * Enter e sair do campo salvam; Escape descarta. Texto vazio só fecha. Com
 * `commitOnComma`, a vírgula (fora de decimal) salva o que veio antes e deixa o
 * campo aberto para o próximo valor.
 */
function DraftChip({
  initial = "",
  ariaLabel,
  placeholder,
  commitOnComma = false,
  onSave,
  onClose,
}: {
  initial?: string;
  ariaLabel: string;
  placeholder?: string;
  commitOnComma?: boolean;
  onSave: (text: string) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  // O blur chega depois do Enter, do check ou do Escape: sem a trava, salvaria duas vezes.
  const encerrada = useRef(false);

  const finish = (save: boolean) => {
    if (encerrada.current) return;
    encerrada.current = true;
    const next = draft.trim();
    if (save && next) onSave(next);
    onClose();
  };

  return (
    <Chip
      variant="default"
      size="sm"
      action="custom"
      className="ring-2 ring-primary/40"
      actionSlot={
        <ChipActionButton
          label="Salvar valor"
          // Sem isto o clique tira o foco do campo antes de chegar ao botão.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => finish(true)}
        >
          <Check aria-hidden="true" />
        </ChipActionButton>
      }
    >
      <input
        autoFocus
        aria-label={ariaLabel}
        placeholder={placeholder}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => finish(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            finish(true);
          }
          if (e.key === "Escape") {
            e.preventDefault();
            finish(false);
          }
          if (commitOnComma && e.key === ",") {
            const antes = draft.slice(0, e.currentTarget.selectionStart ?? draft.length);
            if (/\d$/.test(antes)) return; // "3,5": a vírgula é decimal
            e.preventDefault();
            if (draft.trim()) onSave(draft.trim());
            setDraft("");
          }
        }}
        // `field-sizing: content` abraça o texto; o `size` fica para navegador sem ele.
        size={Math.max(draft.length, placeholder?.length ?? 4)}
        className="min-w-[4ch] [field-sizing:content] bg-transparent p-0 font-[inherit] text-[length:inherit] text-foreground outline-none placeholder:text-muted-foreground"
      />
    </Chip>
  );
}

/**
 * Um valor do atributo. Em repouso, o lápis aparece no hover (ou no foco) ao lado
 * do X, e clicar no texto também edita. Editando, vira o `DraftChip`. Texto apagado
 * cancela, porque remover é só pelo X.
 */
function ValueChip({
  value,
  attributeLabel,
  highlighted,
  onRemove,
  onSave,
}: {
  value: string;
  attributeLabel: string;
  highlighted: boolean;
  onRemove: () => void;
  onSave: (next: string) => void;
}) {
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <DraftChip
        initial={value}
        ariaLabel={`Editar valor de ${attributeLabel}`}
        onSave={(next) => {
          if (next !== value) onSave(next);
        }}
        onClose={() => setEditing(false)}
      />
    );
  }

  return (
    <Chip
      variant="default"
      size="sm"
      action="custom"
      className={cn(
        "group/valor transition-all duration-300",
        highlighted && "ring-2 ring-primary/40 animate-in fade-in zoom-in-95",
      )}
      actionSlot={
        <span className="inline-flex items-center">
          {/* Largura 0 em repouso (e não `hidden`): o lápis segue alcançável pelo Tab. */}
          <ChipActionButton
            label={`Editar ${value}`}
            onClick={() => setEditing(true)}
            className="w-0 overflow-hidden opacity-0 transition-[width,opacity] group-hover/valor:w-4 group-hover/valor:opacity-100 group-focus-within/valor:w-4 group-focus-within/valor:opacity-100"
          >
            <Pencil aria-hidden="true" />
          </ChipActionButton>
          <ChipActionButton
            label={`Remover ${value}`}
            onClick={onRemove}
            className="hover:bg-destructive/10 hover:text-destructive"
          >
            <X aria-hidden="true" />
          </ChipActionButton>
        </span>
      }
    >
      <button type="button" onClick={() => setEditing(true)} className="cursor-text text-left outline-none">
        {value}
      </button>
    </Chip>
  );
}

function AttributeRow({
  chip,
  onUpdate,
  onUpdateLabel,
  onRemove,
  onRestore,
}: {
  chip: AttributeChip;
  onUpdate: (id: string, value: string) => void;
  onUpdateLabel: (id: string, label: string) => void;
  onRemove: (id: string) => void;
  onRestore: (chip: AttributeChip) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [editingLabel, setEditingLabel] = useState(false);
  const [labelDraft, setLabelDraft] = useState(chip.label);
  const [justAdded, setJustAdded] = useState<string | null>(null);

  const values = lerValores(chip.value);
  const suggestions = suggestionsFor(chip.id, values);

  const handleRemoveValue = (valueToRemove: string) => {
    const remaining = values.filter((v) => v !== valueToRemove);
    onUpdate(chip.id, juntarValores(remaining));
  };

  /** Troca o valor no mesmo lugar; se o novo já existe na lista, fica uma vez só. */
  const handleEditValue = (previous: string, next: string) => {
    onUpdate(chip.id, juntarValores(semRepetidos(values.map((v) => (v === previous ? next : v)))));
    flashAdded(next);
  };

  /** O que veio do campo de novo valor: cada vírgula abre um chip; repetido fica uma vez. */
  const handleAddValues = (typed: string) => {
    const novos = lerDigitados(typed);
    if (novos.length === 0) return;
    onUpdate(chip.id, juntarValores(semRepetidos([...values, ...novos])));
    flashAdded(novos[novos.length - 1]);
  };

  /**
   * Highlight temporario (1.2s) no badge recem-adicionado, confirmando
   * visualmente que a sugestao/valor foi incorporado ao atributo.
   */
  const flashAdded = (value: string) => {
    setJustAdded(value);
    window.setTimeout(() => {
      setJustAdded((current) => (current === value ? null : current));
    }, 1200);
  };

  const handleSaveLabel = () => {
    if (labelDraft.trim() && labelDraft.trim() !== chip.label) {
      onUpdateLabel(chip.id, labelDraft.trim());
    } else {
      setLabelDraft(chip.label);
    }
    setEditingLabel(false);
  };

  return (
    <div className="grid grid-cols-[120px_minmax(0,1fr)] sm:grid-cols-[180px_minmax(0,1fr)] items-stretch border-b border-border last:border-b-0">
      <div className="py-2.5 px-3 flex items-center gap-1.5 bg-muted/50 group/label">
        {editingLabel ? (
          <input
            autoFocus
            value={labelDraft}
            onChange={(e) => setLabelDraft(e.target.value)}
            onBlur={handleSaveLabel}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleSaveLabel();
              if (e.key === "Escape") { setLabelDraft(chip.label); setEditingLabel(false); }
            }}
            placeholder="Nova dimensão"
            className="text-xs text-foreground bg-transparent border-none outline-none w-full"
          />
        ) : (
          <>
            <span className="text-xs text-foreground flex-1">
              {chip.label || <span className="text-muted-foreground/40 italic">Nova dimensão</span>}
            </span>
            <button
              type="button"
              onClick={() => { setLabelDraft(chip.label); setEditingLabel(true); }}
              className="hidden md:inline-flex md:opacity-0 md:group-hover/label:opacity-100 transition-opacity p-0.5 rounded hover:bg-accent/10 shrink-0"
            >
              <Pencil className="h-3 w-3 text-muted-foreground" />
            </button>
            <button
              type="button"
              onClick={() => {
                const removedChip = { ...chip };
                onRemove(chip.id);
                toast("Atributo removido", {
                  description: `"${chip.label}" foi removido.`,
                  action: { label: "Desfazer", onClick: () => onRestore(removedChip) },
                });
              }}
              className="hidden md:inline-flex md:opacity-0 md:group-hover/label:opacity-100 transition-opacity p-0.5 rounded hover:bg-destructive/10 shrink-0"
              aria-label={`Remover ${chip.label}`}
            >
              <X className="h-3 w-3 text-muted-foreground hover:text-destructive" />
            </button>
          </>
        )}
      </div>
      <div className="py-2 px-3 flex flex-wrap gap-1.5 items-center min-h-[36px] bg-transparent">
        {values.map((val) => (
          <ValueChip
            key={val}
            value={val}
            attributeLabel={chip.label}
            highlighted={justAdded === val}
            onRemove={() => handleRemoveValue(val)}
            onSave={(next) => handleEditValue(val, next)}
          />
        ))}
        {adding ? (
          <DraftChip
            ariaLabel={`Novo valor de ${chip.label}`}
            placeholder="Valor..."
            commitOnComma
            onSave={handleAddValues}
            onClose={() => setAdding(false)}
          />
        ) : (
          <div className="inline-flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="inline-flex items-center justify-center h-5 w-5 rounded-full text-muted-foreground/60 hover:text-foreground hover:bg-accent/10 transition-colors"
              aria-label="Adicionar valor"
            >
              <Plus className="h-3 w-3" />
            </button>
            {suggestions.length > 0 && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="inline-flex items-center justify-center h-5 w-5 rounded-full text-muted-foreground/60 hover:text-foreground hover:bg-accent/10 transition-colors"
                    aria-label="Sugestões"
                  >
                    <Lightbulb className="h-3 w-3" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent size="xs" align="start" className="min-w-[140px]">
                  {suggestions.map((s) => (
                    <DropdownMenuItem
                      key={s}
                      onClick={() => {
                        onUpdate(chip.id, juntarValores(semRepetidos([...values, s])));
                        flashAdded(s);
                      }}
                      className="text-xs"
                    >
                      {s}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function AttributeTable({
  attributes,
  onUpdate,
  onUpdateLabel,
  onRemove,
  onRestore,
  onAdd,
}: AttributeTableProps) {
  return (
    <div className="flex flex-col gap-8">
      {groupAttributesByCategory(attributes).map(({ category, label, chips }) => {
        return (
          <div key={category}>
            <div className="mb-2 flex items-center">
              <h4 className="text-sm font-medium text-muted-foreground/60">{label}</h4>
            </div>
            {chips.length > 0 && (
              <div className="rounded-lg border border-border overflow-hidden">
                {chips.map((chip) => (
                  <AttributeRow
                    key={chip.id}
                    chip={chip}
                    onUpdate={onUpdate}
                    onUpdateLabel={onUpdateLabel}
                    onRemove={onRemove}
                    onRestore={onRestore}
                  />
                ))}
              </div>
            )}
            <div className="mt-2 flex justify-end">
              <AttributeAddPopover
                category={category}
                existingIds={chips.map((c) => c.id)}
                onAdd={onAdd}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
