import { Download } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@aira/ui/components/dropdown-menu";
import { cn } from "@/lib/utils";
import type { EntrevistaResultado, PersonaProfile } from "@/features/users/types";
import type { ReviewGroup, GroupObjective } from "@/providers/ReviewContext";
import {
  exportResearchFullPDF,
  exportResearchSintesePDF,
  exportResearchDashboardPDF,
  exportResearchResponsesPDF,
  type ResearchPDFContext,
} from "@/lib/export-research-pdf";

interface SharedProps {
  data: EntrevistaResultado;
  users: PersonaProfile[];
  reviewName?: string;
  template?: string;
  objetivo?: string;
  contextFileNames?: string[];
  groups?: ReviewGroup[];
  groupObjectives?: GroupObjective[];
}

function buildPdfContext({
  data, users, reviewName, template, objetivo, contextFileNames, groups, groupObjectives,
}: SharedProps): ResearchPDFContext {
  return {
    data,
    users,
    reviewName,
    template,
    objetivo,
    contextFileNames,
    groups: groups?.map((g) => ({ id: g.id, label: g.label })),
    groupObjectives: groupObjectives?.map((o) => ({
      groupId: o.groupId,
      objetivo: o.objetivo,
      contextFileNames: o.contextFileNames,
    })),
  };
}

/* ── Download dropdown ──
   variant="header"   → Button ghost size sm com ícone + texto "Baixar" (PageHeader actions, md+)
   variant="topbar"   → botão só com ícone (slot do topbar do AppLayout em mobile)
*/

interface DownloadDropdownProps extends SharedProps {
  variant?: "header" | "topbar";
  className?: string;
}

export function ResearchDownloadDropdown({
  variant = "header",
  className,
  ...props
}: DownloadDropdownProps) {
  const pdfContext = buildPdfContext(props);
  const isTopbar = variant === "topbar";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {isTopbar ? (
          <button
            type="button"
            aria-label="Baixar"
            className={cn(
              "flex items-center justify-center size-9 shrink-0 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors",
              className,
            )}
          >
            <Download className="size-4" />
          </button>
        ) : (
          <Button variant="ghost" size="sm" className={className}>
            <Download className="h-4 w-4" />
            Baixar
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" size="xs" className="w-52">
        <DropdownMenuItem onClick={() => exportResearchFullPDF(pdfContext)}>
          Baixar tudo
        </DropdownMenuItem>
        <DropdownMenuSeparator className="my-1 bg-border/50" />
        <DropdownMenuLabel className="text-[11px] font-medium text-muted-foreground">
          Somente
        </DropdownMenuLabel>
        <DropdownMenuItem onClick={() => exportResearchSintesePDF(pdfContext)}>
          Síntese
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => exportResearchDashboardPDF(pdfContext)}>
          Dados da amostra
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => exportResearchResponsesPDF(pdfContext)}>
          Respostas individuais
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/* ── Composed (uso direto no PageHeader) — só as opções de download ── */

export function ResearchHeaderActions(props: SharedProps) {
  return <ResearchDownloadDropdown {...props} />;
}
