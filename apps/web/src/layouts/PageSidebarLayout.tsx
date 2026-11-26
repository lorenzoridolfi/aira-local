import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, PanelLeft } from "lucide-react";
import { useIsMobile } from "@aira/ui/components/use-mobile";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@aira/ui/components/sheet";
import { VisuallyHidden } from "@aira/ui/components/visually-hidden";
import { cn } from "@/lib/utils";

/**
 * PageSidebarLayout — padrão interno de página com sidebar contextual.
 *
 * Distinto do `AppLayout` (shell global da aplicação): aqui é a composição
 * "sidebar esquerda (filtros/briefing) + main à direita" usada por
 * /personas, /audience, /research e /attributes.
 *
 * Centraliza:
 *   - largura do conteúdo (`max-w-[1080px]`)
 *   - flex e min-h-0 do wrapper
 *   - classes padrão do <main>
 *   - mobile drawer (<md): sidebar vira Sheet; trigger é exposto via
 *     `<MobileSidebarTrigger />` que cada caller posiciona no fluxo
 *     do main (evita absolute overlap com PageHeader)
 *
 * Não renderiza o <aside> diretamente — o slot `sidebar` é pass-through,
 * para não colidir com callers que já injetam um wrapper próprio
 * (`SidebarShell`, `ResearchSidebar`, `QualiResearchSidebar`) com seu
 * próprio <aside> e classes canônicas.
 *
 * Callers atuais: BriefingStep (/personas/briefing),
 * QualiResearchView (/quali/setup), ResearchView (/quali/research),
 * SettingsView (/settings). UsersView (/personas/selection) deixou de usar
 * desde que filtros migraram pra Popover no header.
 */
interface PageSidebarLayoutProps {
  sidebar: ReactNode;
  children: ReactNode;
  /**
   * Override opcional para o background do <main>. Default: `bg-background`.
   * Ex.: /attributes usa `bg-card` para diferenciar a página de edição.
   */
  mainClassName?: string;
  /**
   * Comportamento da sidebar em <md (mobile):
   * - `"sheet"` (default): sidebar vira Sheet drawer; caller deve renderizar
   *   `<MobileSidebarTrigger />` no fluxo do main (ex.: antes do PageHeader)
   * - `"hidden"`: sidebar não renderiza em mobile (caller decide alternativa
   *    de navegação inline). Use quando a sidebar for redundante com fluxos
   *    do main em mobile (ex: /quali/setup wizard com next/back inline).
   */
  mobileSidebar?: "sheet" | "hidden";
  /**
   * Habilita o chevron de collapse/expand no topo da sidebar (desktop apenas).
   * Sidebar consumer lê o estado via `useSidebarCollapse()` pra animar largura
   * e esconder labels. Default: `false` (consumers que não habilitam ficam
   * com sidebar sempre aberta).
   */
  collapsible?: boolean;
  /**
   * Estado controlado do collapse. Se omitido, layout gerencia internamente
   * (modo uncontrolled). Útil quando o consumer precisa reagir a outras
   * condições (ex: SettingsView auto-colapsa em "Envios de e-mail").
   */
  collapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  /**
   * A sidebar colapsa para um RAIL de ícones (`CollapsibleAside`), não para
   * zero. Fechado, o chevron RECUA da borda até o eixo desses ícones: num rail
   * de 64px, 20px de recuo põem o centro dele nos mesmos 32px do centro dos
   * ícones. Colado na borda (`right-1`) ele pararia 16px à direita deles —
   * e nenhuma largura de rail corrige isso, porque os dois se ancoram na
   * mesma borda.
   *
   * O recuo ANIMA junto da largura: é o mesmo `right`, só muda o valor. Trocar
   * de âncora (`left` ↔ `right`) seria um salto — propriedades diferentes não
   * interpolam entre si.
   */
  collapsesToRail?: boolean;
}

interface MobileSidebarContextValue {
  /** Mobile breakpoint ativo (<md). */
  isMobile: boolean;
  /** Trigger habilitado (mobileSidebar === "sheet" + isMobile). */
  enabled: boolean;
  /** Abre o Sheet. */
  open: () => void;
}

const MobileSidebarContext = createContext<MobileSidebarContextValue | null>(null);

interface SidebarCollapseContextValue {
  /** True quando o painel está colapsado (icon-only). Sempre false em mobile. */
  collapsed: boolean;
  /** Toggla o estado (no-op se a layout não for collapsible). */
  toggle: () => void;
  /** Layout pai habilitou o collapse. Sidebar consumer pode usar pra decidir UI. */
  collapsible: boolean;
}

const SidebarCollapseContext = createContext<SidebarCollapseContextValue>({
  collapsed: false,
  toggle: () => {},
  collapsible: false,
});

/**
 * Hook pra sidebar consumer ler/togglar o estado de collapse. Funciona mesmo
 * fora de uma layout collapsible (retorna `collapsed=false`, `collapsible=false`).
 */
export function useSidebarCollapse(): SidebarCollapseContextValue {
  return useContext(SidebarCollapseContext);
}

const MAIN_BASE = "flex-1 flex flex-col min-w-0 relative overflow-hidden";

