/**
 * MobilePersonaSelector — scroll horizontal de mini-cards de persona
 * pra navegar entre respostas em <md. Substitui o Sheet drawer da
 * ResearchSidebar em modo respostas.
 *
 * Cada mini-card: avatar + primeiro nome (truncate). Active state com
 * ring + bg primary/10. Snap scroll pra alinhar selectionados.
 */
import { Avatar, AvatarImage, AvatarFallback } from "@aira/ui/components/avatar";
import { generateAvatar } from "@/lib/avatar";
import { cn } from "@/lib/utils";
import type { PersonaProfile } from "@/features/users/types";

interface MobilePersonaSelectorProps {
  users: PersonaProfile[];
  selectedUserId: string | null;
  onSelectUser: (id: string) => void;
  className?: string;
}

function firstName(fullName: string): string {
  return fullName.split(" ")[0] ?? fullName;
}

export function MobilePersonaSelector({
  users,
  selectedUserId,
  onSelectUser,
  className,
}: MobilePersonaSelectorProps) {
  return (
    <div
      role="tablist"
      aria-label="Personas com respostas"
      className={cn(
        "flex items-stretch gap-2 overflow-x-auto snap-x snap-mandatory",
        "[scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden",
        className,
      )}
    >
      {users.map((user) => {
        const active = selectedUserId === user.id;
        const initials = user.nome
          .split(" ")
          .map((n) => n[0])
          .slice(0, 2)
          .join("");
        return (
          <button
            key={user.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onSelectUser(user.id)}
            className={cn(
              "group shrink-0 snap-start flex flex-col items-center gap-1 w-[68px] py-1.5 px-1 rounded-md",
              "transition-colors text-center",
              active
                ? "bg-primary/10"
                : "hover:bg-accent/10",
            )}
          >
            <Avatar
              className={cn(
                "size-10 shrink-0 bg-muted/50 transition-[filter,opacity,box-shadow,transform] duration-200",
                active
                  ? "ring-2 ring-primary/40 ring-offset-2 ring-offset-background"
                  : "grayscale opacity-70 group-hover:grayscale-0 group-hover:opacity-100",
              )}
            >
              <AvatarImage
                src={generateAvatar({
                  seed: user.nome,
                  sexo: user.sexo as "Feminino" | "Masculino",
                  idade: user.idade,
                })}
                alt={user.nome}
              />
              <AvatarFallback className="text-[10px] font-bold">{initials}</AvatarFallback>
            </Avatar>
            <span
              className={cn(
                "text-[11px] font-medium truncate w-full leading-tight",
                active ? "text-primary" : "text-foreground",
              )}
            >
              {firstName(user.nome)}
            </span>
          </button>
        );
      })}
    </div>
  );
}
