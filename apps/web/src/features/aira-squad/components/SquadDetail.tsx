import type { ReactNode } from "react";
import { Pencil, Play, Shapes } from "lucide-react";
import { Badge } from "@aira/ui/components/badge";
import { Button } from "@aira/ui/components/button";
import { Card, CardTitle } from "@aira/ui/components/card";
import { Heading } from "@aira/ui/components/heading";
import { AgentCard } from "./AgentCard";
import { squadFinalDeliverable } from "../lib/squad";
import type { Expert, ExpertSquad } from "../types";

interface SquadDetailProps {
  squad: ExpertSquad;
  experts: Expert[];
  /** Atalho: aciona o time direto, sem passar pela triagem. Omitido = sem ação. */
  onUseSquad?: (squadId: string) => void;
  /** Abre o form de edição do time. Omitido = sem ação. */
  onEditSquad?: () => void;
  onSelectExpert: (expertId: string) => void;
}

/** Detalhe de um time — lead com hierarquia + workgroup. Cada card mostra só
    as habilidades (modelos de entregável) que o expert usa neste time. */
export function SquadDetail({ squad, experts, onUseSquad, onEditSquad, onSelectExpert }: SquadDetailProps) {
  const members = squad.members
    .map((member) => ({
      expert: experts.find((e) => e.id === member.expertId),
      skillIds: member.skillIds,
    }))
    .filter((m): m is { expert: Expert; skillIds: string[] } => !!m.expert);

  /* Lead à frente, como `SquadCard` já faz na pilha de avatares. Quando ele NÃO está entre
     os membros — o caso do orquestrador sintético do corpus e do adapter do JSON — esta
     grade era o único lugar em que ele simplesmente não existia: o `leadTitle` abaixo só
     marca um card que já esteja na lista, nunca cria um. Se o lead já é membro, reusa
     aquela entrada (com as habilidades escopadas) em vez de duplicá-lo. */
  const leadMember = members.find((m) => m.expert.id === squad.leadId);
  const lead = experts.find((e) => e.id === squad.leadId);
  const leadCard: { expert: Expert; skillIds?: string[] } | null =
    leadMember ?? (lead ? { expert: lead, skillIds: undefined } : null);
  const cards: Array<{ expert: Expert; skillIds?: string[] }> = leadCard
    ? [leadCard, ...members.filter((m) => m.expert.id !== squad.leadId)]
    : members;

  const finalDeliverable = squadFinalDeliverable(squad, experts);

  return (
    <div className="flex w-full flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2">
            <Heading variant="h4" as="h2">
              {squad.name}
            </Heading>
            {squad.status === "preview" && (
              <Badge variant="secondary" className="h-5 shrink-0">
                Em breve
              </Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">{squad.mission}</p>
        </div>
        {(onEditSquad || onUseSquad) && (
          <div className="flex shrink-0 items-center gap-2">
            {onEditSquad && (
              <Button size="sm" variant="outline" onClick={onEditSquad}>
                <Pencil className="size-3.5" />
                Editar
              </Button>
            )}
            {onUseSquad && (
              <Button size="sm" onClick={() => onUseSquad(squad.id)}>
                <Play className="size-3.5" />
                Usar este squad
              </Button>
            )}
          </div>
        )}
      </div>

      {finalDeliverable && (
        <section className="flex flex-col gap-2.5">
          <SectionLabel>Entregável do squad</SectionLabel>
          {/* Mesmo grid template da seção Experts: o card herda exatamente a
              largura dos cards abaixo em qualquer viewport. */}
          <div className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-4">
            {/* Mesmos tokens do AgentCard compacto (rounded-lg, border-border,
                p-4), exceto o fundo: aqui o card é transparente. */}
            <Card className="flex-row items-start gap-3 rounded-lg border-border bg-transparent p-4">
              <Shapes className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <div className="flex min-w-0 flex-col">
                <CardTitle size="sm">{finalDeliverable.skill.name}</CardTitle>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {finalDeliverable.skill.description}
                </p>
              </div>
            </Card>
          </div>
        </section>
      )}

      <section className="flex flex-col gap-2.5">
        <SectionLabel>Experts</SectionLabel>
        <div className="grid auto-rows-fr grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-4">
          {cards.map(({ expert, skillIds }) => (
            <AgentCard
              key={expert.id}
              expert={expert}
              leadTitle={expert.id === squad.leadId ? squad.leadTitle : undefined}
              skillIds={skillIds}
              onClick={() => onSelectExpert(expert.id)}
            />
          ))}
        </div>
      </section>
    </div>
  );
}

/** Rótulo de seção — mesmo padrão xs/discreto do explorer (sem caixa-alta). */
function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <span className="text-[10px] font-medium tracking-wide text-muted-foreground/60">
      {children}
    </span>
  );
}
