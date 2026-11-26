import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, FileText, FolderOpen, Loader2, Paperclip } from "lucide-react";
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "@aira/ui/components/collapsible";
import { ArtifactRow } from "@aira/ui/components/artifact-row";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { PromptBar, type SlashCommandOption } from "@/features/workspaces/components/PromptBar";
import { RunModeToggle } from "@/components/shared/RunModeToggle";
import { ChatMessage } from "@/features/workspaces/components/ChatMessage";
import { cn } from "@/lib/utils";
import type { AttachmentRef } from "@/features/workspaces/components/attachments/types";
import { ChatMarkdown } from "@/features/workspaces/components/ChatMarkdown";
import { MARKDOWN_REDUZIDO, ReasoningFeed } from "./ReasoningFeed";
import { GateChatCard } from "./GateChatCard";
import { ProposalChatCard } from "./ProposalChatCard";
import { ContextChoiceChatCard, type EscolhaDoCard } from "./ContextChoiceChatCard";
import type { HubChatItem, HubTab } from "../types";
import type { SquadPhase, SquadPlan, SquadProgress } from "../lib/squad-engine";
import type { MomentoParado } from "../lib/session-activity";

/** Log das interações da sessão — exibido como accordion no output. */
export interface SessionLog {
  entries: string[];
  /** Sessão em andamento: accordion aberto; concluída: recolhe sozinho. */
  running: boolean;
  /** Título do accordion. Default: "Interações do squad" (a sessão). O compor
      do Estúdio reusa o bloco para a revisão do rascunho. */
  title?: string;
}

interface HubChatPanelProps {
  items: HubChatItem[];
  streaming: boolean;
  /** Logs das interações entre os agentes durante o processamento. */
  log?: SessionLog | null;
  /** Feed de raciocínio ao vivo (motor real): fases streamadas via SSE.
      Renderiza abaixo das mensagens durante o processamento e colapsa ao fim. */
  reasoning?: {
    steps: SquadPhase[];
    running: boolean;
    /** Roteiro da sessão (fases previstas) e a fase corrente. Substituíram o buffer de
        texto ao vivo, que pintava os fragmentos do LLM conforme chegavam. */
    plan?: SquadPlan | null;
    progress?: SquadProgress | null;
    /** A sessão viva parada (pausada ou na fila): o feed diz isso e o cronômetro para. */
    momento?: MomentoParado | null;
  } | null;
  onSend: (text: string) => void;
  /** Anexo feito pelo clipe alimenta a base "Anexos" da sessão na hora. */
  onAttach?: (refs: AttachmentRef[]) => void;
  /** Placeholder contextual ao estágio do flow (desafio, ajustes etc.). */
  placeholder?: string;
  /** Gate pendente: aprovação em voo (desabilita o botão do card). */
  approvingGate?: boolean;
  /** Responder o gate pendente pelo card: ids das opções marcadas (vazio = aprovar). */
  onAnswerGate?: (optionIds: string[]) => void;
  /** Pedido de foco no card do gate pendente (o `Responder` do véu). Contador:
      cada incremento foca de novo. */
  gateFocusRequest?: number;
  /** Abrir uma aba do canvas a partir do recibo da entrega. */
  onOpenTab?: (tab: HubTab) => void;
  /** Nº de fases exibido no recibo ("Arquivos da sessão (N fases)"). */
  phasesCount?: number;
  /** Menu "/" de squads no composer (token inline, modo rico). Opcional. */
  slashCommands?: SlashCommandOption[];
  slashSelectedId?: string | null;
  onSlashSelect?: (id: string | null) => void;
  richSlash?: boolean;
  /** Composer visível e desabilitado, sem fingir que há resposta em voo. É o
      caso do Estúdio: a coluna existe, o assistente ainda não — dizer isso no
      placeholder é mais honesto que esconder a barra. */
  composerDisabled?: boolean;
  /** Sem composer: a conversa fica só para leitura. É a sessão cancelada — final, não há
      para onde mandar texto, e um campo desabilitado sugeriria que um dia volta. */
  composerHidden?: boolean;
  /** Esconde o que pede decisão (o gate pendente e o card de contexto novo pendente).
      É o Cancelar: do clique ao `ended` e depois dele não há mais a quem responder.
      Os registros já decididos seguem na conversa. */
  optionsHidden?: boolean;
  /** A proposta sendo confirmada (criando a versão nova): só o card dela fica em
      "Começando…". */
  confirmingProposalId?: string | null;
  /** Confirma a proposta de refazer do item `proposal` com esse id (CHT-08). */
  onConfirmProposal?: (proposalId: string) => void;
  /** O card de contexto sendo aplicado: só ele fica em "Aplicando…". */
  applyingContextId?: string | null;
  /** Aplica a escolha do card de contexto `context-choice` com esse id (pausar-sessao, CTX-04). */
  onChooseContext?: (contextId: string, escolha: EscolhaDoCard) => void;
  /** Slot da barra do composer. Default: o modo de execução (Manual/Auto), que
      só faz sentido onde há sessão; `null` tira a barra fora do canvas. */
  toolbarSlot?: ReactNode;
  /** O controle no lugar do enviar com o campo vazio (o Pausar da sessão rodando). */
  stopAction?: ReactNode;
}

