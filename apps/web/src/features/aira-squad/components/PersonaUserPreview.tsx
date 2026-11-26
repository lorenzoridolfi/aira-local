import { Avatar, AvatarImage, AvatarFallback } from "@aira/ui/components/avatar";
import { Badge } from "@aira/ui/components/badge";
import { Card } from "@aira/ui/components/card";
import { Heading } from "@aira/ui/components/heading";
import { PersonaProfileSections } from "@/components/shared/PersonaProfileSections";
import type { PersonaProfile } from "@/features/users/types";
import { personaAvatarSrc } from "../lib/persona-profile";
import { AgentBadge } from "./AgentBadge";

interface PersonaUserPreviewProps {
  user: PersonaProfile;
  /** Crachá da classe ("Persona") na frente da linha de badges — a ficha
      repetindo o crachá do card que a abriu. Só o explorador de Agentes tem
      esse card; a biblioteca de Perfis abre a persona pela árvore, sem crachá
      nenhum antes, e um crachá que não ecoa nada seria ruído. */
  comCracha?: boolean;
}

/**
 * Perfil de uma persona individual renderizado inline na área de preview do
 * Squads (ao clicar numa persona na árvore). Espelha o painel de perfil do
 * PersonaExplorerModal — cabeçalho + badges + resumo + seções — reaproveitando
 * o PersonaProfileSections (mesma fonte das seções).
 */
export function PersonaUserPreview({ user, comCracha = false }: PersonaUserPreviewProps) {
  return (
    <Card className="flex w-full flex-col gap-6 rounded-2xl border-border/50 p-6">
      <div className="flex items-center gap-4">
        <Avatar className="h-14 w-14 shrink-0 bg-muted/50 ring-2 ring-border">
          <AvatarImage src={personaAvatarSrc(user)} alt={user.nome} />
          <AvatarFallback>
            {user.nome.split(" ").map((n) => n[0]).slice(0, 2).join("")}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <Heading variant="h5" as="h2" className="truncate">
            {user.nome}
          </Heading>
          <p className="truncate text-sm text-muted-foreground">
            {user.profissao} · {user.idade} anos · {user.cidade}
          </p>
          {user.fraseAxioma && (
            <p className="mt-1.5 text-xs leading-snug text-muted-foreground">
              &ldquo;{user.fraseAxioma}&rdquo;
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {comCracha && <AgentBadge kind="persona" comNome />}
        {user.badges?.length ? (
          user.badges.map((b, i) => (
            <Badge key={i} variant="default">
              {b}
            </Badge>
          ))
        ) : (
          <>
            <Badge variant="default">{user.sexo}</Badge>
            <Badge variant="default">Classe {user.classe}</Badge>
            <Badge variant="default">{user.escolaridade}</Badge>
            <Badge variant="default">{user.estadoCivil}</Badge>
            {user.filhos > 0 && (
              <Badge variant="default">
                {user.filhos} {user.filhos === 1 ? "filho" : "filhos"}
              </Badge>
            )}
          </>
        )}
      </div>

      <p className="text-sm leading-relaxed text-muted-foreground">{user.resumo}</p>

      <PersonaProfileSections user={user} />
    </Card>
  );
}
