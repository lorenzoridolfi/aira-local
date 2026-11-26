/**
 * SourceItem — Variante simplificada de SourceListItem para o modelo RAG atual.
 * O usuário apenas adiciona/remove fontes da Base de conhecimento (sem toggle ativo/inativo).
 * - Ícone à esquerda é estático (sem troca para MoreVertical no hover)
 * - Sem checkbox em default
 * - No hover, exibe CircleX; ao clicar, chama onRemove(id)
 * - Prop opcional `isSelected` suporta cenários de picker (ArtifactPicker)
 */

import {
  CircleX,
  FileText,
  FileSpreadsheet,
  FileImage,
  MessageCircleMore,
  Sparkles,
  Link as LinkIcon,
  Loader2,
  Clock,
  CheckCircle2,
  AlertCircle,
  RotateCw,
} from "lucide-react";
import { Button } from "@aira/ui/components/button";
import { cn } from "@/lib/utils";
import type { IndexingStatus } from "../hooks/use-knowledge-uploads";

export type SourceType =
  | "pdf"
  | "doc"
  | "excel"
  | "image"
  | "zap"
  | "sparkles"
  | "website"
  | "article"
  | "file"
  | "report"
  | "md";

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

interface SourceItemProps {
  id: string | number;
  title: string;
  type: SourceType;
  size?: string;
  showSize?: boolean;
  isUploading?: boolean;
  isPromoted?: boolean;
  /** Estado visual para cenários de picker (ex.: ArtifactPicker). */
  isSelected?: boolean;
  indexingStatus?: IndexingStatus;
  /** Por que a indexação falhou; sem ela, o item só diz que falhou. */
  indexError?: string;
  onClick?: () => void;
  onDoubleClick?: () => void;
  onRemove?: (id: string | number) => void;
  onRetryIndexing?: (id: string | number) => void;
}

export function SourceItem({
  id,
  title,
  type,
  size = "",
  showSize = true,
  isUploading = false,
  isPromoted = false,
  isSelected = false,
  indexingStatus,
  indexError,
  onClick,
  onDoubleClick,
  onRemove,
  onRetryIndexing,
}: SourceItemProps) {
  const getIcon = () => {
    if (isUploading) {
      return <Loader2 className="h-4 w-4 text-primary animate-spin" />;
    }
    const iconClass =
      type === "sparkles" ? "h-4 w-4 text-primary" : "h-4 w-4 text-muted-foreground";
    switch (type) {
      case "excel":
        return <FileSpreadsheet className={iconClass} />;
      case "image":
        return <FileImage className={iconClass} />;
      case "zap":
        return <MessageCircleMore className={iconClass} />;
      case "sparkles":
        return <Sparkles className={iconClass} />;
      default:
        return <FileText className={iconClass} />;
    }
  };

  const handleRemove = (e: React.MouseEvent) => {
    e.stopPropagation();
    onRemove?.(id);
  };

  const handleRetry = (e: React.MouseEvent) => {
    e.stopPropagation();
    onRetryIndexing?.(id);
  };

  const renderIndexingBadge = () => {
    if (!indexingStatus || indexingStatus === "INDEXED") return null;

    switch (indexingStatus) {
      case "PENDING":
        return (
          <span className="inline-flex items-center gap-1 text-[10px] text-amber-600">
            <Clock className="h-3 w-3" />
            Aguardando...
          </span>
        );
      case "PROCESSING":
        return (
          <span className="inline-flex items-center gap-1 text-[10px] text-primary">
            <Loader2 className="h-3 w-3 animate-spin" />
            Indexando...
          </span>
        );
      case "FAILED":
        return (
          <span
            className="inline-flex min-w-0 items-center gap-1 text-[10px] text-destructive"
            title={indexError}
          >
            <AlertCircle className="h-3 w-3 shrink-0" />
            <span className="truncate">{indexError || "Falhou"}</span>
          </span>
        );
      default:
        return null;
    }
  };

  return (
    <div
      className={cn(
        "group w-full flex items-center px-4 py-3 transition-colors overflow-hidden",
        onClick && "cursor-pointer",
        isSelected ? "bg-accent/10" : "hover:bg-accent/5"
      )}
      // O contêiner NÃO é focável: ele aninha botões de ação (remover, reindexar),
      // e um widget `button` não pode conter controles — seria ARIA inválido, além de
      // violar o S6845 (tabIndex em elemento não-interativo). Quem recebe foco e
      // teclado é o <button> de ícone+nome abaixo, que cobre a área clicável.
    >
      {/* Ícone + nome: a ação primária do item. É um <button> real, então Enter e
          Espaço já funcionam sem onKeyDown manual. As margens negativas fazem ele
          cobrir o padding do contêiner, preservando o alvo de clique original. */}
      <button
        type="button"
        disabled={!onClick}
        onClick={onClick}
        onDoubleClick={onDoubleClick}
        className={cn(
          "flex flex-1 min-w-0 items-center text-left appearance-none bg-transparent border-0",
          "-my-3 -mx-4 px-4 py-3",
          onClick ? "cursor-pointer" : "cursor-default"
        )}
      >
        {/* Ícone (estático — sem troca no hover) */}
        <div className="shrink-0 mr-3 flex items-center justify-center h-8 w-8">
          {getIcon()}
        </div>

        <div className="flex-1 min-w-0 overflow-hidden">
          <div className="flex flex-col min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-sm text-foreground truncate min-w-0">{title}</span>
              {isPromoted && (
                <LinkIcon
                  className="h-3 w-3 text-primary shrink-0"
                  aria-label="Promovido para Fontes"
                />
              )}
              {indexingStatus === "INDEXED" && (
                <CheckCircle2
                  className="h-3 w-3 text-emerald-500 shrink-0"
                  aria-label="Indexado"
                />
              )}
            </div>
            <div className="flex items-center gap-2">
              {showSize && (
                <span className="text-[10px] text-muted-foreground truncate">
                  {TYPE_LABEL[type]}
                  {size ? ` · ${size}` : ""}
                </span>
              )}
              {renderIndexingBadge()}
            </div>
          </div>
        </div>
      </button>

      {/* Ação de retry (quando falhou) */}
      {indexingStatus === "FAILED" && onRetryIndexing && (
        <div className="flex items-center shrink-0 ml-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Tentar indexar novamente"
            onClick={handleRetry}
            className="h-7 w-7 text-destructive hover:bg-destructive/10"
          >
            <RotateCw className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}

      {/* Ação de remover (aparece no hover) */}
      {onRemove && (
        <div className="flex items-center shrink-0 ml-4">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Remover da base de conhecimento"
            onClick={handleRemove}
            className="h-8 w-8 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity hover:bg-destructive/10 hover:text-destructive"
          >
            <CircleX className="h-4 w-4" />
          </Button>
        </div>
      )}
    </div>
  );
}
