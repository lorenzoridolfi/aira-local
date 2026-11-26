import { useEffect, useMemo, useState } from 'react';
import { Mail, Pause, Play, Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@aira/ui/components/button';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@aira/ui/components/accordion';
import {
  type EmailScenarioRef,
  type EmailSectionId,
} from '../../lib/email-scenarios';
import { type EmailLocale, type EmailProfile, PROFILE_LABEL } from '../../types/email-template';
import { useEmailScenarios } from '../../hooks/use-email-scenarios';
import { EmailScenarioEditor } from './EmailScenarioEditor';
import { DeleteScenarioDialog } from './DeleteScenarioDialog';
import { CreateScenarioDialog } from './CreateScenarioDialog';

export type SystemSectionId = Exclude<EmailSectionId, 'template'>;

interface EmailSectionListProps {
  /** Locale transversal — controlado pelo dropdown do PageHeader. */
  locale: EmailLocale;
  /** Categoria que abre por default no accordion (ex: vindo da URL). */
  initialSection?: SystemSectionId;
  /** Role atual (controlada pelo SettingsView; role tabs vivem lá). */
  role: EmailProfile;
  /** Cenário selecionado (controlado via URL pelo SettingsView). */
  selectedScenarioId: string | null;
  onSelectScenario: (id: string | null) => void;
}

const SYSTEM_SECTIONS: readonly { id: SystemSectionId; label: string }[] = [
  { id: 'notifications', label: 'Notificações' },
  { id: 'security', label: 'Segurança' },
  { id: 'billing', label: 'Cobrança' },
];

/**
 * Lista vertical de cenários (esquerda) agrupados em accordions por
 * categoria + editor de mensagem única (direita).
 *
 * Acima dos accordions: tabs de role (Admin / User / MJV). A role
 * filtra os cenários visíveis em cada accordion (mostra só os que
 * têm `applicableProfiles.includes(role)`). Quando a role muda e o
 * cenário selecionado não se aplica, faz auto-pick do primeiro
 * aplicável e abre a categoria que o contém.
 *
 * Catálogo é mergeado via `useEmailScenarios` — estático ∪ custom
 * (criados pelo admin) − deletados (soft delete via overlay).
 */
export function EmailSectionList({
  locale,
  initialSection = 'notifications',
  role,
  selectedScenarioId,
  onSelectScenario,
}: EmailSectionListProps) {
  const {
    scenariosBySection,
    isPaused,
    isCustom,
    togglePause,
    remove,
    create,
  } = useEmailScenarios();

  const filteredBySection = useMemo<Record<SystemSectionId, EmailScenarioRef[]>>(() => {
    const map = {
      notifications: [] as EmailScenarioRef[],
      security: [] as EmailScenarioRef[],
      billing: [] as EmailScenarioRef[],
    } satisfies Record<SystemSectionId, EmailScenarioRef[]>;
    for (const { id } of SYSTEM_SECTIONS) {
      map[id] = scenariosBySection[id].filter((s) =>
        s.applicableProfiles.includes(role),
      );
    }
    return map;
  }, [scenariosBySection, role]);

  // Index plano (com seção) — usado pra resolver `selected` e fallbacks.
  const allScenarios = useMemo(
    () =>
      SYSTEM_SECTIONS.flatMap(({ id }) =>
        scenariosBySection[id].map((scenario) => ({ section: id, scenario })),
      ),
    [scenariosBySection],
  );

  const allIds = useMemo(
    () => new Set(allScenarios.map((a) => a.scenario.id)),
    [allScenarios],
  );

  // Default: a accordion da `initialSection` já abre, pra mostrar o
  // cenário auto-selecionado de cara. Outras só abrem por clique do user.
  const [openSections, setOpenSections] = useState<string[]>([initialSection]);

  // Auto-pick: ao entrar sem `scenario` na URL, seleciona o primeiro
  // cenário aplicável da `initialSection` (fallback em qualquer seção).
  // Garante que o editor à direita nunca fique vazio na primeira load.
  useEffect(() => {
    if (selectedScenarioId) return;
    const first =
      filteredBySection[initialSection][0]?.id ??
      SYSTEM_SECTIONS.flatMap(({ id }) => filteredBySection[id])[0]?.id ??
      null;
    if (first) onSelectScenario(first);
  }, [selectedScenarioId, filteredBySection, initialSection, onSelectScenario]);

  // Sincroniza accordion aberta com cenário selecionado (vindo da URL).
  useEffect(() => {
    if (!selectedScenarioId) return;
    const section = allScenarios.find(
      (a) => a.scenario.id === selectedScenarioId,
    )?.section;
    if (section) {
      setOpenSections((prev) =>
        prev.includes(section) ? prev : [...prev, section],
      );
    }
  }, [selectedScenarioId, allScenarios]);

  // Role-driven: se a seleção atual não se aplica à role (ou sumiu do
  // catálogo), troca pra primeira aplicável e abre a categoria. Sem
  // seleção, nada a corrigir — accordions ficam fechados.
  useEffect(() => {
    if (!selectedScenarioId) return;

    const current = allScenarios.find((a) => a.scenario.id === selectedScenarioId);
    if (current?.scenario.applicableProfiles.includes(role)) return;

    const preferredSection = current?.section ?? initialSection;
    const fallback =
      filteredBySection[preferredSection][0] ??
      SYSTEM_SECTIONS.flatMap(({ id }) => filteredBySection[id])[0] ??
      null;

    if (fallback?.id === selectedScenarioId) return;
    onSelectScenario(fallback?.id ?? null);
    if (fallback) {
      const fallbackSection = SYSTEM_SECTIONS.find(({ id }) =>
        filteredBySection[id].some((s) => s.id === fallback.id),
      )?.id;
      if (fallbackSection) {
        setOpenSections((prev) =>
          prev.includes(fallbackSection) ? prev : [...prev, fallbackSection],
        );
      }
    }
  }, [role, filteredBySection, allScenarios, selectedScenarioId, initialSection, onSelectScenario]);

  const selected: EmailScenarioRef | undefined = allScenarios.find(
    (a) => a.scenario.id === selectedScenarioId,
  )?.scenario;

  // Estado dos modais — delete (alvo) e create (categoria).
  const [deleteTarget, setDeleteTarget] = useState<EmailScenarioRef | null>(null);
  const [createSection, setCreateSection] = useState<SystemSectionId | null>(null);

  const handleTogglePause = (scenarioId: string, label: string) => {
    togglePause(scenarioId)
      .then((nowPaused) => {
        if (nowPaused) {
          toast.info('Cenário pausado', {
            description: `${label} não será disparado até ser reativado.`,
          });
        } else {
          toast.success('Cenário reativado', { description: label });
        }
      })
      .catch(() => {
        toast.error('Erro ao alterar estado do cenário');
      });
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    const wasSelected = deleteTarget.id === selectedScenarioId;
    const targetLabel = deleteTarget.label;
    setDeleteTarget(null);
    remove(deleteTarget.id)
      .then(() => {
        toast.success('Cenário removido', { description: targetLabel });
        if (wasSelected) onSelectScenario(null);
      })
      .catch(() => {
        toast.error('Erro ao remover cenário');
      });
  };

  const handleCreate = (section: SystemSectionId, scenario: EmailScenarioRef) => {
    create(section, scenario)
      .then(() => {
        toast.success('Cenário criado', { description: scenario.label });
        onSelectScenario(scenario.id);
        setOpenSections((prev) => (prev.includes(section) ? prev : [...prev, section]));
      })
      .catch(() => {
        toast.error('Erro ao criar cenário');
      });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[45fr_55fr] gap-6 items-start">
      {/* Coluna esquerda — 45%; alinha com a coluna esquerda da tab
          "Template de convite". Role tabs vivem fora (SettingsView). */}
      <div className="min-w-0 flex flex-col gap-3 lg:pr-8">
        <Accordion
          type="multiple"
          value={openSections}
          onValueChange={setOpenSections}
          className="flex flex-col"
        >
          {SYSTEM_SECTIONS.map(({ id, label }) => {
            const scenarios = filteredBySection[id];
            // Categorias sem cenários aplicáveis à role atual ficam ocultas —
            // evita accordion vazio e ruído visual ao trocar de role.
            if (scenarios.length === 0) return null;
            return (
              <AccordionItem key={id} value={id}>
                <AccordionTrigger
                  chevronPosition="left"
                  className="px-2.5 py-3 text-sm font-medium text-secondary-foreground hover:bg-accent/10 hover:text-accent-foreground hover:no-underline"
                >
                  <span className="flex-1 text-left">{label}</span>
                  <span className="text-xs font-normal text-muted-foreground/70 tabular-nums">
                    {scenarios.length}
                  </span>
                </AccordionTrigger>
                <AccordionContent className="pb-3 flex flex-col gap-2">
                  <nav aria-label={label} className="flex flex-col divide-y divide-border/60">
                    {scenarios.map((s) => (
                      <ScenarioButton
                        key={s.id}
                        scenario={s}
                        selected={s.id === selectedScenarioId}
                        paused={isPaused(s.id)}
                        custom={isCustom(s.id)}
                        onSelect={() => onSelectScenario(s.id)}
                        onTogglePause={() => handleTogglePause(s.id, s.label)}
                        onRemove={() => setDeleteTarget(s)}
                      />
                    ))}
                  </nav>
                  {/* Ação secundária — ghost xs, alinhada à esquerda
                      como os itens da lista, com cor muted pra não
                      competir com cenários existentes. */}
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="w-full justify-start gap-1.5 text-muted-foreground hover:text-foreground"
                    onClick={() => setCreateSection(id)}
                  >
                    <Plus />
                    Criar novo
                  </Button>
                </AccordionContent>
              </AccordionItem>
            );
          })}
        </Accordion>
      </div>

      {/* Coluna direita — 55% do espaço disponível, padronizado com a
          tab "Template de convite". */}
      <section className="min-w-0 w-full">
        {selected ? (
          <EmailScenarioEditor scenario={selected} locale={locale} />
        ) : (
          <EmptyEditor role={role} />
        )}
      </section>

      <DeleteScenarioDialog
        open={deleteTarget !== null}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        scenarioLabel={deleteTarget?.label ?? null}
        isCustom={deleteTarget ? isCustom(deleteTarget.id) : false}
        onConfirm={handleConfirmDelete}
      />

      <CreateScenarioDialog
        open={createSection !== null}
        onOpenChange={(o) => !o && setCreateSection(null)}
        section={createSection}
        sectionLabel={
          createSection
            ? SYSTEM_SECTIONS.find((s) => s.id === createSection)?.label ?? ''
            : ''
        }
        existingIds={allIds}
        onCreate={handleCreate}
      />
    </div>
  );
}

interface ScenarioButtonProps {
  scenario: EmailScenarioRef;
  selected: boolean;
  paused: boolean;
  custom: boolean;
  onSelect: () => void;
  onTogglePause: () => void;
  onRemove: () => void;
}

/** Tom do botão de cenário — pausado atenua, mesmo estando selecionado. */
function scenarioToneClass(paused: boolean, selected: boolean): string {
  if (paused) return 'text-muted-foreground/60';
  if (selected) return 'text-accent-foreground';
  return 'text-secondary-foreground/80 hover:bg-accent/10 hover:text-accent-foreground';
}

function ScenarioButton({
  scenario,
  selected,
  paused,
  custom,
  onSelect,
  onTogglePause,
  onRemove,
}: ScenarioButtonProps) {
  // Paused: select fica disabled (não pode editar) e o label fica
  // atenuado. O botão de pause/resume continua clicável pra reverter.
  return (
    <div
      className={`group relative flex items-stretch transition-colors ${scenarioToneClass(paused, selected)}`}
    >
      <button
        type="button"
        onClick={onSelect}
        disabled={paused}
        aria-current={selected ? 'true' : undefined}
        className={`flex-1 min-w-0 flex items-center gap-1.5 px-2.5 py-2.5 text-left text-sm leading-tight transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-not-allowed ${
          selected && !paused ? 'font-semibold' : ''
        }`}
      >
        <span className={`truncate flex-1 ${paused ? 'line-through' : ''}`}>{scenario.label}</span>
        {custom && (
          <span className="shrink-0 text-[10px] font-normal text-muted-foreground/70">
            custom
          </span>
        )}
      </button>
      {/* Pause/Resume — sempre visível quando pausado (afirma o estado);
          em hover quando ativo. */}
      <button
        type="button"
        onClick={onTogglePause}
        aria-label={paused ? `Reativar ${scenario.label}` : `Pausar ${scenario.label}`}
        aria-pressed={paused}
        className={`mr-1 self-center inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent/20 hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50 transition-opacity ${
          paused ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
        }`}
      >
        {paused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
      </button>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remover ${scenario.label}`}
        className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 mr-1 self-center inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent/20 hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50 transition-opacity"
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}

function EmptyEditor({ role }: { role: EmailProfile }) {
  const label = PROFILE_LABEL[role] ?? 'este perfil';
  return (
    <div className="rounded-md border border-dashed border-border/60 bg-muted/20 flex flex-col items-center justify-center min-h-[280px] p-6 text-center gap-2">
      <Mail className="size-5 text-muted-foreground/50" />
      <p className="text-xs text-muted-foreground/70 max-w-[280px] leading-relaxed">
        Nenhum cenário aplicável a {label}. Selecione outra role ou crie um novo cenário.
      </p>
    </div>
  );
}
