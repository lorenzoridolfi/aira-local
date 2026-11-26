"use client";

import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Copy, Check, X } from "lucide-react";

import { cn } from "../lib/utils";

/**
 * Chip — pill com ação opcional no sufixo e suporte a ícone leading.
 *
 * Diferente do Badge (puramente decorativo, sempre `<span>` + rounded-full),
 * o Chip pode ser interativo e usa radius proporcional ao size (escala
 * --radius-button-*). Quando `action="copy"`, o chip vira um `<button>` que
 * mostra feedback visual (Check icon por 1.5s) ao copiar; quando
 * `action="remove"`, há um botão X interno; com `action="none"` (default),
 * é um `<span>` decorativo.
 *
 * A prop `icon` injeta um ícone leading antes do conteúdo (útil para chips
 * de status/tipo: "● online", "★ favorito", etc.).
 *
 * Casos canônicos:
 *   • action="none"   → tag read-only ("Carro (42%)", "5–7 sessões/semana")
 *   • action="copy"   → variável de template ("{{nome_admin}}" + Copy → Check)
 *   • action="remove" → email/atributo removível ("email@mjv.com.br ×")
 *
 * Para adicionar novos chips a uma lista, use Button size="icon-2xs" com Plus
 * — "add" é um disparador externo, não cabe semanticamente no chip.
 */

