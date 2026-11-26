import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Kbd",
    tags: ["keyboard", "shortcut", "display", "typography"],
    description: "Keyboard key display for showing shortcuts and hotkeys",
    cssClasses: [".aira-kbd"],
    pattern: "function",
    exports: ["Kbd"],
    props: [
      { name: "className", type: "string", description: "Forwarded to <kbd>; tamanho/altura via classes Tailwind." },
      { name: "children", type: "ReactNode", description: "Conteúdo da tecla (texto ou glifo: ⌘, ⇧, ↵)." },
    ],
    examples: [
      {
        tab: "All Variants",
        code: `<span>Press <Kbd>⌘</Kbd> + <Kbd>K</Kbd> to open the command palette</span>\n\n<div className="flex gap-1">\n  <Kbd>Ctrl</Kbd>\n  <Kbd>Shift</Kbd>\n  <Kbd>P</Kbd>\n</div>`,
      },
    ],
    accessibility: [
      "Renderiza <kbd> nativo — semântica HTML já indica 'tecla do teclado' para screen-readers.",
      "Não precisa aria — texto dentro é a chave (⌘, K, Ctrl…).",
      "Para sequências (⌘+K), use múltiplos Kbd com separador visual ' + ' — leitor anuncia 'kbd command kbd K'.",
    ],
    dos: [
      "Use em tooltips, command palettes, docs onde mostra atalhos.",
      "Mostre sempre os modificadores reais do OS detectado (⌘ em macOS, Ctrl em Windows/Linux).",
      "Texto dentro: ⌘, ⌥, ⇧, ⌃, ⏎ para Mac; Ctrl, Alt, Shift, Enter para outros.",
      "Combine com Tooltip para revelar atalho de Buttons sem texto.",
    ],
    donts: [
      "Não use Kbd como Badge decorativo — semântica errada (kbd = tecla literal).",
      "Não escale tamanho com font-size custom — DS define text-tiny + font-mono; mudar quebra ritmo.",
      "Não escreva 'Cmd' ou 'Command' — use o glifo real (⌘) que é universalmente reconhecido em UI.",
    ],
};

export default meta;
