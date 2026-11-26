import { useState, type ReactNode } from "react";
import { EllipsisVertical, Edit3, Trash2 } from "lucide-react";
import { Card, CardTitle } from "@aira/ui/components/card";
import { Badge } from "@aira/ui/components/badge";
import { Button } from "@aira/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@aira/ui/components/dropdown-menu";
import {
  ResponsiveAlertDialog,
  ResponsiveAlertDialogAction,
  ResponsiveAlertDialogCancel,
  ResponsiveAlertDialogContent,
  ResponsiveAlertDialogDescription,
  ResponsiveAlertDialogFooter,
  ResponsiveAlertDialogHeader,
  ResponsiveAlertDialogTitle,
} from "@/components/shared/responsive-modal";
import { cn } from "@/lib/utils";
import { AssociateClientsSubmenu } from "./AssociateClientsSubmenu";

export function MjvLogo({ className }: { className?: string }) {
  return (
    <svg width="177" height="68" viewBox="0 0 177 68" fill="none" xmlns="http://www.w3.org/2000/svg" aria-label="MJV" className={className}>
      <path d="M39.1903 38.0236L39.2157 37.9029L46.5982 66.5046H29.3997L19.6102 28.5063V66.5046H0V0.0253604H29.3997L39.1903 38.0236Z" fill="currentColor"/>
      <path d="M78.3794 66.5046H58.7981L58.7715 28.5063L49.7611 63.5615L41.1721 30.3081L48.9821 0.0253604H78.3794V66.5046Z" fill="currentColor"/>
      <path d="M121.539 26.7057V38.997C121.539 49.0262 119.13 56.2085 114.185 60.9301C109.64 65.2385 103.16 67.333 94.3231 67.333C90.2826 67.333 85.31 67.0407 82.2983 66.4804V49.4153C84.0299 49.9755 88.1745 51.3148 92.6432 51.3149C95.8294 51.3145 97.9636 50.1212 99.37 48.5881C101.053 46.7394 101.879 43.5251 101.88 38.8038V0H113.605L121.539 26.7057Z" fill="currentColor"/>
      <path d="M146.944 38.0236L156.737 0H176.344L156.737 66.4804H137.152L117.572 0H137.152L146.944 38.0236Z" fill="currentColor"/>
    </svg>
  );
}

interface SpaceCardMjvProps {
  name: string;
  timeAgo?: string;
  onClick?: () => void;
  className?: string;
  /** Ícone customizado; se omitido, exibe o logo MJV. */
  icon?: ReactNode;
  /** Rótulo de associação a clientes (ex.: "Geral"). */
  audience?: string;
  /** Abre o modal de edição. Quando presente (ou onDelete), renderiza o menu ⋮. */
  onEdit?: () => void;
  /** Apaga o espaço (abre confirmação). */
  onDelete?: () => void;
  /** Associação atual + clientes, para o submenu "Associar a clientes". */
  tenantIds?: string[];
  allClients?: boolean;
  tenants?: { id: string; name: string }[];
  onToggleAllClients?: () => void;
  onToggleClient?: (id: string) => void;
}

export function SpaceCardMjv({
  name,
  timeAgo,
  onClick,
  className,
  icon,
  audience,
  onEdit,
  onDelete,
  tenantIds,
  allClients,
  tenants,
  onToggleAllClients,
  onToggleClient,
}: SpaceCardMjvProps) {
  const [isDeleteAlertOpen, setIsDeleteAlertOpen] = useState(false);
  const hasMenu = !!onEdit || !!onDelete;

  return (
    <>
    <Card
      onClick={onClick}
      className={cn(
        "relative flex flex-col items-start h-full overflow-hidden group cursor-pointer border-border bg-card transition-all duration-300 hover:bg-accent/10 hover:border-primary/50 gap-0 p-4 pt-6",
        className
      )}
    >
      {/* Menu ⋮ */}
      {hasMenu && (
        <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity duration-200 z-10">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Mais opcoes"
                className="h-7 w-7 text-muted-foreground hover:bg-accent/20 hover:text-foreground"
                onClick={(e) => e.stopPropagation()}
              >
                <EllipsisVertical className="w-3.5 h-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent size="xs" className="w-48 rounded-md" align="end">
              {onEdit && (
                <DropdownMenuItem onClick={(e) => { e.stopPropagation(); onEdit(); }} className="cursor-pointer">
                  <Edit3 className="mr-2 h-4 w-4" />
                  <span>Editar</span>
                </DropdownMenuItem>
              )}
              {tenants && onToggleClient && onToggleAllClients && (
                <AssociateClientsSubmenu
                  tenantIds={tenantIds ?? []}
                  allClients={allClients ?? false}
                  tenants={tenants}
                  onToggleAll={onToggleAllClients}
                  onToggleClient={onToggleClient}
                />
              )}
              {onDelete && (
                <DropdownMenuItem
                  onClick={(e) => { e.stopPropagation(); setIsDeleteAlertOpen(true); }}
                  className="text-destructive focus:text-destructive cursor-pointer"
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  <span>Apagar</span>
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}

      {/* Icon — container matches WorkspaceCard icon (size-12 mb-3) */}
      <div className="size-12 mb-3 flex items-center justify-center">
        {icon ?? (
          <MjvLogo className="h-5 w-auto text-foreground opacity-80 group-hover:opacity-100 transition-opacity" />
        )}
      </div>

      {/* Title */}
      <CardTitle size="sm" lines={2}>{name}</CardTitle>

      {/* Rodapé: data (esq.) + associação (dir.) */}
      <div className="mt-auto pt-2 w-full flex items-center justify-between gap-2">
        <span className="text-[10px] text-muted-foreground truncate">
          {timeAgo}
        </span>
        {audience && (
          <Badge variant="default" size="2xs" className="shrink-0">
            {audience}
          </Badge>
        )}
      </div>
    </Card>

    {/* Confirmação de exclusão */}
    <ResponsiveAlertDialog open={isDeleteAlertOpen} onOpenChange={setIsDeleteAlertOpen}>
      <ResponsiveAlertDialogContent mobileClassName="px-4">
        <ResponsiveAlertDialogHeader>
          <ResponsiveAlertDialogTitle>Apagar espaco?</ResponsiveAlertDialogTitle>
          <ResponsiveAlertDialogDescription>
            Esta acao vai remover permanentemente o espaco <strong>{name}</strong> e todo o historico de chat.
          </ResponsiveAlertDialogDescription>
        </ResponsiveAlertDialogHeader>
        <ResponsiveAlertDialogFooter>
          <ResponsiveAlertDialogCancel>Cancelar</ResponsiveAlertDialogCancel>
          <ResponsiveAlertDialogAction
            onClick={() => {
              onDelete?.();
              setIsDeleteAlertOpen(false);
            }}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            Sim, apagar
          </ResponsiveAlertDialogAction>
        </ResponsiveAlertDialogFooter>
      </ResponsiveAlertDialogContent>
    </ResponsiveAlertDialog>
    </>
  );
}
