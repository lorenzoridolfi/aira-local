import { MessageSquareText, Users, MapPin, Brain } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@aira/ui/components/avatar";
import { ItemCard } from "@aira/ui/components/item-card";
import { generateAvatar } from "@/lib/avatar";
import type { PersonaProfile } from "@/features/users/types";
import { SidebarShell } from "@/components/shared/sidebar";
import type { BlockId } from "./blocks/types";
import { BLOCK_LABELS } from "./blocks/types";

type SidebarMode = "respostas" | "dashboard";

interface BlockItem {
  id: BlockId;
  count: number;
}

interface ResearchSidebarProps {
  collapsed: boolean;
  mode: SidebarMode;
  onTabChange: (tab: "sintese" | "dashboard" | "respostas") => void;
  // respostas
  activeUsers?: PersonaProfile[];
  selectedUserId?: string | null;
  onSelectUser?: (userId: string | null) => void;
  // dashboard
  blocks?: BlockItem[];
  activeBlock?: BlockId;
  onSelectBlock?: (id: BlockId) => void;
}

const BLOCK_ICONS: Record<BlockId, LucideIcon> = {
  demographic: Users,
  contextual:  MapPin,
  behavioral:  Brain,
};

export function ResearchSidebar({
  collapsed,
  mode,
  onTabChange,
  activeUsers = [],
  selectedUserId,
  onSelectUser,
  blocks = [],
  activeBlock,
  onSelectBlock,
}: ResearchSidebarProps) {
  return (
    <SidebarShell width="lg" collapsed={collapsed}>
      <div className="mt-16">
        {mode === "respostas" ? (
          <RespostasList
            activeUsers={activeUsers}
            selectedUserId={selectedUserId ?? null}
            onSelectUser={(id) => {
              onTabChange("respostas");
              onSelectUser?.(id);
            }}
          />
        ) : (
          <BlocksList
            blocks={blocks}
            activeBlock={activeBlock}
            onSelectBlock={(id) => {
              onTabChange("dashboard");
              onSelectBlock?.(id);
            }}
          />
        )}
      </div>
    </SidebarShell>
  );
}

function RespostasList({
  activeUsers,
  selectedUserId,
  onSelectUser,
}: {
  activeUsers: PersonaProfile[];
  selectedUserId: string | null;
  onSelectUser: (id: string) => void;
}) {
  return (
    <>
      <div className="flex items-center gap-1.5 px-2 -mx-2 py-2 text-[10px] font-medium text-foreground">
        <MessageSquareText className="size-3 shrink-0" />
        <span className="tabular-nums text-muted-foreground">{activeUsers.length}</span>
        <span>Respostas individuais</span>
      </div>
      <div className="flex flex-col gap-1 pt-1">
        {activeUsers.map((user) => {
          const initials = user.nome.split(" ").map((n) => n[0]).slice(0, 2).join("");
          const estado = user.cidade.split(",").pop()?.trim() || user.cidade;
          const isActive = selectedUserId === user.id;
          return (
            <ItemCard
              key={user.id}
              variant="compact"
              // Replica o padrão do PersonaExplorerModal: selected não tem bg
              // próprio nem text-primary — só opacity-100 + font-medium. Inativo
              // fica em opacity-70 e hover restaura cor. Overrides cancelam os
              // defaults `bg-primary/10` e `text-primary` do compact.
              className="group opacity-70 hover:opacity-100 data-[selected=true]:opacity-100 data-[selected=true]:bg-transparent data-[selected=true]:text-foreground data-[selected=true]:font-medium"
              media={
                <Avatar
                  className={`h-6 w-6 shrink-0 bg-muted/50 transition-[filter] duration-300 ease-out ${
                    isActive ? "" : "grayscale group-hover:grayscale-0"
                  }`}
                >
                  <AvatarImage
                    src={generateAvatar({
                      seed: user.nome,
                      sexo: user.sexo as "Feminino" | "Masculino",
                      idade: user.idade,
                    })}
                    alt={user.nome}
                  />
                  <AvatarFallback className="text-[9px] font-bold">{initials}</AvatarFallback>
                </Avatar>
              }
              title={user.nome}
              subtitle={`${user.profissao} · ${estado}`}
              selected={isActive}
              onClick={() => onSelectUser(user.id)}
            />
          );
        })}
      </div>
    </>
  );
}

function BlocksList({
  blocks,
  activeBlock,
  onSelectBlock,
}: {
  blocks: BlockItem[];
  activeBlock: BlockId | undefined;
  onSelectBlock: (id: BlockId) => void;
}) {
  return (
    <>
      <div className="px-2 -mx-2 py-2 text-[10px] font-medium text-foreground">Blocos</div>
      <div className="flex flex-col gap-1 pt-1">
        {blocks.map(({ id, count }) => {
          const Icon = BLOCK_ICONS[id];
          const disabled = count === 0;
          const active = activeBlock === id;
          return (
            <button
              key={id}
              type="button"
              disabled={disabled}
              onClick={() => onSelectBlock(id)}
              title={disabled ? "Sem atributos nesta categoria" : undefined}
              className={[
                "group flex items-center gap-2 rounded-md px-2 py-1.5 text-xs",
                "transition-colors text-left",
                active ? "bg-primary/10 text-primary font-medium" : "text-foreground hover:bg-accent/10",
                disabled ? "opacity-40 cursor-not-allowed hover:bg-transparent" : "",
              ].join(" ")}
            >
              <Icon className="size-3.5 shrink-0" />
              <span className="flex-1">{BLOCK_LABELS[id]}</span>
              <span className="tabular-nums text-[10px] text-muted-foreground">{count}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}
