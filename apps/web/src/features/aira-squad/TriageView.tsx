/**
 * TriageView — step de triagem pré-hub (/canvas/triage).
 *
 * Tela só de chat (output + promptBar): o orquestrador interpreta o desafio, valida o
 * entendimento (botões), PEDE AO BACKEND os times sugeridos pela LLM e, confirmado o
 * time escolhido na tela, cria a sessão com aquele time e navega para /canvas.
 *
 * Duas regras que este arquivo sustenta (ver .specs/features/squad-times-sugeridos-llm):
 * o time exibido vem sempre do ranking do backend (ou da escolha manual do menu "/"),
 * e o Executar envia o `engineSlug` DESSE time — sem default para assumir se faltar.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import {
  Check,
  ChevronDown,
  Loader2,
  Pencil,
  Play,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { Button } from "@aira/ui/components/button";
import { Card } from "@aira/ui/components/card";
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "@aira/ui/components/collapsible";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { OpenSidebarButton } from "@/components/shared/OpenSidebarButton";
import { PromptBar } from "@/features/workspaces/components/PromptBar";
import { RunModeToggle } from "@/components/shared/RunModeToggle";
import { useRunMode } from "@/providers/RunModeProvider";
import { useAuth } from "@/providers/AuthProvider";
import { useTenant } from "@/providers/TenantProvider";
import { ChatMessage } from "@/features/workspaces/components/ChatMessage";
import type { Message } from "@/features/workspaces/types";
import { useSquadCatalog } from "./lib/use-squad-catalog";
import { generateId } from "@/lib/id";
import { cn } from "@/lib/utils";
import { AgentStatusIndicator } from "./components/AgentStatusIndicator";
import { SquadCard } from "./components/SquadCard";
import { SquadExplorerModal } from "./components/SquadExplorerModal";
import { audienceForDisplay } from "./lib/filter-squads";
import { useSquadAudienceContext } from "./lib/use-squad-audience";
import { useSquadSessionsSummaries } from "./studio/lib/use-squad-sessions-summary";
import { useTriageAgent, type TriagePhaseSteps } from "./lib/use-triage-agent";
import {
  agentStatusFor,
  buildCheckpointQuestion,
  isRunningStage,
  statusMessageFor,
} from "./lib/triage-agent";
import { squadExpertIds } from "./lib/squad";
import { createSquadSession } from "./lib/squad-engine";
import { sessionTabPath } from "./lib/session-route";
import { CREW_ENGINE_ENABLED } from "@/lib/env";
import type { TriagePlan, TriageStage } from "./types";
import type { AttachmentRef } from "@/features/workspaces/components/attachments/types";

const AGENT_NAME = "Orquestrador";

function userMessage(content: string): Message {
  return {
    id: generateId(),
    role: "user",
    content,
    sources_used: [],
    created_at: new Date().toISOString(),
  };
}

/* Placeholder da promptBar por etapa da triagem: nas pausas de validação o campo
   segue liberado para ajustar o pedido; no erro, para reescrever; durante o
   raciocínio, só informa. Fora do componente (guard clauses) porque a cadeia de
   ternários equivalente concentrava complexidade cognitiva no TriageView. */
function placeholderFor(stage: TriageStage, locked: boolean): string {
  if (stage === "checkpoint" || stage === "review") {
    return "Ajuste o pedido ou detalhe o desafio";
  }
  if (stage === "error") return "Reescreva o desafio ou tente novamente";
  if (locked) return "Triagem em andamento…";
  return "Qual desafio vamos trabalhar?";
}

