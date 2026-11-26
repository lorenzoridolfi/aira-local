/**
 * QualiCard.tsx — Card de pesquisa qualitativa para o grid de /personas.
 * Estrutura espelhada do card de cluster (SyntheticUsersGrid), com ícone
 * de chart no lugar do AvatarGroup.
 */

import { useState } from "react";
import { useNavigate } from "react-router";
import { ClipboardPen, Download, Eye, FileDown, MoreVertical, Tag as TagIcon, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@aira/ui/components/badge";
import { Card, CardTitle } from "@aira/ui/components/card";
import { Checkbox } from "@aira/ui/components/checkbox";
import { Heading } from "@aira/ui/components/heading";
import { IconButton } from "@aira/ui/components/icon-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@aira/ui/components/dropdown-menu";
import {
  ResponsiveAlertDialog,
  ResponsiveAlertDialogAction,
  ResponsiveAlertDialogCancel,
  ResponsiveAlertDialogContent,
  ResponsiveAlertDialogDescription,
  ResponsiveAlertDialogFooter,
  ResponsiveAlertDialogHeader,
  ResponsiveAlertDialogTitle,
} from "@/components/shared/responsive-modal";
import { cn } from "@/lib/utils";
import { rotuloDaTag, TagIconButton, TagMenuItems } from "@/features/review/components/TagPicker";
import { OPCOES_DE_PDF, type PdfDaPesquisa } from "../lib/baixar-pesquisa";
import { getGroupAudience } from "@/features/synthetic-users/components/persona-card-helpers";
import type { PersonaGroup } from "@/features/synthetic-users/types";
import { useReview, type ReviewState, type ReviewGroup } from "@/providers/ReviewContext";
import {
  MOCK_PERSONA_GROUPS,
  MOCK_OUVINTES_BLOCKS,
  MOCK_OUVINTES_OBJETIVO,
  MOCK_DONOS_VEICULOS_VIBRA_BLOCKS,
  MOCK_DONOS_VEICULOS_VIBRA_OBJETIVO,
  MOCK_MECANICOS_VIBRA_BLOCKS,
  MOCK_MECANICOS_VIBRA_OBJETIVO,
  type QuestionnaireBlock,
} from "@/mocks";

/**
 * Mapa clusterId → (blocos, objetivo) usado para hidratar o ReviewContext ao
 * abrir /research a partir de um QualiCard. Novos grupos Quali devem
 * ser adicionados aqui junto com seu questionário.
 */
const RESEARCH_BY_CLUSTER: Record<
  string,
  { blocks: QuestionnaireBlock[]; objetivo: string } | undefined
> = {
  "ouvintes-mundo-livre": {
    blocks: MOCK_OUVINTES_BLOCKS,
    objetivo: MOCK_OUVINTES_OBJETIVO,
  },
  "donos-veiculos-vibra": {
    blocks: MOCK_DONOS_VEICULOS_VIBRA_BLOCKS,
    objetivo: MOCK_DONOS_VEICULOS_VIBRA_OBJETIVO,
  },
  "mecanicos-vibra": {
    blocks: MOCK_MECANICOS_VIBRA_BLOCKS,
    objetivo: MOCK_MECANICOS_VIBRA_OBJETIVO,
  },
};

function buildReviewFromResearch(
  clusterId: string | undefined,
  current: ReviewState | null,
): ReviewState | null {
  if (!clusterId) return null;
  const cluster = MOCK_PERSONA_GROUPS.find((c) => c.id === clusterId);
  if (!cluster) return null;
  const research = RESEARCH_BY_CLUSTER[clusterId];
  const group: ReviewGroup = {
    id: cluster.id,
    label: cluster.label,
    description: cluster.description,
    attributes: cluster.attributes?.map((a) => ({ label: a.label, value: String(a.value) })),
  };
  return {
    name: cluster.briefing?.name ?? cluster.label,
    descricao: cluster.description,
    objetivos: research?.objetivo ?? cluster.briefing?.objetivos ?? current?.objetivos ?? "",
    template: cluster.briefing?.template ?? current?.template,
    contextFileNames: cluster.briefing?.contextFileNames ?? current?.contextFileNames,
    participantes: cluster.participantes ?? cluster.sample_count ?? cluster.persona_ids?.length ?? 0,
    groups: [group],
    questionnaireBlocks: research?.blocks ?? current?.questionnaireBlocks,
    phase: "interviews",
    returnTo: current?.returnTo,
  };
}

export interface QualiCardData {
  id: string;
  title: string;
  generated_at: string | Date;
  participants: number;
  creator?: string;
  /** Cluster/grupo de personas associado. Usado para hidratar o ReviewContext
   * ao abrir /research e exibir o resultado correto do grupo. */
  clusterId?: string;
  /** Tag gravada na pesquisa (`tags` do GET /personas/entrevistas). */
  tags?: string[];
  /** Nome do grupo entrevistado (`grupo.label` do GET /personas/entrevistas). */
  groupName?: string;
  /** Público do grupo, para o "B2B · 12" do rodapé, como no card de personas. */
  groupType?: PersonaGroup["tipo"];
}

/** A tag do badge: a gravada na pesquisa; sem ela, a do grupo de mock. */
function getResearchTag(research: QualiCardData): string | undefined {
  if (research.tags?.length) return research.tags[0];
  const cluster = research.clusterId
    ? MOCK_PERSONA_GROUPS.find((c) => c.id === research.clusterId)
    : undefined;
  return cluster?.tags?.[0];
}

/**
 * Estado + ações compartilhados por QualiCard e QualiListItem (abrir resultado
 * e confirmar exclusão). Os dois variantes tinham implementações idênticas;
 * a ordem dos hooks é a mesma que existia em cada componente.
 */
function useQualiActions(
  research: QualiCardData,
  onDelete?: (id: string) => void | Promise<void>,
  onOpen?: (id: string) => void | Promise<void>,
) {
  const navigate = useNavigate();
  const { review, setReview } = useReview();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isOpening, setIsOpening] = useState(false);

  const openResult = async () => {
    if (onOpen) {
      if (isOpening) return;
      setIsOpening(true);
      try {
        await onOpen(research.id);
      } finally {
        setIsOpening(false);
      }
    } else {
      const next = buildReviewFromResearch(research.clusterId, review);
      if (next) setReview(next);
      navigate(`/quali/${research.id}/research`);
    }
  };

  const handleConfirmDelete = async () => {
    if (!onDelete) return;
    setIsDeleting(true);
    try {
      await onDelete(research.id);
      toast.success("Pesquisa apagada", { description: research.title });
      setConfirmOpen(false);
    } catch {
      toast.error("Não foi possível apagar. Tente novamente.");
    } finally {
      setIsDeleting(false);
    }
  };

  return { confirmOpen, setConfirmOpen, isDeleting, isOpening, openResult, handleConfirmDelete };
}

