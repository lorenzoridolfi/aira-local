/**
 * GroupOverview — primeira vista do PersonaExplorerModal: o grupo como foi
 * criado no briefing. Nome e tag se editam aqui; o perfil, o contexto e os
 * atributos só se leem (mudá-los pediria gerar as personas de novo). O card de
 * cada persona abre o perfil dela, como a linha da coluna ao lado.
 */

import { useState } from "react";
import { Activity, Briefcase, Package, Pencil, UserRound, Users } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import { Heading } from "@aira/ui/components/heading";
import { IconButton } from "@aira/ui/components/icon-button";
import { Input } from "@aira/ui/components/input";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@aira/ui/components/accordion";
import { SectionIcon, TagGroup } from "@/components/ProfileHelpers";
import { TagPicker } from "@/features/review/components/TagPicker";
import { groupAttributesByCategory } from "@/features/review/lib/attribute-categories";
import { lerValores } from "@/features/review/lib/chip-values";
import type { PersonaGroup } from "@/features/synthetic-users/types";
import type { PersonaProfile } from "@/features/users/types";
import { getGroupAudience } from "./persona-card-helpers";
import { PersonaItemCard } from "./PersonaItemCard";

export interface GroupPatch {
  label?: string;
  tags?: string[];
}

const CATEGORY_ICONS: Record<string, React.ElementType> = {
  demographic: UserRound,
  behavioral: Activity,
  b2b: Briefcase,
};

interface GroupOverviewProps {
  cluster: PersonaGroup;
  personaCount: number;
  /** Sem handler, nome e tag ficam só de leitura. */
  onUpdate?: (patch: GroupPatch) => Promise<void>;
  /** As personas do grupo, em cards; sem elas a seção não aparece. */
  personas?: PersonaProfile[];
  /** Abre o perfil da persona, o mesmo que clicar nela na coluna. */
  onOpenPersona?: (id: string) => void;
  /** Ações do canto (excluir e baixar o grupo), as mesmas do topo do perfil. */
  actions?: React.ReactNode;
}

function TextoDoBriefing({ texto }: { texto: string }) {
  // `font-normal` no próprio <p>: o preset do DS repõe o peso de corpo em todo <p>,
  // e sem ele o texto saía em medium dentro do acordeão.
  return <p className="text-sm font-normal text-foreground whitespace-pre-wrap">{texto}</p>;
}

/** Um acordeão em card, com ícone e rótulo: o mesmo no briefing e nos atributos. */
function SecaoEmCard({
  value,
  icon,
  label,
  children,
}: {
  value: string;
  icon: React.ElementType;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <AccordionItem value={value} variant="card">
      <AccordionTrigger size="lg">
        <div className="flex items-center gap-3 flex-1">
          <SectionIcon icon={icon} />
          <span className="font-semibold text-foreground text-sm">{label}</span>
        </div>
      </AccordionTrigger>
      <AccordionContent>{children}</AccordionContent>
    </AccordionItem>
  );
}

export function GroupOverview({ cluster, personaCount, onUpdate, personas = [], onOpenPersona, actions }: GroupOverviewProps) {
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(cluster.label);
  const [nameError, setNameError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const audience = getGroupAudience(cluster);
  const contexto = cluster.briefing?.contexto;
  const categorias = groupAttributesByCategory(cluster.attributes ?? []);

  const startEditing = () => {
    setDraftName(cluster.label);
    setNameError(null);
    setEditingName(true);
  };

  const saveName = async () => {
    const trimmed = draftName.trim();
    if (!trimmed) {
      setNameError("Preencha o nome do grupo.");
      return;
    }
    if (!onUpdate || trimmed === cluster.label) {
      setEditingName(false);
      return;
    }
    setSaving(true);
    try {
      await onUpdate({ label: trimmed });
      setEditingName(false);
    } catch {
      // O aviso já saiu de quem gravou; o campo fica aberto para tentar de novo.
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="relative px-12 pt-5 pb-20 flex flex-col gap-6" data-persona-group>
      {actions}
      {/* Header: nome e tag, os dois editáveis */}
      <div className="flex flex-col gap-2">
        {editingName ? (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2">
              <Input
                autoFocus
                aria-label="Nome do grupo"
                value={draftName}
                onChange={(e) => {
                  setDraftName(e.target.value);
                  if (nameError) setNameError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void saveName();
                  }
                  if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    setEditingName(false);
                  }
                }}
                maxLength={80}
                aria-invalid={!!nameError}
                className="flex-1"
              />
              <Button type="button" variant="ghost" size="sm" onClick={() => setEditingName(false)}>
                Cancelar
              </Button>
              <Button type="button" size="sm" onClick={() => void saveName()} disabled={saving}>
                {saving ? "Salvando…" : "Salvar"}
              </Button>
            </div>
            {nameError && <span className="text-destructive text-xs">{nameError}</span>}
          </div>
        ) : (
          <div className="flex items-center gap-1">
            <Heading variant="h5" as="h2" className="truncate">{cluster.label}</Heading>
            {onUpdate && (
              <IconButton label="Editar nome" variant="ghost" size="xs" onClick={startEditing}>
                <Pencil className="size-3.5" />
              </IconButton>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-muted-foreground tabular-nums">
            {audience && (
              <>
                {audience}
                <span aria-hidden="true" className="mx-1">·</span>
              </>
            )}
            {personaCount} {personaCount === 1 ? "persona" : "personas"}
          </p>
          {onUpdate && (
            <TagPicker
              value={cluster.tags ?? []}
              onChange={(tags) => void onUpdate({ tags }).catch(() => undefined)}
            />
          )}
        </div>
      </div>

      {personas.length > 0 && (
        <div className="flex flex-col gap-3">
          <p className="text-tiny font-medium text-muted-foreground">Personas</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {personas.map((user) => (
              <PersonaItemCard
                key={user.id}
                user={user}
                onClick={onOpenPersona ? () => onOpenPersona(user.id) : undefined}
              />
            ))}
          </div>
        </div>
      )}

      {/* O que foi escrito no briefing */}
      {(cluster.description || contexto) && (
        <div className="flex flex-col gap-3">
          <p className="text-tiny font-medium text-muted-foreground">Briefing</p>
          <Accordion type="multiple" spacing="loose">
            {cluster.description && (
              <SecaoEmCard
                value="perfil"
                icon={Users}
                label={audience ? `Perfil das personas ${audience}` : "Perfil das personas"}
              >
                <TextoDoBriefing texto={cluster.description} />
              </SecaoEmCard>
            )}
            {contexto && (
              <SecaoEmCard value="contexto" icon={Package} label="Contexto do produto ou serviço">
                <TextoDoBriefing texto={contexto} />
              </SecaoEmCard>
            )}
          </Accordion>
        </div>
      )}

      {/* Atributos escolhidos, um acordeão por categoria */}
      {categorias.length > 0 && (
        <div className="flex flex-col gap-3">
          <p className="text-tiny font-medium text-muted-foreground">Atributos</p>
          <Accordion type="multiple" spacing="loose">
            {categorias.map(({ category, label, chips }) => (
              <SecaoEmCard
                key={category}
                value={category}
                icon={CATEGORY_ICONS[category] ?? UserRound}
                label={label}
              >
                {chips.map((chip) => (
                  <TagGroup key={chip.id} label={chip.label} items={lerValores(chip.value)} />
                ))}
              </SecaoEmCard>
            ))}
          </Accordion>
        </div>
      )}
    </div>
  );
}
