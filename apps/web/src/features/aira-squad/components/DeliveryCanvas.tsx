import { useMemo, useState, type ReactNode } from "react";
import { ChevronRight, FileText } from "lucide-react";
import { Badge } from "@aira/ui/components/badge";
import { Card } from "@aira/ui/components/card";
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "@aira/ui/components/collapsible";
import { Heading } from "@aira/ui/components/heading";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { Skeleton } from "@aira/ui/components/skeleton";
import { cn } from "@/lib/utils";
import { expertAvatarSrc } from "../lib/expert-avatar";
import { isNotProvided } from "../lib/not-provided";
import { skillArtifacts } from "../lib/squad";
import type { DeliveryItem, Expert, ExpertSquad, HubTab } from "../types";
import { DeliverableWorkshopPanel } from "./DeliverableWorkshopPanel";
import { CanvasTreePane } from "./CanvasShell";

/** Nome do .md de processo gerado por uma habilidade. */
function processDocFile(item: DeliveryItem): string {
  return `${item.skill.id}.md`;
}

/** "affinity-map.fig" → "Affinity map" (título de seção do documento). */
function sectionTitle(file: string): string {
  const base = file.replace(/\.[a-z0-9]+$/i, "").replace(/-/g, " ");
  return base.charAt(0).toUpperCase() + base.slice(1);
}

/* ── Aba Entregável — o documento final da tarefa, sem sidebar ──────────
   Render no formato dos entregáveis dos flows (documento com seções):
   cada artefato da habilidade final vira uma seção do documento. ── */

export function FinalDeliverableView({
  squad,
  final,
  experts = [],
}: {
  squad: ExpertSquad;
  final: DeliveryItem | null;
  experts?: Expert[];
}) {
  if (!final) return null;

  // Inovação (qualquer variante squad-innovation*): painel de entregável do workshop
  if (squad.id.startsWith("squad-innovation")) {
    return <DeliverableWorkshopPanel squad={squad} experts={experts} />;
  }

  return (
    <ScrollArea className="h-full min-h-0">
      <div className="mx-auto flex max-w-3xl flex-col p-6">
        <article className="flex w-full flex-col gap-6 rounded-2xl border border-border/50 bg-card p-8">
          <header className="flex flex-col gap-1.5">
            <div className="flex items-start justify-between gap-3">
              <p className="text-xs text-muted-foreground">
                {squad.name} / Entregável final
              </p>
            </div>
            <Heading variant="h3" as="h1">
              {final.skill.name}
            </Heading>
            <p className="text-sm text-muted-foreground">{final.skill.description}</p>
            <p className="text-xs text-muted-foreground">
              Consolidado por{" "}
              <span className="text-foreground/80">{final.expert.name}</span>
              {/* Cargo do lead ainda a definir: omite o parêntese quando ausente. */}
              {isNotProvided(squad.leadTitle) ? null : ` (${squad.leadTitle})`}
            </p>
          </header>

          {skillArtifacts(final.skill).map((file) => (
            <section
              key={file}
              className="flex flex-col gap-2.5 border-t border-border/50 pt-5"
            >
              <h2 className="text-sm font-medium text-foreground">
                {sectionTitle(file)}
              </h2>
              <Skeleton className="h-3.5 w-[92%]" />
              <Skeleton className="h-3.5 w-full" />
              <Skeleton className="h-3.5 w-[78%]" />
              <Skeleton className="h-3.5 w-[64%]" />
            </section>
          ))}

          <p className="text-xs text-muted-foreground">
            O documento real será gerado quando as habilidades estiverem
            conectadas.
          </p>
        </article>
      </div>
    </ScrollArea>
  );
}

/* ── Corpo do canvas mock — sidebar de 2 níveis (expert → arquivos do
   processo) + o entregável como slot. Espelha o SquadFilesView do caminho do
   motor: dono das duas abas pra árvore deslizar entre elas (largura 0 ↔ 260px,
   igual ao painel do chat) em vez de montar do nada. ── */

interface ProcessFileRef {
  expertId: string;
  file: string;
}

