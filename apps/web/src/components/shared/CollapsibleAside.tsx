import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@aira/ui/components/tooltip";
import { useSidebarCollapse } from "@/layouts/PageSidebarLayout";
import { cn } from "@/lib/utils";

/**
 * A aside contextual que colapsa em rail de ícones — a anatomia que a
 * biblioteca do Squads e o Settings tinham CADA UMA a sua cópia, divergindo
 * justamente nos defeitos (2026-09-02):
 *
 *  - o rail do Settings tinha 48px, e o ícone encostava no divider;
 *  - a biblioteca desmontava o rótulo (`{!collapsed && …}`), então ele sumia
 *    de estalo enquanto a largura ainda animava;
 *  - a biblioteca encolhia o botão com `self-start` — outro salto;
 *  - o Settings não tinha tooltip nenhum no rail, e o ícone sozinho não diz
 *    para onde leva.
 *
 * Aqui vale o melhor dos dois: a largura anima em 500ms (o motion do
 * Settings), o rótulo DESBOTA junto em vez de sumir, o botão encolhe por
 * `max-width` na mesma curva, e o rail tem tooltip.
 *
 * O estado vem do `PageSidebarLayout` (`useSidebarCollapse`) — o chevron é
 * dele, não daqui. Ele fica colado na borda direita nos dois estados e desliza
 * junto com ela enquanto a largura anima; por isso o conteúdo abre em `pt-8`,
 * na mesma linha dele.
 */

/** O rail é um CORTE da largura interna — a largura dele é DERIVADA de onde o
    ícone cai, não escolhida a olho: 24px (p-4 do container + px-2 do item) +
    16px (ícone `size-4`) + 24px para o respiro da direita empatar com o da
    esquerda. Mexeu em `p-4`, `px-2` ou `size-4`? refaça a conta. */
const RAIL = "w-[64px]";

/** Larguras abertas em uso. É um mapa de literais, e não um `w-[${n}px]`,
    porque o Tailwind varre o código-fonte: classe montada em runtime não
    existe no CSS final. */
const LARGURA_ABERTA = {
  200: "w-[200px]",
  260: "w-[260px]",
} as const;

export type CollapsibleAsideWidth = keyof typeof LARGURA_ABERTA;

/* `pt-8` casa com o `top-8` do chevron do `PageSidebarLayout`: o rótulo do
   grupo e o chevron dividem a MESMA linha, o rótulo à esquerda e ele colado na
   borda direita. Descer o conteúdo para baixo do chevron (era `pt-14` na
   biblioteca) empurra tudo 24px e deixa uma faixa vazia no topo. */
const CONTENT_PADDING = "p-4 pt-8";

const GROUP_LABEL_CLASS =
  "mb-1 px-2 text-[10px] font-medium tracking-wide text-muted-foreground/60 transition-opacity duration-200";

interface CollapsibleAsideProps {
  /** Rótulo do grupo — e nome acessível da aside quando aberta. */
  label: string;
  width: CollapsibleAsideWidth;
  children: ReactNode;
}

export function CollapsibleAside({ label, width, children }: CollapsibleAsideProps) {
  const { collapsed } = useSidebarCollapse();
  const aberta = LARGURA_ABERTA[width];

  return (
    <aside
      aria-label={collapsed ? "Painel lateral colapsado" : label}
      className={cn(
        "flex shrink-0 flex-col overflow-hidden border-r border-border bg-transparent",
        "transition-[width] duration-500 ease-in-out",
        collapsed ? RAIL : aberta,
      )}
    >
      {/* Largura INTERNA fixa: ao colapsar o conteúdo não reflui — o rail só
          recorta, e o ícone fica na mesma posição (x e y) nos dois estados. */}
      <ScrollArea className={cn("flex-1 shrink-0", aberta)}>
        <div className={cn("flex flex-col gap-1", CONTENT_PADDING)}>
          {/* Texto, não botão: sem home para onde voltar, um <button> sem ação
              seria foco morto na navegação por teclado. */}
          <span
            className={cn(GROUP_LABEL_CLASS, collapsed ? "opacity-0" : "opacity-100")}
            aria-hidden={collapsed}
          >
            {label}
          </span>
          {children}
        </div>
      </ScrollArea>
    </aside>
  );
}

interface CollapsibleAsideItemProps {
  icon: LucideIcon;
  label: string;
  active?: boolean;
  onClick: () => void;
}

/**
 * Um item de navegação. Colapsado ele encolhe para a caixa do ícone (32px =
 * px-2 + size-4) — é isso que ancora o tooltip junto ao rail em vez de na
 * borda da largura interna, invisível.
 *
 * ⚠️ O item ativo é destacado SÓ pela cor. Trocar também o peso da fonte faz a
 * linha mudar de largura ao ativar e desloca as vizinhas — no rail o
 * deslocamento é visível.
 *
 * ⚠️ Dimensão (h-8, ícone size-4) espelha o `AppSidebar`, que é a REFERÊNCIA
 * de qualquer navegação lateral: as duas aparecem lado a lado na mesma tela.
 */
export function CollapsibleAsideItem({
  icon: Icon,
  label,
  active,
  onClick,
}: CollapsibleAsideItemProps) {
  const { collapsed } = useSidebarCollapse();

  const botao = (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      aria-label={label}
      className={cn(
        "flex h-8 items-center gap-2.5 overflow-hidden rounded-md px-2 text-sm outline-none",
        "hover:bg-accent/10 hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring",
        /* Duas velocidades na mesma transição: a largura acompanha a da aside
           (500ms), a cor responde ao ponteiro na hora. Um `transition-*` do
           Tailwind sobrescreveria o outro — daí a propriedade explícita. */
        "[transition:max-width_500ms_ease-in-out,color_150ms,background-color_150ms]",
        collapsed ? "max-w-8" : "max-w-full",
        active ? "text-accent-foreground" : "text-secondary-foreground/70",
      )}
    >
      <Icon className="size-4 shrink-0" />
      <span
        className={cn(
          "truncate transition-opacity duration-200",
          collapsed ? "opacity-0" : "opacity-100",
        )}
      >
        {label}
      </span>
    </button>
  );

  if (!collapsed) return botao;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{botao}</TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * Bloco que só existe com a aside aberta (listas com avatar, ações de
 * cabeçalho, separadores). No rail ele desbota junto do resto em vez de
 * desmontar — desmontar reflui o que está acima e faz os ícones saltarem.
 */
export function CollapsibleAsideSection({ children }: { children: ReactNode }) {
  const { collapsed } = useSidebarCollapse();
  return (
    <div
      className={cn(
        "transition-opacity duration-200",
        collapsed ? "pointer-events-none opacity-0" : "opacity-100",
      )}
      aria-hidden={collapsed}
    >
      {children}
    </div>
  );
}
