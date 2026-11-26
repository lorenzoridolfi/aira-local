import { Chip } from "@aira/ui/components/chip";

interface Props {
  /** Texto a ser exibido e copiado para o clipboard. */
  value: string;
  /** Override de classes (font/size). Default: font-mono. */
  className?: string;
  /** Variant do Chip. Default: "outline". */
  variant?: "default" | "outline" | "muted";
  /** Size do Chip. Default: "sm". */
  size?: "xs" | "sm" | "md";
}

/**
 * Chip "click-to-copy" reutilizado em todo o docs site:
 *   • Tabelas de CSS classes (.aira-badge, .tab-aira, etc).
 *   • Utility classes em ColorsPage (bg-primary, text-foreground).
 *   • Qualquer outro lugar que mostra um snippet copiável curto.
 *
 * Encapsula <Chip action="copy"> do aira-ui — feedback de Check por 1.5s.
 */
export function CopyChip({ value, className = "font-mono", variant = "outline", size = "sm" }: Props) {
  return (
    <Chip
      action="copy"
      variant={variant}
      size={size}
      onAction={() => navigator.clipboard.writeText(value)}
      className={className}
    >
      {value}
    </Chip>
  );
}