const chipVariants = cva(
  "inline-flex items-center w-fit whitespace-nowrap shrink-0 border transition-[color,background-color,box-shadow] outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
  {
    variants: {
      variant: {
        default: "border-transparent bg-secondary/10 text-secondary-foreground",
        outline: "border-border bg-transparent text-foreground",
        muted: "border-transparent bg-muted dark:bg-muted/80 text-muted-foreground",
      },
      size: {
        /* Radius proporcional ao size — mesma escala dos buttons (--radius-button-*).
           Diferencia visualmente do Badge (sempre rounded-full). */
        xs: "h-5 px-2 text-tiny gap-1 rounded-[var(--radius-button-xs)] [&_svg]:size-3",
        sm: "h-6 px-2.5 text-caption gap-1.5 rounded-[var(--radius-button-sm)] [&_svg]:size-3",
        md: "h-7 px-3 text-small gap-1.5 rounded-[var(--radius-button-md)] [&_svg]:size-3.5",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "sm",
    },
  },
);

type ChipAction = "none" | "copy" | "remove" | "custom";

type ChipCommonProps = VariantProps<typeof chipVariants> & {
  /**
   * `none` (default): renderiza `<span>` decorativo.
   * `copy`: chip inteiro é `<button>`; sufixo é Copy → Check (1.5s) ao clicar.
   * `remove`: renderiza `<span>` + botão X interno ao final.
   * `custom`: como `remove`, com o `actionSlot` no lugar do X (o gatilho de um
   *   menu, quando o item tem mais de uma ação).
   */
  action?: ChipAction;
  /**
   * Chamado ao clicar no chip (action="copy") ou no X (action="remove").
   * Ignorado quando action="none".
   */
  onAction?: () => void;
  /**
   * Label SR-only do botão de ação. Default: "Copiar" / "Remover".
   */
  actionLabel?: string;
  /**
   * Com action="remove" ou "custom": em repouso o chip abraça o texto, sem a
   * ação. No hover do chip inteiro (ou no foco do teclado) ele acende e se
   * expande para a direita, revelando-a; um menu aberto lá dentro o mantém
   * aberto. Para listas em que a ação é possível mas rara (os clientes de um
   * squad), e o X em todo chip pesaria mais que os nomes.
   */
  revealAction?: boolean;
  /**
   * Só com action="custom": o que ocupa o lugar do X. Monte com
   * `ChipActionButton`, que tem a medida dele (e aceita ser `asChild` de um
   * gatilho de menu).
   */
  actionSlot?: React.ReactNode;
  /**
   * Ícone leading (renderizado antes do conteúdo). Útil para indicar
   * status/tipo. Ex: <Star className="size-3" />.
   */
  icon?: React.ReactNode;
  /**
   * Duração (ms) do feedback "copiado" no action="copy". Default 1500.
   */
  copiedDuration?: number;
  className?: string;
  children: React.ReactNode;
};

type ChipProps = ChipCommonProps &
  Omit<React.HTMLAttributes<HTMLElement>, "children" | "onClick">;

function Chip({
  variant,
  size,
  action = "none",
  onAction,
  actionLabel,
  revealAction = false,
  actionSlot,
  icon,
  copiedDuration = 1500,
  className,
  children,
  ...rest
}: ChipProps) {
  const [copied, setCopied] = React.useState(false);
  const timeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(
    () => () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    },
    [],
  );

  const handleCopy = () => {
    onAction?.();
    setCopied(true);
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => setCopied(false), copiedDuration);
  };

  const base = chipVariants({ variant, size });

  if (action === "copy") {
    return (
      <button
        type="button"
        data-slot="chip"
        data-action="copy"
        data-copied={copied || undefined}
        onClick={handleCopy}
        aria-label={actionLabel ?? "Copiar"}
        aria-live="polite"
        className={cn(
          base,
          "cursor-pointer hover:bg-accent/15 dark:hover:bg-accent/20",
          className,
        )}
        {...rest}
      >
        {icon}
        <span>{children}</span>
        {copied ? (
          <Check aria-hidden="true" className="text-success" />
        ) : (
          <Copy aria-hidden="true" />
        )}
      </button>
    );
  }

  if (action === "remove" || action === "custom") {
    const botaoRemover =
      action === "custom" ? (
        actionSlot
      ) : (
        <ChipActionButton
          label={actionLabel ?? "Remover"}
          onClick={onAction}
          className="hover:bg-destructive/10 hover:text-destructive"
        >
          <X aria-hidden="true" />
        </ChipActionButton>
      );
    return (
      <span
        data-slot="chip"
        data-action={action}
        className={cn(
          base,
          /* Revelado, o chip abraça o texto em repouso: sem o `pr-1` do X fixo e
             sem o `gap` entre texto e X, que a coluna do X traz consigo ao abrir. */
          /* Aberto, o padding da direita desce ao `pr-1` do chip de remover
             padrão, e anima junto com a coluna do X. */
          /* `has-[[data-state=open]]`: o menu do `actionSlot` vive num portal,
             fora do hover e do foco do chip; sem isto a ação se recolheria por
             baixo do menu aberto. */
          revealAction
            ? "group/chip gap-0 transition-[padding,background-color] duration-200 ease-out group-hover/chip:pr-1 group-focus-within/chip:pr-1 has-[[data-state=open]]:pr-1"
            : "pr-1",
          /* Hover no corpo do chip — feedback visual de "estou sob o
             cursor", paralelo ao hover destructive do X. `default` aprofunda
             o próprio bg (secondary/10 → /20): usar `accent` aqui não funciona
             no tema light, onde --accent === --secondary, e o hover viraria a
             mesma cor do idle (corpo sem feedback). `outline` (corpo
             transparente) ganha tint accent/10. `muted` mantém só o hover do
             X, pra não competir com a semântica neutra dele. */
          variant === "default" && "hover:bg-secondary/20",
          variant === "outline" &&
            "hover:bg-accent/10 dark:hover:bg-accent/15",
          /* Revelado, o hover é do chip INTEIRO, inclusive no `muted`: é ele que
             anuncia que há uma ação escondida. */
          revealAction &&
            "hover:bg-accent/10 focus-within:bg-accent/10 has-[[data-state=open]]:bg-accent/10 dark:hover:bg-accent/15 dark:focus-within:bg-accent/15 dark:has-[[data-state=open]]:bg-accent/15",
          className,
        )}
        {...rest}
      >
        {icon}
        <span>{children}</span>
        {revealAction ? (
          /* A coluna do X anima de `0fr` a `1fr`: o chip cresce para a direita
             em vez de o X surgir num espaço já reservado. `focus-within` abre
             para quem chega pelo teclado. */
          <span className="grid grid-cols-[0fr] opacity-0 transition-[grid-template-columns,opacity] duration-200 ease-out group-hover/chip:grid-cols-[1fr] group-hover/chip:opacity-100 group-focus-within/chip:grid-cols-[1fr] group-focus-within/chip:opacity-100 group-has-[[data-state=open]]/chip:grid-cols-[1fr] group-has-[[data-state=open]]/chip:opacity-100">
            <span className="overflow-hidden">
              {/* `pl-1.5`: o mesmo vão do `gap-1.5` entre texto e X do chip padrão. */}
              <span className="flex pl-1.5">{botaoRemover}</span>
            </span>
          </span>
        ) : (
          botaoRemover
        )}
      </span>
    );
  }

  return (
    <span
      data-slot="chip"
      data-action="none"
      className={cn(base, className)}
      {...rest}
    >
      {icon}
      {children}
    </span>
  );
}

/**
 * Botão de ação dentro do chip, na medida do X do `action="remove"`. Para o
 * `actionSlot`; o hover neutro fica para ele, e o destrutivo só para o X.
 * Encaminha a ref para servir de `asChild` a um gatilho de menu.
 */
const ChipActionButton = React.forwardRef<
  HTMLButtonElement,
  Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "aria-label"> & { label: string }
>(function ChipActionButton({ label, className, children, ...props }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      className={cn(
        "inline-flex items-center justify-center rounded-full size-4 text-muted-foreground hover:bg-accent/15 hover:text-foreground transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
});

export { Chip, ChipActionButton, chipVariants };
export type { ChipProps, ChipAction };
