import { Download, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@aira/ui/components/button";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogTitle,
} from "@/components/shared/responsive-modal";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@aira/ui/components/tooltip";
import { ChatMarkdown } from "./ChatMarkdown";
import type { SourceType } from "./SourceItem";

const TYPE_LABEL: Record<SourceType, string> = {
  pdf: "PDF",
  doc: "DOC",
  excel: "Excel",
  image: "Imagem",
  zap: "Conversa",
  sparkles: "IA",
  website: "Website",
  article: "Artigo",
  file: "Arquivo",
  report: "Relatório",
  md: "Markdown",
};

export interface ArtifactViewerSource {
  id: string | number;
  title: string;
  type: SourceType;
  size?: string;
  signedUrl?: string;
}

interface ArtifactViewerModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  source: ArtifactViewerSource | null;
  canDelete: boolean;
  onDelete?: () => void;
}

function buildMockContent({ title, type, size }: ArtifactViewerSource): string {
  const typeLabel = TYPE_LABEL[type];
  return `# ${title}

> Preview de demonstração. O conteúdo completo do artefato será renderizado aqui quando a integração com o backend estiver disponível.

**Tipo:** ${typeLabel}${size ? `   ·   **Tamanho:** ${size}` : ""}

## Resumo

Este documento reúne os principais achados e recomendações consolidados a partir das sessões de pesquisa e análise de dados. As seções a seguir apresentam os temas centrais, quantificações relevantes e próximos passos sugeridos.

## Principais pontos

- Identificação de três perfis predominantes com necessidades distintas
- Oportunidades de diferenciação mapeadas por jornada
- Barreiras recorrentes que impactam adoção e retenção
- Recomendações priorizadas por impacto e esforço

## Detalhamento

A análise cruzada dos dados indica correlação entre percepção de valor e frequência de uso. Usuários que reconhecem benefício tangível nas primeiras semanas apresentam taxa de retenção significativamente maior.

> As citações abaixo ilustram o sentimento geral capturado nas entrevistas.

1. Atenção à clareza do onboarding como fator de engajamento inicial
2. Consistência de linguagem entre produto e comunicação
3. Feedback loops curtos para ajustes rápidos

## Próximos passos

- Validar hipóteses com amostra ampliada
- Prototipar ajustes pontuais na jornada crítica
- Monitorar métricas de ativação e permanência
`;
}


export function ArtifactViewerModal({
  open,
  onOpenChange,
  source,
  canDelete,
  onDelete,
}: ArtifactViewerModalProps) {
  if (!source) return null;

  const content = buildMockContent(source);

  const handleDownload = async () => {
    if (!source.signedUrl) {
      toast.error("Erro ao baixar arquivo");
      return;
    }
    try {
      const res = await fetch(source.signedUrl);
      if (!res.ok) throw new Error();
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = source.title;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast.success("Download iniciado");
    } catch {
      toast.error("Erro ao baixar arquivo");
    }
  };

  const handleDelete = () => {
    onDelete?.();
    onOpenChange(false);
  };

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent
        className="sm:max-w-[calc(100vw-4rem)] max-h-[85vh] md:w-[calc(100vw-20rem)] md:aspect-video md:h-auto md:max-w-none md:max-h-[calc(100vh-6rem)] p-0 gap-0 flex flex-col overflow-hidden"
        mobileClassName="max-h-[88vh] p-0 gap-0 flex flex-col"
      >
        {/* pl-* + pr-14 separados pra que `sm:px-6` não sobreescreva o
            padding-right reservado pro X do Radix (top-4 right-4). Com
            pr-14 fixo (56px), o X tem 16px de respiro depois dos action
            buttons (que ficam em pr-14). */}
        <header className="flex items-center justify-between gap-3 pl-4 sm:pl-6 pr-14 py-4 border-b border-border">
          <div className="flex flex-col min-w-0">
            <ResponsiveDialogTitle className="truncate text-sm font-semibold">
              {source.title}
            </ResponsiveDialogTitle>
            <p className="text-xs text-muted-foreground truncate">
              {TYPE_LABEL[source.type]}
              {source.size ? ` · ${source.size}` : ""}
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={handleDownload}
                  aria-label="Baixar"
                  className="h-8 w-8 text-muted-foreground hover:text-foreground"
                >
                  <Download className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Baixar</TooltipContent>
            </Tooltip>
            {canDelete && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={handleDelete}
                    aria-label="Remover da base de conhecimento"
                    className="h-8 w-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Remover</TooltipContent>
              </Tooltip>
            )}
          </div>
        </header>
        <ScrollArea className="flex-1 min-h-0">
          <div className="px-4 sm:px-6 py-5">
            <ChatMarkdown content={content} />
          </div>
        </ScrollArea>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
