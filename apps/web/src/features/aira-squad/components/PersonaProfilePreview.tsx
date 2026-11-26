import { FileText, Users } from "lucide-react";
import { Badge } from "@aira/ui/components/badge";
import { Card } from "@aira/ui/components/card";
import { Heading } from "@aira/ui/components/heading";
import { exibirValores } from "@/features/review/lib/chip-values";
import { getClientName } from "@/features/synthetic-users/components/persona-card-helpers";
import type { PersonaGroup } from "@/features/synthetic-users/types";
import { PERSONA_PROFILE_FILE, personaSampleCount } from "../lib/persona-profile";

interface PersonaProfilePreviewProps {
  group: PersonaGroup;
}

/**
 * Preview inline do "perfil-completo.md" de uma persona sintética — o anexo
 * que renderiza na área à direita (paralelo ao ArtifactPreview dos experts).
 * Conteúdo derivado do próprio grupo de /personas (fonte única): perfil,
 * objetivos do briefing e atributos demográficos/comportamentais.
 */
export function PersonaProfilePreview({ group }: PersonaProfilePreviewProps) {
  const count = personaSampleCount(group);
  const objetivos = group.briefing?.objetivos;
  const attributes = group.attributes ?? [];

  return (
    <Card className="flex w-full flex-col gap-5 rounded-2xl border-border/50 p-6">
      <div className="flex flex-col gap-1">
        <p className="text-xs text-muted-foreground">
          {group.label} / {PERSONA_PROFILE_FILE}
        </p>
        <div className="flex items-center justify-between gap-3">
          <Heading variant="h5" as="h2" className="flex items-center gap-2">
            <FileText className="size-4 shrink-0 text-muted-foreground" />
            {PERSONA_PROFILE_FILE}
          </Heading>
          <div className="flex shrink-0 items-center gap-1.5">
            <Badge variant="default" size="xs">
              {getClientName(group)}
            </Badge>
            <Badge variant="default" size="xs" className="gap-1">
              <Users className="size-3" />
              {count} personas
            </Badge>
          </div>
        </div>
      </div>

      <section className="flex flex-col gap-1.5">
        <h3 className="text-sm font-medium text-foreground">{group.label}</h3>
        <p className="text-sm text-muted-foreground">{group.description}</p>
      </section>

      {objetivos && (
        <section className="flex flex-col gap-1.5">
          <h3 className="text-sm font-medium text-foreground">Objetivos</h3>
          <p className="text-sm text-muted-foreground">{objetivos}</p>
        </section>
      )}

      {attributes.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-medium text-foreground">Atributos</h3>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-1.5 sm:grid-cols-2">
            {attributes.map((attr) => (
              <div key={attr.label} className="flex flex-col">
                <dt className="text-xs font-medium text-muted-foreground">
                  {attr.label}
                </dt>
                <dd className="text-sm text-foreground">{exibirValores(String(attr.value))}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      <p className="text-xs text-muted-foreground">
        Perfil derivado do grupo em /personas (fonte única). Use “Explorar
        personas” para abrir os indivíduos no modal.
      </p>
    </Card>
  );
}
