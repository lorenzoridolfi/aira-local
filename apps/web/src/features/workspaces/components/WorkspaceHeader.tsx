import { Check, Layers, MessageSquare, SlidersHorizontal, Edit3 } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import { IconButton } from "@aira/ui/components/icon-button";
import { TenantSwitcher } from "@/components/shared/TenantSwitcher";
import { WorkspaceIcon } from "./WorkspaceIcon";

interface WorkspaceHeaderProps {
  name: string;
  icon?: string;
  color: string;
  isKnowledgePanelOpen: boolean;
  onToggleKnowledgePanel: () => void;
  isChatPanelOpen: boolean;
  onToggleChatPanel: () => void;
  onOpenSettings?: () => void;
  onPublish?: () => void;
  isPublished?: boolean;
}

export function WorkspaceHeader({
  name,
  icon,
  color,
  isKnowledgePanelOpen,
  onToggleKnowledgePanel,
  isChatPanelOpen,
  onToggleChatPanel,
  onOpenSettings,
  onPublish,
  isPublished,
}: WorkspaceHeaderProps) {
  return (
    <header className="sticky top-0 z-40 bg-background/80 backdrop-blur-sm border-b border-border/40">
      <div className="flex h-12 w-full">
        <div className="relative flex items-center justify-between px-3 w-full">
          <div className="flex items-center gap-3">
            <WorkspaceIcon icon={icon} color={color} size="sm" />

            {/* <button> nativo: Enter/Espaço vem do próprio elemento, sem
                handler de teclado duplicando o clique. */}
            <button
              type="button"
              className="group flex cursor-pointer items-center gap-2 rounded-none text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              onClick={onOpenSettings}
            >
              <span className="text-sm font-medium text-foreground">
                {name}
              </span>
              {onOpenSettings && (
                <Edit3 className="h-3 w-3 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
              )}
            </button>
          </div>

          {/* Badge MJV/tenant centralizado — só renderiza quando admin
              MJV está atuando num cliente (lógica interna do badge
              retorna null fora desse cenário). Absoluto pra ficar
              visualmente no centro independente da largura do nome. */}
          <div className="absolute left-1/2 -translate-x-1/2 z-10 flex items-center shrink-0 pointer-events-auto">
            <TenantSwitcher />
          </div>

          <div className="flex items-center gap-2">
            {/* CTA Publicar — só admin MJV recebe `onPublish`. Após publicar,
                vira "Publicado" disabled com check icon (estado terminal).
                !text-white força contraste correto no bg primary (override
                de qualquer text-color que escape via cascade). */}
            {onPublish && (
              isPublished ? (
                <Button variant="ghost" size="xs" disabled className="gap-1.5">
                  <Check className="size-3" />
                  Publicado
                </Button>
              ) : (
                <Button size="xs" onClick={onPublish} className="!text-white">
                  Publicar
                </Button>
              )
            )}

            {onOpenSettings && (
              <IconButton label="Configurações" onClick={onOpenSettings}>
                <SlidersHorizontal />
              </IconButton>
            )}

            <IconButton
              label="Conversas"
              isActive={isChatPanelOpen}
              onClick={onToggleChatPanel}
            >
              <MessageSquare />
            </IconButton>

            <IconButton
              label="Base de Conhecimento"
              isActive={isKnowledgePanelOpen}
              onClick={onToggleKnowledgePanel}
            >
              <Layers />
            </IconButton>
          </div>
        </div>
      </div>
    </header>
  );
}
