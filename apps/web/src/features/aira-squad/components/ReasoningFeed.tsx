import { useEffect, useRef, useState } from "react";
import { CheckCircle2, ChevronDown, Circle, Clock, Loader2, Pause } from "lucide-react";
import { Card } from "@aira/ui/components/card";
import { cn } from "@/lib/utils";
import { ChatMarkdown } from "@/features/workspaces/components/ChatMarkdown";
import { faseRefeita, type SquadPhase, type SquadPlan, type SquadPlanPhase, type SquadProgress } from "../lib/squad-engine";
import { LINHA_DA_FASE_NA_FILA } from "../lib/textos-da-fila";
import { esperaNaFila, estaNaFila, type MomentoParado } from "../lib/session-activity";

/** Tipografia reduzida para markdown secundário no chat (texto das fases, contexto dos
    anexos): títulos e corpo um degrau abaixo do `ChatMarkdown` padrão. */
export const MARKDOWN_REDUZIDO =
  "[&_h1]:text-sm [&_h2]:text-sm [&_h3]:text-xs [&_h4]:text-xs [&_li]:text-xs [&_p]:text-xs [&_p]:font-normal [&_td]:text-xs [&_td]:font-normal [&_h1]:font-semibold [&_h2]:font-semibold [&_h3]:font-medium [&_h4]:font-medium";

const fmtDuration = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** Uma linha do checklist: o que o roteiro previu, mais o texto se a fase já concluiu. */
interface Item {
  phase_id: string;
  name: string;
  status: "pending" | "running" | "done";
  phase?: SquadPhase;
}

/** Cruza o roteiro (o que VAI acontecer) com as fases recebidas (o que já tem texto).
 *
 * A fase corrente vem do `progress`; as concluídas, de `steps`. Fase que chega sem estar
 * no roteiro entra no fim: a receita pode ter mudado entre o deploy do backend e o do
 * front, e sumir com trabalho que existe é pior que mostrar um item a mais. */
/** Status de uma fase do roteiro: já tem texto → concluída; é a fase corrente do
    progresso → em execução; senão, o que o próprio roteiro declarou. */
function statusDaFase(
  fase: SquadPlanPhase,
  porId: Map<string, SquadPhase>,
  progress?: SquadProgress | null,
): Item["status"] {
  if (porId.has(fase.phase_id)) return "done";
  if (progress?.phase_id === fase.phase_id && progress.status === "running") return "running";
  if (fase.status === "done") return "done";
  return "pending";
}

function montarItens(
  steps: SquadPhase[],
  plan?: SquadPlan | null,
  progress?: SquadProgress | null,
): Item[] {
  const porId = new Map(steps.map((p) => [p.phase_id, p]));
  const itens: Item[] = (plan?.phases ?? []).map((f) => ({
    phase_id: f.phase_id,
    name: f.name,
    phase: porId.get(f.phase_id),
    status: statusDaFase(f, porId, progress),
  }));

  const conhecidas = new Set(itens.map((i) => i.phase_id));
  for (const p of steps) {
    if (!conhecidas.has(p.phase_id)) {
      itens.push({ phase_id: p.phase_id, name: p.name, status: "done", phase: p });
    }
  }
  return itens;
}

/** Marcador do item do checklist: concluído (check), em execução (spinner) ou
    pendente (círculo vazio). */
function iconeDoStatus(status: Item["status"]) {
  if (status === "done") return <CheckCircle2 className="size-3.5 shrink-0 text-muted-foreground" />;
  if (status === "running") return <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" />;
  return <Circle className="size-3.5 shrink-0 text-muted-foreground/40" />;
}

