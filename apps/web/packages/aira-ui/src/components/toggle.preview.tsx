import { useState, type ReactNode } from "react";
import { Check, Copy, Moon, Sun } from "lucide-react";
import { Toggle, type ToggleTone } from "./toggle";
import type { CatalogPreview } from "../lib/catalog-meta";

type ToggleSize = "md" | "default" | "sm" | "xs" | "2xs" | "lg";

const TONES: readonly ToggleTone[] = ["success", "warning", "muted"];
const TONE_LABEL: Record<ToggleTone, string> = {
  success: "ativo",
  warning: "pausado",
  muted: "inativo",
};

function CopyVariantButton({ jsx }: { jsx: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    void navigator.clipboard.writeText(jsx);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };
  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={`Copiar JSX: ${jsx}`}
      title={jsx}
      className="inline-flex items-center justify-center size-4 rounded text-muted-foreground/60 hover:text-foreground hover:bg-accent/20 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      {copied ? (
        <Check aria-hidden="true" className="size-3 text-success" />
      ) : (
        <Copy aria-hidden="true" className="size-3" />
      )}
    </button>
  );
}

function Row({
  label,
  jsx,
  children,
  divider,
}: {
  label: string;
  jsx: string;
  children: ReactNode;
  divider?: boolean;
}) {
  // Cada Row ocupa as 2 cols do grid parent (col-span-2 + subgrid). O
  // border-b/pb-4 do divider é aplicado no Row inteiro — ambos label e
  // toggles ficam dentro do mesmo padding, preservando alinhamento center.
  return (
    <div
      className={`col-span-2 grid grid-cols-subgrid items-center gap-x-4 ${
        divider ? "border-b border-border/60 pb-4" : ""
      }`}
    >
      <span className="flex items-center gap-1.5 justify-self-end self-center text-tiny font-mono text-muted-foreground pr-2">
        {label}
        <CopyVariantButton jsx={jsx} />
      </span>
      <div className="flex gap-3 items-center flex-wrap">{children}</div>
    </div>
  );
}

/* ─────────────────── Actions mode (default) ───────────────────
   1 toggle por variant, 100% interativo. Click no status alterna o tone
   em ciclo (success → warning → muted → success). */

function ActionsMode({ size }: { size: ToggleSize }) {
  const [defaultPressed, setDefaultPressed] = useState(false);
  const [outlinePressed, setOutlinePressed] = useState(false);
  const [statusToneIdx, setStatusToneIdx] = useState(0);
  const [isDark, setIsDark] = useState(false);
  const tone = TONES[statusToneIdx]!;

  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-center w-full">
      <Row
        label="default"
        jsx={`<Toggle pressed={pressed} onPressedChange={setPressed}>label</Toggle>`}
        divider
      >
        <Toggle
          variant="default"
          size={size}
          pressed={defaultPressed}
          onPressedChange={setDefaultPressed}
          aria-label="default toggle"
        >
          {defaultPressed ? "selected" : "default"}
        </Toggle>
      </Row>
      <Row
        label="outline"
        jsx={`<Toggle variant="outline" pressed={pressed} onPressedChange={setPressed}>label</Toggle>`}
        divider
      >
        <Toggle
          variant="outline"
          size={size}
          pressed={outlinePressed}
          onPressedChange={setOutlinePressed}
          aria-label="outline toggle"
        >
          {outlinePressed ? "selected" : "default"}
        </Toggle>
      </Row>
      <Row
        label="status"
        jsx={`<Toggle variant="status" tone="${tone}" pressed onPressedChange={cycleTone}>${TONE_LABEL[tone]}</Toggle>`}
        divider
      >
        <Toggle
          variant="status"
          tone={tone}
          size={size}
          pressed
          onPressedChange={() =>
            setStatusToneIdx((i) => (i + 1) % TONES.length)
          }
          aria-label={`status toggle • ${tone}`}
        >
          {TONE_LABEL[tone]}
        </Toggle>
      </Row>
      <Row
        label="icon"
        jsx={`<Toggle variant="icon" pressed={isDark} onPressedChange={setIsDark} aria-label="Toggle theme">{isDark ? <Moon /> : <Sun />}</Toggle>`}
      >
        <Toggle
          variant="icon"
          size={size}
          pressed={isDark}
          onPressedChange={setIsDark}
          aria-label="Toggle theme"
        >
          {isDark ? <Moon /> : <Sun />}
        </Toggle>
      </Row>
    </div>
  );
}