export function ProcessFilesView({
  squad,
  process,
  tab = "files",
  readoutSlot,
}: {
  squad: ExpertSquad;
  /** Arquivos gerados pelos experts durante a sessão (1 .md por habilidade). */
  process: DeliveryItem[];
  /** Aba ativa do canvas. "deliverable" recolhe a árvore e cede o corpo ao
      readoutSlot; "files" (default) abre a árvore sobre o painel de leitura. */
  tab?: HubTab;
  /** Entregável final, renderizado no corpo quando tab = "deliverable". Chega
      como slot pra árvore poder deslizar entre as abas sem desmontar. */
  readoutSlot?: ReactNode;
}) {
  /* Agrupa por expert preservando a ordem da sessão. */
  const groups = useMemo(() => {
    const byExpert = new Map<string, { expert: Expert; items: DeliveryItem[] }>();
    for (const item of process) {
      const group = byExpert.get(item.expert.id) ?? { expert: item.expert, items: [] };
      group.items.push(item);
      byExpert.set(item.expert.id, group);
    }
    return [...byExpert.values()];
  }, [process]);

  const [openExpertId, setOpenExpertId] = useState<string | null>(
    groups[0]?.expert.id ?? null,
  );
  const [selected, setSelected] = useState<ProcessFileRef | null>(() => {
    const first = groups[0]?.items[0];
    return first ? { expertId: first.expert.id, file: processDocFile(first) } : null;
  });

  const selectedItem =
    process.find(
      (item) =>
        item.expert.id === selected?.expertId &&
        processDocFile(item) === selected.file,
    ) ?? null;

  // Sessão sem arquivos de processo: não há árvore pra deslizar.
  const isEmpty = process.length === 0;
  // A árvore só ocupa largura na aba Arquivos; no Entregável recolhe pra 0 e
  // devolve a tela cheia ao documento final.
  const showTree = tab === "files" && !isEmpty;

  return (
    <div className="flex h-full min-h-0">
      {/* Árvore — o motion (largura 260 ↔ 0, clip, inert) mora no CanvasTreePane,
          compartilhado com os arquivos do motor e com o compor do Estúdio. */}
      <CanvasTreePane open={showTree}>
        <ScrollArea className="flex-1 min-h-0">
          <nav className="flex flex-col gap-0.5 p-3">
            <span className="mb-1 flex h-5 items-center px-2 text-[10px] font-medium tracking-wide text-muted-foreground/60">
              Arquivos
            </span>
            {groups.map(({ expert, items }) => (
              <Collapsible
                key={expert.id}
                open={expert.id === openExpertId}
                onOpenChange={(next) => setOpenExpertId(next ? expert.id : null)}
              >
                <CollapsibleTrigger asChild>
                  <button
                    type="button"
                    className={cn(rowClass(0), "font-medium text-foreground")}
                  >
                    <Chevron open={expert.id === openExpertId} />
                    <img
                      src={expertAvatarSrc(expert)}
                      alt=""
                      className="size-4 shrink-0 rounded-full bg-muted"
                    />
                    <span className="truncate">{expert.name}</span>
                  </button>
                </CollapsibleTrigger>
                <CollapsibleContent className="flex flex-col gap-0.5 pt-0.5">
                  {items.map((item) => {
                    const file = processDocFile(item);
                    const isSelected =
                      selected?.expertId === expert.id && selected.file === file;
                    return (
                      <button
                        key={file}
                        type="button"
                        onClick={() => setSelected({ expertId: expert.id, file })}
                        className={cn(
                          rowClass(1),
                          "text-foreground/80",
                          isSelected && "bg-accent/10 font-medium text-foreground",
                        )}
                      >
                        <FileText className="size-3 shrink-0 text-muted-foreground" />
                        <span className="truncate">{file}</span>
                      </button>
                    );
                  })}
                </CollapsibleContent>
              </Collapsible>
            ))}
          </nav>
        </ScrollArea>
      </CanvasTreePane>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {tab === "deliverable" ? (
          readoutSlot
        ) : isEmpty ? (
          <p className="py-16 text-center text-sm text-muted-foreground">
            Nenhum arquivo de processo nesta sessão.
          </p>
        ) : (
          /* Área de render — card de preview do arquivo selecionado */
          <ScrollArea className="min-h-0 flex-1">
            <div className="mx-auto flex max-w-2xl flex-col p-6">
              {selected && selectedItem && (
                <ArtifactCard squad={squad} item={selectedItem} file={selected.file} />
              )}
            </div>
          </ScrollArea>
        )}
      </div>
    </div>
  );
}

/* ── Processamento — só skeletons: a cadência real vive nos logs do chat ── */

export function CanvasSkeleton() {
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4 p-6">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-3 w-40" />
        <Skeleton className="h-6 w-72" />
      </div>
      <div className="flex flex-col gap-2.5 rounded-2xl border border-border/50 p-6">
        <Skeleton className="h-3.5 w-[88%]" />
        <Skeleton className="h-3.5 w-full" />
        <Skeleton className="h-3.5 w-[72%]" />
        <Skeleton className="h-3.5 w-[94%]" />
        <Skeleton className="h-3.5 w-[60%]" />
        <Skeleton className="h-3.5 w-[84%]" />
      </div>
      <div className="flex gap-2">
        <Skeleton className="h-8 w-44" />
        <Skeleton className="h-8 w-40" />
      </div>
    </div>
  );
}

/* ── Preview do .md de processo — conteúdo ilustrativo até as habilidades
   estarem conectadas. ── */

function ArtifactCard({
  squad,
  item,
  file,
}: {
  squad: ExpertSquad;
  item: DeliveryItem;
  file: string;
}) {
  return (
    <Card className="flex w-full flex-col gap-4 rounded-2xl border-border/50 p-6">
      <div className="flex flex-col gap-1">
        <p className="text-xs text-muted-foreground">
          {squad.name} / {item.skill.name}
        </p>
        <div className="flex items-center justify-between gap-3">
          <Heading variant="h5" as="h2" className="flex items-center gap-2">
            <FileText className="size-4 shrink-0 text-muted-foreground" />
            {file}
          </Heading>
          <Badge variant="default" size="xs">
            Documentação do processo
          </Badge>
        </div>
      </div>

      <p className="text-sm text-muted-foreground">{item.skill.description}</p>
      <p className="text-xs text-muted-foreground">
        Gerado por: <span className="text-foreground/80">{item.expert.name}</span>
      </p>

      <div className="flex flex-col gap-2.5 rounded-lg border border-border/50 bg-muted/30 p-4">
        <Skeleton className="h-3.5 w-[88%]" />
        <Skeleton className="h-3.5 w-full" />
        <Skeleton className="h-3.5 w-[72%]" />
        <Skeleton className="h-3.5 w-[94%]" />
        <Skeleton className="h-3.5 w-[60%]" />
      </div>

      <p className="text-xs text-muted-foreground">
        Este registro documenta o trabalho do expert e acumula no raciocínio
        do squad até o entregável final.
      </p>
    </Card>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <ChevronRight
      className={cn(
        "size-3 shrink-0 text-muted-foreground transition-transform duration-150",
        open && "rotate-90",
      )}
    />
  );
}

/** Linha do painel com indentação por nível — padrão xs do explorer. */
function rowClass(level: number): string {
  return cn(
    "flex w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left text-xs",
    "transition-colors hover:bg-accent/10",
    level === 0 ? "pl-2" : "pl-6",
  );
}