export function ReasoningFeed({
  steps,
  running,
  plan,
  progress,
  momento = null,
}: {
  steps: SquadPhase[];
  running: boolean;
  /** Roteiro da sessão. Ausente = backend antigo; a lista degrada para `steps`. */
  plan?: SquadPlan | null;
  /** Fase corrente. `activity: "generating"` indica que o modelo está gerando agora. */
  progress?: SquadProgress | null;
  /** A sessão viva parada: o cabeçalho diz "Pausada" ou "Na fila", sem spinner, e o
      cronômetro para. Ele conta só o tempo trabalhando, então retomar não dá salto. */
  momento?: MomentoParado | null;
}) {
  const trabalhando = running && !momento;
  const naFila = estaNaFila(momento);
  const [open, setOpen] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const wasRunning = useRef(running);
  const headerRef = useRef<HTMLButtonElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const pinnedRef = useRef(true);

  useEffect(() => {
    if (wasRunning.current && !running) setOpen(false);
    wasRunning.current = running;
  }, [running]);

  // Soma de segundo em segundo só enquanto o squad trabalha: pausada ou na fila, para.
  useEffect(() => {
    if (!trabalhando) return;
    const id = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [trabalhando]);

  useEffect(() => {
    const viewport = headerRef.current?.closest<HTMLElement>(
      "[data-radix-scroll-area-viewport]",
    );
    if (!viewport) return;
    const onScroll = () => {
      pinnedRef.current = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 80;
    };
    viewport.addEventListener("scroll", onScroll, { passive: true });
    return () => viewport.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (running && open && pinnedRef.current) {
      // Chamada opcional: o jsdom dos testes não implementa scrollIntoView (mesma
      // convenção de OpportunityCommitteeReadout). Antes deste componente ter teste,
      // ninguém batia nesta linha fora do navegador.
      endRef.current?.scrollIntoView?.({ behavior: "auto", block: "end" });
    }
  }, [steps.length, running, open, progress?.phase_id, progress?.status]);

  const itens = montarItens(steps, plan, progress);
  const concluidas = itens.filter((i) => i.status === "done").length;

  // Cabeçalho: com roteiro, o contador honesto ("Fase 2 de 9 · Debate"); sem ele, o que
  // dá para dizer com o que chegou. Sentence case, sem CAPSLOCK (tom de voz Flint).
  const rotuloFases = steps.length === 1 ? "fase" : "fases";
  const contagem = plan
    ? `${progress?.index ?? concluidas} de ${plan.total}`
    : `${steps.length} ${rotuloFases}`;
  // Fechado o trabalho, o placar vira "concluídas de total" — sem roteiro, sobra a contagem.
  const placar = plan ? `${concluidas} de ${plan.total}` : contagem;
  const faseCorrente = plan && progress ? `Fase ${contagem} · ${progress.name}` : null;
  const headerEmExecucao = faseCorrente ?? "O squad está trabalhando…";
  let header = running ? headerEmExecucao : `Trabalho do squad · ${placar}`;
  if (running && momento === "pausada") header = faseCorrente ? `Pausada · ${faseCorrente}` : "Sessão pausada";
  if (running && naFila) header = LINHA_DA_FASE_NA_FILA;

  return (
    <Card className="overflow-hidden rounded-2xl border-border/50 bg-muted/20">
      <span className="sr-only" aria-live="polite">
        {running && progress ? `Fase ${contagem}: ${progress.name}` : ""}
      </span>
      <button
        ref={headerRef}
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 px-5 py-3 text-left text-xs text-muted-foreground transition-colors hover:bg-muted/40"
      >
        {running && momento === "pausada" ? (
          <Pause className="size-4 shrink-0 text-muted-foreground" />
        ) : running && naFila ? (
          <Clock className="size-4 shrink-0 text-muted-foreground" />
        ) : running ? (
          <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />
        ) : (
          <CheckCircle2 className="size-4 shrink-0 text-muted-foreground" />
        )}
        <span className="flex-1">{header}</span>
        {elapsed > 0 && (
          <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground/80">
            {fmtDuration(elapsed)}
          </span>
        )}
        <ChevronDown
          className={cn("size-4 shrink-0 transition-transform duration-200", open && "rotate-180")}
        />
      </button>

      {open && (
        <div className="flex flex-col gap-2 border-t border-border/50 px-4 py-3">
          {/* Na fila nada roda: a linha diz a espera (começar ou continuar), e não "Iniciando". */}
          {itens.length === 0 && running && (
            <p className="px-1 text-sm text-muted-foreground/80">
              {naFila ? esperaNaFila(momento).detalhe : "Iniciando a sessão…"}
            </p>
          )}
          {itens.map((item) => (
            <PhaseRow
              key={item.phase_id}
              item={item}
              elapsedFase={
                item.status === "running" && progress?.phase_id === item.phase_id
                  ? progress.elapsed_s
                  : undefined
              }
            />
          ))}
          <div ref={endRef} aria-hidden />
        </div>
      )}
    </Card>
  );
}

function PhaseRow({ item, elapsedFase }: { item: Item; elapsedFase?: number }) {
  const [open, setOpen] = useState(false);
  /* A fase refeita não repete o documento no chat (VER-07): ele é uma versão nova em
     Arquivos, e a linha diz qual. */
  const refeita = !!item.phase && faseRefeita(item.phase);
  const temTexto = !!item.phase?.text && !refeita;

  return (
    <div
      data-testid={`fase-${item.phase_id}`}
      data-status={item.status}
      className={cn(
        "animate-in fade-in slide-in-from-bottom-1 duration-300 motion-reduce:animate-none overflow-hidden rounded-xl border bg-background/40",
        item.status === "running" ? "border-primary/20" : "border-border/40",
        item.status === "pending" && "opacity-60",
      )}
    >
      <button
        type="button"
        aria-expanded={open}
        disabled={!temTexto}
        onClick={() => temTexto && setOpen((v) => !v)}
        className={cn(
          "flex w-full items-center gap-2 px-4 py-2.5 text-left transition-colors",
          temTexto && "hover:bg-muted/30",
        )}
      >
        {iconeDoStatus(item.status)}
        <span className="flex-1 text-xs text-foreground/80">{item.name}</span>
        {refeita && (
          <span className="shrink-0 text-[11px] text-muted-foreground">
            Versão {item.phase!.version} em Arquivos
          </span>
        )}
        {elapsedFase != null && elapsedFase >= 10 && (
          <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground/70">
            {fmtDuration(Math.round(elapsedFase))}
          </span>
        )}
        {temTexto && (
          <ChevronDown
            className={cn(
              "size-3.5 shrink-0 text-muted-foreground transition-transform duration-200",
              open && "rotate-180",
            )}
          />
        )}
      </button>
      {open && temTexto && (
        <div className={cn("border-t border-border/30 px-4 py-3 opacity-75", MARKDOWN_REDUZIDO)}>
          <ChatMarkdown content={item.phase!.text} />
        </div>
      )}
    </div>
  );
}
