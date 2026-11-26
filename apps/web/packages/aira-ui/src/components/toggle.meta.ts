import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Toggle",
  tags: ["form", "button", "pressed", "cva", "boolean"],
  description:
    "Botão binário com estado pressed (aria-pressed). Variantes default/outline + 5 sizes via CVA. Para casos especializados, o DS oferece dois wrappers: ToggleIcon (Toggle só com ícone que troca conforme pressed) e ToggleStatus (Button outline com dot + label 'ativo/inativo' para status de entidade).",
  radix: "@radix-ui/react-toggle",
  pattern: "function",
  exports: ["Toggle", "toggleVariants"],
  props: [
    {
      name: "variant",
      type: '"default" | "outline" | "status" | "icon"',
      default: '"default"',
      description:
        "Estilo visual com paleta AIRA DS (accent SEMPRE com transparência /10–/30): hover = /10 light, /20 dark; pressed = /20 light, /30 dark. default = fundo transparente. outline = border-input + bg transparente (sem shadow). status = variante semântica que renderiza BULLET (dot leading) automático + label; cor controlada por `tone`. icon = Toggle quadrado (width acompanha a height) sem padding lateral — caso canônico o ThemeToggle (sun ↔ moon).",
    },
    {
      name: "tone",
      type: '"success" | "warning" | "muted"',
      default: '"success"',
      description:
        "Só aplica quando variant='status'. Controla o tom do bullet, do texto e do background do estado pressed. success = verde (entidade ativa/habilitada). warning = âmbar (pausada/em atenção). muted = cinza (inativa/desabilitada).",
    },
    {
      name: "size",
      type: '"md" | "default" | "sm" | "xs" | "2xs" | "lg"',
      default: '"md"',
      description:
        "md=36px (h-9) — nome canônico alinhado com Button/Tabs/Chip. default é alias por back-compat (mesma altura). sm=32px (h-8), xs=28px (h-7, svg shrink), 2xs=24px (h-6, svg menor), lg=40px (h-10).",
    },
    {
      name: "pressed",
      type: "boolean",
      description: "Estado pressed controlado. Use junto com onPressedChange.",
    },
    {
      name: "defaultPressed",
      type: "boolean",
      default: "false",
      description: "Estado pressed inicial em modo uncontrolled.",
    },
    {
      name: "onPressedChange",
      type: "(pressed: boolean) => void",
      description: "Callback disparado a cada troca de estado.",
    },
    {
      name: "disabled",
      type: "boolean",
      default: "false",
      description: "Desabilita interação. Aplica pointer-events-none + opacity-50.",
    },
  ],
  examples: [
    {
      tab: "Variants",
      code: `<Toggle aria-label="Negrito">B</Toggle>\n<Toggle variant="outline" aria-label="Itálico">I</Toggle>\n<Toggle variant="status" tone="success">ativo</Toggle>\n<Toggle variant="status" tone="warning">pausado</Toggle>\n<Toggle variant="status" tone="muted">inativo</Toggle>\n<Toggle variant="icon" aria-label="Toggle theme"><Sun /></Toggle>`,
    },
    {
      tab: "Theme toggle (icon)",
      code: `import { Moon, Sun } from "lucide-react";\nimport { Toggle } from "@aira/ui/components/toggle";\n\nfunction ThemeToggle() {\n  const [isDark, setIsDark] = useState(false);\n  return (\n    <Toggle\n      variant="icon"\n      pressed={isDark}\n      onPressedChange={(next) => {\n        setIsDark(next);\n        document.documentElement.classList.toggle("dark", next);\n      }}\n      aria-label="Toggle theme"\n    >\n      {isDark ? <Moon /> : <Sun />}\n    </Toggle>\n  );\n}`,
    },
    {
      tab: "Sizes",
      code: `<Toggle size="2xs" aria-label="..">B</Toggle>\n<Toggle size="xs" aria-label="..">B</Toggle>\n<Toggle size="sm" aria-label="..">B</Toggle>\n<Toggle size="md" aria-label="..">B</Toggle>\n<Toggle size="lg" aria-label="..">B</Toggle>`,
    },
    {
      tab: "Controlled",
      code: `const [bold, setBold] = useState(false);\n\n<Toggle pressed={bold} onPressedChange={setBold} aria-label="Negrito">\n  <Bold />\n</Toggle>`,
    },
    {
      tab: "Related components",
      code: `// Para Toggle só com ícone que troca conforme pressed (ex: sun ↔ moon):\nimport { ToggleIcon } from "@aira/ui/components/toggle-icon";\n\n// Para botão de status de entidade (ativo/inativo com dot success):\nimport { ToggleStatus } from "@aira/ui/components/toggle-status";`,
    },
  ],
  accessibility: [
    "Radix aplica role='button' + aria-pressed='true|false' — leitor anuncia 'pressed/not pressed'.",
    "Enter/Space ativa o toggle; foco-visible aplica ring-[3px] em border-ring.",
    "Para Toggle só-ícone, aria-label é obrigatório (ou use ToggleIcon, que força a prop).",
    "Para múltiplos Toggle em grupo mutuamente exclusivo, use ToggleGroup com type='single'.",
  ],
  dos: [
    "Use para ações booleanas com feedback visual de estado (Bold/Italic em editor, mostrar/esconder painel).",
    "Combine vários Toggle em ToggleGroup quando há contexto compartilhado (alinhamento, decoração de texto).",
    "Use variant='outline' quando o contorno é necessário mesmo unpressed (ex: contraste em fundo claro).",
    "Para Toggle só com ícone que troca, prefira ToggleIcon — força aria-label e simplifica a API.",
    "Para alternar status de entidade (plano ativo/inativo), prefira ToggleStatus.",
  ],
  donts: [
    "Não use Toggle para Submit ou ação não-toggleable — use Button.",
    "Não confunda Toggle (binário visual) com Switch (preferência de configuração com efeito imediato).",
    "Não force pressed= sem onPressedChange — vira readonly e Radix loga warning.",
    "Não use cores hardcoded (emerald-*, blue-*) — sempre tokens semânticos (accent, primary, success).",
  ],
};

export default meta;
