import { useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { Archive, Eye, MoreVertical, Pencil, Search, Shapes, Trash2 } from "lucide-react";
import { Badge } from "@aira/ui/components/badge";
import { CardTitle } from "@aira/ui/components/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@aira/ui/components/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@aira/ui/components/dropdown-menu";
import { Input } from "@aira/ui/components/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@aira/ui/components/select";
import { EntityCard } from "@/components/shared/EntityCard";
import { CREW_ENGINE_ENABLED } from "@/lib/env";
import { useConfirm } from "@/hooks/use-confirm";
import { MOCK_DELIVERIES } from "@/mocks"; // @mock
import { squadShortName } from "../components/ExpertsExplorerPanel";
import { expertAvatarSrc } from "../lib/expert-avatar";
import { SquadSessionsActivity } from "./SquadSessionsActivity";
import type { Expert, ExpertSquad, HubDelivery } from "../types";

interface LibrarySessionsProps {
  squads: ExpertSquad[];
  /** Catálogo de experts — fonte do filtro de entregáveis (habilidades). */
  experts: Expert[];
}

const PERIOD_OPTIONS = [
  { value: "all", label: "Todo o período" },
  { value: "7", label: "Últimos 7 dias" },
  { value: "30", label: "Últimos 30 dias" },
  { value: "90", label: "Últimos 90 dias" },
] as const;

type Period = (typeof PERIOD_OPTIONS)[number]["value"];

/* Ghost trigger — mesmo padrão do UsageFilters (uso-global). */
const GHOST_TRIGGER =
  "w-auto h-7 border-transparent bg-transparent shadow-none hover:bg-accent/10 hover:border-transparent dark:hover:bg-accent/20 focus-visible:ring-0 focus-visible:border-transparent text-xs gap-1.5 px-2";

/**
 * Tab Sessões — galeria das entregas geradas pelos squads. Cada entrega é
 * um card clicável (ícone do entregável, nome, descrição do modelo e data)
 * que abre a prévia; no hover, um MoreButton dá acesso a editar, arquivar e
 * apagar. Filtros de busca, período, time e entregável no topo.
 */
export function LibrarySessions({ squads, experts }: LibrarySessionsProps) {
  // Lab: com o motor real ligado, Atividades lista as SESSÕES reais persistidas
  // (não as entregas mock). Flag off (VITE_CREW_ENGINE≠1) = galeria mock idêntica.
  //
  // ATENÇÃO: CREW_ENGINE_ENABLED hoje é `true` fixo (lib/env.ts), então o ramo
  // MockDeliveriesGallery abaixo é inalcançável em runtime — segue coberto por
  // teste, mas nada nele chega ao usuário enquanto a flag não voltar a variar.
  if (CREW_ENGINE_ENABLED) {
    return <SquadSessionsActivity />;
  }
  return <MockDeliveriesGallery squads={squads} experts={experts} />;
}

function MockDeliveriesGallery({ squads, experts }: LibrarySessionsProps) {
  const navigate = useNavigate();
  const confirm = useConfirm();
  const [deliveries, setDeliveries] = useState<HubDelivery[]>(MOCK_DELIVERIES);
  const [search, setSearch] = useState("");
  const [period, setPeriod] = useState<Period>("all");
  const [squadFilter, setSquadFilter] = useState("all");
  /** "all" ou `${expertId}:${skillId}` (modelo de entregável de um expert). */
  const [skillFilter, setSkillFilter] = useState("all");
  /** Entrega aberta na prévia (dialog) — null = fechado. */
  const [preview, setPreview] = useState<HubDelivery | null>(null);

  /* Opções do filtro de entregáveis: todas as habilidades do catálogo. */
  const skillOptions = useMemo(
    () =>
      experts.flatMap((expert) =>
        expert.skills.map((skill) => ({
          value: `${expert.id}:${skill.id}`,
          label: skill.name,
        })),
      ),
    [experts],
  );

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const minDate =
      period === "all"
        ? null
        : new Date(Date.now() - Number(period) * 24 * 60 * 60 * 1000);
    return deliveries.filter((d) => {
      if (q && !d.name.toLowerCase().includes(q)) return false;
      if (squadFilter !== "all" && d.squadId !== squadFilter) return false;
      if (skillFilter !== "all" && `${d.expertId}:${d.skillId}` !== skillFilter)
        return false;
      if (minDate && new Date(`${d.date}T00:00:00`) < minDate) return false;
      return true;
    });
  }, [deliveries, search, period, squadFilter, skillFilter]);

  const handleArchive = (delivery: HubDelivery) => {
    setDeliveries((prev) => prev.filter((d) => d.id !== delivery.id));
    toast.success("Entregável arquivado");
  };

  const handleDelete = async (delivery: HubDelivery) => {
    const ok = await confirm({
      title: "Apagar este entregável?",
      description: "O entregável será apagado permanentemente e não pode ser recuperado.",
      confirmLabel: "Apagar",
      tone: "destructive",
    });
    if (!ok) return;
    setDeliveries((prev) => prev.filter((d) => d.id !== delivery.id));
    toast.success("Entregável apagado");
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Filtros — padrão UsageFilters: search + selects ghost inline */}
      <div className="flex flex-wrap items-center gap-1 pb-3">
        <div className="relative">
          <Search className="absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar entregável"
            className="h-7 w-[200px] pl-7 text-xs"
          />
        </div>

        <Select value={period} onValueChange={(v) => setPeriod(v as Period)}>
          <SelectTrigger size="sm" className={`ml-auto ${GHOST_TRIGGER}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PERIOD_OPTIONS.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={squadFilter} onValueChange={setSquadFilter}>
          <SelectTrigger size="sm" className={GHOST_TRIGGER}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos os squads</SelectItem>
            {squads.map((squad) => (
              <SelectItem key={squad.id} value={squad.id}>
                {squadShortName(squad.name)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={skillFilter} onValueChange={setSkillFilter}>
          <SelectTrigger size="sm" className={GHOST_TRIGGER}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos os entregáveis</SelectItem>
            {skillOptions.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Galeria — cards clicáveis, mesmo grid dos demais catálogos */}
      {visible.length === 0 ? (
        <p className="py-12 text-center text-sm text-muted-foreground">
          Nenhum entregável encontrado. Ajuste os filtros e tente novamente.
        </p>
      ) : (
        <div className="grid auto-rows-fr grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3">
          {visible.map((delivery) => (
            <DeliverableCard
              key={delivery.id}
              delivery={delivery}
              squads={squads}
              experts={experts}
              onOpen={() => navigate("/canvas", { state: { delivery } })}
              onPreview={() => setPreview(delivery)}
              onArchive={() => handleArchive(delivery)}
              onDelete={() => handleDelete(delivery)}
            />
          ))}
        </div>
      )}

      <DeliverablePreviewDialog
        delivery={preview}
        squads={squads}
        experts={experts}
        onClose={() => setPreview(null)}
      />
    </div>
  );
}

/** Formata a data ISO (yyyy-mm-dd) da entrega no padrão curto pt-BR. */
function formatDate(date: string): string {
  return new Date(`${date}T00:00:00`).toLocaleDateString("pt-BR");
}

/** Resolve expert, habilidade (modelo) e time de uma entrega. */
function resolveDelivery(
  delivery: HubDelivery,
  squads: ExpertSquad[],
  experts: Expert[],
) {
  const expert = experts.find((e) => e.id === delivery.expertId) ?? null;
  const skill = expert?.skills.find((s) => s.id === delivery.skillId) ?? null;
  const squad = squads.find((t) => t.id === delivery.squadId) ?? null;
  return { expert, skill, squad };
}

/** Card de uma entrega — sem ícone: nome do entregável, descrição do modelo,
    rodapé com o badge da squad (esquerda) e a data (direita), e o MoreButton
    (no hover) com Prévia/Editar/Arquivar/Apagar. */
export function DeliverableCard({
  delivery,
  squads,
  experts,
  onOpen,
  onPreview,
  onArchive,
  onDelete,
}: {
  delivery: HubDelivery;
  squads: ExpertSquad[];
  experts: Expert[];
  /** Abre a entrega no /canvas (canvas com os arquivos, editável). */
  onOpen: () => void;
  /** Prévia dos metadados em dialog (acessível pelo menu ⋮). */
  onPreview: () => void;
  onArchive: () => void;
  onDelete: () => void;
}) {
  const { skill, squad } = resolveDelivery(delivery, squads, experts);

  return (
    <EntityCard
      onClick={onOpen}
      actions={
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="Mais opções"
              onClick={(e) => e.stopPropagation()}
              className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent/20 hover:text-foreground"
            >
              <MoreVertical className="size-3.5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent size="xs" align="end" className="w-44">
            <DropdownMenuItem onSelect={onPreview}>
              <Eye className="mr-2 size-4 text-muted-foreground" />
              Prévia
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onOpen}>
              <Pencil className="mr-2 size-4 text-muted-foreground" />
              Editar
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onArchive}>
              <Archive className="mr-2 size-4 text-muted-foreground" />
              Arquivar
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={onDelete}
              className="text-destructive focus:bg-destructive/10 focus:text-destructive"
            >
              <Trash2 className="mr-2 size-4" />
              Apagar
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      }
      title={
        <>
          <CardTitle size="sm" lines={2}>
            {delivery.name}
          </CardTitle>
          {skill?.description && (
            <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
              {skill.description}
            </p>
          )}
        </>
      }
      footer={
        <>
          <Badge
            variant="default"
            className="text-[10px] font-medium px-1.5 py-0 h-4 shrink-0"
          >
            {squad ? squadShortName(squad.name) : "Sem squad"}
          </Badge>
          <span className="text-[10px] text-muted-foreground tabular-nums">
            {formatDate(delivery.date)}
          </span>
        </>
      }
    />
  );
}

/** Prévia da entrega — detalhes em dialog (modelo, time, expert, data, artefatos). */
function DeliverablePreviewDialog({
  delivery,
  squads,
  experts,
  onClose,
}: {
  delivery: HubDelivery | null;
  squads: ExpertSquad[];
  experts: Expert[];
  onClose: () => void;
}) {
  return (
    <Dialog open={delivery !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md">
        {delivery && (
          <DeliverablePreviewBody
            delivery={delivery}
            squads={squads}
            experts={experts}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function DeliverablePreviewBody({
  delivery,
  squads,
  experts,
}: {
  delivery: HubDelivery;
  squads: ExpertSquad[];
  experts: Expert[];
}) {
  const { expert, skill, squad } = resolveDelivery(delivery, squads, experts);

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <Shapes className="size-5 shrink-0 text-muted-foreground" />
          <span className="min-w-0 truncate">{delivery.name}</span>
        </DialogTitle>
      </DialogHeader>

      <div className="flex flex-col gap-3 py-2">
        <PreviewField label="Modelo">{skill?.name ?? "—"}</PreviewField>
        <PreviewField label="Squad">
          {squad ? squadShortName(squad.name) : "Sem squad"}
        </PreviewField>
        <PreviewField label="Expert">
          {expert ? (
            <span className="flex items-center gap-1.5">
              <img
                src={expertAvatarSrc(expert)}
                alt=""
                className="size-4 shrink-0 rounded-full bg-muted"
              />
              {expert.name}
            </span>
          ) : (
            "—"
          )}
        </PreviewField>
        <PreviewField label="Data">{formatDate(delivery.date)}</PreviewField>

        <div className="flex flex-col gap-1.5 border-t border-border/50 pt-3">
          <p className="text-[11px] font-medium text-muted-foreground">Artefatos</p>
          <div className="flex flex-wrap gap-1">
            {delivery.artifacts.map((artifact) => (
              <Badge key={artifact} variant="default" size="2xs">
                {artifact}
              </Badge>
            ))}
          </div>
        </div>

        {skill?.description && (
          <p className="text-xs leading-relaxed text-muted-foreground">
            {skill.description}
          </p>
        )}
      </div>
    </>
  );
}

function PreviewField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0 truncate text-right text-foreground/90">{children}</span>
    </div>
  );
}
