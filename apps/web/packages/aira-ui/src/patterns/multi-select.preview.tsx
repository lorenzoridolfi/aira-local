import { useState } from "react";
import { MultiSelect } from "../patterns/multi-select";
import type { CatalogPreview } from "../lib/catalog-meta";

const preview: CatalogPreview = () => {
      const [selected, setSelected] = useState<string[]>(["react"]);
      return (
        <MultiSelect
          options={[
            { label: "React", value: "react" },
            { label: "Vue", value: "vue" },
            { label: "Svelte", value: "svelte" },
            { label: "Angular", value: "angular" },
          ]}
          value={selected}
          onChange={setSelected}
          placeholder="Selecione frameworks..."
        />
      );
    };

export default preview;
