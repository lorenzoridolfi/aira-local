/**
 * PersonaProfileSections — perfil de persona com bloco flat no topo + 4
 * accordions. Usado em UserDialogModal (com edit/delete) e
 * PersonaExplorerModal (read-only).
 *
 * Decisão do PO em 2026-05-18:
 *   1. Demografia em grid 4-col **flat** (sem accordion)
 *   2. Ganhos / Dores / Necessidades em 3 boxes **flat** abaixo
 *   3. Tensão central + Objetivos e motivações inline **flat**
 *   4. Accordions remanescentes: Narrativa, Personalidade, Valores, Conhecimento
 *
 * `psicologia.vulnerabilidadesMedos` permanece no tipo mas não renderiza —
 * o rascunho do PO listou só tensão + objetivos. Adicionar quando pedido.
 */

import { Pencil, Trash2, Clock, Brain, Shield, BookOpen, ShoppingBag, Briefcase } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import { Badge } from "@aira/ui/components/badge";
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "@aira/ui/components/accordion";
import { OceanBar, TagGroup, SectionIcon } from "@/components/ProfileHelpers";
import { PersonaCoreDataAccordions } from "@/components/shared/PersonaCoreDataAccordions";
import type { PersonaProfile } from "@/features/users/types";

interface PersonaProfileSectionsProps {
  user: PersonaProfile;
  onEditSection?: (section: string) => void;
  onDeleteSection?: (section: string) => void;
}

