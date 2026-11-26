/**
 * persona-card-helpers.tsx — Helpers compartilhados por PersonaCard e PersonaListItem.
 */

import { generateAvatar } from "@/lib/avatar";
import type { PersonaProfile } from "@/features/users/types";
import type { PersonaGroup } from "../types";

export function getGroupCount(cluster: PersonaGroup): number {
  return cluster.sample_count ?? cluster.persona_ids?.length ?? 0;
}

/** Público do grupo como a criação o escreve ("B2B" / "B2C"); sem tipo, nada. */
export function getGroupAudience(cluster: Pick<PersonaGroup, "tipo">): string | null {
  if (cluster.tipo === "b2b") return "B2B";
  if (cluster.tipo === "b2c") return "B2C";
  return null;
}

/** Deriva o nome do cliente a partir do id/label do grupo (heurística mock). */
export function getClientName(cluster: { id: string; label: string }): string {
  const haystack = `${cluster.id} ${cluster.label}`.toLowerCase();
  if (haystack.includes("vibra")) return "Vibra";
  if (haystack.includes("corretores") || haystack.includes("seguros"))
    return "Seguros";
  return "Mundo Livre";
}

export function formatShortDate(isoString: string | Date | undefined): string {
  if (!isoString) return "";
  const d = typeof isoString === "string" ? new Date(isoString) : isoString;
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
  });
}

const AVATAR_SEEDS: { seed: string; sexo: "Feminino" | "Masculino"; idade: number }[] = [
  { seed: "ana", sexo: "Feminino", idade: 32 },
  { seed: "carlos", sexo: "Masculino", idade: 45 },
  { seed: "julia", sexo: "Feminino", idade: 27 },
  { seed: "marcos", sexo: "Masculino", idade: 55 },
  { seed: "beatriz", sexo: "Feminino", idade: 40 },
];

interface AvatarGroupProps {
  id: string;
  cluster?: PersonaGroup | null;
  personas?: PersonaProfile[];
  /** Escala dos avatares. Default "md" (size-6). "sm" → size-5 (uso em árvores). */
  size?: "sm" | "md";
  className?: string;
}

export function AvatarGroup({ id, cluster, personas, size = "md", className }: AvatarGroupProps) {
  // `Array.from` já quebra por ponto de código, então `c` pode ser um caractere
  // de 2 unidades: `codePointAt(0)` lê o caractere inteiro, enquanto o antigo
  // `charCodeAt(0)` leria só a metade alta. Para ids do BMP (todos os reais:
  // uuid/slug) o offset é o mesmo, e o avatar daqui é fallback derivado em
  // render — nada gravado depende dele.
  const offset = Array.from(id ?? "").reduce((acc, c) => acc + c.codePointAt(0), 0);
  const avatarSize = size === "sm" ? "size-5" : "size-6";

  const linkedPersonas = cluster?.persona_ids?.length && personas?.length
    ? cluster.persona_ids
        .map((pid) => personas.find((u) => u.id === pid))
        .filter((u): u is PersonaProfile => !!u)
        .slice(0, 3)
    : [];

  return (
    <div className={`flex items-center ${size === "sm" ? "h-5" : "h-6"} ${className ?? ""}`}>
      <div className="flex -space-x-1.5">
        {linkedPersonas.length > 0
          ? linkedPersonas.map((persona) => (
              <img
                key={persona.id}
                src={generateAvatar({
                  seed: persona.nome,
                  sexo: persona.sexo as "Feminino" | "Masculino",
                  idade: persona.idade,
                })}
                alt={persona.nome}
                className={`${avatarSize} rounded-full border-2 border-card bg-accent/20`}
              />
            ))
          : Array.from({ length: 3 }).map((_, i) => {
              const s = AVATAR_SEEDS[(offset + i) % AVATAR_SEEDS.length];
              return (
                <img
                  key={`${s.seed}-${id}-${i}`}
                  src={generateAvatar({ seed: `${s.seed}-${id}-${i}`, sexo: s.sexo, idade: s.idade })}
                  alt=""
                  className={`${avatarSize} rounded-full border-2 border-card bg-accent/20`}
                />
              );
            })}
      </div>
    </div>
  );
}
