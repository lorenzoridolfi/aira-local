import { type ReactNode } from "react";

interface SidebarSectionProps {
  label: string;
  children: ReactNode;
}

/**
 * Par label + conteúdo usado dentro de accordions de sidebar (Objetivo,
 * Briefing, Contexto, etc.). Se `children` for string, aplica a tipografia
 * padrão; se for ReactNode, renderiza direto.
 */
export function SidebarSection({ label, children }: SidebarSectionProps) {
  return (
    <div>
      <p className="text-xs font-medium text-muted-foreground/70 mb-1">{label}</p>
      {typeof children === "string" ? (
        <p className="text-xs text-foreground/80 leading-relaxed">{children}</p>
      ) : (
        children
      )}
    </div>
  );
}
