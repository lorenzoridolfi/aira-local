/**
 * SourceProjectGroup — agrupa anexos de um projeto de Space (ex.: MJV) num
 * accordion na Base de conhecimento.
 *
 * Dois modos:
 * - **Tenant (default)**: read-only. Lock icon, subtitle "X anexos · somente
 *   consulta", itens sem delete. Serve apenas como contexto de consulta.
 * - **Editable (mjv-admin)**: ShieldCheck icon com tooltip explicativo, pill
 *   "Editável · tenants veem como leitura", itens com hover delete. Admin-MJV
 *   gerencia a base RAG canônica do projeto.
 */

import { Lock, ShieldCheck } from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@aira/ui/components/accordion";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@aira/ui/components/tooltip";
import { SourceItem, type SourceType } from "./SourceItem";

export interface LockedSource {
  id: string;
  title: string;
  type: SourceType;
  size: string;
}

interface SourceProjectGroupProps {
  title: string;
  items: LockedSource[];
  /** Abre o accordion por padrão. */
  defaultOpen?: boolean;
  /** Clique em um item abre o visualizador. Delete segue bloqueado. */
  onOpenArtifact?: (item: LockedSource) => void;
  /**
   * Modo editável (mjv-admin). Quando true: itens podem ser removidos,
   * subtitle vira pill "Editável...", ícone do header sinaliza autoria.
   */
  editable?: boolean;
  /** Callback de remoção (só usado em modo editable). */
  onRemoveItem?: (id: string) => void;
}

export function SourceProjectGroup({
  title,
  items,
  defaultOpen = true,
  onOpenArtifact,
  editable = false,
  onRemoveItem,
}: SourceProjectGroupProps) {
  const count = items.length;

  /* variant="card-muted" substitui o wrapper `rounded-lg border bg-muted/30
     overflow-hidden` — entrega o mesmo visual com 1 prop. */
  return (
    <div className="mx-4 mb-2">
      <Accordion
        type="single"
        collapsible
        size="sm"
        defaultValue={defaultOpen ? "project" : undefined}
      >
        <AccordionItem value="project" variant="card-muted">
          <AccordionTrigger>
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <div className="flex flex-col min-w-0 text-left">
                <span className="text-sm font-medium text-foreground truncate">
                  {title}
                </span>
                {editable ? (
                  <span className="mt-0.5 inline-flex w-fit items-center rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                    Editável · tenants veem como leitura
                  </span>
                ) : (
                  <span className="text-[10px] text-muted-foreground">
                    {count} {count === 1 ? "anexo" : "anexos"} · somente consulta
                  </span>
                )}
              </div>
              {editable ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="ml-auto mr-1 shrink-0">
                      {/* Ícone decorativo + texto só para leitor de tela: o
                          mesmo recado do antigo role="img"/aria-label, sem
                          fingir que um <svg> inline é uma imagem. */}
                      <ShieldCheck
                        aria-hidden="true"
                        className="size-3.5 text-primary"
                      />
                      <span className="sr-only">
                        Editável pelo administrador MJV
                      </span>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="left" className="max-w-[240px]">
                    Você está editando a base do projeto. Outros perfis veem
                    como somente leitura.
                  </TooltipContent>
                </Tooltip>
              ) : (
                <Lock
                  className="size-3 text-muted-foreground shrink-0 ml-auto mr-1"
                  aria-label="Bloqueado para remoção"
                />
              )}
            </div>
          </AccordionTrigger>
          <AccordionContent className="pt-0 pb-0 px-0 bg-background">
            <div className="border-t border-border">
              {items.length === 0 && editable ? (
                <div className="px-4 py-6 text-center">
                  <p className="text-xs text-muted-foreground">
                    Nenhuma fonte do projeto. Adicione a primeira pelo botão abaixo.
                  </p>
                </div>
              ) : (
                items.map((item) => (
                  <SourceItem
                    key={item.id}
                    id={item.id}
                    title={item.title}
                    type={item.type}
                    size={item.size}
                    onClick={onOpenArtifact ? () => onOpenArtifact(item) : undefined}
                    onRemove={editable ? (id) => onRemoveItem?.(String(id)) : undefined}
                  />
                ))
              )}
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </div>
  );
}
