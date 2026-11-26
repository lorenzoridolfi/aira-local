import { useState } from "react";
import { Trash2, EllipsisVertical, Edit3 } from "lucide-react";
import { WORKSPACE_ICONS } from "./workspace-icons";
import { Card, CardTitle } from "@aira/ui/components/card";
import { Button } from "@aira/ui/components/button";
import { Badge } from "@aira/ui/components/badge";
import { describeAudience } from "../lib/filter-workspaces";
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
import type { Workspace } from "../types";

interface WorkspaceCardProps {
  workspace: Workspace;
  onClick?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  timeAgo?: string;
  className?: string;
  /** Lista de clientes para o submenu "Associar a clientes". */
  tenants?: { id: string; name: string }[];
  onToggleAllClients?: () => void;
  onToggleClient?: (id: string) => void;
}

export function WorkspaceCard({
  workspace,
  onClick,
  onEdit,
  onDelete,
  timeAgo,
  className,
  tenants,
  onToggleAllClients,
  onToggleClient,
}: WorkspaceCardProps) {
  const [isDeleteAlertOpen, setIsDeleteAlertOpen] = useState(false);

  const handleDeleteClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsDeleteAlertOpen(true);
  };

  const Icon = WORKSPACE_ICONS[workspace.icon || "Box"] || WORKSPACE_ICONS.Box;

  return (
    <>
      <Card
        onClick={onClick}
        className={cn(
          "relative flex flex-col items-start h-full overflow-hidden group cursor-pointer border-border bg-card transition-all duration-300 hover:bg-accent/10 hover:border-primary/50 gap-0 p-4 pt-6",
          className
        )}
      >
        {/* More menu */}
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
              <DropdownMenuItem onClick={(e) => { e.stopPropagation(); onEdit?.(); }} className="cursor-pointer">
                <Edit3 className="mr-2 h-4 w-4" />
                <span>Editar</span>
              </DropdownMenuItem>
              {tenants && onToggleClient && onToggleAllClients && (
                <AssociateClientsSubmenu
                  tenantIds={workspace.tenantIds ?? []}
                  allClients={workspace.allClients ?? false}
                  tenants={tenants}
                  onToggleAll={onToggleAllClients}
                  onToggleClient={onToggleClient}
                />
              )}
              <DropdownMenuItem onClick={handleDeleteClick} className="text-destructive focus:text-destructive cursor-pointer">
                <Trash2 className="mr-2 h-4 w-4" />
                <span>Apagar</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* Icon */}
        <Icon
          className="size-12 fill-none mb-3"
          strokeWidth={1.5}
          style={{ color: `${workspace.color || "#6366f1"}80` }}
        />

        {/* Title */}
        <CardTitle size="sm" lines={2}>{workspace.name}</CardTitle>

        {/* Rodapé: data (esq.) + associação (dir.) */}
        <div className="mt-auto pt-2 w-full flex items-center justify-between gap-2">
          <span className="text-[10px] text-muted-foreground truncate">
            {timeAgo}
          </span>
          <Badge variant="default" size="2xs" className="shrink-0">
            {describeAudience(workspace)}
          </Badge>
        </div>
      </Card>

      {/* Delete confirmation */}
      <ResponsiveAlertDialog open={isDeleteAlertOpen} onOpenChange={setIsDeleteAlertOpen}>
        <ResponsiveAlertDialogContent mobileClassName="px-4">
          <ResponsiveAlertDialogHeader>
            <ResponsiveAlertDialogTitle>Apagar espaco?</ResponsiveAlertDialogTitle>
            <ResponsiveAlertDialogDescription>
              Esta acao vai remover permanentemente o espaco <strong>{workspace.name}</strong> e todo o historico de chat.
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