export function TriageView() {
  const navigate = useNavigate();
  const location = useLocation();
  const routeState = location.state as
    | {
        prompt?: string;
        attachments?: AttachmentRef[];
        /** Ids dos anexos já no RAG (ANX-06). O reload repete o `history.state`: os
            mesmos ids, sem reenviar arquivo. */
        attachmentIds?: string[];
        squadId?: string;
        submissionId?: string;
      }
    | null;
  const initialPrompt = routeState?.prompt;
  // Anexos de contexto vindos da home (item 4) — repassados ao hub no handoff.
  const incomingAttachments = routeState?.attachments;
  const attachmentIds = routeState?.attachmentIds;
  // Modo de execução global (RunModeProvider) — o toggle no composer o controla.
  const { auto: autoRun } = useRunMode();
  const { accessToken } = useAuth();
  // Cliente selecionado: a sessão que a triagem dispara nasce carimbada com ele.
  const { currentTenantId } = useTenant();

  const catalog = useSquadCatalog();
  // Times escolhíveis pelo menu "/" da barra de prompt (times live do catálogo).
  const SLASH_SQUADS = useMemo(
    () => catalog.liveSquads.map((s) => ({ id: s.id, label: s.name, description: s.mission })),
    [catalog.liveSquads],
  );

  const triage = useTriageAgent(
    catalog.liveSquads,
    catalog.triageScript,
    accessToken,
    currentTenantId,
    attachmentIds,
  );
  const { state, suggestions, selected } = triage;

  /* Time escolhido manualmente via "/" (na home ou aqui). Quando setado, dispensa a
     sugestão do backend — é decisão explícita do usuário. */
  const [pickedSquadId, setPickedSquadId] = useState<string | null>(
    routeState?.squadId ?? null,
  );

  /* Histórico de mensagens do usuário (cada envio reinicia a triagem). */
  const [messages, setMessages] = useState<Message[]>([]);

  /* Experts ativos no plano — alimentam o handoff (expertIds). Sem toggle no
     fluxo atual, vai com todos os membros do time selecionado. */
  const [activeIds, setActiveIds] = useState<string[]>([]);

  /* Modal informativo do squad selecionado — abre ao clicar no SquadCard. */
  const [infoOpen, setInfoOpen] = useState(false);

  /* Ficha completa do time selecionado (membros, missão) — o card e o modal leem
     dela; a sugestão traz só id/slug/nome/justificativa. */
  const displaySquad = catalog.squadById(selected?.squadId);

  /* O card do squad sugerido é o mesmo da biblioteca: para a MJV, que olha o
     acervo, o canto diz a situação e o rodapé diz os clientes e as sessões; para
     o cliente, a vitrine sem esses selos (spec 21/09 §5.2). */
  const audiencia = useSquadAudienceContext();
  const resumosDeSessoes = useSquadSessionsSummaries();
  const slugDoSugerido = displaySquad?.engineSlug ?? displaySquad?.id ?? null;
  const doAcervo = audiencia.isMjv && displaySquad !== undefined;

  const scrollRef = useRef<HTMLDivElement>(null);

  /* Motor real (CREW_ENGINE_ENABLED): acionar o squad cria a sessão (com os
     checkpoints HITL da receita) e faz o handoff IMEDIATO pro hub — o canvas
     reatacha o stream, narra as fases ao vivo e recebe o 1º gate no chat.
     Esperar o 1º artefato aqui segurava o visitante numa tela parada. */
  const squadSessionIdRef = useRef<string | null>(null);
  const handedOffRef = useRef(false);

  /* Prompt vindo da home dispara a triagem. Cleanup reseta — em dev o
     StrictMode desmonta/remonta e o segundo run parte do estado inicial. */
  useEffect(() => {
    const prompt = initialPrompt?.trim();
    // Só inicia com o catálogo carregado: a escolha manual do "/" precisa resolver o
    // time (nome + engineSlug) contra a lista real.
    if (!prompt || catalog.loading) return;
    setMessages([userMessage(prompt)]);
    triage.start(prompt);
    return () => {
      triage.reset();
      setMessages([]);
    };
    // triage.start/reset são estáveis (useCallback) — efeito só pro prompt inicial.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPrompt, catalog.loading]);

  /* Time selecionado mudou → plano volta ao default do time: todos os experts. */
  useEffect(() => {
    if (!displaySquad) return;
    setActiveIds(squadExpertIds(displaySquad));
  }, [displaySquad]);

  /* Auto-scroll conforme o raciocínio/cards crescem. */
  useEffect(() => {
    const viewport = scrollRef.current?.querySelector(
      "[data-radix-scroll-area-viewport]",
    );
    if (viewport) viewport.scrollTop = viewport.scrollHeight;
  }, [messages, state.stage, suggestions]);

  const handleSend = (text: string) => {
    const prompt = text.trim();
    if (!prompt) return;
    setMessages((prev) => [...prev, userMessage(prompt)]);
    triage.start(prompt);
  };

  /* Handoff pro hub reatachar a sessão em andamento: navega para a URL DELA
     (/canvas/<id>/arquivos) — a URL é a única fonte do id, então um F5 no hub
     recupera a sessão pelo backend. Aba Arquivos porque a sessão está rodando.
     O router state leva só o efêmero e não endereçável: as mensagens do chat
     (preservam o contexto da conversa) e os anexos. */
  const handoffToHub = useCallback(
    (sid: string) => {
      if (handedOffRef.current) return;
      handedOffRef.current = true;
      navigate(sessionTabPath(sid, "files"), {
        state: {
          handoffMessages: messages,
          attachments: incomingAttachments,
        },
        replace: true,
      });
    },
    [navigate, messages, incomingAttachments],
  );

  /* Criação da sessão no motor com o time SELECIONADO NA TELA.
     O `engineSlug` vem da sugestão (que o backend resolveu do catálogo). Não há
     coalescência para um time default: se não houver sugestão selecionada, não há
     o que executar — e o botão nem aparece. Erros (inclusive 429 do teto de sessões)
     sobem para a fase `finalizing`, que os exibe com "Tentar novamente". */
  const startSquad = useCallback(async () => {
    const suggestion = selected;
    if (!suggestion) throw new Error("Nenhum time selecionado.");
    if (squadSessionIdRef.current) return;
    const sid = await createSquadSession(
      state.prompt,
      suggestion.engineSlug,
      {
        hitl: !autoRun,
        // Id do envio da home (FILA-19): envio novo = sessão nova; o reload repete o id.
        submissionId: routeState?.submissionId,
        // Os anexos já subiram ao RAG na home: vão só os ids (ANX-06).
        ...(attachmentIds?.length && { attachmentIds }),
      },
      accessToken,
      currentTenantId,
    );
    squadSessionIdRef.current = sid;
    handoffToHub(sid);
  }, [selected, state.prompt, autoRun, accessToken, currentTenantId, handoffToHub, attachmentIds, routeState?.submissionId]);

  /* Fluxo sem motor (CREW_ENGINE_ENABLED off): o hub recebe o plano e conduz. O
     `engineSlug` viaja no plano — o canvas não reresolve nem assume default. */
  const handoffPlan = useCallback(async () => {
    const suggestion = selected;
    if (!suggestion) throw new Error("Nenhum time selecionado.");
    const plan: TriagePlan = {
      squadId: suggestion.squadId,
      engineSlug: suggestion.engineSlug,
      expertIds: activeIds,
    };
    navigate("/canvas", {
      state: { prompt: state.prompt, triage: plan, attachments: incomingAttachments },
      replace: true,
    });
  }, [selected, activeIds, state.prompt, navigate, incomingAttachments]);

  const handleExecutar = useCallback(() => {
    triage.confirmReview(CREW_ENGINE_ENABLED ? startSquad : handoffPlan);
  }, [triage, startSquad, handoffPlan]);

  /* Squad pré-selecionado via "/" → pula as duas pausas de validação do usuário.
     Checkpoint e Review são auto-confirmados sem exibir Reformular/Executar. */
  useEffect(() => {
    if (state.stage === "checkpoint" && pickedSquadId) {
      triage.confirmCheckpoint(pickedSquadId);
    }
  }, [state.stage, pickedSquadId, triage.confirmCheckpoint]);

  useEffect(() => {
    if (state.stage === "review" && pickedSquadId) handleExecutar();
  }, [state.stage, pickedSquadId, handleExecutar]);

  const promptLocked = isRunningStage(state.stage) || state.stage === "done";
  const placeholder = placeholderFor(state.stage, promptLocked);

  /* "Alternar time" — anda um passo no ranking, circular (o último volta ao 1º).
     Só entre os SUGERIDOS: o botão antigo (ver web-demo) pegava `alternatives[0]`
     do catálogo INTEIRO, e era o front escolhendo time por conta própria — a
     regressão que .specs/features/squad-times-sugeridos-llm eliminou. */
  const canSwitchSquad = state.stage === "review" && suggestions.length > 1;
  const handleSwitchSquad = useCallback(() => {
    const current = suggestions.findIndex((s) => s.squadId === selected?.squadId);
    // Seleção não resolvida (-1) parte do topo do ranking, não do 2º colocado.
    const next = suggestions[(current + 1) % suggestions.length];
    // Guarda explícita: apps/web não tem strictNullChecks, então lista vazia aqui
    // seria `undefined.squadId` em runtime sem o tsc apontar nada.
    if (!next) return;
    triage.selectSuggestion(next.squadId);
  }, [suggestions, selected, triage.selectSuggestion]);

  return (
    <div className="relative flex h-full min-h-0 flex-1 flex-col bg-background font-sans">
      {/* Header mínimo — só o opener do AppSidebar (padrão da biblioteca:
          aparece com o painel fechado). Overlay fora do fluxo: o ScrollArea
          ocupa a altura toda e o output rola por baixo, sem corte visual
          (o bg do header é transparente de fato). */}
      <header className="absolute inset-x-0 top-0 z-40 flex h-12 items-center bg-transparent px-4">
        <OpenSidebarButton />
      </header>

      {/* Chat — coluna central única (sem canvas neste step); pt-14 libera a
          faixa do header overlay no estado inicial. */}
      <ScrollArea ref={scrollRef} className="min-h-0 flex-1">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 pb-6 pt-14">
          {messages.length === 0 && state.stage === "idle" ? (
            <div className="flex flex-col items-center gap-1 py-24 text-center">
              <p className="text-sm font-medium text-foreground">
                Descreva o desafio para começar a triagem.
              </p>
              <p className="text-sm text-muted-foreground">
                O orquestrador interpreta o pedido e sugere o squad de experts.
              </p>
            </div>
          ) : (
            <>
              {messages.map((message) => (
                <div
                  key={message.id}
                  className="animate-in fade-in slide-in-from-bottom-2 duration-300 ease-out"
                >
                  <ChatMessage message={message} />
                </div>
              ))}

              {/* Turno do agente de triagem — raciocínio em live + validações */}
              {state.stage !== "idle" && (
                <div className="flex w-full flex-col gap-4 animate-in fade-in slide-in-from-bottom-2 duration-300 ease-out">
                  <AgentStatusIndicator
                    agentName={AGENT_NAME}
                    status={agentStatusFor(state.stage)}
                    statusMessage={statusMessageFor(state.stage)}
                    isActive
                  />

                  <div className="flex flex-col gap-4 border-l border-dashed border-border/70 pl-4">
                    <TriagePhaseBlock label="Análise do desafio" phase={triage.analysis} />

                    {/* Checkpoint — valida o entendimento antes de pedir a sugestão */}
                    {state.stage === "checkpoint" && (
                      <Card className="flex flex-col gap-3 rounded-2xl border-border/50 p-4 animate-in fade-in slide-in-from-bottom-2 duration-300 ease-out">
                        <p className="text-sm leading-relaxed text-foreground">
                          {catalog.triageScript
                            ? buildCheckpointQuestion(catalog.triageScript, state.prompt)
                            : ""}
                        </p>
                        {/* CTA primário na extremidade direita */}
                        <div className="flex items-center justify-end gap-2">
                          <Button size="sm" variant="ghost" onClick={triage.rewrite}>
                            <Pencil className="size-3.5" />
                            Reformular
                          </Button>
                          <Button
                            size="sm"
                            onClick={() => triage.confirmCheckpoint(pickedSquadId)}
                          >
                            <Check className="size-3.5" />
                            Continuar
                          </Button>
                        </div>
                      </Card>
                    )}

                    <TriagePhaseBlock label="Seleção do squad" phase={triage.match} />

                    {/* Times sugeridos pelo orquestrador. O card grande é o
                        selecionado; abaixo, os outros do ranking. */}
                    {selected && displaySquad && (
                      <div className="flex flex-col gap-3 animate-in fade-in slide-in-from-bottom-2 duration-500 ease-out">
                        <p className="text-sm leading-relaxed text-foreground">
                          Esse é o squad sugerido pro desafio.
                        </p>
                        <SquadCard
                          squad={displaySquad}
                          experts={catalog.experts}
                          onClick={() => setInfoOpen(true)}
                          lifecycle={doAcervo && displaySquad.status === "live" ? "published" : undefined}
                          sessions={
                            doAcervo
                              ? resumosDeSessoes === null
                                ? null
                                : { count: resumosDeSessoes[slugDoSugerido ?? ""]?.count ?? 0 }
                              : undefined
                          }
                          audience={doAcervo ? audienceForDisplay(slugDoSugerido, audiencia.audienceOf) : undefined}
                          className="max-w-sm"
                        />
                        <SquadExplorerModal
                          open={infoOpen}
                          onOpenChange={setInfoOpen}
                          squad={displaySquad}
                          experts={catalog.experts}
                          onUseSquad={state.stage === "review" ? () => { handleExecutar(); setInfoOpen(false); } : undefined}
                          onSwitchSquad={canSwitchSquad ? handleSwitchSquad : undefined}
                        />

                        {/* CTA à direita — ajustes de pedido acontecem pela
                            promptBar, que segue liberada nesta pausa. */}
                        {state.stage === "review" && (
                          <div className="flex items-center justify-end gap-2">
                            {canSwitchSquad && (
                              <Button size="sm" variant="ghost" onClick={handleSwitchSquad}>
                                <RefreshCw className="size-3.5" />
                                Alternar time
                              </Button>
                            )}
                            <Button size="sm" onClick={handleExecutar}>
                              <Play className="size-3.5" />
                              Executar
                            </Button>
                          </div>
                        )}
                      </div>
                    )}

                    <TriagePhaseBlock label="Preparação do squad" phase={triage.finalize} />

                    {/* Erro real da triagem: sugestão que não veio ou sessão que não
                        foi criada. Sem time na tela e sem Executar — a retomada é
                        refazer a MESMA operação que falhou. */}
                    {state.stage === "error" && (
                      <Card className="flex flex-col gap-3 rounded-2xl border-destructive/30 bg-destructive/5 p-4 animate-in fade-in slide-in-from-bottom-2 duration-300 ease-out">
                        <div className="flex flex-col gap-0.5">
                          <p className="text-sm font-medium text-destructive">
                            {triage.errorMessage ?? "Não foi possível concluir a triagem."}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Tente novamente ou reescreva o desafio no campo abaixo.
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          className="self-start"
                          onClick={triage.retry}
                        >
                          <RotateCcw className="size-3.5" />
                          Tentar novamente
                        </Button>
                      </Card>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </ScrollArea>

      {/* PromptBar — bloqueada durante o raciocínio; liberada nas validações */}
      <div className="shrink-0 px-4 pb-4 pt-2">
        <PromptBar
          onSubmit={handleSend}
          disabled={promptLocked}
          placeholder={placeholder}
          slashCommands={SLASH_SQUADS}
          slashSelectedId={pickedSquadId}
          onSlashSelect={setPickedSquadId}
          richSlash
          toolbarSlot={<RunModeToggle />}
        />
      </div>
    </div>
  );
}

/* Fase do raciocínio como accordion (padrão "working process" do atoms):
   expandida enquanto roda; ao concluir, colapsa automaticamente e o header
   vira o registro da fase — expansível a qualquer momento. */
function TriagePhaseBlock({ label, phase }: { label: string; phase: TriagePhaseSteps }) {
  const running = phase.activeIndex !== null;
  const [open, setOpen] = useState(true);

  useEffect(() => {
    setOpen(running);
  }, [running]);

  if (!phase.visible) return null;

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="animate-in fade-in slide-in-from-bottom-1 duration-300 ease-out"
    >
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="group flex items-center gap-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          {running ? (
            <Loader2 className="size-3.5 animate-spin text-primary" />
          ) : (
            <Check className="size-3.5" />
          )}
          {label}
          <ChevronDown
            className={cn(
              "size-3.5 transition-transform duration-200",
              open && "rotate-180",
            )}
          />
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-2.5">
        <TriageStepList phase={phase} />
      </CollapsibleContent>
    </Collapsible>
  );
}

/* Lista de passos de uma fase do raciocínio — concluído (check), ativo
   (spinner) e pendente (ponto), no padrão do TriageReasoning do canvas.
   Entrada em cascata (delay por índice) no ritmo de resposta de LLM. */
/** Marcador do passo: concluído (check), ativo (spinner) ou pendente (ponto).
    A ordem importa — `done` tem precedência sobre `active`. */
function stepMarker(done: boolean, active: boolean) {
  if (done) return <Check className="size-4" />;
  if (active) return <Loader2 className="size-4 animate-spin text-primary" />;
  return <span className="size-1.5 rounded-full bg-current" />;
}

function TriageStepList({ phase }: { phase: TriagePhaseSteps }) {
  if (!phase.visible) return null;

  return (
    <ol className="flex flex-col gap-2.5">
      {phase.steps.map((step, index) => {
        const active = phase.activeIndex === index;
        const done = phase.activeIndex === null || index < phase.activeIndex;
        return (
          <li
            key={step}
            style={{ animationDelay: `${index * 90}ms` }}
            className={cn(
              "flex items-start gap-2.5 text-sm transition-colors duration-300",
              "animate-in fade-in slide-in-from-bottom-1 duration-300 ease-out fill-mode-backwards",
              done && "text-muted-foreground",
              active && "font-medium text-foreground",
              !done && !active && "text-muted-foreground/40",
            )}
          >
            <span className="flex size-5 shrink-0 items-center justify-center">
              {stepMarker(done, active)}
            </span>
            <span className="min-w-0">{step}</span>
          </li>
        );
      })}
    </ol>
  );
}