export function PersonaProfileSections({ user, onEditSection, onDeleteSection }: PersonaProfileSectionsProps) {
  const hasActions = !!onEditSection || !!onDeleteSection;

  const hasBoxes =
    (user.comportamento?.ganhos?.length ?? 0) > 0 ||
    (user.comportamento?.dores?.length ?? 0) > 0 ||
    (user.comportamento?.necessidades?.length ?? 0) > 0;

  return (
    <div className="flex flex-col gap-6">

      {/* ─── Dados comportamentais / demográficos / firmográficos (B2B) ─── */}
      <PersonaCoreDataAccordions user={user} />

      {/* ─── Bloco flat: 3 boxes Ganhos / Dores / Necessidades ─── */}
      {hasBoxes && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <BoxList label="Ganhos" variant="success" items={user.comportamento?.ganhos} />
          <BoxList label="Dores" variant="error" items={user.comportamento?.dores} />
          <BoxList label="Necessidades" variant="warning" items={user.comportamento?.necessidades} />
        </div>
      )}

      {/* ─── Bloco flat: tensão central + objetivos e motivações ─── */}
      {(user.psicologia?.tensaoCentral || user.psicologia?.objetivosMotivacoes) && (
        <div className="flex flex-col gap-4">
          <SubBlock label="Tensão central">{user.psicologia?.tensaoCentral}</SubBlock>
          <SubBlock label="Objetivos e motivações">{user.psicologia?.objetivosMotivacoes}</SubBlock>
        </div>
      )}

      <Accordion type="multiple" spacing="loose">

      {/* ── 1. Narrativa ── */}
      <SectionAccordionItem
        value="narrativa"
        icon={Clock}
        label="Narrativa"
        hasActions={hasActions}
        onEdit={onEditSection}
        onDelete={onDeleteSection}
      >
        {user.narrativa?.statusAtual && (
          <div className="border-l-2 border-primary/40 pl-4 py-1 mb-5">
            <span className="text-tiny font-medium text-muted-foreground">Status atual</span>
            <p className="text-sm text-foreground/90 mt-1 leading-relaxed">{user.narrativa.statusAtual}</p>
          </div>
        )}

        {(user.narrativa?.timeline?.length ?? 0) > 0 && (
          <div className="mb-5">
            <p className="text-tiny font-medium text-muted-foreground mb-3">Timeline</p>
            <div className="relative pl-5 ml-1">
              <div className="absolute left-0 top-1 bottom-1 w-px bg-gradient-to-b from-primary/30 via-border to-transparent" />
              <div className="space-y-3">
                {user.narrativa!.timeline!.map((ev) => (
                  <div key={`${ev.ano}-${ev.descricao}`} className="relative">
                    <div className="absolute -left-[22px] top-2.5 w-1.5 h-1.5 rounded-full bg-primary/70 ring-[3px] ring-card" />
                    <div className="rounded-md border border-border/60 bg-muted/40 px-3.5 py-2.5">
                      <div className="flex items-baseline gap-2 mb-0.5">
                        <span className="text-xs font-bold tabular-nums text-foreground">{ev.ano}</span>
                        <span className="text-tiny font-medium text-muted-foreground">{ev.eventoTipo}</span>
                      </div>
                      <p className="text-sm text-foreground/85 leading-relaxed">{ev.descricao}</p>
                      {ev.impacto && (
                        <p className="text-xs text-muted-foreground/70 italic mt-1.5">{ev.impacto}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {(user.narrativa?.relacionamentos?.length ?? 0) > 0 && (
          <div className="mb-5">
            <p className="text-tiny font-medium text-muted-foreground mb-2.5">Relacionamentos</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {user.narrativa!.relacionamentos!.map((r) => (
                <div key={r.nome} className="flex items-start gap-3 rounded-md border border-border/60 bg-muted/30 px-3.5 py-2.5">
                  <div className="w-7 h-7 rounded-full bg-muted border border-border/60 flex items-center justify-center shrink-0 mt-0.5">
                    <span className="text-[10px] font-semibold text-muted-foreground">{r.nome.split(" ").map((n: string) => n[0]).slice(0, 2).join("")}</span>
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground leading-tight">{r.nome}</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">{r.relacao}</p>
                    <p className="text-xs text-muted-foreground/60 mt-0.5 italic">{r.dinamica}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="pt-3 border-t border-border/50 space-y-3">
          {user.narrativa?.geracao && (
            <div>
              <span className="text-tiny font-medium text-muted-foreground">Geração</span>
              <p className="text-sm text-foreground mt-0.5">{user.narrativa.geracao}</p>
            </div>
          )}
          {(user.narrativa?.referenciasCulturais?.length ?? 0) > 0 && (
            <div>
              <span className="text-tiny font-medium text-muted-foreground">Referências culturais</span>
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {user.narrativa!.referenciasCulturais!.map((ref, i) => (
                  <Badge key={`${ref}-${i}`} variant="default">{ref}</Badge>
                ))}
              </div>
            </div>
          )}
        </div>
      </SectionAccordionItem>

      {/* ── 2. Personalidade (OCEAN Big Five) ── */}
      <SectionAccordionItem
        value="personalidade"
        icon={Brain}
        label="Personalidade (OCEAN Big Five)"
        hasActions={hasActions}
        onEdit={onEditSection}
        onDelete={onDeleteSection}
      >
        {user.personalidade?.ocean && (
          <div className="space-y-2.5 mb-4">
            <OceanBar label="Abertura" value={user.personalidade.ocean.openness} />
            <OceanBar label="Conscienciosidade" value={user.personalidade.ocean.conscientiousness} />
            <OceanBar label="Extroversão" value={user.personalidade.ocean.extraversion} />
            <OceanBar label="Amabilidade" value={user.personalidade.ocean.agreeableness} />
            <OceanBar label="Neuroticismo" value={user.personalidade.ocean.neuroticism} />
          </div>
        )}
        <Resumo>{user.personalidade?.resumo}</Resumo>
      </SectionAccordionItem>

      {/* ── 3. Valores ── */}
      <SectionAccordionItem
        value="valores"
        icon={Shield}
        label="Valores"
        hasActions={hasActions}
        onEdit={onEditSection}
        onDelete={onDeleteSection}
      >
        {user.axiomas?.visaoMundo && (
          <div className="rounded-lg border border-border/60 bg-muted/30 p-4 mb-4">
            <p className="text-tiny font-medium text-muted-foreground mb-1.5">Visão de mundo</p>
            <p className="text-sm text-foreground/90 leading-relaxed">{user.axiomas.visaoMundo}</p>
          </div>
        )}
        <TagGroup label="Valores centrais" items={user.axiomas?.valoresCentrais ?? []} />
        <TagGroup label="Anti-valores (rejeita)" items={user.axiomas?.antiValores ?? []} />
        <TagGroup label="Princípios éticos" items={user.axiomas?.principiosEticos ?? []} />
        <TagGroup label="Prioridades de vida" items={user.axiomas?.prioridadesVida ?? []} />
      </SectionAccordionItem>

      {/* ── 4. Conhecimento ── */}
      <SectionAccordionItem
        value="conhecimento"
        icon={BookOpen}
        label="Conhecimento"
        hasActions={hasActions}
        onEdit={onEditSection}
        onDelete={onDeleteSection}
      >
        <div className="space-y-4">
          <TagGroup label="Domina" items={user.conhecimento?.expertTopics ?? []} />
          <TagGroup label="Conhecimento intermediário" items={user.conhecimento?.intermediateTopics ?? []} />
          <TagGroup label="Não conhece" items={user.conhecimento?.ignorantTopics ?? []} />
          {user.conhecimento?.velocidadeAprendizado && (
            <div>
              <span className="text-tiny font-medium text-muted-foreground">Velocidade de aprendizado</span>
              <p className="text-sm text-foreground mt-0.5">{user.conhecimento.velocidadeAprendizado}</p>
            </div>
          )}
          {user.conhecimento?.conscienciaMarca && (
            <div>
              <span className="text-tiny font-medium text-muted-foreground">Consciência de marca</span>
              <p className="text-sm text-foreground mt-0.5">{user.conhecimento.conscienciaMarca}</p>
            </div>
          )}
        </div>
      </SectionAccordionItem>

      {/* ── 5. Consumo ── */}
      <SectionAccordionItem
        value="consumo"
        icon={ShoppingBag}
        label="Consumo"
        hasActions={hasActions}
        onEdit={onEditSection}
        onDelete={onDeleteSection}
      >
        <Resumo>{user.consumo?.resumo}</Resumo>
        {user.comportamento?.resumo && (
          <div className="mt-4">
            <SubBlock label="Comportamento">{user.comportamento?.resumo}</SubBlock>
          </div>
        )}
      </SectionAccordionItem>

      {/* ── 6. Contexto profissional (B2B) — só renderiza se há ao menos
            1 dos 5 campos da etapa 2 (`2.gerar-perfis-demograficos.md`). ── */}
      {(user.b2b?.caracteristicasEmpresa ||
        user.b2b?.responsabilidadesProfissionais ||
        user.b2b?.processoDecisao ||
        user.b2b?.exposicaoRisco ||
        user.b2b?.ambicaoEvolucao) && (
        <SectionAccordionItem
          value="b2b"
          icon={Briefcase}
          label="Contexto profissional"
          hasActions={hasActions}
          onEdit={onEditSection}
          onDelete={onDeleteSection}
        >
          <SubBlock label="Características da empresa">{user.b2b?.caracteristicasEmpresa}</SubBlock>
          <SubBlock label="Responsabilidades profissionais">{user.b2b?.responsabilidadesProfissionais}</SubBlock>
          <SubBlock label="Processo de decisão">{user.b2b?.processoDecisao}</SubBlock>
          <SubBlock label="Exposição a risco">{user.b2b?.exposicaoRisco}</SubBlock>
          <SubBlock label="Ambição e evolução">{user.b2b?.ambicaoEvolucao}</SubBlock>
        </SectionAccordionItem>
      )}

      </Accordion>
    </div>
  );
}

/* ── Helpers ── */

function Resumo({ children }: { children: string | undefined }) {
  if (!children) return null;
  return (
    <p className="text-sm text-foreground/90 leading-relaxed whitespace-pre-wrap">
      {children}
    </p>
  );
}

function SubBlock({ label, children }: { label: string; children: string | undefined }) {
  if (!children) return null;
  return (
    <div className="mb-4 last:mb-0">
      <p className="text-tiny font-medium text-muted-foreground mb-1.5">{label}</p>
      <p className="text-sm text-foreground/90 leading-relaxed whitespace-pre-wrap">{children}</p>
    </div>
  );
}

function BoxList({
  label,
  variant,
  items,
}: {
  label: string;
  variant: "success" | "warning" | "error" | "info";
  items?: string[];
}) {
  if (!items?.length) return null;
  return (
    <div className="rounded-lg border border-border/60 bg-muted/30 p-4 flex flex-col gap-3">
      <Badge variant={variant}>{label}</Badge>
      <ul className="text-xs text-foreground/85 leading-relaxed space-y-1.5 list-disc pl-4">
        {items.map((item, i) => (
          <li key={`${item}-${i}`}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

/* ── SectionAccordionItem ── */

function SectionAccordionItem({ value, icon: Icon, label, hasActions, onEdit, onDelete, children }: {
  value: string;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  hasActions: boolean;
  onEdit?: (section: string) => void;
  onDelete?: (section: string) => void;
  children: React.ReactNode;
}) {
  return (
    <AccordionItem
      value={value}
      variant="card"
      className={hasActions ? "group/section" : undefined}
    >
      <AccordionTrigger
        size="lg"
        actions={
          hasActions ? (
            <div className="flex gap-1 opacity-0 group-hover/section:opacity-100 transition-opacity">
              {onEdit && (
                <Button variant="ghost" size="icon-xs" aria-label="Editar" onClick={() => onEdit(value)}>
                  <Pencil />
                </Button>
              )}
              {onDelete && (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Excluir"
                  className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                  onClick={() => onDelete(value)}
                >
                  <Trash2 />
                </Button>
              )}
            </div>
          ) : undefined
        }
      >
        <div className="flex items-center gap-3 flex-1">
          <SectionIcon icon={Icon} />
          <span className="font-semibold text-foreground text-sm">{label}</span>
        </div>
      </AccordionTrigger>
      <AccordionContent>{children}</AccordionContent>
    </AccordionItem>
  );
}
