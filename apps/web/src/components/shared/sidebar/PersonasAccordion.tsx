import { Users } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@aira/ui/components/avatar";
import { generateAvatar } from "@/lib/avatar";
import type { PersonaProfile } from "@/features/users/types";
import { SidebarAccordionItem } from "./SidebarAccordionItem";

interface PersonasAccordionProps {
  value?: string;
  label?: string;
  participants: PersonaProfile[];
  onPersonaClick?: (id: string) => void;
  emptyLabel?: string;
}

export function PersonasAccordion({
  value = "personas",
  label = "Personas",
  participants,
  onPersonaClick,
  emptyLabel = "Nenhum participante selecionado.",
}: PersonasAccordionProps) {
  return (
    <SidebarAccordionItem value={value} icon={Users} label={label} count={participants.length}>
      {participants.length === 0 ? (
        <p className="text-xs text-muted-foreground/70 italic leading-relaxed">{emptyLabel}</p>
      ) : (
        <div className="flex flex-col gap-1">
          {participants.map((user) => {
            const initials = user.nome.split(" ").map((n) => n[0]).slice(0, 2).join("");
            return (
              <button
                key={user.id}
                type="button"
                onClick={() => onPersonaClick?.(user.id)}
                className="flex items-center gap-1.5 w-full rounded-md px-1.5 py-1 text-left outline-none hover:bg-accent/10 focus-visible:bg-accent/10 transition-colors overflow-hidden"
              >
                <Avatar className="h-5 w-5 shrink-0 bg-accent/20">
                  <AvatarImage
                    src={generateAvatar({
                      seed: user.nome,
                      sexo: user.sexo as "Feminino" | "Masculino",
                      idade: user.idade,
                    })}
                    alt={user.nome}
                  />
                  <AvatarFallback className="text-[7px]">{initials}</AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-medium truncate">
                    {user.nome}, {user.idade}
                  </p>
                  <p className="text-[9px] text-muted-foreground truncate">{user.profissao}</p>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </SidebarAccordionItem>
  );
}
