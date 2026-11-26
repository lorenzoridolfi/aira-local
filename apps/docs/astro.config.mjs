// @ts-check
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "astro/config";
import react from "@astrojs/react";
import mdx from "@astrojs/mdx";
import tailwindcss from "@tailwindcss/vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const monorepoRoot = path.resolve(__dirname, "../..");
const airaUiSrc = path.join(monorepoRoot, "apps/web/packages/aira-ui/src").replace(/\\/g, "/");
const airaTokens = path.join(monorepoRoot, "apps/web/packages/aira-design-tokens").replace(/\\/g, "/");

export default defineConfig({
  integrations: [react(), mdx()],
  devToolbar: { enabled: false },
  vite: {
    plugins: [tailwindcss()],
    server: {
      // Permite o Vite servir arquivos do monorepo inteiro — o registry faz
      // import.meta.glob de ../../../../apps/web/packages/aira-ui/..., fora do root.
      fs: {
        allow: [monorepoRoot],
      },
      // Observa mudanças em aira-ui e aira-design-tokens. O default do Vite
      // ignora node_modules (onde @aira/* fica symlinkado via pnpm workspace)
      // e fora do root (apps/docs/). Sem isso, alterar um *.tsx no aira-ui
      // só refletia depois de reiniciar `pnpm dev`.
      watch: {
        ignored: [`!${airaUiSrc}/**`, `!${airaTokens}/**`],
      },
    },
    // Pula pré-bundle — mudanças em src refletem direto, sem servir cópia
    // bundled antiga.
    optimizeDeps: {
      exclude: ["@aira/ui", "@aira/design-tokens"],
    },
    ssr: {
      noExternal: ["@aira/ui", "@aira/design-tokens"],
    },
  },
});
