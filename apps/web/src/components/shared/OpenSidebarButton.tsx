import { PanelLeftOpen } from "lucide-react";
import { FlintLogo } from "@aira/ui/components/flint-logo";
import { Button } from "@aira/ui/components/button";
import { useSidebar } from "@aira/ui/components/sidebar";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@aira/ui/components/tooltip";

/**
 * Botão de abrir o AppSidebar — padrão do /canvas/library, adotado em
 * todos os flows com sidebar offcanvas (fechado some por completo): só
 * aparece quando o painel está fechado, no canto onde o logo do AppSidebar
 * ficaria. O logo revela o ícone de expandir no hover.
 *
 * A caixa é a `icon-xs` (28px) dos outros botões de ícone dos headers do canvas
 * (23/10; era 32px), com o mesmo canto. Só o desenho fica em 16px, porque o logo
 * a 12px, o tamanho do ícone `xs`, perde a forma.
 */
export function OpenSidebarButton({ className }: { className?: string }) {
  const { state, isMobile, toggleSidebar } = useSidebar();
  if (!isMobile && state === "expanded") return null;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          className={`group/sidebar-logo [&_svg]:size-4 ${className ?? ""}`}
          onClick={toggleSidebar}
          aria-label="Abrir painel"
        >
          <span className="relative grid size-4 shrink-0 place-items-center">
            <FlintLogo
              variant="icon"
              className="col-start-1 row-start-1 size-4 transition-opacity duration-150 group-hover/sidebar-logo:opacity-0"
            />
            <PanelLeftOpen className="col-start-1 row-start-1 size-4 opacity-0 transition-opacity duration-150 group-hover/sidebar-logo:opacity-100" />
          </span>
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">Abrir painel</TooltipContent>
    </Tooltip>
  );
}
