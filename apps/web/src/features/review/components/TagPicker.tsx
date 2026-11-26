/**
 * TagPicker — chip único de tag + dropdown para escolher/trocar.
 *
 * **Single-select** por design: um grupo de personas ou uma pesquisa tem
 * no máximo 1 tag. Adicionar uma nova substitui a existente. O catálogo
 * (em `lib/tags-store`) é compartilhado entre todos os usos.
 *
 * Usado em /personas/briefing (BriefingStep) e /quali/setup (TemplateStep),
 * ao lado do campo Nome. O conteúdo do menu (`TagMenuItems`) também abre como
 * submenu (`TagSubmenu`) no ⋮ dos cards de grupo, pesquisa e espaço, para
 * trocar a tag depois de criado.
 */

import { useState } from "react";
import { Plus, Tag as TagIcon, X } from "lucide-react";
import { Chip } from "@aira/ui/components/chip";
import { Button } from "@aira/ui/components/button";
import { IconButton } from "@aira/ui/components/icon-button";
import { Input } from "@aira/ui/components/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@aira/ui/components/dropdown-menu";
import { cn } from "@/lib/utils";
import { addKnownTag, getKnownTags } from "@/lib/tags-store";

/**
 * Esconde o X do `Chip action="remove"` até o hover ou o foco por teclado:
 * largura 0 (e não `hidden`) para o botão continuar alcançável pelo Tab.
 * Em repouso o padding volta a ser simétrico e o gap some, que o X não ocupa.
 */
const TAG_REVEAL_ACTION = cn(
  "pr-2 gap-0 [&>button]:w-0 [&>button]:opacity-0 [&>button]:overflow-hidden",
  "hover:pr-1 hover:gap-1 hover:[&>button]:w-4 hover:[&>button]:opacity-100",
  "focus-within:pr-1 focus-within:gap-1 focus-within:[&>button]:w-4 focus-within:[&>button]:opacity-100",
);

/** Rótulo do gatilho: sem tag convida a adicionar; com tag, a troca (single-select). */
export function rotuloDaTag(value: string[]): string {
  return value.length === 0 ? "Adicionar tag" : "Trocar tag";
}

/**
 * O "Adicionar tag" / "Trocar tag" do ⋮ dos cards de coleção (grupo de
 * personas, pesquisa quali, espaço): o submenu com os `TagMenuItems`, que
 * sempre deixa remover a tag atual.
 */
export function TagSubmenu({ value, onChange, onDone, extraTags }: Omit<TagMenuItemsProps, "allowRemove">) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <TagIcon className="h-4 w-4 mr-2 text-muted-foreground" />
        {rotuloDaTag(value)}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-56">
        <TagMenuItems value={value} onChange={onChange} onDone={onDone} extraTags={extraTags} allowRemove />
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

interface TagMenuItemsProps {
  value: string[];
  onChange: (next: string[]) => void;
  /** Fecha o menu depois de uma escolha. */
  onDone: () => void;
  /** Tags que o catálogo local não conhece, como as dos grupos já criados. */
  extraTags?: string[];
  /** Mostra "Remover tag" quando há tag. */
  allowRemove?: boolean;
}

/**
 * Itens do menu de tag: criar uma nova, escolher uma existente e, opcional,
 * remover a atual. Vive dentro de um `DropdownMenuContent` ou de um
 * `DropdownMenuSubContent`; o estado de "nova tag" morre com o menu.
 */
