import { useState } from "react";
import { TagList } from "../patterns/tag-list";
import type { CatalogPreview } from "../lib/catalog-meta";

type Item = { id: string; label: string };

const initial: Item[] = [
  { id: "1", label: "Carro (42%)" },
  { id: "2", label: "Trabalho (28%)" },
  { id: "3", label: "Consultório (18%)" },
  { id: "4", label: "Casa (12%)" },
];

const readOnly: Item[] = [
  { id: "a", label: "Feminino" },
  { id: "b", label: "Classe B2" },
  { id: "c", label: "Pós-graduação Completa" },
  { id: "d", label: "Separada" },
  { id: "e", label: "2 filhos" },
];

const labelClass = "text-tiny font-mono uppercase tracking-wider text-muted-foreground";

const preview: CatalogPreview = () => {
  const [items, setItems] = useState(initial);

  const remove = (id: string) =>
    setItems((prev) => prev.filter((i) => i.id !== id));

  const add = () => {
    const next = `Atributo ${items.length + 1}`;
    setItems((prev) => [...prev, { id: String(Date.now()), label: next }]);
  };

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-2">
        <span className={labelClass}>Editable (remove + add)</span>
        <TagList items={items} onRemove={remove} onAdd={add} />
      </div>

      <div className="flex flex-col gap-2">
        <span className={labelClass}>Read-only (no onRemove / onAdd)</span>
        <TagList items={readOnly} />
      </div>

      <div className="flex flex-col gap-2">
        <span className={labelClass}>Outline variant</span>
        <TagList
          variant="outline"
          items={readOnly.slice(0, 3)}
          onRemove={() => {}}
          onAdd={() => {}}
        />
      </div>
    </div>
  );
};

export default preview;