/* ─────────────────── Variants mode ───────────────────
   Matriz visual: cada row = variant/tone, cada coluna = state. */

type RowConfig =
  | {
      kind: "plain";
      variant: "default" | "outline";
      label: string;
      jsx: string;
      hover: string;
      labels: readonly [string, string, string, string];
    }
  | {
      kind: "status";
      tone: ToggleTone;
      label: string;
      jsx: string;
      hover: string;
      labels: readonly [string, string, string, string];
    }
  | {
      kind: "icon";
      label: string;
      jsx: string;
      hover: string;
    };

const PLAIN_LABELS = ["default", "hover", "selected", "disabled"] as const;

const variantsRows: RowConfig[] = [
  {
    kind: "plain",
    variant: "default",
    label: "default",
    jsx: `<Toggle variant="default">conteúdo</Toggle>`,
    hover: "bg-accent/10 dark:bg-accent/20 text-accent-foreground",
    labels: PLAIN_LABELS,
  },
  {
    kind: "plain",
    variant: "outline",
    label: "outline",
    jsx: `<Toggle variant="outline">conteúdo</Toggle>`,
    hover: "bg-accent/10 dark:bg-accent/20 text-accent-foreground",
    labels: PLAIN_LABELS,
  },
  {
    kind: "status",
    tone: "success",
    label: "status • success",
    jsx: `<Toggle variant="status" tone="success">ativo</Toggle>`,
    hover: "bg-success/10 dark:bg-success/20 text-success border-success/40",
    labels: ["ativo", "ativo", "ativo", "ativo"],
  },
  {
    kind: "status",
    tone: "warning",
    label: "status • warning",
    jsx: `<Toggle variant="status" tone="warning">pausado</Toggle>`,
    hover: "bg-warning/10 dark:bg-warning/20 text-warning border-warning/40",
    labels: ["pausado", "pausado", "pausado", "pausado"],
  },
  {
    kind: "status",
    tone: "muted",
    label: "status • muted",
    jsx: `<Toggle variant="status" tone="muted">inativo</Toggle>`,
    hover:
      "bg-muted-foreground/10 dark:bg-muted-foreground/15 text-foreground border-muted-foreground/30",
    labels: ["inativo", "inativo", "inativo", "inativo"],
  },
  {
    kind: "icon",
    label: "icon",
    jsx: `<Toggle variant="icon" aria-label="Toggle theme"><Sun /></Toggle>`,
    hover: "bg-accent/10 dark:bg-accent/20 text-accent-foreground",
  },
];

function VariantsMode({ size }: { size: ToggleSize }) {
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-center w-full">
      {variantsRows.map((r, i) => {
        const divider = i < variantsRows.length - 1;
        if (r.kind === "icon") {
          return (
            <Row key={r.label} label={r.label} jsx={r.jsx} divider={divider}>
              <Toggle variant="icon" size={size} aria-label="default theme">
                <Sun />
              </Toggle>
              <Toggle
                variant="icon"
                size={size}
                aria-label="hover theme"
                className={r.hover}
              >
                <Sun />
              </Toggle>
              <Toggle
                variant="icon"
                size={size}
                defaultPressed
                aria-label="selected theme"
              >
                <Moon />
              </Toggle>
              <Toggle
                variant="icon"
                size={size}
                disabled
                aria-label="disabled theme"
              >
                <Sun />
              </Toggle>
            </Row>
          );
        }
        const commonProps =
          r.kind === "status"
            ? ({ variant: "status" as const, tone: r.tone, size } as const)
            : ({ variant: r.variant, size } as const);
        return (
          <Row key={r.label} label={r.label} jsx={r.jsx} divider={divider}>
            <Toggle {...commonProps} aria-label="default">
              {r.labels[0]}
            </Toggle>
            <Toggle {...commonProps} aria-label="hover" className={r.hover}>
              {r.labels[1]}
            </Toggle>
            {r.kind === "plain" && (
              <Toggle {...commonProps} defaultPressed aria-label="selected">
                {r.labels[2]}
              </Toggle>
            )}
            <Toggle {...commonProps} disabled aria-label="disabled">
              {r.labels[3]}
            </Toggle>
          </Row>
        );
      })}
    </div>
  );
}

const preview: CatalogPreview = ({ size, mode }) => {
  const s = (size ?? "md") as ToggleSize;
  const m = (mode ?? "Actions").toLowerCase();
  if (m === "variants") return <VariantsMode size={s} />;
  return <ActionsMode size={s} />;
};

export default preview;
