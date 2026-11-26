// src/features/review/components/AttributeAddPopover.tsx
import { useState } from "react";
import { Plus } from "lucide-react";

import { Button } from "@aira/ui/components/button";
import { Input } from "@aira/ui/components/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@aira/ui/components/popover";

import type { AttributeChip } from "../types";

interface AttributeAddPopoverProps {
  category: AttributeChip["category"];
  existingIds: string[];
  onAdd: (chip: AttributeChip) => void;
}

export function AttributeAddPopover({ category, existingIds, onAdd }: AttributeAddPopoverProps) {
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");

  const handleAdd = () => {
    if (!label.trim()) return;

    const id = label.toLowerCase().replaceAll(/\s+/g, "-");
    if (existingIds.includes(id)) return;

    onAdd({
      id,
      label: label.trim(),
      value: "",
      type: "list",
      category,
      source: "ai",
    });

    setLabel("");
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="xs" className="text-muted-foreground hover:text-foreground">
          <Plus />
          Adicionar
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64" align="start">
        <form
          onSubmit={(e) => { e.preventDefault(); handleAdd(); }}
          className="flex flex-col gap-3"
        >
          <p className="text-xs font-medium text-foreground">Nova dimensão</p>
          <Input
            autoFocus
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            className="h-8 text-xs"
            placeholder="Ex: Estado civil"
          />
          <Button
            size="sm"
            type="submit"
            disabled={!label.trim()}
            className="w-full"
          >
            <Plus className="h-3 w-3" />
            Adicionar
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}