interface QualiCardProps {
  research: QualiCardData;
  isSelected?: boolean;
  onToggleSelection?: (id: string) => void;
  onDelete?: (id: string) => void | Promise<void>;
  /** Abre a pesquisa em modo edição no wizard. A hidratação real vem do parent. */
  onEdit?: (id: string) => void | Promise<void>;
  /** Quando presente, abre o resultado real (fetch + navigate feitos pelo parent). */
  onOpen?: (id: string) => void | Promise<void>;
  /** Baixa o PDF escolhido sem abrir o resultado. */
  onDownload?: (id: string, tipo: PdfDaPesquisa) => void;
  /** Troca a tag da pesquisa (single-select; `[]` tira a tag). */
  onChangeTags?: (id: string, tags: string[]) => void;
  /** Tags das outras pesquisas, sugeridas junto com o catálogo local. */
  knownTags?: string[];
  /** Exporta o relatório de uso da LLM da pesquisa (item do ⋮). Só `mjv-admin`: sem o
   *  handler o item não aparece. */
  onExportLlmReport?: (research: QualiCardData) => void;
}

/** As opções do "Baixar", as mesmas do cabeçalho do resultado: o completo e,
    sob "Somente", cada parte. */
function ItensDeBaixar({ onEscolher }: { onEscolher: (tipo: PdfDaPesquisa) => void }) {
  const [tudo, ...partes] = OPCOES_DE_PDF;
  return (
    <>
      <DropdownMenuItem onSelect={() => onEscolher(tudo.tipo)}>{tudo.rotulo}</DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuLabel className="text-[11px] font-medium text-muted-foreground">Somente</DropdownMenuLabel>
      {partes.map((o) => (
        <DropdownMenuItem key={o.tipo} onSelect={() => onEscolher(o.tipo)}>
          {o.rotulo}
        </DropdownMenuItem>
      ))}
    </>
  );
}

