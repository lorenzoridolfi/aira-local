import { FileText } from "lucide-react";
import { Badge } from "@aira/ui/components/badge";
import { Card } from "@aira/ui/components/card";
import { Heading } from "@aira/ui/components/heading";
import { Skeleton } from "@aira/ui/components/skeleton";
import type { Expert, ExpertSkill } from "../types";

interface ArtifactPreviewProps {
  expert: Expert;
  skill: ExpertSkill;
  /** null = arquivo na raiz da habilidade. */
  folder: string | null;
  file: string;
}

/**
 * Preview do anexo selecionado na árvore — renderizado na área à direita.
 * Conteúdo ilustrativo (mock): o anexo real será carregado da habilidade.
 */
export function ArtifactPreview({ expert, skill, folder, file }: ArtifactPreviewProps) {
  const breadcrumb = [expert.name, skill.name, folder].filter(Boolean).join(" / ");

  return (
    <Card className="flex w-full flex-col gap-4 rounded-2xl border-border/50 p-6">
      <div className="flex flex-col gap-1">
        <p className="text-xs text-muted-foreground">{breadcrumb}</p>
        <div className="flex items-center justify-between gap-3">
          <Heading variant="h5" as="h2" className="flex items-center gap-2">
            <FileText className="size-4 shrink-0 text-muted-foreground" />
            {file}
          </Heading>
          <Badge variant="default" size="xs">
            Conteúdo ilustrativo
          </Badge>
        </div>
      </div>

      <p className="text-sm text-muted-foreground">{skill.description}</p>

      {/* Corpo mock — o anexo real será carregado sob demanda da habilidade. */}
      <div className="flex flex-col gap-2.5 rounded-lg border border-border/50 bg-muted/30 p-4">
        <Skeleton className="h-3.5 w-[88%]" />
        <Skeleton className="h-3.5 w-full" />
        <Skeleton className="h-3.5 w-[72%]" />
        <Skeleton className="h-3.5 w-[94%]" />
        <Skeleton className="h-3.5 w-[60%]" />
      </div>

      <p className="text-xs text-muted-foreground">
        Pré-visualização mock. O conteúdo deste anexo será carregado quando as
        habilidades estiverem conectadas.
      </p>
    </Card>
  );
}
