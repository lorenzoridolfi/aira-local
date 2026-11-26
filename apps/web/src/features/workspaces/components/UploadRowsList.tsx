import { AnimatePresence, motion } from "motion/react";
import {
  X,
  Loader2,
  AlertCircle,
  CheckCircle2,
  RotateCcw,
} from "lucide-react";
import { Progress } from "@aira/ui/components/progress";

export interface UploadRow {
  id: string;
  file: File;
  name: string;
  progress: number;
  status: "uploading" | "done" | "error";
}

interface UploadRowsListProps {
  rows: UploadRow[];
  onRetry: (id: string) => void;
  onDismiss: (id: string) => void;
}

export function UploadRowsList({ rows, onRetry, onDismiss }: UploadRowsListProps) {
  if (rows.length === 0) return null;

  return (
    <div // NOSONAR
      // Live region que anuncia o progresso de uma lista de uploads (com
      // botões de retry/dismiss por linha) — não é o resultado de um cálculo
      // de formulário, então <output> (a sugestão do S6819) não se aplica.
      className="px-4 pb-3 flex flex-col gap-2"
      role="status"
      aria-live="polite"
      aria-label="Envios em andamento"
    >
      <AnimatePresence initial={false}>
        {rows.map((row) => {
          const errorId = `upload-error-${row.id}`;
          return (
            <motion.div
              key={row.id}
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              className="rounded-md border border-border bg-muted/20 px-3 py-2 flex flex-col gap-1.5"
            >
              <div className="flex items-center gap-2 min-w-0">
                {row.status === "uploading" && (
                  <Loader2
                    className="size-3.5 shrink-0 text-primary animate-spin"
                    aria-hidden="true"
                  />
                )}
                {row.status === "done" && (
                  <CheckCircle2
                    className="size-3.5 shrink-0 text-success"
                    aria-hidden="true"
                  />
                )}
                {row.status === "error" && (
                  <AlertCircle
                    className="size-3.5 shrink-0 text-destructive"
                    aria-hidden="true"
                  />
                )}
                <span className="text-xs text-foreground truncate flex-1 min-w-0">
                  {row.name}
                </span>
                {row.status === "error" && (
                  <>
                    <button
                      type="button"
                      onClick={() => onRetry(row.id)}
                      className="text-[11px] text-primary hover:underline inline-flex items-center gap-1"
                      aria-label={`Tentar enviar ${row.name} novamente`}
                      aria-describedby={errorId}
                    >
                      <RotateCcw className="size-3" aria-hidden="true" />
                      Tentar de novo
                    </button>
                    <button
                      type="button"
                      onClick={() => onDismiss(row.id)}
                      className="text-muted-foreground hover:text-foreground"
                      aria-label={`Descartar ${row.name}`}
                    >
                      <X className="size-3" aria-hidden="true" />
                    </button>
                  </>
                )}
              </div>
              {row.status !== "error" && (
                <Progress
                  value={row.status === "done" ? 100 : row.progress}
                  className="h-1"
                  aria-label={`Progresso de ${row.name}`}
                />
              )}
              {row.status === "error" && (
                <p
                  id={errorId}
                  className="text-[11px] text-destructive"
                >
                  Não foi possível enviar este arquivo.
                </p>
              )}
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
