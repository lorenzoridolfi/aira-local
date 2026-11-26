import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy, LogOut } from "lucide-react";
import { Avatar, AvatarFallback } from "./avatar";
import {
  Switcher,
  SwitcherContent,
  SwitcherItem,
  SwitcherSeparator,
  SwitcherTrigger,
} from "./switcher";
import type { CatalogPreview } from "../lib/catalog-meta";

const variants = ["default", "ghost"] as const;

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
  return (
    <Fragment>
      <span className="flex items-center gap-1.5 justify-self-end self-center text-tiny font-mono text-muted-foreground pr-2">
        {label}
        <CopyVariantButton jsx={jsx} />
      </span>
      <div
        className={`flex gap-3 items-center flex-wrap ${
          divider ? "border-b border-border/60 pb-4" : ""
        }`}
      >
        {children}
      </div>
    </Fragment>
  );
}

function SwitcherDemo({
  variant,
  size,
}: {
  variant: "default" | "ghost";
  size: "xs" | "sm";
}) {
  // Trigger avatar acompanha o chevron (size-3 em xs, size-3.5 em sm) pra
  // manter ritmo visual dentro do pill compacto. Items têm mais respiro
  // (size-5/size-6) — affordance de "linha selecionável".
  const triggerAvatarSize = size === "xs" ? "size-3" : "size-3.5";
  const itemAvatarSize = size === "xs" ? "size-5" : "size-6";
  return (
    <Switcher>
      <SwitcherTrigger
        variant={variant}
        size={size}
        icon={
          <Avatar className={triggerAvatarSize}>
            <AvatarFallback className="bg-muted text-muted-foreground text-[length:inherit]">
              I
            </AvatarFallback>
          </Avatar>
        }
        label="Itaú"
      />
      <SwitcherContent size={size === "sm" ? "sm" : "xs"}>
        <SwitcherItem
          icon={
            <Avatar className={itemAvatarSize}>
              <AvatarFallback className="bg-muted text-muted-foreground text-[length:inherit]">
                B
              </AvatarFallback>
            </Avatar>
          }
          onSelect={() => {}}
        >
          Bradesco
        </SwitcherItem>
        <SwitcherItem
          icon={
            <Avatar className={itemAvatarSize}>
              <AvatarFallback className="bg-muted text-muted-foreground text-[length:inherit]">
                V
              </AvatarFallback>
            </Avatar>
          }
          onSelect={() => {}}
        >
          Vibra
        </SwitcherItem>
        <SwitcherSeparator />
        <SwitcherItem icon={<LogOut className="size-4" />} onSelect={() => {}}>
          Sair do Admin
        </SwitcherItem>
      </SwitcherContent>
    </Switcher>
  );
}

const preview: CatalogPreview = ({ size }) => {
  const s = (size ?? "xs") as "xs" | "sm";
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-center w-full">
      {variants.map((v, i) => (
        <Row
          key={v}
          label={v}
          jsx={`<Switcher>\n  <SwitcherTrigger variant="${v}" icon={<Avatar/>} label="Itaú" />\n  <SwitcherContent>\n    <SwitcherItem icon={<Avatar/>}>Bradesco</SwitcherItem>\n  </SwitcherContent>\n</Switcher>`}
          divider={i < variants.length - 1}
        >
          <SwitcherDemo variant={v} size={s} />
        </Row>
      ))}
    </div>
  );
};

export default preview;
