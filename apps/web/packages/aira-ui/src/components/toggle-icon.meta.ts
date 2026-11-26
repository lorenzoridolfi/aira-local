import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "ToggleIcon",
  tags: ["form", "toggle", "icon", "pressed", "theme"],
  description:
    "Toggle compacto que troca de ícone conforme o estado pressed. Caso canônico no DS: alternador de tema (sun ↔ moon) usado em apps/docs/src/components/ThemeToggle.astro. Outros usos: pin/unpin, mute/unmute, fullscreen on/off. Suporta controlled (pressed + onPressedChange) e uncontrolled (defaultPressed).",
  radix: "@radix-ui/react-toggle",
  pattern: "function",
  exports: ["ToggleIcon"],
  props: [
    {
      name: "unpressedIcon",
      type: "React.ReactNode",
      description:
        "Ícone exibido quando pressed=false. Ex: <Sun /> para tema claro, <Volume2 /> para áudio on.",
    },
    {
      name: "pressedIcon",
      type: "React.ReactNode",
      description:
        "Ícone exibido quando pressed=true. Ex: <Moon /> para tema escuro, <VolumeX /> para áudio off.",
    },
    {
      name: "aria-label",
      type: "string",
      description:
        "OBRIGATÓRIO. Toggle só-ícone é inacessível sem texto associado. Descreva a ação ('Toggle theme', 'Mute audio').",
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
      name: "variant",
      type: '"default" | "outline"',
      default: '"default"',
      description:
        "Herdado do Toggle base. default = fundo transparente, outline = border + bg transparente.",
    },
    {
      name: "size",
      type: '"default" | "sm" | "xs" | "2xs" | "lg"',
      default: '"default"',
      description:
        "Herdado do Toggle base. default=36px (h-9), sm=32px, xs=28px, 2xs=24px, lg=40px. Ícone escala via Tailwind ([&_svg]:size-3 em xs/2xs).",
    },
    {
      name: "disabled",
      type: "boolean",
      default: "false",
      description: "Desabilita interação. Aplica opacity-50 e pointer-events-none.",
    },
  ],
  examples: [
    {
      tab: "Theme toggle",
      code: `import { Moon, Sun } from "lucide-react";\nimport { ToggleIcon } from "@aira/ui/components/toggle-icon";\n\nfunction ThemeToggle() {\n  const [isDark, setIsDark] = useState(false);\n  return (\n    <ToggleIcon\n      pressed={isDark}\n      onPressedChange={(next) => {\n        setIsDark(next);\n        document.documentElement.classList.toggle("dark", next);\n      }}\n      unpressedIcon={<Sun />}\n      pressedIcon={<Moon />}\n      aria-label="Toggle theme"\n    />\n  );\n}`,
    },
    {
      tab: "Pin/unpin",
      code: `import { Pin, PinOff } from "lucide-react";\n\n<ToggleIcon\n  variant="outline"\n  pressed={pinned}\n  onPressedChange={setPinned}\n  unpressedIcon={<Pin />}\n  pressedIcon={<PinOff />}\n  aria-label={pinned ? "Desafixar item" : "Fixar item"}\n/>`,
    },
    {
      tab: "Uncontrolled",
      code: `<ToggleIcon\n  defaultPressed={false}\n  unpressedIcon={<Volume2 />}\n  pressedIcon={<VolumeX />}\n  aria-label="Mute audio"\n/>`,
    },
  ],
  cssClasses: ["[data-slot='toggle-icon']"],
  accessibility: [
    "aria-label é OBRIGATÓRIO — sem ele, screen readers não anunciam o propósito do botão.",
    "Estado anunciado por Radix via aria-pressed='true|false' herdado do Toggle base.",
    "O ícone é envolvido em <span aria-hidden='true'> — leitor de tela usa apenas o aria-label do botão.",
    "Considere atualizar o aria-label conforme o estado quando a ação muda ('Ativar tema escuro' ↔ 'Ativar tema claro') para clareza máxima.",
  ],
  dos: [
    "Use para toggles binários compactos onde o ícone comunica o próximo estado (sun visível → clica pra ir pra dark).",
    "Forneça dois ícones complementares (sun/moon, pin/pin-off, volume/volume-x). Ícones idênticos derrotam o propósito.",
    "Use size='sm' ou 'xs' em barras de ferramenta densas; 'default' em headers.",
    "Combine com tooltip (Tooltip do DS) para reforçar o significado em primeira impressão.",
  ],
  donts: [
    "Não use ToggleIcon onde Toggle + texto seria mais claro (ex: Bold/Italic em editor de texto longo — use Toggle).",
    "Não omita aria-label — quebra a11y.",
    "Não use o mesmo ícone para ambos os estados — perde a affordance visual.",
    "Não use para acionar Submit ou navegação — Toggle é binário de estado, não comando.",
    "Não troque o aria-label dinamicamente sem necessidade — pode confundir screen readers ao revisitar o foco.",
  ],
};

export default meta;