/**
 * Coluna de chat do hub (~470px). Reusa ChatMessage e PromptBar dos flows
 * de chat existentes e renderiza a timeline de itens: mensagens, o card de
 * gate HITL (vira registro ao aprovar) e o recibo da entrega. Durante o
 * processamento, os logs das interações aparecem num accordion que recolhe
 * quando o raciocínio termina.
 */
export function HubChatPanel({
  items,
  streaming,
  log,
  reasoning,
  onSend,
  onAttach,
  placeholder,
  approvingGate,
  onAnswerGate,
  gateFocusRequest = 0,
  onOpenTab,
  phasesCount,
  slashCommands,
  slashSelectedId,
  onSlashSelect,
  richSlash,
  composerDisabled = false,
  composerHidden = false,
  optionsHidden = false,
  confirmingProposalId = null,
  onConfirmProposal,
  applyingContextId = null,
  onChooseContext,
  toolbarSlot = <RunModeToggle />,
  stopAction,
}: HubChatPanelProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  // "Gruda" no fim: true enquanto o usuário está perto do fim. Vira false quando
  // ele rola pra cima pra reler (aí não arrancamos ele de volta) e volta a true
  // quando ele desce de novo.
  const stickRef = useRef(true);

  // Detecta se o usuário saiu do fim (solta o auto-scroll).
  useEffect(() => {
    const viewport = scrollRef.current?.querySelector("[data-radix-scroll-area-viewport]");
    if (!viewport) return;
    const onScroll = () => {
      stickRef.current = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 80;
    };
    viewport.addEventListener("scroll", onScroll, { passive: true });
    return () => viewport.removeEventListener("scroll", onScroll);
  }, []);

  // Última mensagem de texto da timeline: âncora do cursor de streaming e do
  // auto-scroll (itens de gate/recibo não streamam conteúdo).
  const lastMessageIdx = items.reduce(
    (acc, it, i) => (it.kind === "message" ? i : acc),
    -1,
  );
  const lastMessage = lastMessageIdx >= 0 ? items[lastMessageIdx] : null;
  const lastMessageText = lastMessage?.kind === "message" ? lastMessage.message.content : "";

  // Auto-scroll conforme mensagens, logs E o stream de raciocínio ao vivo crescem.
  // Instantâneo (não smooth) pra grudar no fim a cada token, sem corrida com a
  // animação que fazia o feed "desgrudar" e exigir scroll manual.
  useEffect(() => {
    const viewport = scrollRef.current?.querySelector("[data-radix-scroll-area-viewport]");
    if (viewport && stickRef.current) viewport.scrollTop = viewport.scrollHeight;
  }, [
    items,
    lastMessageText,
    log?.entries.length,
    log?.running,
    reasoning?.steps.length,
    reasoning?.running,
    // Rolagem acompanha a TRANSIÇÃO de fase (antes acompanhava cada fragmento de texto).
    reasoning?.progress?.phase_id,
    reasoning?.progress?.status,
  ]);

  // Sufixo " (N fases)" do atalho de arquivos: some quando a contagem não veio.
  const phasesCountSuffix = phasesCount ? ` (${phasesCount} fases)` : "";

  /* O gate que espera resposta fica ancorado acima do composer, fora da rolagem:
     é a pergunta que a pessoa tem de responder agora, e no meio da timeline ela
     subia com o feed e saía de vista. Respondido, vira a linha "Aprovado · …"
     no lugar dele na timeline. */
  const gatePendente = optionsHidden
    ? undefined
    : items.find((it) => it.kind === "gate" && it.status === "pending");
  const cardDoGate = (item: Extract<HubChatItem, { kind: "gate" }>) => (
    <GateChatCard
      gate={item.gate}
      status={item.status}
      note={item.note}
      pending={!!approvingGate}
      onAnswer={(optionIds) => onAnswerGate?.(optionIds)}
      focusRequest={item.status === "pending" ? gateFocusRequest : 0}
    />
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* A barra só aparece com o mouse no chat (o `hover` do Radix) e, aí, à vista: o polegar
          do DS é transparente até o mouse estar sobre ele. */}
      <ScrollArea
        ref={scrollRef}
        className="flex-1 min-h-0 [&_[data-slot=scroll-area-thumb]]:bg-border [&_[data-slot=scroll-area-thumb]:hover]:bg-muted-foreground/50"
      >
        {/* A conversa tem a largura do PromptBar (`max-w-3xl`): com a janela fechada o
            chat ocupa a página, e a linha longa não se lê. */}
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 pt-6 pb-4">
          {items.map((item, idx) => {
            if (item.kind === "gate") {
              if (item.status === "pending") return null;
              return (
                <div
                  key={item.id}
                  className="animate-in fade-in slide-in-from-bottom-2 duration-300 ease-out"
                >
                  {cardDoGate(item)}
                </div>
              );
            }
            if (item.kind === "context") {
              return <ContextBlock key={`context-${idx}`} content={item.content} />;
            }
            if (item.kind === "proposal") {
              return (
                <div
                  key={item.id}
                  className="animate-in fade-in slide-in-from-bottom-2 duration-300 ease-out"
                >
                  <ProposalChatCard
                    proposta={item.proposta}
                    status={item.status}
                    versao={item.versao}
                    pending={confirmingProposalId === item.id}
                    onConfirm={() => onConfirmProposal?.(item.id)}
                  />
                </div>
              );
            }
            if (item.kind === "context-choice") {
              if (optionsHidden && item.contexto.estado === "pendente") return null;
              return (
                <div
                  key={item.id}
                  className="animate-in fade-in slide-in-from-bottom-2 duration-300 ease-out"
                >
                  <ContextChoiceChatCard
                    contexto={item.contexto}
                    aviso={item.aviso}
                    aplicando={applyingContextId === item.id}
                    nomeDaFase={(n) => reasoning?.plan?.phases.find((f) => f.index === n)?.name}
                    faseCorrente={
                      reasoning?.progress
                        ? {
                            n: reasoning.progress.index,
                            chave: reasoning.progress.phase_id,
                            nome: reasoning.progress.name,
                          }
                        : null
                    }
                    emCurso={!!reasoning?.running}
                    onApply={(escolha) => onChooseContext?.(item.id, escolha)}
                  />
                </div>
              );
            }
            if (item.kind === "delivery") {
              return (
                <div
                  key={item.id}
                  className="flex flex-col gap-0.5 animate-in fade-in slide-in-from-bottom-2 duration-300 ease-out"
                >
                  <ArtifactRow
                    label={item.title}
                    leading={<FileText className="size-3.5 shrink-0 text-muted-foreground" />}
                    onActivate={() => onOpenTab?.("deliverable")}
                  />
                  <ArtifactRow
                    label={`Arquivos da sessão${phasesCountSuffix}`}
                    leading={<FolderOpen className="size-3.5 shrink-0 text-muted-foreground" />}
                    onActivate={() => onOpenTab?.("files")}
                  />
                </div>
              );
            }
            return (
              <div
                key={item.message.id}
                className="animate-in fade-in slide-in-from-bottom-2 duration-300 ease-out"
              >
                <ChatMessage
                  message={item.message}
                  isStreaming={
                    streaming && idx === lastMessageIdx && item.message.role === "assistant"
                  }
                />
              </div>
            );
          })}
          {reasoning && (reasoning.steps.length > 0 || reasoning.running) && (
            <ReasoningFeed
              steps={reasoning.steps}
              running={reasoning.running}
              plan={reasoning.plan}
              progress={reasoning.progress}
              momento={reasoning.momento}
            />
          )}
          {log && log.entries.length > 0 && <SessionLogBlock log={log} />}
        </div>
      </ScrollArea>

      {gatePendente?.kind === "gate" && (
        <div
          key={gatePendente.id}
          className="shrink-0 px-4 pt-2 animate-in fade-in slide-in-from-bottom-2 duration-300 ease-out"
        >
          {cardDoGate(gatePendente)}
        </div>
      )}

      {!composerHidden && (
        <div className="shrink-0 p-4 pt-2">
          <PromptBar
            onSubmit={onSend}
            onAttach={onAttach}
            disabled={streaming || composerDisabled}
            placeholder={
              streaming
                ? "Flint está respondendo…"
                : placeholder ?? "Qual desafio vamos trabalhar?"
            }
            slashCommands={slashCommands}
            slashSelectedId={slashSelectedId}
            onSlashSelect={onSlashSelect}
            richSlash={richSlash}
            toolbarSlot={toolbarSlot}
            stopAction={stopAction}
          />
        </div>
      )}
    </div>
  );
}

