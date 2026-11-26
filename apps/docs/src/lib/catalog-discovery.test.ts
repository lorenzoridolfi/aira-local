import { describe, it, expect } from "vitest";
import { buildRegistry, type DiscoveryInput } from "./catalog-discovery";

describe("buildRegistry", () => {
  it("merges meta + preview by stem and assigns category from path", () => {
    const input: DiscoveryInput = {
      metaMods: {
        "../../../../apps/web/packages/aira-ui/src/components/button.meta.ts": {
          default: { name: "Button", description: "Click me" },
        },
        "../../../../apps/web/packages/aira-ui/src/patterns/combobox.meta.ts": {
          default: { name: "Combobox", description: "Search + select" },
        },
      },
      previewMods: {
        "../../../../apps/web/packages/aira-ui/src/components/button.preview.tsx": {
          default: () => null,
        },
      },
    };
    const registry = buildRegistry(input);
    expect(registry).toHaveLength(2);
    const button = registry.find((e) => e.id === "button");
    expect(button?.category).toBe("components");
    expect(button?.preview).toBeDefined();
    const combobox = registry.find((e) => e.id === "combobox");
    expect(combobox?.category).toBe("patterns");
    expect(combobox?.preview).toBeNull();
  });

  it("getEntry returns entry by id, undefined otherwise", () => {
    const input: DiscoveryInput = {
      metaMods: {
        "../../../../apps/web/packages/aira-ui/src/components/badge.meta.ts": {
          default: { name: "Badge", description: "Label" },
        },
      },
      previewMods: {},
    };
    const registry = buildRegistry(input);
    expect(registry.find((e) => e.id === "badge")?.name).toBe("Badge");
    expect(registry.find((e) => e.id === "missing")).toBeUndefined();
  });

  it("sorts entries by name alphabetically", () => {
    const input: DiscoveryInput = {
      metaMods: {
        "../../../../apps/web/packages/aira-ui/src/components/zebra.meta.ts": {
          default: { name: "Zebra", description: "" },
        },
        "../../../../apps/web/packages/aira-ui/src/components/alpha.meta.ts": {
          default: { name: "Alpha", description: "" },
        },
      },
      previewMods: {},
    };
    const registry = buildRegistry(input);
    expect(registry.map((e) => e.name)).toEqual(["Alpha", "Zebra"]);
  });
});