export function TagMenuItems({ value, onChange, onDone, extraTags = [], allowRemove = false }: TagMenuItemsProps) {
  const [addingNew, setAddingNew] = useState(false);
  const [draft, setDraft] = useState("");

  const temTag = (lista: string[], tag: string) =>
    lista.some((v) => v.toLowerCase() === tag.toLowerCase());

  // Recalcula a cada render (leitura de localStorage é barata), garantindo
  // que tags adicionadas dinamicamente apareçam na próxima abertura.
  const suggestions = [...getKnownTags(), ...extraTags]
    .filter((t, i, todas) => t && todas.findIndex((o) => o.toLowerCase() === t.toLowerCase()) === i)
    .filter((t) => !temTag(value, t))
    .sort((a, b) => a.localeCompare(b, "pt-BR"));

  const addTag = (tag: string) => {
    const normalized = addKnownTag(tag);
    if (!normalized) return;
    if (temTag(value, normalized)) return;
    // Single-select: substitui a tag atual em vez de concatenar.
    onChange([normalized]);
  };

  const resetDraft = () => {
    setDraft("");
    setAddingNew(false);
  };

  const commitNew = () => {
    const trimmed = draft.trim();
    if (trimmed) addTag(trimmed);
    resetDraft();
    onDone();
  };

  if (addingNew) {
    return (
      <div className="p-1.5 flex flex-col gap-1.5">
        <Input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            // O menu usa as teclas para navegar e buscar itens; dentro do campo
            // elas são texto.
            e.stopPropagation();
            if (e.key === "Enter") {
              e.preventDefault();
              commitNew();
            }
            if (e.key === "Escape") {
              e.preventDefault();
              resetDraft();
            }
          }}
          placeholder="Ex.: B2B, Mundo Livre, Piloto"
          className="h-7 text-xs"
        />
        <div className="flex justify-end gap-1">
          <Button type="button" variant="ghost" size="xs" onClick={resetDraft}>
            Cancelar
          </Button>
          <Button type="button" size="xs" onClick={commitNew} disabled={!draft.trim()}>
            Adicionar
          </Button>
        </div>
      </div>
    );
  }

  return (
    <>
      <DropdownMenuItem
        onSelect={(e) => {
          e.preventDefault();
          setAddingNew(true);
        }}
        className="gap-1.5"
      >
        <Plus className="size-3.5" />
        Adicionar nova
      </DropdownMenuItem>
      {suggestions.length > 0 && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuLabel className="text-[10px] text-muted-foreground/70 font-normal">
            Tags existentes
          </DropdownMenuLabel>
          {suggestions.map((tag) => (
            <DropdownMenuItem
              key={tag}
              onSelect={() => {
                addTag(tag);
                onDone();
              }}
              className="text-xs"
            >
              {tag}
            </DropdownMenuItem>
          ))}
        </>
      )}
      {allowRemove && value.length > 0 && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() => {
              onChange([]);
              onDone();
            }}
            className="gap-1.5"
          >
            <X className="size-3.5" />
            Remover tag
          </DropdownMenuItem>
        </>
      )}
    </>
  );
}

interface TagIconButtonProps {
  value: string[];
  onChange: (tags: string[]) => void;
  /** Tags de outros itens, sugeridas junto com o catálogo local. */
  extraTags?: string[];
  /** Avisa a linha, que mantém as ações à vista enquanto o menu está aberto. */
  onOpenChange?: (open: boolean) => void;
}

/**
 * O ícone de tag das linhas de lista (grupos de personas e pesquisas quali):
 * abre o mesmo menu do "Trocar tag" do card. O menu vive num portal, e clique e
 * tecla ainda sobem pela árvore do React até a linha, que marcaria a seleção
 * (Espaço ao digitar o nome de uma tag nova, Enter ao escolher uma).
 */
export function TagIconButton({ value, onChange, extraTags, onOpenChange }: TagIconButtonProps) {
  const [open, setOpen] = useState(false);
  const mudar = (aberto: boolean) => {
    setOpen(aberto);
    onOpenChange?.(aberto);
  };
  return (
    <DropdownMenu open={open} onOpenChange={mudar}>
      <DropdownMenuTrigger asChild>
        <IconButton
          size="xs"
          label={rotuloDaTag(value)}
          animate={false}
          className="text-muted-foreground"
          onClick={(e) => e.stopPropagation()}
        >
          <TagIcon />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        size="xs"
        align="end"
        className="w-56"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <TagMenuItems
          value={value}
          onChange={onChange}
          onDone={() => mudar(false)}
          extraTags={extraTags}
          allowRemove
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

interface TagPickerProps {
  value: string[];
  onChange: (next: string[]) => void;
  /** Classe opcional no container. */
  className?: string;
}

export function TagPicker({ value, onChange, className }: TagPickerProps) {
  const [open, setOpen] = useState(false);

  const removeTag = (tag: string) => {
    onChange(value.filter((v) => v !== tag));
  };

  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)}>
      {/* Neutra como a tag do card do grupo; o X só abre no hover (ou no foco
          por teclado). O Chip do DS não tem variante "revelar ação": o X
          fica com largura 0 em repouso, então a tag abraça o texto e cresce
          para a direita ao revelá-lo, sem reservar o espaço. */}
      {value.map((tag) => (
        <Chip
          key={tag}
          variant="muted"
          size="xs"
          action="remove"
          className={TAG_REVEAL_ACTION}
          onAction={() => removeTag(tag)}
          actionLabel={`Remover tag ${tag}`}
        >
          {tag}
        </Chip>
      ))}

      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="gap-1 text-muted-foreground hover:text-foreground"
          >
            <TagIcon className="size-3.5" />
            {rotuloDaTag(value)}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" size="xs" className="w-56">
          <TagMenuItems value={value} onChange={onChange} onDone={() => setOpen(false)} />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