/* O contexto dos anexos que o squad usa junto com o desafio (SDC-03/05): recolhido por
   padrão, só leitura, e só o texto — nada de modelo ou provedor. */
function ContextBlock({ content }: { content: string }) {
  const [open, setOpen] = useState(false);

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="animate-in fade-in slide-in-from-bottom-2 duration-300 ease-out"
    >
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="group flex items-start gap-2 text-left text-xs text-muted-foreground transition-colors hover:text-foreground"
        >
          <Paperclip className="mt-0.5 size-3.5 shrink-0" />
          <span className="flex min-w-0 flex-col">
            <span className="font-medium">Contexto dos documentos anexados</span>
            <span className="text-muted-foreground/80">
              O que o squad está usando junto com o seu desafio
            </span>
          </span>
          <ChevronDown
            className={cn(
              "mt-0.5 size-3.5 shrink-0 transition-transform duration-200",
              open && "rotate-180",
            )}
          />
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-2.5">
        <div className={cn("border-l border-dashed border-border/70 pl-4 opacity-75", MARKDOWN_REDUZIDO)}>
          <ChatMarkdown content={content} />
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

/* Accordion de logs — padrão das fases da triagem: expandido enquanto a
   sessão roda; ao concluir, recolhe sozinho e o header vira o registro,
   expansível a qualquer momento. */
function SessionLogBlock({ log }: { log: SessionLog }) {
  const [open, setOpen] = useState(true);

  useEffect(() => {
    setOpen(log.running);
  }, [log.running]);

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="animate-in fade-in slide-in-from-bottom-2 duration-300 ease-out"
    >
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="group flex items-center gap-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          {log.running ? (
            <Loader2 className="size-3.5 animate-spin text-primary" />
          ) : (
            <Check className="size-3.5" />
          )}
          {log.title ?? "Interações do squad"}
          <ChevronDown
            className={cn(
              "size-3.5 transition-transform duration-200",
              open && "rotate-180",
            )}
          />
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-2.5">
        <ol className="flex flex-col gap-2 border-l border-dashed border-border/70 pl-4">
          {log.entries.map((entry, index) => {
            const isLast = index === log.entries.length - 1;
            const active = log.running && isLast;
            return (
              <li
                key={`${index}-${entry}`}
                className={cn(
                  "flex items-start gap-2 text-xs transition-colors duration-300",
                  "animate-in fade-in slide-in-from-bottom-1 duration-300 ease-out",
                  active ? "font-medium text-foreground" : "text-muted-foreground",
                )}
              >
                <span className="flex size-4 shrink-0 items-center justify-center">
                  {active ? (
                    <Loader2 className="size-3 animate-spin text-primary" />
                  ) : (
                    <Check className="size-3" />
                  )}
                </span>
                <span className="min-w-0">{entry}</span>
              </li>
            );
          })}
        </ol>
      </CollapsibleContent>
    </Collapsible>
  );
}