export function PageSidebarLayout({
  sidebar,
  children,
  mainClassName,
  mobileSidebar = "sheet",
  collapsible = false,
  collapsed: collapsedProp,
  onCollapsedChange,
  collapsesToRail = false,
}: PageSidebarLayoutProps) {
  const isMobile = useIsMobile();
  const [mobileOpen, setMobileOpen] = useState(false);
  const showMobileSheet = isMobile && mobileSidebar === "sheet";

  // Collapse state: controlled se `collapsed` prop for passada, senão internal.
  const [internalCollapsed, setInternalCollapsed] = useState(false);
  const isControlled = collapsedProp !== undefined;
  const collapsedRaw = isControlled ? collapsedProp : internalCollapsed;
  // Em mobile nunca colapsa (sidebar vira Sheet — full-content sempre).
  const collapsed = collapsible && !isMobile && collapsedRaw;
  const showChevron = collapsible && !isMobile;

  // Não dá pra usar a forma funcional do setter aqui: no modo controlado o
  // `next` precisa ser derivado de `collapsedRaw` (prop) e notificado ao caller.
  // Por isso as três leituras entram nas deps — omitir `onCollapsedChange`
  // faria o toggle chamar um callback obsoleto.
  const toggleCollapsed = useCallback(() => {
    const next = !collapsedRaw;
    if (!isControlled) setInternalCollapsed(next);
    onCollapsedChange?.(next);
  }, [collapsedRaw, isControlled, onCollapsedChange]);

  // Setter do useState é estável: deps [].
  const openMobile = useCallback(() => setMobileOpen(true), []);

  const ctx: MobileSidebarContextValue = useMemo(
    () => ({ isMobile, enabled: showMobileSheet, open: openMobile }),
    [isMobile, showMobileSheet, openMobile],
  );

  const collapseCtx: SidebarCollapseContextValue = useMemo(
    () => ({ collapsed, toggle: toggleCollapsed, collapsible }),
    [collapsed, toggleCollapsed, collapsible],
  );

  return (
    <SidebarCollapseContext.Provider value={collapseCtx}>
      <MobileSidebarContext.Provider value={ctx}>
        <div className="flex w-full flex-1 max-w-[1080px] mx-auto min-h-0">
          {!isMobile && (
            // `flex`: necessário pra <aside> interna esticar até a altura
            // do container (stretch padrão de flex children) — sem isso a
            // border-r do aside corta na altura do conteúdo, não da página.
            // min-w garante que o chevron sempre tenha espaço pra aparecer,
            // mesmo quando o sidebar interno colapsa pra w-0 (ex: SidebarShell).
            // Pra sidebars que colapsam pra rail (w-12 do SettingsAside), o
            // min-w é dominado pela largura natural do sidebar.
            <div className={cn("relative shrink-0 flex", showChevron && "min-w-[28px]")}>
              {sidebar}
              {showChevron && (
                <button
                  type="button"
                  onClick={toggleCollapsed}
                  aria-label={collapsed ? "Expandir painel" : "Recolher painel"}
                  aria-expanded={!collapsed}
                  // top-8: a MESMA linha do rótulo do grupo da sidebar (que
                  // abre com `pt-8`) e do <h1> do PageHeader.
                  className={cn(
                    "absolute top-8 z-10 flex size-6 items-center justify-center rounded-md text-muted-foreground/60 hover:bg-accent/10 hover:text-accent-foreground",
                    // Duas velocidades: o recuo acompanha a largura do painel
                    // (500ms), a cor responde ao ponteiro na hora. Um
                    // `transition-*` do Tailwind sobrescreveria o outro.
                    "[transition:right_500ms_ease-in-out,color_150ms,background-color_150ms]",
                    // Sempre ancorado na direita — o que muda é o RECUO, e ele
                    // interpola. Ver `collapsesToRail` para a conta dos 20px.
                    collapsesToRail && collapsed ? "right-5" : "right-1",
                  )}
                >
                  {collapsed ? <ChevronRight className="size-3.5" /> : <ChevronLeft className="size-3.5" />}
                </button>
              )}
            </div>
          )}
          {showMobileSheet && (
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              {/* DS Sheet já não renderiza close button por padrão (comentado em
                  apps/web/packages/aira-ui/src/components/sheet.tsx:91-94). [&>button]:hidden
                  permanece como salvaguarda contra possíveis filhos diretos
                  <button> em sidebars custom; remover quando DS expor API formal
                  (closeButton={false}). */}
              <SheetContent
                side="left"
                className="w-[280px] p-0 [&>button]:hidden"
                aria-describedby={undefined}
              >
                {/* a11y: Radix Sheet exige Title; o sidebar caller renderiza
                    seu próprio header visual, então mantemos o Title em sr-only. */}
                <VisuallyHidden asChild>
                  <SheetTitle>Painel lateral</SheetTitle>
                </VisuallyHidden>
                <VisuallyHidden asChild>
                  <SheetDescription>
                    Navegação contextual da página em viewport mobile.
                  </SheetDescription>
                </VisuallyHidden>
                {sidebar}
              </SheetContent>
            </Sheet>
          )}
          <main className={cn(MAIN_BASE, mainClassName ?? "bg-background")}>
            {children}
          </main>
        </div>
      </MobileSidebarContext.Provider>
    </SidebarCollapseContext.Provider>
  );
}

/**
 * Trigger inline pra abrir o Sheet em mobile. Renderiza `null` em desktop
 * ou quando `mobileSidebar="hidden"`. Cada caller posiciona no seu próprio
 * fluxo (tipicamente antes do PageHeader) — evita o overlap que o trigger
 * absolute causava com o título.
 *
 * Touch target 36px (size-9). aria-label PT-BR. Sem classes de posicionamento
 * por padrão — composer aplica via `className` (ex.: "mb-3" pra separar do
 * próximo bloco).
 */
export function MobileSidebarTrigger({ className }: { className?: string }) {
  const ctx = useContext(MobileSidebarContext);
  if (!ctx?.enabled) return null;
  return (
    <button
      type="button"
      onClick={ctx.open}
      className={cn(
        "flex items-center justify-center size-9 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors",
        className,
      )}
      aria-label="Abrir painel lateral"
    >
      <PanelLeft className="size-4" />
    </button>
  );
}
