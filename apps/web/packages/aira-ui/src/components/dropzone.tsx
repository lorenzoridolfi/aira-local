"use client";

import { useState, useRef, useCallback } from "react";
import { Upload, File, X } from "lucide-react";
import { cn } from "../lib/utils";
import { Button } from "./button";

interface DropzoneProps {
  onFilesChange?: (files: File[]) => void;
  accept?: string;
  multiple?: boolean;
  maxFiles?: number;
  size?: "xs" | "sm" | "default";
  className?: string;
}

function Dropzone({
  onFilesChange,
  accept,
  multiple = true,
  maxFiles = 5,
  size = "default",
  className,
}: DropzoneProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFiles = useCallback(
    (incoming: FileList | null) => {
      if (!incoming) return;
      const next = [...files, ...Array.from(incoming)].slice(0, maxFiles);
      setFiles(next);
      onFilesChange?.(next);
    },
    [files, maxFiles, onFilesChange]
  );

  const removeFile = (index: number) => {
    const next = files.filter((_, i) => i !== index);
    setFiles(next);
    onFilesChange?.(next);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    handleFiles(e.dataTransfer.files);
  };

  return (
    <div className={cn("flex flex-col gap-4", className)}>
      <div
        onClick={() => inputRef.current?.click()}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          "relative flex flex-col items-center justify-center rounded-lg border-2 border-dashed text-center cursor-pointer transition-colors",
          size === "xs" && "gap-1.5 px-4 py-4",
          size === "sm" && "gap-2 px-5 py-6",
          size === "default" && "gap-3 px-6 py-12",
          isDragging
            ? "border-primary bg-primary/5"
            : "border-muted-foreground/25 hover:border-primary/50 hover:bg-muted/50"
        )}
      >
        <div className={cn(
          "flex items-center justify-center rounded-full bg-muted",
          size === "xs" ? "h-8 w-8" : "h-12 w-12"
        )}>
          <Upload className={cn(
            "text-muted-foreground",
            size === "xs" ? "h-3.5 w-3.5" : "h-5 w-5"
          )} />
        </div>
        <div className={cn("flex flex-col", size === "xs" ? "gap-0" : "gap-1")}>
          <p className={cn(
            "font-medium text-foreground",
            size === "xs" ? "text-xs" : "text-sm"
          )}>
            Arraste arquivos aqui ou clique para selecionar
          </p>
          <p className={cn(
            "text-muted-foreground",
            size === "xs" ? "text-[11px]" : "text-xs"
          )}>
            Formatos aceitos: PDF, CSV, XLSX, JSON
          </p>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept={accept ?? ".pdf,.csv,.xlsx,.json"}
          multiple={multiple}
          onChange={(e) => handleFiles(e.target.files)}
          className="hidden"
        />
      </div>

      {files.length > 0 && (
        <div className="flex flex-col gap-2">
          {files.map((file, i) => (
            <div
              key={`${file.name}-${i}`}
              className="flex items-center gap-3 rounded-md border bg-muted/30 px-3 py-2"
            >
              <File className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span className="flex-1 truncate text-sm text-foreground">
                {file.name}
              </span>
              <span className="text-xs text-muted-foreground">
                {(file.size / 1024).toFixed(0)} KB
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  removeFile(i);
                }}
                className="text-muted-foreground hover:text-destructive transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export { Dropzone };
