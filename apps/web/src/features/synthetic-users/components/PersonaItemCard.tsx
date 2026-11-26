/**
 * PersonaItemCard — o card de uma persona: avatar, nome, profissão, idade e classe.
 * Na seleção (/personas/selection) ele leva o checkbox; no grupo, sem
 * `onCheckedChange`, o clique só abre o perfil.
 */

import { Avatar, AvatarFallback, AvatarImage } from "@aira/ui/components/avatar";
import { ItemCard, type ItemCardProps } from "@aira/ui/components/item-card";
import { generateAvatar } from "@/lib/avatar";
import type { PersonaProfile } from "@/features/users/types";

type PersonaItemCardProps = Omit<ItemCardProps, "media" | "title" | "subtitle" | "meta"> & {
  user: PersonaProfile;
};

export function PersonaItemCard({ user, ...rest }: PersonaItemCardProps) {
  const initials = user.nome.split(" ").map((n) => n[0]).slice(0, 2).join("");
  return (
    <ItemCard
      media={
        <Avatar className="h-8 w-8 bg-muted/50">
          <AvatarImage
            src={generateAvatar({
              seed: user.nome,
              sexo: user.sexo as "Feminino" | "Masculino",
              idade: user.idade,
            })}
            alt={user.nome}
          />
          <AvatarFallback className="text-xs">{initials}</AvatarFallback>
        </Avatar>
      }
      title={user.nome}
      subtitle={user.profissao}
      meta={`${user.idade} · Classe ${user.classe}`}
      {...rest}
    />
  );
}
