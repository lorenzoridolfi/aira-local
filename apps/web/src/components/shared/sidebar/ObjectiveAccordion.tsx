import { LandPlot } from "lucide-react";
import { SidebarAccordionItem } from "./SidebarAccordionItem";
import { SidebarSection } from "./SidebarSection";

interface ObjectiveAccordionProps {
  value?: string;
  /** Tema da pesquisa (template). Omitir para esconder a seção. */
  template?: string;
  /** Texto do objetivo (pode ser por grupo em /audience, único em /research). */
  objetivo?: string;
  /** Texto exibido quando o objetivo estiver vazio. */
  emptyObjetivoLabel?: string;
  contextFileNames?: string[];
  /** Label do trigger. Default "Objetivo". */
  label?: string;
}

/**
 * Accordion "Objetivo" reutilizável. Exibe Tema (template), Objetivo e
 * Contexto (arquivos). Usado em /research e /audience; aceita conteúdo
 * reativo a grupo selecionado (consumer fornece o `objetivo` do grupo ativo).
 */
export function ObjectiveAccordion({
  value = "objetivo",
  template,
  objetivo,
  emptyObjetivoLabel,
  contextFileNames = [],
  label = "Objetivo",
}: ObjectiveAccordionProps) {
  return (
    <SidebarAccordionItem value={value} icon={LandPlot} label={label}>
      <div className="flex flex-col gap-3">
        {template && <SidebarSection label="Tema">{template}</SidebarSection>}
        <SidebarSection label="Objetivo">
          {objetivo?.trim() ? (
            <p className="text-xs text-foreground/80 leading-relaxed">{objetivo}</p>
          ) : (
            <p className="text-xs text-muted-foreground/70 italic leading-relaxed">
              {emptyObjetivoLabel ?? "Sem objetivo definido."}
            </p>
          )}
        </SidebarSection>
        {contextFileNames.length > 0 && (
          <SidebarSection label="Contexto">
            <div className="flex flex-col gap-1">
              {contextFileNames.map((name) => (
                <p key={name} className="text-xs text-foreground/80 leading-relaxed truncate">
                  {name}
                </p>
              ))}
            </div>
          </SidebarSection>
        )}
      </div>
    </SidebarAccordionItem>
  );
}
