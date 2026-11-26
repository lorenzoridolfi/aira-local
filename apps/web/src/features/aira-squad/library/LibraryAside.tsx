import { Fragment } from "react";
import { cn } from "@/lib/utils";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@aira/ui/components/tooltip";
import { useSidebarCollapse } from "@/layouts/PageSidebarLayout";
import { GLOSSARY } from "@/lib/ui/glossary";
import { LIBRARY_TABS, type LibraryTab, type LibraryTabDef } from "./library-nav";

interface LibraryAsideProps {
  /** null = home (nenhuma seção selecionada). */
  activeTab: LibraryTab | null;
  onSelectTab: (tab: LibraryTab) => void;
  /** Seções listadas. Omitida = todas. O perfil demo-febraban passa a lista sem
      Sessões, que lá é item da sidebar primária. */
  tabs?: LibraryTabDef[];
  /** Volta para a home da biblioteca. Ausente = o rótulo do grupo vira texto
      inerte (o perfil demo-febraban não tem home: a rota-base dele é Squads). */
  onHome?: () => void;
}

/**
 * Sidebar da biblioteca do Squads — mesma anatomia do SettingsAside
 * (largura animada no collapse, label de grupo, tabs verticais).
 *
 * O label de grupo é o botão de volta para a home: a home não é uma seção, então
 * não ganha item próprio na lista. Sem `onHome` ele é só o rótulo.
 *
 * Alvo de toque (h-10, ícone size-5) portado do aira-demo-febraban: o demo roda
 * em hardware de totem, onde o alvo padrão é pequeno — e a decisão foi valer
 * para todos os perfis, não só o demo (spec `biblioteca-ui-do-febraban`, D-03).
 *
 * ⚠️ O item ativo é destacado SÓ pela cor. Trocar também o peso da fonte
 * (`font-medium`, como era aqui) faz a linha mudar de largura ao ativar e
 * desloca os vizinhos — no rail colapsado o deslocamento é visível.
 *
 * Colapso (chevron do PageSidebarLayout): largura INTERNA fixa (w-[200px]) +
 * `overflow-hidden` no <aside>. Ao colapsar o conteúdo NÃO reflui — o rail só
 * recorta, e o ícone fica na mesma posição (x e y) nos dois estados.
 */
/** Rótulo do grupo — compartilhado pelas duas formas (botão de home e texto). */
const GROUP_LABEL_CLASS =
  "mb-1 px-2 text-[10px] font-medium tracking-wide text-muted-foreground/60 transition-opacity duration-200";

export function LibraryAside({
  activeTab,
  onSelectTab,
  tabs = LIBRARY_TABS,
  onHome,
}: LibraryAsideProps) {
  const { collapsed } = useSidebarCollapse();

  return (
    <aside
      aria-label={collapsed ? "Painel lateral colapsado" : GLOSSARY.AI_SQUADS}
      className={cn(
        "shrink-0 flex flex-col overflow-hidden border-r border-border bg-transparent transition-[width] duration-200 ease-in-out",
        collapsed ? "w-12" : "w-[200px]",
      )}
    >
      <ScrollArea className="w-[200px] flex-1 shrink-0">
        {/* pt-14 (56px) começa abaixo do chevron de collapse do PageSidebarLayout
            (top-8 + size-6). */}
        <div className="flex flex-col gap-1 p-4 pt-14">
          {/* Rótulo do grupo. Com `onHome` é o botão de volta para a home; sem
              ele (perfil demo-febraban) é texto — um <button> sem ação seria
              foco morto na navegação por teclado. */}
          {onHome ? (
            <button
              type="button"
              onClick={onHome}
              aria-label={`Voltar para a home de ${GLOSSARY.AI_SQUADS}`}
              className={cn(GROUP_LABEL_CLASS, "rounded text-left hover:text-muted-foreground", collapsed ? "opacity-0" : "opacity-100")}
              aria-hidden={collapsed}
            >
              {GLOSSARY.AI_SQUADS}
            </button>
          ) : (
            <span
              className={cn(GROUP_LABEL_CLASS, collapsed ? "opacity-0" : "opacity-100")}
              aria-hidden={collapsed}
            >
              {GLOSSARY.AI_SQUADS}
            </span>
          )}

          {tabs.map((tab) => {
            const button = (
              <button
                type="button"
                onClick={() => onSelectTab(tab.id)}
                aria-current={activeTab === tab.id ? "page" : undefined}
                aria-label={tab.label}
                className={cn(
                  "flex h-10 items-center gap-2.5 rounded-md px-2 text-sm outline-none transition-colors",
                  "hover:bg-accent/10 hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                  // Colapsado: encolhe pro tamanho do ícone (self-start) pra o
                  // tooltip ancorar junto ao rail, não na borda da largura interna.
                  collapsed && "self-start",
                  // Ativo: só a cor. Ver a nota de peso da fonte no cabeçalho.
                  activeTab === tab.id
                    ? "text-accent-foreground"
                    : "text-secondary-foreground/70",
                )}
              >
                <tab.icon className="size-5 shrink-0" />
                {!collapsed && <span>{tab.label}</span>}
              </button>
            );

            // Colapsado: só o ícone aparece — o label vai pro tooltip lateral.
            return collapsed ? (
              <Tooltip key={tab.id}>
                <TooltipTrigger asChild>{button}</TooltipTrigger>
                <TooltipContent side="right">{tab.label}</TooltipContent>
              </Tooltip>
            ) : (
              <Fragment key={tab.id}>{button}</Fragment>
            );
          })}
        </div>
      </ScrollArea>
    </aside>
  );
}