interface MenuDaPesquisaProps {
  research: QualiCardData;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDownload?: (id: string, tipo: PdfDaPesquisa) => void;
  onChangeTags?: (id: string, tags: string[]) => void;
  knownTags?: string[];
  onExportLlmReport?: (research: QualiCardData) => void;
  /** Abre a confirmação de apagar, que é de quem chama. */
  onDelete?: () => void;
}

/** O ⋮ do card da pesquisa: Baixar, Trocar tag, Exportar relatório de LLM e
    Apagar, como o do card do grupo de personas. Sem nenhuma ação, ele não aparece. */
function MenuDaPesquisa({
  research,
  open,
  onOpenChange,
  onDownload,
  onChangeTags,
  knownTags,
  onExportLlmReport,
  onDelete,
}: MenuDaPesquisaProps) {
  if (!onDownload && !onChangeTags && !onExportLlmReport && !onDelete) return null;
  const tags = research.tags ?? [];
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="inline-flex items-center justify-center rounded-md h-7 w-7 text-muted-foreground hover:bg-accent/20 hover:text-foreground transition-colors"
          aria-label="Mais opções"
          onClick={(e) => e.stopPropagation()}
        >
          <MoreVertical className="w-3.5 h-3.5" />
        </button>
      </DropdownMenuTrigger>
      {/* O menu vive num portal, mas o clique ainda sobe pela árvore do React
          até o card, que abriria o resultado. */}
      <DropdownMenuContent size="xs" align="end" className="w-48" onClick={(e) => e.stopPropagation()}>
        {onDownload && (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Download className="h-4 w-4 mr-2 text-muted-foreground" />
              Baixar
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-52">
              <ItensDeBaixar onEscolher={(tipo) => onDownload(research.id, tipo)} />
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}
        {onChangeTags && (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <TagIcon className="h-4 w-4 mr-2 text-muted-foreground" />
              {rotuloDaTag(tags)}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-56">
              <TagMenuItems
                value={tags}
                onChange={(next) => onChangeTags(research.id, next)}
                onDone={() => onOpenChange(false)}
                extraTags={knownTags}
                allowRemove
              />
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}
        {onExportLlmReport && (
          <DropdownMenuItem onSelect={() => onExportLlmReport(research)}>
            <FileDown className="h-4 w-4 mr-2 text-muted-foreground" />
            Exportar relatório de LLM
          </DropdownMenuItem>
        )}
        {(onDownload || onChangeTags || onExportLlmReport) && onDelete && <DropdownMenuSeparator />}
        {onDelete && (
          <DropdownMenuItem
            onSelect={onDelete}
            className="text-destructive focus:text-destructive focus:bg-destructive/10"
          >
            <Trash2 className="h-4 w-4 mr-2" />
            Apagar
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** "B2B · 12", como no rodapé do card de personas; sem público, só o número. */
function Contagem({ research }: { research: QualiCardData }) {
  const audience = getGroupAudience({ tipo: research.groupType });
  return (
    <>
      {audience && (
        <>
          {audience}
          <span aria-hidden="true" className="mx-1">·</span>
        </>
      )}
      {research.participants}
    </>
  );
}

function formatShortDate(isoString: string | Date | undefined): string {
  if (!isoString) return "";
  const d = typeof isoString === "string" ? new Date(isoString) : isoString;
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export function QualiCard({
  research,
  isSelected = false,
  onToggleSelection,
  onDelete,
  onOpen,
  onDownload,
  onChangeTags,
  knownTags,
  onExportLlmReport,
}: QualiCardProps) {
  const { confirmOpen, setConfirmOpen, isDeleting, isOpening, openResult, handleConfirmDelete } =
    useQualiActions(research, onDelete, onOpen);
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <Card
      className={cn(
        "relative flex flex-col items-start h-full overflow-hidden group cursor-pointer border-border bg-card transition-all duration-300 hover:bg-accent/10 hover:border-primary/50 gap-0 p-4 rounded-lg",
        isSelected && "border-primary bg-primary/5",
        isOpening && "cursor-wait opacity-70"
      )}
      onClick={() => { if (!menuOpen) openResult(); }}
    >
      <div
        className={cn(
          "absolute top-2 right-3 z-10 flex items-center gap-0.5 transition-opacity duration-200",
          isSelected ? "opacity-100" : "opacity-0 group-hover:opacity-100"
        )}
      >
        {/* Baixar · Trocar tag · Exportar relatório de LLM · Apagar, como o menu
            do grupo de personas. Sem nenhuma delas o ⋮ não aparece, que abriria vazio. */}
        <MenuDaPesquisa
          research={research}
          open={menuOpen}
          onOpenChange={setMenuOpen}
          onDownload={onDownload}
          onChangeTags={onChangeTags}
          knownTags={knownTags}
          onExportLlmReport={onExportLlmReport}
          onDelete={onDelete ? () => setConfirmOpen(true) : undefined}
        />
        {onToggleSelection && (
          <Checkbox
            checked={isSelected}
            onCheckedChange={() => onToggleSelection(research.id)}
            onClick={(e) => e.stopPropagation()}
            className="size-4 bg-background dark:bg-foreground/10 shadow-sm"
          />
        )}
      </div>

      {/* pr-14 deixa a coluna do nome livre do ⋮/checkbox do canto. */}
      <div className="mb-3 flex w-full min-w-0 items-center gap-1.5 pr-14">
        <div className="flex items-center justify-center size-6 shrink-0 rounded-md bg-muted text-muted-foreground">
          <ClipboardPen className="size-4" />
        </div>
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-[9px] font-semibold tracking-wide text-muted-foreground normal-case leading-none">
            Quali
          </span>
          {research.groupName && (
            <span
              className="truncate text-[9px] text-muted-foreground leading-none"
              title={research.groupName}
            >
              {research.groupName}
            </span>
          )}
        </div>
      </div>

      <CardTitle size="sm" lines={2}>{research.title}</CardTitle>

      <div className="flex items-center justify-between w-full mt-auto pt-2 gap-2">
        {getResearchTag(research) && (
          <Badge variant="default" className="text-[10px] font-medium px-1.5 py-0 h-4 shrink-0">
            {getResearchTag(research)}
          </Badge>
        )}
        {/* Como no PersonaCard: "B2B · 12" na direita, com ou sem tag. */}
        <span className="text-[10px] text-muted-foreground tabular-nums font-semibold ml-auto shrink-0">
          <Contagem research={research} />
        </span>
      </div>

      <ResponsiveAlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <ResponsiveAlertDialogContent mobileClassName="px-4" onClick={(e) => e.stopPropagation()}>
          <ResponsiveAlertDialogHeader>
            <ResponsiveAlertDialogTitle>Apagar "{research.title}"?</ResponsiveAlertDialogTitle>
            <ResponsiveAlertDialogDescription>
              A pesquisa será removida da sua lista.
            </ResponsiveAlertDialogDescription>
          </ResponsiveAlertDialogHeader>
          <ResponsiveAlertDialogFooter>
            <ResponsiveAlertDialogCancel disabled={isDeleting}>Cancelar</ResponsiveAlertDialogCancel>
            <ResponsiveAlertDialogAction
              onClick={handleConfirmDelete}
              disabled={isDeleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isDeleting ? "Apagando…" : "Apagar"}
            </ResponsiveAlertDialogAction>
          </ResponsiveAlertDialogFooter>
        </ResponsiveAlertDialogContent>
      </ResponsiveAlertDialog>
    </Card>
  );
}

/* ── List variant ─────────────────────────────────────── */

interface QualiListItemProps {
  research: QualiCardData;
  isFirst?: boolean;
  isSelected?: boolean;
  onToggleSelection?: (id: string) => void;
  onView?: (research: QualiCardData) => void;
  onEdit?: (research: QualiCardData) => void;
  onDelete?: (id: string) => void | Promise<void>;
  /** Quando presente, abre o resultado real (fetch + navigate feitos pelo parent). */
  onOpen?: (id: string) => void | Promise<void>;
  /** Baixa o PDF escolhido sem abrir o resultado. */
  onDownload?: (id: string, tipo: PdfDaPesquisa) => void;
  /** Troca a tag da pesquisa (single-select; `[]` tira a tag). */
  onChangeTags?: (id: string, tags: string[]) => void;
  /** Tags das outras pesquisas, sugeridas junto com o catálogo local. */
  knownTags?: string[];
}

export function QualiListItem({
  research,
  isFirst = false,
  isSelected = false,
  onToggleSelection,
  onView,
  onDelete,
  onOpen,
  onDownload,
  onChangeTags,
  knownTags,
}: QualiListItemProps) {
  const { confirmOpen, setConfirmOpen, isDeleting, isOpening, openResult, handleConfirmDelete } =
    useQualiActions(research, onDelete, onOpen);
  // Menu de baixar ou de tag aberto: os ícones ficam à vista, e o clique que o
  // fecha não marca nem abre a linha.
  const [menuAberto, setMenuAberto] = useState(false);

  const handleRowClick = () => {
    if (menuAberto) return;
    if (onToggleSelection) {
      onToggleSelection(research.id);
    } else {
      openResult();
    }
  };

  const handleView = () => {
    if (onView) onView(research);
    else openResult();
  };

  return (
    <div // NOSONAR
      // A linha aninha Checkbox e botões de ação com `e.stopPropagation()`
      // próprios; virar <button> nativo geraria botão-dentro-de-botão (HTML
      // inválido) e quebraria esse isolamento de clique. `role="button"` +
      // `tabIndex`/`onKeyDown` abaixo já cobrem a semântica e o teclado.
      role="button"
      tabIndex={0}
      aria-pressed={onToggleSelection ? isSelected : undefined}
      onClick={handleRowClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handleRowClick();
        }
      }}
      className={cn(
        "group flex flex-col md:flex-row md:items-center gap-1.5 md:gap-3 px-4 py-3 bg-card hover:bg-accent/10 cursor-pointer transition-colors duration-200",
        !isFirst && "border-t border-border",
        isSelected && "bg-primary/5",
        isOpening && "cursor-wait opacity-70"
      )}
    >
      {/* Row 1 (mobile) / Left+name (desktop) */}
      <div className="flex items-center gap-3 min-w-0 md:contents">
        {/* Sem seleção (tool de pesquisa do usuário desligada) o checkbox some,
            como no card, e o clique na linha abre o resultado. */}
        {onToggleSelection && (
          <Checkbox
            checked={isSelected}
            onCheckedChange={() => onToggleSelection(research.id)}
            onClick={(e) => e.stopPropagation()}
            className="size-4 shrink-0 bg-background dark:bg-foreground/10 shadow-sm"
          />
        )}

        <div className="flex items-center gap-1.5 shrink-0 w-[60px]">
          <div className="flex items-center justify-center size-6 rounded-md bg-muted text-muted-foreground">
            <ClipboardPen className="size-4" />
          </div>
          <span className="text-[9px] font-semibold tracking-wide text-muted-foreground normal-case leading-none">
            Quali
          </span>
        </div>

        <div className="min-w-0 flex-1 md:w-[400px] md:flex-initial flex flex-col justify-center">
          <Heading variant="h6" as="h4" weight="medium" className="truncate">
            {research.title}
          </Heading>
          {research.groupName && (
            <span className="truncate text-[11px] text-muted-foreground" title={research.groupName}>
              {research.groupName}
            </span>
          )}
        </div>

        {/* Count em mobile fica no fim da row 1 */}
        <span className="md:hidden text-xs text-muted-foreground tabular-nums font-semibold shrink-0">
          <Contagem research={research} />
        </span>
      </div>

      {/* Row 2 (mobile) / inline (desktop): Date + Tag + Actions + Count desktop */}
      <div className="flex items-center gap-2 md:gap-3 pl-[80px] md:pl-0 md:contents">
        <span className="text-[10px] text-muted-foreground shrink-0 tabular-nums">
          {formatShortDate(research.generated_at)}
        </span>
        {getResearchTag(research) && (
          <Badge variant="default" className="text-[10px] font-medium px-1.5 py-0 h-4 shrink-0">
            {getResearchTag(research)}
          </Badge>
        )}

        {/* Olho · tag · baixar · lixeira, como a linha do grupo de personas. */}
        <div
          className={cn(
            "hidden md:flex items-center gap-0.5 shrink-0 ml-auto transition-opacity",
            menuAberto ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"
          )}
        >
          {/* animate={false}: a linha é `group`, e o group-hover do IconButton aumentaria os ícones todos ao passar na linha. */}
          <IconButton
            size="xs"
            label="Ver resultado"
            animate={false}
            className="text-muted-foreground"
            onClick={(e) => {
              e.stopPropagation();
              handleView();
            }}
          >
            <Eye />
          </IconButton>
          {onChangeTags && (
            <TagIconButton
              value={research.tags ?? []}
              onChange={(next) => onChangeTags(research.id, next)}
              extraTags={knownTags}
              onOpenChange={setMenuAberto}
            />
          )}
          {onDownload && (
            <DropdownMenu onOpenChange={setMenuAberto}>
              <DropdownMenuTrigger asChild>
                <IconButton
                  size="xs"
                  label="Baixar"
                  animate={false}
                  className="text-muted-foreground"
                  onClick={(e) => e.stopPropagation()}
                >
                  <Download />
                </IconButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                size="xs"
                align="end"
                className="w-52"
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
              >
                <ItensDeBaixar onEscolher={(tipo) => onDownload(research.id, tipo)} />
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {onDelete && (
            <IconButton
              size="xs"
              label="Apagar"
              animate={false}
              className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              onClick={(e) => {
                e.stopPropagation();
                setConfirmOpen(true);
              }}
            >
              <Trash2 />
            </IconButton>
          )}
        </div>

        <span className="hidden md:inline text-xs text-muted-foreground tabular-nums font-semibold shrink-0">
          <Contagem research={research} />
        </span>
      </div>

      <ResponsiveAlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <ResponsiveAlertDialogContent mobileClassName="px-4">
          <ResponsiveAlertDialogHeader>
            <ResponsiveAlertDialogTitle>Apagar "{research.title}"?</ResponsiveAlertDialogTitle>
            <ResponsiveAlertDialogDescription>
              A pesquisa será removida da sua lista.
            </ResponsiveAlertDialogDescription>
          </ResponsiveAlertDialogHeader>
          <ResponsiveAlertDialogFooter>
            <ResponsiveAlertDialogCancel disabled={isDeleting}>Cancelar</ResponsiveAlertDialogCancel>
            <ResponsiveAlertDialogAction
              onClick={handleConfirmDelete}
              disabled={isDeleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isDeleting ? "Apagando…" : "Sim, apagar"}
            </ResponsiveAlertDialogAction>
          </ResponsiveAlertDialogFooter>
        </ResponsiveAlertDialogContent>
      </ResponsiveAlertDialog>
    </div>
  );
}
