import { useState } from "react";
import { Combobox } from "../patterns/combobox";
import type { CatalogPreview } from "../lib/catalog-meta";

const preview: CatalogPreview = () => {
      const [value, setValue] = useState("");
      return (
        <Combobox
          options={[
            { value: "react", label: "React" },
            { value: "vue", label: "Vue" },
            { value: "svelte", label: "Svelte" },
            { value: "angular", label: "Angular" },
          ]}
          value={value}
          onSelect={setValue}
          placeholder="Selecione um framework..."
        />
      );
    };

export default preview;
