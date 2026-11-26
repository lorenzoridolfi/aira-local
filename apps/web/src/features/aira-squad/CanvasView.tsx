/**
 * CanvasView — modo de orquestração de especialistas (estilo atoms.dev).
 *
 * Layout: chat à esquerda (~470px) + canvas à direita, controlado pelas
 * tabs Entregável | Arquivos do header. Durante o processamento o canvas
 * mostra só skeletons — a cadência real (que nem sempre é linear) aparece
 * como log de interações no chat, num accordion que recolhe ao concluir.
 * Na entrega, a aba Entregável expõe o arquivo final e a aba Arquivos lista
 * a documentação de processo dos experts. A triagem acontece antes, em
 * /canvas/triage; digitar aqui em idle redireciona pra lá.
 *
 * URL: a sessão é endereçável em `/canvas/<sessionId>/<aba>` (entregavel |
 * arquivos) e a URL é a ÚNICA fonte do id — não há persistência em storage nem
 * `squadSessionId` no router state. Uma sessão criada aqui ganha a URL logo após
 * o create, então um F5 a recupera pelo backend. Ver
 * `.specs/features/canvas-sessao-na-url/spec.md`.
 */

import { useState, useRef, useEffect, useCallback, useMemo, type ReactNode } from "react";
import { Navigate, useLocation, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { Folder, MessageSquareDashed, Pause, Play, RotateCcw } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import { IconButton } from "@aira/ui/components/icon-button";
import { useIsMobile } from "@aira/ui/components/use-mobile";
import { CanvasComJanela, type CanvasComJanelaHandle } from "@/components/shared/arquivos/CanvasComJanela";
import { OpenSidebarButton } from "@/components/shared/OpenSidebarButton";
import { ALVO_DO_TOTEM, HistoricoDeVersoes, NomeDaSessao } from "./components/HeaderDaSessao";
import type { SquadSessionVersion } from "./lib/squad-engine";
import { itensDoHistorico } from "./lib/chat-historico";
import { JanelaDaSessao } from "./components/JanelaDaSessao";
import { CanvasChatToggle, VeuDeValidacao } from "./components/CanvasShell";
import { HubChatPanel, type SessionLog } from "./components/HubChatPanel";
import { AVISO_MOMENTO_MUDOU, type EscolhaDoCard } from "./components/ContextChoiceChatCard";
import { ControleNoEnviar, type SessionRunState } from "./components/SessionRunControls";
import { AvisoDaFila } from "./components/AvisoDaFila";
import type { MomentoParado } from "./lib/session-activity";
import { lerFila } from "./lib/fila-do-cliente";
import {
  AVISAR_QUANDO_COMECAR,
  AVISO_A_VEZ_PASSOU,
  AVISO_DA_PAUSA,
  CAMPO_NA_FILA,
  CAMPO_NA_FILA_PARA_RETOMAR,
  CAMPO_NA_PAUSA,
  GATE_SEM_A_VEZ,
  SESSAO_COMECOU,
  avisoDeEntradaNaFila,
  avisoDeFilaParaRetomar,
  faixaDaFila,
  faixaDaPausa,
  segundaLinhaDoGate,
} from "./lib/textos-da-fila";
import { useAvisoDeInicio } from "./lib/use-aviso-de-inicio";
import { useSessoesDoCliente } from "./lib/use-sessoes-do-cliente";
import { RunModeToggle } from "@/components/shared/RunModeToggle";
import {
  CanvasSkeleton,
  FinalDeliverableView,
  ProcessFilesView,
} from "./components/DeliveryCanvas";
import { streamMockText } from "@/features/workspaces/mock-chat-responses";
import { squadExpertIds, squadFinalDeliverable, squadProcessDocs } from "./lib/squad";
import type { Message } from "@/features/workspaces/types";
import type { AttachmentRef } from "@/features/workspaces/components/attachments/types";
import { useSquadCatalog } from "./lib/use-squad-catalog";
import useFetch from "@/hooks/use-fetch";
import { generateId } from "@/lib/id";
import { trimHyphens } from "@/lib/slugify";
import { CREW_ENGINE_ENABLED } from "@/lib/env";
import { useRunMode } from "@/providers/RunModeProvider";
import { useAuth } from "@/providers/AuthProvider";
import { useTravaDaSessao } from "./lib/trava-da-sessao";
import { SessaoEmEdicao } from "./components/SessaoEmEdicao";
import { useTenant, useTenantScope } from "@/providers/TenantProvider";
import { ApiError } from "@/lib/api";
import {
  approveSquadGate,
  askSquadSessionStream,
  chooseSquadSessionContext,
  listSquadPhaseVersions,
  confirmSquadChatProposal,
  createSquadSession,
  getSquadChatHistory,
  listSquadSessionVersions,
  propostaDoEfeito,
  escolhaContextoDoEfeito,
  isEngineBusy,
  mapSquadSessionDetail,
  mensagemDeFalhaDaSessao,
  pauseSquadSession,
  renameSquadSession,
  SessaoEmEdicao as SessaoEmEdicaoErro,
  squadSessionPath,
  streamSquadSession,
  temEntregavel,
  unpauseSquadSession,
  type DeliverableData,
  type SquadDeliverable,
  type SquadEnded,
  type SquadStatus,
  type SquadGate,
  type SquadPhase,
  type SquadPlan,
  type SquadQueue,
  type SquadPause,
  type SquadProgress,
  type SquadRewind,
  type SquadSessionDetail,
  type SquadSessionHandle,
} from "./lib/squad-engine";
import {
  HUB_TAB_BY_SLUG,
  hubTabFromSlug,
  isSessionId,
  sessionTabPath,
} from "./lib/session-route";
import { SquadSessionCanvas } from "./components/SquadSessionCanvas";
import { deliverableToMarkdown } from "./lib/readout-markdown";
import { printDeliverable } from "./components/readout-print";
import { readoutTitle, text as readoutText } from "./lib/readout";
import {
  type DeliveryItem,
  type Expert,
  type HubChatItem,
  type HubDelivery,
  type HubStage,
  type HubTab,
  type TriagePlan,
} from "./types";

const EXPERT_WORK_MS = 1600;

/** Gates HITL ligados no fluxo real do canvas: o motor pausa nos checkpoints da
    receita (framing = problema+critérios; winner = vencedora) e o usuário confirma
    pelo card na timeline do chat — ajustes entram pelo próprio PromptBar e já
    retomam a sessão. Desligar volta ao comportamento autônomo. */
const HITL_ENABLED = true;

/** Slug de nome de arquivo a partir do título (sem acento, kebab-case). */
function slugify(s: string): string {
  return (
    trimHyphens(
      s
        .toLowerCase()
        .normalize("NFD")
        .replaceAll(/[̀-ͯ]/g, "")
        .replaceAll(/[^a-z0-9]+/g, "-"),
    ).slice(0, 60) || "entregavel"
  );
}

/** Dispara o download de um arquivo gerado no cliente (blob). */
function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** PDF do protótipo: abre o entregável HTML numa janela e chama o print do
    navegador (o usuário escolhe "Salvar como PDF"). */
function printForPdf(html: string) {
  const w = window.open("", "_blank");
  if (!w) {
    toast.error("Permita pop-ups para gerar o PDF.");
    return;
  }
  w.document.write(html);
  w.document.close();
  w.focus();
  const fire = () => {
    try {
      w.print();
    } catch {
      /* janela fechada antes do print */
    }
  };
  w.onload = fire;
  setTimeout(fire, 600);
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new DOMException("aborted", "AbortError"));
      },
      { once: true },
    );
  });
}

function buildMessage(role: Message["role"], content: string): Message {
  return {
    id: generateId(),
    role,
    content,
    sources_used: [],
    created_at: new Date().toISOString(),
  };
}

/** O topo do chat ao abrir uma sessão (SDC-02/03/04): o desafio como bolha do usuário e,
    se a sessão tem anexos resumidos, o bloco do contexto logo depois dela. Vinda da
    triagem, a conversa do handoff já traz a bolha (a triagem cria a sessão com o texto
    que a pessoa enviou): ela não se repete, e o contexto entra logo depois dela. Sem
    bolha igual, o desafio abre o chat. A bolha usa o desafio atual do detalhe; o
    contexto é a cópia fixa da criação (SDC-06). */
function aberturaDaSessao(
  detail: SquadSessionDetail,
  handoffMessages: Message[] | undefined,
): HubChatItem[] {
  const items = (handoffMessages ?? []).map(
    (m): HubChatItem => ({ kind: "message", message: m }),
  );
  const desafio = detail.challenge?.trim() ?? "";
  if (!desafio) return items;
  let at = items.findIndex(
    (it) => it.kind === "message" && it.message.role === "user" && it.message.content.trim() === desafio,
  );
  if (at < 0) {
    items.unshift({ kind: "message", message: buildMessage("user", desafio) });
    at = 0;
  }
  const contexto = detail.challenge_context?.trim();
  if (contexto) items.splice(at + 1, 0, { kind: "context", content: contexto });
  return items;
}

/** Fase consolidada na lista, sem duplicar — o stream pode reenviar a mesma
    fase (reconexão do SSE). Fora do componente: o predicado do `some` viveria a
    4 níveis de aninhamento dentro do handler. */
function withPhase(prev: SquadPhase[], phase: SquadPhase): SquadPhase[] {
  const known = prev.some((x) => x.phase_id === phase.phase_id);
  return known ? prev : [...prev, phase];
}

/** Frame `rewind` (pausar-sessao, AD-21): as fases desde K saem da timeline, para os
    frames seguintes (a fase refeita, ou a volta das que existem se a sessão for
    cancelada) entrarem limpos. Pelo plano (índice ≥ K) e, sem plano, pela posição da
    chave `fase` na lista. */
function fasesAntesDoRewind(
  phases: SquadPhase[],
  plan: SquadPlan | null,
  rewind: SquadRewind,
): SquadPhase[] {
  const desde = new Set(
    (plan?.phases ?? []).filter((f) => f.index >= rewind.desde_fase).map((f) => f.phase_id),
  );
  const pos = phases.findIndex((p) => p.phase_id === rewind.fase);
  return phases.filter((p, i) => !desde.has(p.phase_id) && (pos < 0 || i < pos));
}

/** A faixa do rewind: "Refazendo desde a fase K (nome)…", com o nome do plano. */
function textoDoRewind(rewind: SquadRewind, plan: SquadPlan | null): string {
  const nome = plan?.phases.find((f) => f.index === rewind.desde_fase)?.name;
  return `Refazendo desde a fase ${rewind.desde_fase}${nome ? ` (${nome})` : ""}…`;
}

/** O plano com as fases desde K de volta a pendentes. */
function planoAposRewind(plan: SquadPlan | null, desdeFase: number): SquadPlan | null {
  if (!plan) return plan;
  return {
    ...plan,
    phases: plan.phases.map((f) => (f.index >= desdeFase ? { ...f, status: "pending" as const } : f)),
  };
}

/** A primeira fala da sala ao hidratar pelo detalhe. Vindo da triagem
    (`handoff`) a sessão acabou de nascer; pela URL (F5, histórico, link) o que
    se diz depende do estado dela: até 07/10 toda abertura pela URL dizia
    "aberta do histórico, o readout está na aba Entregável", mesmo com a sessão
    rodando ou parada num gate. */
function mensagemDeAbertura(status: SquadStatus, handoff: boolean): string | null {
  // Na fila vem antes do handoff: a sessão recém-criada pela triagem também pode nascer
  // esperando a vez (fila por tenant, FILA-13). Quem fala é o aviso do sistema, que sai
  // quando a sala sabe quem está à frente: dizer aqui "o squad está trabalhando" seria falso.
  if (status === "queued") return null;
  if (handoff || status === "running") {
    return "O squad está trabalhando. As fases vão surgindo na aba Arquivos, e o entregável abre quando ele consolidar.";
  }
  if (status === "paused") {
    return "Sessão pausada. As fases já feitas estão na aba Arquivos. Ao mandar uma mensagem, o squad retoma de onde parou.";
  }
  if (status === "awaiting") {
    return "O squad espera a sua resposta no card abaixo. As fases já feitas estão na aba Arquivos.";
  }
  if (status === "done") {
    return "O entregável está na aba Entregável e as fases, na aba Arquivos. Pergunte sobre eles por aqui.";
  }
  if (status === "interrupted") {
    return "Esta sessão foi encerrada antes de consolidar. As fases que rodaram estão na aba Arquivos.";
  }
  return "Esta sessão parou antes de consolidar. As fases que rodaram estão na aba Arquivos.";
}

/** A fala do sistema quando o stream fecha. Cancelada (`interrupted`) não é falha: até 16/11
    todo desfecho fora de `done` dizia "A sessão falhou: erro desconhecido.", inclusive o
    Cancelar pedido pela própria pessoa (CAN-04). Encerrada, diz o que ficou: a aba Arquivos
    vazia não pode ser prometida. */
function mensagemDoFim(d: Pick<SquadEnded, "status" | "error">, fasesSalvas: number): string {
  if (d.status === "done") {
    return "Sessão concluída. O entregável está aberto ao lado, e os atalhos abaixo reabrem o entregável e os arquivos.";
  }
  if (d.status === "interrupted") {
    if (fasesSalvas === 0) return "Sessão encerrada antes de concluir alguma fase.";
    if (fasesSalvas === 1) return "Sessão encerrada. A fase concluída ficou salva em Arquivos.";
    return `Sessão encerrada. As ${fasesSalvas} fases concluídas ficaram salvas em Arquivos.`;
  }
  return `A sessão falhou: ${d.error ?? "erro desconhecido"}.`;
}

/** Quem está na sessão quando uma ação volta 423, ou `null` para qualquer outro erro. */
function nomeDaTrava(e: unknown): string | null {
  return e instanceof SessaoEmEdicaoErro ? e.lock.owner_name || "outra pessoa" : null;
}

/** Card do gate pendente na timeline, sem duplicar (idem: a reconexão do SSE
    reenvia o gate que ainda espera decisão). */
function withPendingGate(prev: HubChatItem[], gate: SquadGate): HubChatItem[] {
  const pending = prev.some(
    (it) => it.kind === "gate" && it.status === "pending" && it.gate.phase_id === gate.phase_id,
  );
  return pending
    ? prev
    : [...prev, { kind: "gate", id: generateId(), gate, status: "pending" }];
}

/**
 * Id a reidratar pelo backend: o da URL, exceto quando é a sessão que este mount
 * acabou de criar — já estamos streamando ela, então buscar o detail e reatachar
 * o SSE seria um GET a mais e um segundo stream sobre a mesma sessão (CSU-14).
 * null = não há nada a reidratar.
 */
function hydrationIdOf(routeSessionId: string | null, selfCreatedId: string | null): string | null {
  if (!CREW_ENGINE_ENABLED) return null;
  if (!routeSessionId || routeSessionId === selfCreatedId) return null;
  return routeSessionId;
}

/** Placeholder do composer conforme o momento da sessão. Gate pendente vence os
    demais estados: o PromptBar vira o canal do ajuste. Com sessão no motor, o texto vem
    do estado dela, nunca do da tela inicial; na pausa o chat segue aberto: responde sobre
    o que já saiu (PAU-18) e aceita contexto novo pelo card (CTX-11). Entregue, o chat
    responde sobre o entregável: o ajuste não vira versão nesta entrega. */
function chatPlaceholderFor(
  gatePending: boolean,
  stage: HubStage,
  sessaoAtiva: boolean,
  momento: MomentoParado | null,
): string {
  if (gatePending) return "Aprove no card ou descreva um ajuste…";
  if (stage === "delivered") return sessaoAtiva ? "Pergunte sobre o entregável…" : "Peça ajustes nos artefatos…";
  if (momento === "pausada") return CAMPO_NA_PAUSA;
  if (momento === "na-fila-para-retomar") return CAMPO_NA_FILA_PARA_RETOMAR;
  if (momento === "na-fila") return CAMPO_NA_FILA;
  if (stage === "working" || sessaoAtiva) return "Pergunte ou traga um contexto novo para o squad…";
  return "Qual desafio vamos trabalhar?";
}

/**
 * Contexto EFÊMERO da entrada no canvas, vindo do router state (memória).
 *
 * O id da sessão NÃO mora aqui: ele vem da URL (`/canvas/<id>/<aba>`), a única
 * fonte de verdade. Nada é persistido em storage — o que sobrevive a um F5 é o
 * que o backend devolve para o id da URL (`GET /squad/sessions/{id}`). Estes
 * campos são justamente o que não é endereçável, e por isso somem no refresh.
 * Ver `.specs/features/canvas-sessao-na-url/spec.md` (D5, D8).
 */
interface HubSession {
  prompt?: string;
  triage?: TriagePlan;
  delivery?: HubDelivery;
  /** Mensagens do chat vindas da triagem — preservam o contexto da conversa
      no handoff pro hub (sessão recém-criada, ainda em andamento). */
  handoffMessages?: Message[];
  /** Anexos de contexto vindos da home (item 4 do design de anexos). */
  attachments?: AttachmentRef[];
}

export function CanvasView() {
  const location = useLocation();
  const navigate = useNavigate();
  /* Espelho do navigate em ref. Medido: o `navigate` do react-router TROCA DE
     IDENTIDADE quando o pathname muda (o pathname é dependência do memo dele).
     Como a sessão agora navega (criação, gate, conclusão, clique de aba), tê-lo
     nas deps de um efeito de entrada faz o efeito re-rodar a cada navegação — o
     cleanup zera a timeline e o canvas reinicia no meio da sessão. Quem navega
     de dentro de callback/efeito usa este ref e NÃO lista `navigate`. */
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  /* O canvas com janela: é por aqui que a sessão recolhe e mostra o chat e reabre a
     janela por código (o gate, a entrega, os atalhos do chat). */
  const canvasRef = useRef<CanvasComJanelaHandle | null>(null);
  const routerState = location.state as HubSession | null;
  /* Contexto de entrada resolvido uma vez no mount — referência estável para os
     efeitos de entrada abaixo. Navegar para a URL da sessão (criação) troca o
     `location.state` por null sem afetar o que já foi capturado aqui. */
  const [session] = useState<HubSession>(() => routerState ?? {});
  const initialPrompt = session.prompt;
  /* Plano confirmado na triagem pré-hub (/canvas/triage) — o hub inicia o
     time direto com os experts ativos. */
  const initialTriage = session.triage;
  /* Entrega aberta pela biblioteca (tab Entregáveis) — abre a sessão já
     concluída direto no canvas, sem reprocessar. */
  const initialDelivery = session.delivery;
  /* Mensagens preservadas no handoff da triagem (motor real) — semeiam o chat
     do hub quando a sessão chega já em andamento, em vez da copy de histórico. */
  const initialHandoffMessages = session.handoffMessages;
  /* Sessão endereçada pela URL: /canvas/<id>/<aba>. É a ÚNICA fonte do id (não
     há mais storage nem `squadSessionId` no router state). Segmento reservado
     (`squads`, sem rota própria) NÃO é id: vira null aqui e a tela redireciona
     para "/" no fim do componente, como o catch-all fazia antes. */
  const { sessionId: rawRouteSessionId, tab: routeTabSlug } = useParams();
  const reservedSegment = !!rawRouteSessionId && !isSessionId(rawRouteSessionId);
  const routeSessionId = isSessionId(rawRouteSessionId) ? rawRouteSessionId : null;
  /* Espelho em ref: as callbacks que trocam de aba precisam do id ATUAL sem
     mudar de identidade a cada navegação — senão re-disparam os efeitos de
     entrada (`startSquadSession` está nas deps do efeito do prompt). */
  const routeSessionIdRef = useRef<string | null>(routeSessionId);
  routeSessionIdRef.current = routeSessionId;
  /* Sessão criada NESTA montagem: já estamos streamando ela, então quando a URL
     passa a apontar para ela (replace após o create) NÃO buscamos o detail nem
     reatachamos um segundo SSE. Ver CSU-14/RK-3 da spec. */
  const [selfCreatedId, setSelfCreatedId] = useState<string | null>(null);
  const hydrateId = hydrationIdOf(routeSessionId, selfCreatedId);
  /* Modo de execução global (RunModeProvider) — o toggle no composer o controla;
     a criação da sessão usa hitl = !auto. No v4 a pausa é decidida pela fase do
     squad (spec `api-ai-squad-v4-hitl-pausa-da-fase`): o toggle não muda a sessão
     que já está rodando. */
  const { auto } = useRunMode();
  const { accessToken, user } = useAuth();
  // Cliente selecionado no seletor (usuário MJV). Vai como `x-customer-id` em toda
  // chamada de sessão: sem ele o AI Squad resolveria sempre o customer default do
  // usuário MJV, e a troca de cliente na interface não teria efeito aqui.
  const { currentTenantId } = useTenant();
  // `deferred`: mjv-admin ainda sem cliente escolhido. Adia o GET do detail da sessão
  // (ver `sessionDetail`) — sem `x-customer-id` o motor resolveria o customer default.
  const { deferred } = useTenantScope();
  /* Um usuário por vez (29/10): a sala toma a trava da sessão da URL ao entrar e a
     renova enquanto está aberta. Bloqueada, mostra quem está nela no lugar da sessão
     (mais abaixo, antes do canvas). A sessão criada nesta montagem passa por aqui
     quando a URL a recebe. */
  const trava = useTravaDaSessao({
    sessionId: routeSessionId,
    nome: user?.name ?? "",
    token: accessToken,
    customerId: currentTenantId,
    deferred,
  });
  const catalog = useSquadCatalog();
  // Times escolhíveis pelo menu "/" do composer do canvas (times live do catálogo).
  const SLASH_SQUADS = useMemo(
    () => catalog.liveSquads.map((s) => ({ id: s.id, label: s.name, description: s.mission })),
    [catalog.liveSquads],
  );
  /* Espelho do modo em ref: a criação da sessão lê o valor NO INSTANTE do envio
     sem tornar `auto` uma dependência dos efeitos (senão trocar o modo com uma
     sessão rodando re-dispararia o efeito de entrada e reiniciaria o canvas). */
  const autoRef = useRef(auto);
  autoRef.current = auto;

  const [items, setItems] = useState<HubChatItem[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [stage, setStage] = useState<HubStage>("idle");
  const [hubTab, setHubTab] = useState<HubTab>("deliverable");
  /* Numa sessão, a aba é DERIVADA da URL — não sincronizada por efeito: os
     efeitos de reidratação chamam `setHubTab` quando o detail chega (depois do
     primeiro render), e num deep-link para /arquivos um efeito de sincronia não
     re-rodaria — a tela contradiria a URL. Derivando, os `setHubTab` internos
     ficam inócuos na rota da sessão. Fora dela (/canvas), vale o estado. */
  const activeHubTab: HubTab = routeSessionId ? hubTabFromSlug(routeTabSlug) : hubTab;

  /** Troca de aba pedida pelo SISTEMA (gate pausou, entrega consolidou): navega
      com `replace` na sessão — a URL acompanha sem poluir o histórico. */
  const showTab = useCallback((tab: HubTab) => {
    canvasRef.current?.mostrarJanela();
    const sid = routeSessionIdRef.current;
    if (sid) {
      navigateRef.current(sessionTabPath(sid, tab), { replace: true });
      return;
    }
    setHubTab(tab);
  }, []);

  /** Troca de aba pedida pelo USUÁRIO (clique na barra da janela, ou os atalhos do
      chat): navega com push, então o botão voltar do navegador desfaz. A janela
      fechada reabre: é nela que a aba está. */
  const handleTabChange = useCallback((tab: HubTab) => {
    canvasRef.current?.mostrarJanela();
    const sid = routeSessionIdRef.current;
    if (sid) {
      navigateRef.current(sessionTabPath(sid, tab));
      return;
    }
    setHubTab(tab);
  }, []);

  /* URL canônica da sessão: sem aba (ou com slug inválido) vai para
     /entregavel, com replace — a URL sem aba não fica no histórico. */
  useEffect(() => {
    if (!routeSessionId) return;
    if (routeTabSlug && HUB_TAB_BY_SLUG[routeTabSlug]) return;
    navigateRef.current(sessionTabPath(routeSessionId, "deliverable"), { replace: true });
  }, [routeSessionId, routeTabSlug]);

  const [selectedSquadId, setSelectedSquadId] = useState("");
  // Time default = 1º live do catálogo, assim que carrega (antes o mock dava um
  // id síncrono; agora o catálogo é assíncrono). Só semeia se ainda não houver.
  useEffect(() => {
    if (!selectedSquadId && catalog.liveSquads[0]) {
      setSelectedSquadId(catalog.liveSquads[0].id);
    }
  }, [catalog.liveSquads, selectedSquadId]);
  const [sessionName, setSessionName] = useState("Nova sessão");
  /* Entregáveis desta tarefa — decisão do sistema: o time gera 1 entregável
     final (consolidado pelo lead) + a documentação de processo dos experts
     ativos no plano (o filtro de membros acontece no startSquad). */
  const [finalDeliverable, setFinalDeliverable] = useState<DeliveryItem | null>(null);
  const [processDocs, setProcessDocs] = useState<DeliveryItem[]>([]);
  /* Log das interações da sessão — accordion no chat (recolhe ao concluir). */
  const [logEntries, setLogEntries] = useState<string[]>([]);
  const [logRunning, setLogRunning] = useState(false);
  /* O chat recolhido: a intenção vive aqui, e quem anima é o `CanvasComJanela`. O
     efeito abaixo a aplica pelo `ref` quando ela muda e quando o canvas monta (o
     catálogo pode chegar depois); o que a pessoa faz pelo botão ou pelo arrasto volta
     por `onChatRecolhidoChange`, e a chamada repetida não faz nada. */
  const [chatCollapsed, setChatCollapsed] = useState(false);
  // Totem/portrait: tela estreita e toque. Deixa recolher o chat (470px) em
  // qualquer estágio para o entregável/canvas ocupar a largura cheia.
  const isMobile = useIsMobile();
  const canvasMontado = !catalog.loading && !catalog.error && catalog.liveSquads.length > 0;
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (chatCollapsed) canvas.recolherChat();
    else canvas.mostrarChat();
  }, [chatCollapsed, canvasMontado]);
  /* Base "Anexos" da sessão: contexto vindo da home (item 4) + arquivos anexados
     pelo clipe do chat. Aparece na aba Arquivos. NÃO vai ao espaço no Compartilhar. */
  const [sessionContext, setSessionContext] = useState<AttachmentRef[]>(
    () => session.attachments ?? [],
  );
  /* Sessão no motor de squad REAL (prototypes/crew-engine), atrás da flag
     CREW_ENGINE_ENABLED — convive com o fluxo mock sem substituí-lo. */
  const [squadActive, setSquadActive] = useState(false);
  const [squadPhases, setSquadPhases] = useState<SquadPhase[]>([]);
  /* Buffer da fase em geração: raciocínio (<think>) + resposta, streamado token a
     token (estilo DeepSeek). null entre fases; resetado quando a fase consolida. */
  /* Roteiro da sessão e fase corrente — o que a UI mostra durante o trabalho. Antes
     havia aqui um buffer de texto ao vivo (`squadLive`), preenchido fragmento a
     fragmento pelo evento `token`, que o backend não publica mais. */
  const [squadPlan, setSquadPlan] = useState<SquadPlan | null>(null);
  const [squadProgress, setSquadProgress] = useState<SquadProgress | null>(null);
  const [squadError, setSquadError] = useState<string | null>(null);
  /* Entregável final estruturado (HTML) — vem no "ended" do stream ou no detail
     do histórico; null = cai no markdown da síntese (fallback). */
  const [squadDeliverable, setSquadDeliverable] = useState<SquadDeliverable | null>(null);
  /* O readout em markdown do motor (`readout_format` ≠ html): o que a sessão entrega quando o
     squad não tem template (DLV-08). Sem ele, um squad sem fase de síntese terminava com a
     aba Entregável vazia para sempre (22/10). */
  const [squadReadout, setSquadReadout] = useState<string | null>(null);
  /* O layout do entregável escolhido no Studio (22/10): a sala desenha essas abas. */
  const [squadLayout, setSquadLayout] = useState<SquadSessionDetail["deliverable_layout"]>(null);
  /* Gate HITL pendente: a sessão pausou num checkpoint e espera a confirmação do
     usuário (card no chat). null fora de um gate. */
  const [squadGate, setSquadGate] = useState<SquadGate | null>(null);
  /* As versões do entregável da linhagem desta sessão (CHT-13), para o histórico do
     header; `null` enquanto não há o que listar. */
  const [versoes, setVersoes] = useState<SquadSessionVersion[] | null>(null);
  /* A proposta sendo confirmada: só o card dela diz "Começando…". */
  const [confirmingProposalId, setConfirmingProposalId] = useState<string | null>(null);
  /* O card de contexto novo sendo aplicado (pausar-sessao, CTX-04): só ele diz "Aplicando…". */
  const [applyingContextId, setApplyingContextId] = useState<string | null>(null);
  /* Refazendo desde a fase K (frame `rewind`, AD-21): a faixa fica até a fase K voltar a
     dar sinal no `progress`, ou a sessão terminar. */
  const [rewindFrom, setRewindFrom] = useState<SquadRewind | null>(null);
  /* O plano mais recente, para o `onRewind` (os handlers do stream são criados uma vez). */
  const squadPlanRef = useRef<SquadPlan | null>(null);
  useEffect(() => {
    squadPlanRef.current = squadPlan;
  }, [squadPlan]);
  /* As fases já salvas, para o fim da sessão dizer o que ficou (pelo mesmo motivo do plano). */
  const squadPhasesRef = useRef<SquadPhase[]>([]);
  useEffect(() => {
    squadPhasesRef.current = squadPhases;
  }, [squadPhases]);
  /* As sessões cujo histórico do chat já entrou na timeline (CHT-18). Sai daqui quando a
     sala deixa a sessão, para voltar a ela semear de novo. */
  const historicoDeRef = useRef<Set<string>>(new Set());
  /* A sessão cuja abertura já está no chat: o [B] só a semeia uma vez (re-busca do detail
     por token girado não zera o chat). Zerada no teardown do [A]. */
  const aberturaDeRef = useRef<string | null>(null);
  /* Fila por tenant (FILA-13): quantas sessões estão à frente enquanto esta espera a
     vez. null = fora da fila (rodando, parada ou motor sem fila). O `queue` do SSE
     atualiza; o `queue {status: "running"}` limpa, e as fases seguem pelo `plan`. */
  const [squadQueuePosition, setSquadQueuePosition] = useState<number | null>(null);
  /* Pausa pedida pelo usuário (spec `api-ai-squad-v4-pausar-sessao`): `pausing` até o motor
     largar a chamada em voo, `paused` depois; null rodando ou fora de sessão. Vem do frame
     `pause` do SSE e, ao reabrir, do detalhe (PAU-15). */
  const [pauseState, setPauseState] = useState<"pausing" | "paused" | null>(null);
  /* A sessão espera a vez para RETOMAR (retomou sem a vez, ou reabriu já com fases salvas):
     a faixa e o aviso dizem "para retomar", e não que ela entrou na fila agora. */
  const [filaParaRetomar, setFilaParaRetomar] = useState(false);
  /* O motor disse que a pausada (ou a parada no gate) não guarda mais a vez: `holds_slot:
     false` no frame `pause` ou no detalhe. Sem o campo, quem diz é a lista de sessões. */
  const [semAVez, setSemAVez] = useState(false);
  /* Pausar/Retomar em voo. */
  const [pauseBusy, setPauseBusy] = useState(false);
  /* Sessão cancelada (`interrupted`): final, então o composer some (a conversa fica só
     leitura). Vem do `ended` ao vivo e do detalhe ao reabrir. */
  const [cancelada, setCancelada] = useState(false);
  /* A ação voltou 423: outra pessoa está com a sessão. Vale como a trava da URL (a sala
     troca a sessão pelo aviso) e zera quando a sala troca de sessão. */
  const [bloqueadaPor, setBloqueadaPor] = useState<string | null>(null);
  useEffect(() => setBloqueadaPor(null), [routeSessionId]);
  /* O último estado de pausa que entrou no chat como aviso, e se a fila já foi avisada: a
     reconexão do SSE reenvia o frame, e o aviso não pode repetir. */
  const ultimaPausaRef = useRef<SquadPause["status"] | null>(null);
  const filaAvisadaRef = useRef(false);
  /* A sessão esteve na fila: é o que separa "chegou a vez" de uma sessão que já nasceu
     rodando (o `queue running` chega nas duas). */
  const esteveNaFilaRef = useRef(false);
  const vezPassouAvisadaRef = useRef(false);
  /* O aviso de que a sessão começou (toast, título da aba e, para quem pediu, a notificação
     do navegador). Em ref, como o nome da sessão: os handlers do stream são montados uma vez. */
  const avisoDeInicio = useAvisoDeInicio();
  const avisarInicioRef = useRef(avisoDeInicio.avisar);
  avisarInicioRef.current = avisoDeInicio.avisar;
  const sessionNameRef = useRef(sessionName);
  sessionNameRef.current = sessionName;
  const [approvingGate, setApprovingGate] = useState(false);
  /* A pergunta mora no chat: com a coluna recolhida ela ficava invisível e a
     sessão parada sem ninguém saber. O gate é o único momento em que o sistema
     precisa da pessoa, então ele reabre o chat; fora dele o recolher é dela.
     Efeito sobre o gate, e não uma chamada no `onGate`, para valer também na
     sessão que já abre pausada (`paused_gate`) e na demo simulada. Recolher de
     novo durante o mesmo gate continua valendo: o efeito só roda quando chega
     um gate novo.
     O véu fechado (pelo X ou pelo Responder) volta só no PRÓXIMO gate: zera
     quando o gate sai, e não quando chega, porque a reconexão do SSE reenvia o
     gate pendente como objeto novo e o véu reapareceria sobre quem está lendo. */
  const [veuFechado, setVeuFechado] = useState(false);
  useEffect(() => {
    if (squadGate) setChatCollapsed(false);
    else setVeuFechado(false);
  }, [squadGate]);
  /* O `Responder` do véu: tira o véu (a pessoa pode querer ler os documentos
     antes de responder), abre o chat e pede foco ao card do gate. Contador,
     para cada clique focar de novo. */
  const [gateFocusRequest, setGateFocusRequest] = useState(0);
  const responderAoGate = useCallback(() => {
    setVeuFechado(true);
    setChatCollapsed(false);
    setGateFocusRequest((n) => n + 1);
  }, []);
  const fecharVeu = useCallback(() => setVeuFechado(true), []);

  const abortRef = useRef<AbortController | null>(null);
  const squadHandleRef = useRef<SquadSessionHandle | null>(null);
  const squadSessionIdRef = useRef<string | null>(null);
  /* Guard de criação: em dev o StrictMode roda o effect 2× (mount→cleanup→mount);
     sem isto cada envio criaria 2 sessões no motor. Chave = desafio+time. */
  const startKeyRef = useRef<string | null>(null);

  const appendLog = useCallback((entry: string) => {
    setLogEntries((prev) => [...prev, entry]);
  }, []);

  /** Anexa uma mensagem de texto à timeline e a devolve (pra streamar depois). */
  const pushMessage = useCallback((role: Message["role"], content: string): Message => {
    const m = buildMessage(role, content);
    setItems((prev) => [...prev, { kind: "message", message: m }]);
    return m;
  }, []);

  const updateMessage = useCallback((id: string, content: string) => {
    setItems((prev) =>
      prev.map((it) =>
        it.kind === "message" && it.message.id === id
          ? { ...it, message: { ...it.message, content } }
          : it,
      ),
    );
  }, []);

  /** Gera nome da sessão a partir do prompt (primeiras 4-6 palavras). */
  const generateSessionName = useCallback((prompt: string): string => {
    const words = prompt.trim().split(/\s+/);
    const nameWords = words.slice(0, 5).join(" ");
    return nameWords.length > 50 ? nameWords.substring(0, 50) + "…" : nameWords;
  }, []);

  /** Faz o streaming de uma resposta do orquestrador num balão já criado. */
  const streamInto = useCallback(async (assistantId: string, text: string, signal: AbortSignal) => {
    let full = "";
    await streamMockText(
      text,
      (chunk) => {
        full += chunk;
        updateMessage(assistantId, full);
      },
      signal,
    );
    if (!signal.aborted) {
      updateMessage(assistantId, text);
    }
  }, [updateMessage]);

  /* Time confirmado (triagem pré-hub ou sugestão proativa): o canvas fica em
     skeleton enquanto o log de interações narra a sessão no chat; ao
     concluir, a aba Entregável abre o arquivo final. */
  const startSquad = useCallback(async (squadId: string, plan?: TriagePlan) => {
    const squad = catalog.squadById(squadId);
    if (!squad) return;
    setSelectedSquadId(squadId);
    setChatCollapsed(false);

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const { signal } = controller;

    const memberIds = plan?.expertIds?.length ? plan.expertIds : squadExpertIds(squad);
    const members = memberIds
      .map((id) => catalog.expertById(id))
      .filter((e): e is Expert => !!e);

    /* Entregáveis: decisão do sistema. O time gera 1 entregável final,
       consolidado pelo lead; cada habilidade dos experts ativos gera um .md
       de processo que documenta e acumula no raciocínio. */
    const final = squadFinalDeliverable(squad, catalog.experts);
    const docs = squadProcessDocs(squad, catalog.experts, memberIds);

    setStage("working");
    setHubTab("deliverable");
    setFinalDeliverable(final);
    setProcessDocs(docs);
    setLogEntries([`${squad.leadTitle} assumiu a condução da sessão.`]);
    setLogRunning(true);

    const deliverablesNote = final
      ? ` Entregável final: ${final.skill.name}, consolidado pelo lead.`
      : "";

    const startMsg = pushMessage("assistant", "");
    setStreaming(true);

    try {
      await streamInto(
        startMsg.id,
        `O ${squad.name} começou a trabalhar no seu desafio.${deliverablesNote}`,
        signal,
      );

      /* Interações dos experts — o log registra eventos, não uma ordem de
         pipeline: a orquestração real depende da habilidade. */
      for (const member of members) {
        if (member.id === squad.leadId) continue;
        await sleep(EXPERT_WORK_MS, signal);
        appendLog(`${member.name} concluiu a contribuição e registrou a documentação.`);
      }
      await sleep(EXPERT_WORK_MS, signal);
      appendLog(`${squad.leadTitle} consolidou o entregável final.`);
      setLogRunning(false);

      setStage("delivered");
      const doneMsg = pushMessage("assistant", "");
      await streamInto(
        doneMsg.id,
        `Entrega concluída. O entregável final está aberto ao lado e os arquivos do processo ficam na aba Arquivos. Quer ajustar algo? É só pedir por aqui.`,
        signal,
      );
    } catch {
      // Flow abortado — sem estado a reverter.
    } finally {
      if (!signal.aborted) setStreaming(false);
    }
  }, [appendLog, streamInto, pushMessage, catalog]);

  /* Título curado do entregável renomeia a sessão ao concluir — o header e o
     histórico deixam de exibir o prompt truncado. Persiste no motor em
     fire-and-forget (falha silenciosa: o nome local já foi aplicado). */
  const adoptReadoutTitle = useCallback((data: DeliverableData | null | undefined) => {
    const titulo = readoutText(data?.titulo);
    if (!titulo) return;
    setSessionName(titulo);
    const sid = squadSessionIdRef.current;
    if (sid) void renameSquadSession(sid, titulo, accessToken, currentTenantId).catch(() => {});
  }, [accessToken]);

  /* Refazer desde a fase K: zera da timeline, do plano e do andamento tudo o que é da
     fase K em diante, e liga a faixa. Idempotente: vem do frame `rewind` e da própria
     escolha (quando a sala aplicou o refazer, sem esperar o stream). */
  const applyRewind = useCallback((r: SquadRewind) => {
    setSquadPhases((prev) => fasesAntesDoRewind(prev, squadPlanRef.current, r));
    setSquadPlan((p) => {
      const plano = planoAposRewind(p, r.desde_fase);
      squadPlanRef.current = plano;
      return plano;
    });
    setSquadProgress((p) => (p && p.index >= r.desde_fase ? null : p));
    setRewindFrom(r);
  }, []);

  /* Handlers do stream do squad — DEFINIÇÃO ÚNICA.

     Existiam duas cópias quase idênticas: uma no início da sessão e outra na
     reidratação (F5 / deep-link / rotação de token). Quase idênticas é o problema:
     corrigir uma e esquecer a outra dá um bug que só aparece no caminho menos testado.

     `avisaNoChat` é a única diferença real que havia entre elas, agora explícita: a
     sessão recém-criada escrevia uma mensagem no chat ao perder a conexão; a reaberta,
     não. */
  const buildSquadHandlers = useCallback(
    ({ avisaNoChat }: { avisaNoChat: boolean }) => ({
      // Fase consolidada: o texto completo dela chegou (o progresso já a marcou).
      onPhase: (p: SquadPhase) => setSquadPhases((prev) => withPhase(prev, p)),
      // Roteiro da sessão: chega uma vez e monta o checklist inteiro, inclusive as
      // fases que ainda não rodaram.
      onPlan: (plan: SquadPlan) => {
        squadPlanRef.current = plan;
        setSquadPlan(plan);
      },
      // Transição de fase (e heartbeat). Substituiu o fluxo de fragmentos de texto. A fase
      // refeita dando sinal tira a faixa do rewind.
      onProgress: (progress: SquadProgress) => {
        setSquadProgress(progress);
        setRewindFrom((r) => (r && progress.index >= r.desde_fase ? null : r));
      },
      onRewind: applyRewind,
      onQueue: (q: SquadQueue) => {
        setSquadQueuePosition(q.status === "queued" ? q.position : null);
        // Entrou na fila: o aviso sai pelo efeito mais abaixo, que sabe quem está à frente.
        if (q.status === "queued") {
          esteveNaFilaRef.current = true;
          return;
        }
        setFilaParaRetomar(false);
        filaAvisadaRef.current = false;
        // Chegou a vez: a pessoa fica sabendo na sala e, fora dela, pela aba e pelo navegador.
        if (!esteveNaFilaRef.current) return;
        esteveNaFilaRef.current = false;
        pushMessage("system", SESSAO_COMECOU.aviso);
        toast.success(SESSAO_COMECOU.toast);
        avisarInicioRef.current(sessionNameRef.current);
      },
      onPause: (p: SquadPause) => {
        setPauseState(p.status === "running" ? null : p.status);
        const antes = ultimaPausaRef.current;
        ultimaPausaRef.current = p.status;
        if (p.status === "paused" && antes !== "paused") {
          pushMessage("system", AVISO_DA_PAUSA.pausou);
        } else if (p.status === "running" && antes === "paused") {
          pushMessage("system", AVISO_DA_PAUSA.retomou);
        }
        if (p.status === "running") {
          setSemAVez(false);
          vezPassouAvisadaRef.current = false;
        } else if (p.holds_slot !== undefined) {
          // A pausada perdeu a vez: a faixa avisa antes do clique, e o chat registra uma vez.
          setSemAVez(p.holds_slot === false);
          if (p.holds_slot === false && p.status === "paused" && !vezPassouAvisadaRef.current) {
            vezPassouAvisadaRef.current = true;
            pushMessage("system", AVISO_A_VEZ_PASSOU);
          }
        }
      },
      onGate: (g: SquadGate) => {
        setSquadGate(g);
        // Doc em validação vai pro palco: aba Arquivos com a fase focada.
        showTab("files");
        // Dedup: reconexão do SSE pode reenviar o gate pendente.
        setItems((prev) => withPendingGate(prev, g));
      },
      onEnded: (d: SquadEnded) => {
        setSquadProgress(null);
        // Cancelada na fila chega aqui como `interrupted`: o aviso de espera sai.
        setSquadQueuePosition(null);
        setFilaParaRetomar(false);
        setSemAVez(false);
        setPauseState(null);
        setRewindFrom(null);
        setCancelada(d.status === "interrupted");
        setSquadGate(null);
        setStage("delivered");
        if (d.status === "error") setSquadError(d.error ?? "erro desconhecido");
        // Sem template (`modulos`) não há HTML: o entregável é o dado, desenhado pela forma.
        const html = d.readout_format === "html" ? (d.readout ?? "") : "";
        if (temEntregavel(d.readout_format) && (html || d.data)) {
          setSquadDeliverable({
            html,
            degraded: !!d.degraded,
            panel_ok: d.panel_ok ?? 0,
            panel_total: d.panel_total ?? 0,
            data: d.data ?? null,
          });
        } else if (d.readout) {
          setSquadReadout(d.readout);
        }
        // Consolidação concluída: navega pro Entregável com o readout pronto.
        if (d.status === "done") {
          showTab("deliverable");
          adoptReadoutTitle(d.data);
        }
        // Mensagem final + recibo de artefatos (registro permanente no chat).
        const doneTitle = readoutText(d.data?.titulo) ?? "Entregável final";
        setItems((prev) => [
          ...prev,
          {
            kind: "message",
            message: buildMessage(
              "system",
              mensagemDoFim(d, squadPhasesRef.current.filter((p) => p.primitive !== "synthesis").length),
            ),
          },
          ...(d.status === "done"
            ? [{ kind: "delivery" as const, id: generateId(), title: doneTitle }]
            : []),
        ]);
      },
      onError: () => {
        // Stream caiu antes de consolidar: destrava a UI e orienta o reabrir. O aviso é do
        // sistema, não fala da Flint (plano do chat, §4).
        setStage("delivered");
        setSquadQueuePosition(null);
        setSquadError(
          "Perdi a conexão com o motor. A sessão pode seguir rodando; reabra pelo histórico de sessões para acompanhar.",
        );
        if (avisaNoChat) {
          pushMessage(
            "system",
            "Sem conexão com o motor. A sessão pode continuar no servidor; reabra pelo histórico de sessões para acompanhar.",
          );
        }
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  /* Sessão no motor de squad real: streama as fases pro canvas via SSE. */
  const startSquadSession = useCallback(
    // `squadSlug` é OBRIGATÓRIO: não existe time para assumir quando o chamador não
    // sabe qual é. Quem não tem o slug manda o usuário para a triagem.
    async (challenge: string, squadSlug: string, hitl: boolean = HITL_ENABLED) => {
      // Estado de UI — idempotente: roda em todo invoke e sobrevive ao ciclo
      // mount→cleanup→mount do StrictMode (dev) sem duplicar mensagens.
      setSquadActive(true);
      setSquadPhases([]);
      setSquadError(null);
      setSquadDeliverable(null);
      setSquadReadout(null);
      setSquadLayout(null);
      setSquadGate(null);
      setSquadQueuePosition(null);
      setFilaParaRetomar(false);
      setSemAVez(false);
      filaAvisadaRef.current = false;
      esteveNaFilaRef.current = false;
      vezPassouAvisadaRef.current = false;
      setStage("working");
      // Palco do processamento: Arquivos. É a aba que tem o que mostrar
      // enquanto roda (as fases vão preenchendo ao vivo); o Entregável só
      // teria um "Processando…". A consolidação vira pro Entregável sozinha.
      // Aqui ainda não há sessão na URL (ela nasce no create, abaixo), então é
      // estado; a navegação pós-create já entra em /arquivos.
      setHubTab("files");
      setSessionName(generateSessionName(challenge));
      setItems([
        { kind: "message", message: buildMessage("user", challenge) },
        {
          kind: "message",
          message: buildMessage(
            "assistant",
            "Desafio recebido. O raciocínio aparece aqui no chat e os arquivos vão surgindo na aba Arquivos; o entregável abre quando o squad consolidar.",
          ),
        },
      ]);

      // Criação no backend — guardada por (desafio, time): sem isto o StrictMode
      // (effect 2×) criaria 2 sessões no motor por envio.
      const startKey = `${challenge}::${squadSlug}`;
      if (startKeyRef.current === startKey) return;
      startKeyRef.current = startKey;

      try {
        squadHandleRef.current?.close();
        const sid = await createSquadSession(challenge, squadSlug, { hitl }, accessToken, currentTenantId);
        squadSessionIdRef.current = sid;
        /* A sessão ganha URL (CSU-13): daqui em diante um F5 a recupera pelo
           backend — é o que a persistência em storage cobria antes. `replace`
           porque /canvas sem id não é um passo do histórico.

           `selfCreatedId` desliga a reidratação para este id: já estamos
           streamando a sessão, então buscar o detail e reatachar o SSE seria um
           GET a mais e um segundo stream sobre a mesma sessão (CSU-14). E o
           canvas NÃO remonta nesta navegação: a rota tem params opcionais, então
           é troca de params, não troca de rota (D7). */
        setSelfCreatedId(sid);
        navigateRef.current(sessionTabPath(sid, "files"), { replace: true });
        squadHandleRef.current = streamSquadSession(
          sid,
          buildSquadHandlers({ avisaNoChat: true }),
          accessToken,
          currentTenantId,
        );
      } catch (e) {
        startKeyRef.current = null; // libera retry após falha de criação
        setSquadError(mensagemDeFalhaDaSessao(e instanceof Error ? e.message : String(e)));
        setStage("idle");
        setSquadActive(false);
        pushMessage(
          "assistant",
          isEngineBusy(e)
            ? "Todas as vagas de sessão estão ocupadas agora. Envie o desafio de novo quando uma sessão em andamento terminar."
            : "Não foi possível começar a sessão agora. Tente de novo em instantes.",
        );
      }
    },
    [generateSessionName, adoptReadoutTitle, pushMessage, accessToken, showTab],
  );

  /* Aprova o gate pendente e retoma a sessão no motor. O card da timeline vira
     registro ("Aprovado · nota") e o canvas volta ao palco (Entregável com
     Processando…). O stream segue aberto: as próximas fases (e o eventual 2º
     gate) chegam pelos handlers já registrados. */
  const markGateApproved = useCallback(
    (note?: string) => {
      setItems((prev) =>
        prev.map((it) =>
          it.kind === "gate" && it.status === "pending"
            ? { ...it, status: "approved" as const, note }
            : it,
        ),
      );
      setSquadGate(null);
      /* De volta aos Arquivos, onde as próximas fases vão aparecer: o
         Entregável só abre no `ended`. Até 07/10 a resposta levava ao
         Entregável, que mostrava "Processando…" pelo resto da sessão. */
      showTab("files");
    },
    [showTab],
  );

  /* Pausar / Retomar (PAU-02/11). As rotas só MARCAM: o estado da sala muda pelo stream
     (`pause`, `ended`), não pela resposta — exceto o retorno imediato do Pausar, que já diz
     se o motor parou (`paused`) ou ainda termina a chamada (`pausing`). Encerrar não mora
     na sala: é um item do menu da sessão na biblioteca. */
  const pauseSession = useCallback(async () => {
    const sid = squadSessionIdRef.current;
    if (!sid) return;
    setPauseBusy(true);
    try {
      const r = await pauseSquadSession(sid, accessToken, currentTenantId);
      setPauseState(r.status);
    } catch (e) {
      const porNome = nomeDaTrava(e);
      if (porNome) setBloqueadaPor(porNome);
      else toast.error("Não foi possível pausar a sessão. Tente novamente.");
    } finally {
      setPauseBusy(false);
    }
  }, [accessToken, currentTenantId]);

  const unpauseSession = useCallback(async () => {
    const sid = squadSessionIdRef.current;
    if (!sid) return;
    setPauseBusy(true);
    try {
      const r = await unpauseSquadSession(sid, accessToken, currentTenantId);
      setPauseState(null);
      setSemAVez(false);
      // Retomou sem a vez: a sessão volta para a fila, e a sala diz "para retomar".
      if (r.status === "queued") {
        esteveNaFilaRef.current = true;
        filaAvisadaRef.current = false;
        setFilaParaRetomar(true);
      }
      setSquadQueuePosition(r.status === "queued" ? r.queue_position : null);
    } catch (e) {
      const porNome = nomeDaTrava(e);
      if (porNome) setBloqueadaPor(porNome);
      else toast.error("Não foi possível retomar a sessão. Tente novamente.");
    } finally {
      setPauseBusy(false);
    }
  }, [accessToken, currentTenantId]);

  const approveGate = useCallback(
    async (body: { adjustment?: string; winner?: string }, note?: string) => {
      const sid = squadSessionIdRef.current;
      if (!sid) return;
      setApprovingGate(true);
      try {
        await approveSquadGate(sid, body, accessToken, currentTenantId);
        markGateApproved(note);
      } catch (e) {
        const porNome = nomeDaTrava(e);
        if (porNome) setBloqueadaPor(porNome);
        else toast.error("Não foi possível retomar a sessão. Tente novamente.");
      } finally {
        setApprovingGate(false);
      }
    },
    [accessToken, markGateApproved],
  );

  /* Primeiro envio (canvas em idle): time escolhido no menu "/" do composer é
     decisão explícita e roda direto (hitl = !auto, modo global no instante do
     envio). Sem time escolhido não há default para assumir — quem decide qual
     time atende o desafio é a triagem, que pede a sugestão ao backend. */
  const sendFromIdle = useCallback(
    (prompt: string) => {
      const pickedSlug = CREW_ENGINE_ENABLED ? catalog.engineSlugOf(selectedSquadId) : undefined;
      if (pickedSlug) {
        startSquadSession(prompt, pickedSlug, !autoRef.current).catch(() => {});
        return;
      }
      navigate("/canvas/triage", { state: { prompt } });
    },
    [catalog, selectedSquadId, startSquadSession, navigate],
  );

  /* Mensagem no motor real (chat-da-sessao-v4): o motor classifica o texto pelo momento
     da sessão e diz o que fez. Uma pergunta responde; um contexto novo entra na próxima
     fase; no gate, um ajuste responde o gate e retoma (o card vira registro, como pelo
     botão). Uma mensagem em voo segura a próxima: o campo já fica fechado enquanto
     responde, e o guarda evita o reenvio por outro caminho. */
  const sendingRef = useRef(false);
  /* Mandar uma mensagem na pausa retoma o squad: escrever é o gesto de seguir, e um botão
     Retomar ao lado repetia o mesmo. Retoma depois da resposta, para o contexto já ter
     entrado; com o card de contexto aberto, retoma só quando a escolha é aplicada (o
     refazer da pausa espera o Retomar, CTX-11). */
  const pauseStateRef = useRef(pauseState);
  pauseStateRef.current = pauseState;
  const retomarDepoisDoCardRef = useRef<string | null>(null);
  const sendFollowUp = useCallback(
    async (sid: string, prompt: string) => {
      if (sendingRef.current) return;
      sendingRef.current = true;
      const pausadaAoEnviar = pauseStateRef.current === "paused";
      const ans = buildMessage("assistant", "");
      setItems((prev) => [
        ...prev,
        { kind: "message", message: buildMessage("user", prompt) },
        { kind: "message", message: ans },
      ]);
      setStreaming(true);
      try {
        const reply = await askSquadSessionStream(sid, prompt, accessToken, currentTenantId, {
          onText: (text) => updateMessage(ans.id, text),
        });
        updateMessage(ans.id, reply.answer);
        if (reply.efeito?.gate) markGateApproved(prompt);
        const proposta = propostaDoEfeito(reply.efeito);
        if (proposta) {
          setItems((prev) => [...prev, { kind: "proposal", id: proposta.id, proposta, status: "pending" }]);
        }
        // Contexto novo com a sessão em curso: o card pergunta até onde ele vale (CTX-04).
        const contexto = escolhaContextoDoEfeito(reply.efeito);
        if (contexto) {
          setItems((prev) => [...prev, { kind: "context-choice", id: contexto.id, contexto }]);
        }
        if (pausadaAoEnviar) {
          if (contexto) retomarDepoisDoCardRef.current = contexto.id;
          else void unpauseSession();
        }
      } catch (e) {
        const porNome = nomeDaTrava(e);
        if (porNome) setBloqueadaPor(porNome);
        updateMessage(ans.id, "Não foi possível responder agora. Tente de novo em instantes.");
      } finally {
        sendingRef.current = false;
        setStreaming(false);
      }
    },
    [accessToken, currentTenantId, updateMessage, markGateApproved, unpauseSession],
  );

  /* Ajuste no fluxo mock (sem motor): só o aceite do orquestrador no chat. */
  const sendMockAdjustment = useCallback(
    async (prompt: string) => {
      const squad = catalog.squadById(selectedSquadId);
      const controller = new AbortController();
      abortRef.current = controller;

      const ackMsg = buildMessage("assistant", "");
      setItems((prev) => [
        ...prev,
        { kind: "message", message: buildMessage("user", prompt) },
        { kind: "message", message: ackMsg },
      ]);
      setStreaming(true);

      try {
        await streamInto(
          ackMsg.id,
          `Ajuste registrado. O ${squad?.name ?? "squad"} revisa os artefatos e aviso por aqui quando atualizar.`,
          controller.signal,
        );
      } catch {
        // Stream abortado — sem estado a reverter.
      } finally {
        if (!controller.signal.aborted) setStreaming(false);
      }
    },
    [catalog, selectedSquadId, streamInto],
  );

  /* Confirma a proposta de refazer (CHT-08): o motor cria a versão nova, o card vira
     registro e a sala abre a sessão dela, em Arquivos, onde as fases vão aparecer. A
     versão atual continua no histórico do header. */
  const confirmProposal = useCallback(
    async (proposalId: string) => {
      const sid = squadSessionIdRef.current;
      if (!sid || confirmingProposalId) return;
      setConfirmingProposalId(proposalId);
      try {
        const iniciada = await confirmSquadChatProposal(sid, proposalId, accessToken, currentTenantId);
        /* A sala da versão nova semeia o histórico da linhagem (que inclui esta conversa);
           a timeline desta sessão sai antes, senão as falas apareceriam duas vezes. */
        setItems([]);
        navigateRef.current(sessionTabPath(iniciada.session_id, "files"));
      } catch (e) {
        const porNome = nomeDaTrava(e);
        if (porNome) setBloqueadaPor(porNome);
        else toast.error("Não foi possível começar a versão nova. Tente novamente.");
      } finally {
        setConfirmingProposalId(null);
      }
    },
    [accessToken, currentTenantId, confirmingProposalId],
  );

  /* As versões do documento de uma fase refeita, para o seletor da aba Arquivos (VER-06). */
  const versoesDaFase = useCallback(
    async (phaseId: string) => {
      const sid = squadSessionIdRef.current;
      return sid ? listSquadPhaseVersions(sid, phaseId, accessToken, currentTenantId) : [];
    },
    [accessToken, currentTenantId],
  );

  /* Aplica a escolha do card de contexto (pausar-sessao, AD-16): o card vira registro e a
     confirmação do motor entra no chat (CTX-12). Refazer já zera as fases desde K aqui
     (o frame `rewind` do stream faz o mesmo). 409 = a sessão saiu de curso ou entrou no
     gate enquanto a pessoa escolhia: o card fecha com o aviso (CTX-14). */
  const chooseContext = useCallback(
    async (contextId: string, escolha: EscolhaDoCard) => {
      const sid = squadSessionIdRef.current;
      if (!sid || applyingContextId) return;
      const atualizaCard = (mudar: (it: Extract<HubChatItem, { kind: "context-choice" }>) => HubChatItem) =>
        setItems((prev) => prev.map((it) => (it.kind === "context-choice" && it.id === contextId ? mudar(it) : it)));
      setApplyingContextId(contextId);
      try {
        const r = await chooseSquadSessionContext(sid, contextId, escolha, accessToken, currentTenantId);
        atualizaCard((it) => ({
          ...it,
          contexto: { ...it.contexto, estado: "escolhido", escolha: { opcao: r.opcao, desde_fase: r.desde_fase } },
        }));
        if (r.mensagem) pushMessage("assistant", r.mensagem);
        if (r.opcao === "refazer" && r.desde_fase !== null && r.fase) {
          applyRewind({ desde_fase: r.desde_fase, fase: r.fase });
        }
        if (retomarDepoisDoCardRef.current === contextId) {
          retomarDepoisDoCardRef.current = null;
          void unpauseSession();
        }
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) {
          atualizaCard((it) => ({ ...it, contexto: { ...it.contexto, estado: "expirado" }, aviso: AVISO_MOMENTO_MUDOU }));
        } else if (nomeDaTrava(e)) {
          setBloqueadaPor(nomeDaTrava(e));
        } else {
          toast.error("Não foi possível aplicar o contexto. Tente novamente.");
        }
      } finally {
        setApplyingContextId(null);
      }
    },
    [accessToken, currentTenantId, applyingContextId, pushMessage, applyRewind, unpauseSession],
  );

  const abrirVersao = useCallback((sessionId: string) => {
    navigateRef.current(sessionTabPath(sessionId, "deliverable"));
  }, []);

  /* Mensagem do usuário: em idle vai pra triagem (UX única de triagem); com
     sessão viva no motor, vai ao chat da sessão, que classifica e age (rodando,
     no gate ou entregue). Aqui só o roteamento — cada destino é um handler acima. */
  const handleSend = useCallback(
    async (text: string) => {
      const prompt = text.trim();
      if (!prompt) return;
      if (stage === "idle") return sendFromIdle(prompt);

      // Sessão viva no motor real: id da sessão; fora dela, null (fluxo mock).
      const engineSid = CREW_ENGINE_ENABLED && squadActive ? squadSessionIdRef.current : null;
      if (!engineSid) return sendMockAdjustment(prompt);
      return sendFollowUp(engineSid, prompt);
    },
    [stage, squadActive, sendFromIdle, sendFollowUp, sendMockAdjustment],
  );

  /* Prompt vindo do router state: com plano da triagem, semeia o chat e
     inicia o time; sem plano (link legado), segue para a triagem. O cleanup
     zera o estado — em dev o StrictMode desmonta/remonta e o segundo run
     precisa partir do estado inicial. */
  useEffect(() => {
    const prompt = initialPrompt?.trim();
    if (!prompt) return;
    // Gera nome da sessão automaticamente a partir do prompt
    setSessionName(generateSessionName(prompt));
    if (initialTriage) {
      if (CREW_ENGINE_ENABLED) {
        // O slug vem RESOLVIDO no plano da triagem (o time que estava na tela). O
        // canvas não reresolve nem assume default: sem slug, não roda.
        // hitl = !auto (modo global no instante).
        if (initialTriage.engineSlug) {
          // Falha de criação já vira mensagem no chat dentro do startSquadSession.
          startSquadSession(prompt, initialTriage.engineSlug, !autoRef.current).catch(() => {});
        } else {
          toast.error("O time confirmado na triagem não está plugado no motor.");
        }
      } else {
        setItems([{ kind: "message", message: buildMessage("user", prompt) }]);
        startSquad(initialTriage.squadId, initialTriage);
      }
    } else {
      navigateRef.current("/canvas/triage", { state: { prompt }, replace: true });
    }
    return () => {
      abortRef.current?.abort();
      setItems([]);
      setStreaming(false);
      setStage("idle");
      setHubTab("deliverable");
      setFinalDeliverable(null);
      setProcessDocs([]);
      setLogEntries([]);
      setLogRunning(false);
      setSessionName("Nova sessão");
      setChatCollapsed(false);
    };
    /* `navigate` NÃO entra nas deps (vai pelo navigateRef): ele troca de
       identidade a cada mudança de pathname, e com a sessão navegando este efeito
       re-rodaria no meio da execução — o cleanup zeraria a timeline. */
  }, [initialPrompt, initialTriage, startSquad, generateSessionName, startSquadSession]);

  /* Entrega aberta da biblioteca: monta o canvas já entregue (entregável final
     + arquivos de processo do time) sem rodar a animação de processamento.
     Cleanup zera o estado (StrictMode desmonta/remonta em dev). */
  useEffect(() => {
    if (!initialDelivery) return;
    const squad = catalog.squadById(initialDelivery.squadId);
    if (!squad) return;
    setSelectedSquadId(squad.id);
    setSessionName(initialDelivery.name);
    // Resolve o entregável real da entrega clicada (expert + habilidade) —
    // entregas distintas do mesmo time abrem conteúdos distintos. Fallback
    // defensivo no consolidado do lead se o id não resolver.
    const owner = catalog.expertById(initialDelivery.expertId);
    const ownerSkill = owner?.skills.find((s) => s.id === initialDelivery.skillId);
    setFinalDeliverable(
      owner && ownerSkill
        ? { expert: owner, skill: ownerSkill }
        : squadFinalDeliverable(squad, catalog.experts),
    );
    setProcessDocs(squadProcessDocs(squad, catalog.experts, squadExpertIds(squad)));
    setItems([
      {
        kind: "message",
        message: buildMessage(
          "assistant",
          "Entrega aberta. O entregável final está ao lado e os arquivos do processo ficam na aba Arquivos. Quer ajustar algo? É só pedir por aqui.",
        ),
      },
    ]);
    setHubTab("deliverable");
    setStage("delivered");
    return () => {
      setItems([]);
      setStage("idle");
      setHubTab("deliverable");
      setFinalDeliverable(null);
      setProcessDocs([]);
      setSessionName("Nova sessão");
      setChatCollapsed(false);
    };
    // initialDelivery vem do router state (estável); setters são estáveis.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialDelivery]);

  /* Sessão do histórico (motor real): o detail vem pelo `useFetch` — a URL é a
     chave de deduplicação dele, então o double-invoke do StrictMode não repete o
     GET (eram 2). O pós-processamento do `getSquadSession` virou a `mapperFn`. */
  const sessionDetail = useFetch<SquadSessionDetail, SquadSessionDetail>(
    !deferred && hydrateId ? squadSessionPath(hydrateId) : null,
    mapSquadSessionDetail,
    undefined,
    // A rota é escopada por tenant: sem o `x-customer-id`, um usuário MJV com cliente
    // selecionado receberia 404 ao abrir do histórico uma sessão daquele cliente — o
    // serviço resolveria o customer DEFAULT dele. O header entra na chave do `useFetch`,
    // então trocar de cliente re-busca em vez de servir a resposta anterior.
    currentTenantId ? { "x-customer-id": currentTenantId } : undefined,
  );

  /* As versões da linhagem (CHT-13): carregadas com a sessão aberta e de novo a cada
     mudança de etapa, também enquanto uma versão derivada roda (a concluída fica a um
     clique). Abrir outra versão é trocar de sessão na URL; a sala hidrata a outra como faz
     pelo histórico. */
  useEffect(() => {
    /* O id do detail carregado primeiro: este efeito roda antes do [B], que é quem guarda o
       id na ref quando a sessão vem pela URL. */
    const aberta = sessionDetail.data?.session_id ?? squadSessionIdRef.current;
    const sid = CREW_ENGINE_ENABLED && squadActive ? aberta : null;
    if (!sid) {
      setVersoes(null);
      return;
    }
    let cancelado = false;
    listSquadSessionVersions(sid, accessToken, currentTenantId)
      .then((lista) => {
        if (!cancelado) setVersoes(lista.length > 1 ? lista : null);
      })
      .catch(() => {
        if (!cancelado) setVersoes(null);
      });
    return () => {
      cancelado = true;
    };
    /* O id do detail carregado também: aberta pela URL, uma sessão que ainda roda não muda
       de etapa depois de a sala guardar o id, e o efeito ficaria só com a primeira leitura. */
  }, [stage, squadActive, accessToken, currentTenantId, sessionDetail.data?.session_id]);

  /* [A] Entrada e teardown. Não busca nada — e PRECISA rodar nos dois invokes do
     StrictMode, porque é o cleanup do primeiro que desfaz o que ele monta. Guardar
     esta parte por chave (como o `useFetch` faz com a requisição) deixaria o canvas
     em branco: o estado seria desmontado e nunca remontado. */
  useEffect(() => {
    // `hydrateId` já é null com o motor desligado (ver hydrationIdOf).
    if (!hydrateId) return;
    setSquadActive(true);
    setSquadError(null);
    /* A aba NÃO é decidida aqui: numa sessão ela é derivada da URL (activeHubTab),
       e sobrescrever levaria um deep-link para /arquivos a exibir o Entregável.
       Quem escolhe a aba inicial é quem abre a sessão — a biblioteca abre em
       /arquivos o que está rodando e em /entregavel o que já concluiu. */
    setStage("working");
    return () => {
      squadHandleRef.current?.close();
      setSquadActive(false);
      setSquadPhases([]);
      setSquadPlan(null);
      setSquadProgress(null);
      setSquadError(null);
      setSquadDeliverable(null);
      setSquadReadout(null);
      setSquadLayout(null);
      setSquadGate(null);
      setSquadQueuePosition(null);
      setFilaParaRetomar(false);
      setSemAVez(false);
      esteveNaFilaRef.current = false;
      setRewindFrom(null);
      setStage("idle");
      setSessionName("Nova sessão");
      setItems([]);
      historicoDeRef.current.delete(hydrateId);
      aberturaDeRef.current = null;
    };
    // hydrateId vem da URL (estável na montagem); setters/refs estáveis.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrateId]);

  /* O histórico do chat (CHT-18): ao abrir uma sessão do histórico, as falas gravadas e
     as propostas de refazer entram na timeline depois da abertura, uma vez por sessão. Um
     motor sem a rota, ou sem falas, não muda nada. */
  useEffect(() => {
    const detail = sessionDetail.data;
    if (!detail) return;
    let cancelado = false;
    getSquadChatHistory(detail.session_id, accessToken, currentTenantId)
      .then((mensagens) => {
        if (cancelado || mensagens.length === 0 || historicoDeRef.current.has(detail.session_id)) return;
        historicoDeRef.current.add(detail.session_id);
        setItems((prev) => [...prev, ...itensDoHistorico(mensagens, buildMessage)]);
      })
      .catch(() => {});
    return () => {
      cancelado = true;
    };
  }, [sessionDetail.data, accessToken, currentTenantId]);

  /* [C] Falha na leitura do detail (era o `catch` do efeito único). */
  useEffect(() => {
    if (!sessionDetail.error) return;
    setSquadError(mensagemDeFalhaDaSessao(String(sessionDetail.error)));
    setStage("delivered");
  }, [sessionDetail.error]);

  /* [B] Orquestração: reage ao detail já carregado — estado, aba, gate pausado e o
     reatache do SSE. 'queued'/'running'/'awaiting' acompanha ao vivo; o resto só
     reidrata. Na fila, o SSE avisa a posição e, ao sair, manda o `plan` (FILA-12). */
  useEffect(() => {
    const detail = sessionDetail.data;
    if (!detail) return;
    squadSessionIdRef.current = detail.session_id;
    // Sessão concluída com título curado no entregável usa o título; senão o
    // nome derivado do prompt (o rename local acontece sem re-persistir).
    const curated = readoutText(detail.deliverable?.data?.titulo);
    setSessionName(curated ?? generateSessionName(detail.challenge));
    setSquadPhases(detail.artifacts);
    setSquadLayout(detail.deliverable_layout ?? null);
    if (temEntregavel(detail.readout_format)) {
      setSquadDeliverable(
        detail.deliverable ? { ...detail.deliverable, html: detail.deliverable.html ?? "" } : {
          html: detail.readout_format === "html" ? detail.readout : "",
          degraded: false,
          panel_ok: 0,
          panel_total: 0,
          data: null,
        },
      );
    } else {
      setSquadReadout(detail.readout || null);
    }
    /* A abertura semeia o chat UMA vez por sessão. O detail é buscado de novo quando o
       token gira (o `useFetch` o tem na chave); zerar aqui apagaria o que a sala já mostra
       (contexto novo, card, confirmação do refazer) e o histórico não volta, porque o
       [CHT-18] carrega uma vez só. */
    if (aberturaDeRef.current !== detail.session_id) {
      aberturaDeRef.current = detail.session_id;
      const abertura = mensagemDeAbertura(detail.status, !!initialHandoffMessages?.length);
      setItems([
        ...aberturaDaSessao(detail, initialHandoffMessages),
        ...(abertura ? [{ kind: "message" as const, message: buildMessage("assistant", abertura) }] : []),
      ]);
      // Sala nova: o aviso da fila e o da vez perdida ainda não foram ditos nela.
      filaAvisadaRef.current = false;
      vezPassouAvisadaRef.current = detail.status === "paused" && detail.holds_slot === false;
    }
    setSquadQueuePosition(detail.status === "queued" ? detail.queue_position ?? 0 : null);
    esteveNaFilaRef.current = detail.status === "queued";
    // Na fila com fases já salvas, a sessão espera para retomar, e não para começar.
    setFilaParaRetomar(detail.status === "queued" && detail.artifacts.length > 0);
    setSemAVez((detail.status === "paused" || detail.status === "awaiting") && detail.holds_slot === false);
    setPauseState(detail.status === "paused" ? (detail.pausing ? "pausing" : "paused") : null);
    ultimaPausaRef.current = detail.status === "paused" ? (detail.pausing ? "pausing" : "paused") : null;
    setCancelada(detail.status === "interrupted");
    if (
      detail.status === "queued" ||
      detail.status === "running" ||
      detail.status === "awaiting" ||
      detail.status === "paused"
    ) {
      /* Sessão só `running` NÃO troca de aba: a URL manda (CSU-1). Quem abre uma
         sessão em andamento já a endereça em /arquivos; um link colado em
         /entregavel mostra o "processando", que é honesto. */
      if (detail.status === "awaiting" && detail.paused_gate) {
        // Pausada num gate é diferente: há um doc esperando decisão do usuário,
        // então o palco vira Arquivos com a fase focada (CSU-11).
        const g = detail.paused_gate;
        setSquadGate(g);
        showTab("files");
        // Dedup: a re-busca do detail (token girado) não empilha o mesmo gate de novo.
        setItems((prev) => withPendingGate(prev, g));
      }
      /* Antes as deps eram só [initialSquadSessionId] e nada re-buscava. O
         `useFetch` tem o accessToken na chave, então uma rotação de token
         re-busca e este efeito re-roda: sem fechar o anterior, ficariam dois
         streams vivos sobre a mesma sessão. */
      squadHandleRef.current?.close();
      squadHandleRef.current = streamSquadSession(
        detail.session_id,
        buildSquadHandlers({ avisaNoChat: false }),
        accessToken,
        currentTenantId,
      );
    } else {
      setStage("delivered");
      if (detail.status === "error") setSquadError(detail.error ?? "erro desconhecido");
    }
    // O teardown do stream vive no efeito [A] (mesmo ciclo de vida da sessão).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionDetail.data]);

  // Aborta o flow ao sair da página (caso sem prompt inicial).
  useEffect(
    () => () => {
      abortRef.current?.abort();
      squadHandleRef.current?.close();
    },
    [],
  );

  const selectedSquad =
    catalog.squadById(selectedSquadId) ?? catalog.liveSquads[0];

  const sessionLog: SessionLog | null =
    logEntries.length > 0 ? { entries: logEntries, running: logRunning } : null;

  /* Recolher o chat (e o histórico de versões, que vive no mesmo canto do
     header) exige ter o que ler no canvas. No fluxo mock isso só vale na
     entrega: durante o processamento o canvas é só skeleton e o chat segura o
     log das interações. Com o motor é diferente — as fases preenchem a árvore
     ao vivo, então há conteúdo desde o começo e a coluna pode recolher durante
     a execução. Portrait/toque libera sempre (a tela é estreita demais pra
     470px de chat + canvas). */
  const canToggleChat = squadActive || stage === "delivered" || isMobile;

  /* A sessão viva que não trabalha agora: pausada, ou esperando a vez (para começar ou
     para retomar). A sala inteira lê daqui (a faixa, a linha da fase no chat, a aba Arquivos
     e o campo), para nada dizer "trabalhando" nem "começa" enquanto a faixa diz outra coisa. */
  const momento: MomentoParado | null =
    !squadActive || stage === "delivered"
      ? null
      : pauseState === "paused"
        ? "pausada"
        : squadQueuePosition !== null
          ? filaParaRetomar
            ? "na-fila-para-retomar"
            : "na-fila"
          : null;
  const chatPlaceholder = chatPlaceholderFor(!!squadGate, stage, squadActive, momento);
  /* Os controles da sessão só existem com o motor real e a sessão viva (PAU-01). Rodando,
     o Pausar fica no lugar do enviar; pausada, a seta do enviar retoma. */
  const runControlsVisible = CREW_ENGINE_ENABLED && squadActive && stage === "working";
  let runState: SessionRunState = "running";
  if (pauseState) runState = pauseState;
  else if (squadQueuePosition !== null) runState = "queued";
  else if (squadGate) runState = "gate";

  /* A fila do cliente, lida da lista de sessões: quem está à frente desta sessão, quem
     espera por ela e se a vez dela passou. A sala só busca a lista enquanto precisa (na
     fila, no gate ou pausada); rodando sem ninguém esperando por um gesto, não há o que dizer. */
  const naFila = squadActive && squadQueuePosition !== null && stage !== "delivered";
  const sessoesDoCliente = useSessoesDoCliente({
    ativo: squadActive && stage !== "delivered" && (naFila || pauseState !== null || squadGate !== null),
  });
  const fila = useMemo(
    () => lerFila(sessoesDoCliente.sessoes, squadSessionIdRef.current ?? routeSessionId),
    [sessoesDoCliente.sessoes, routeSessionId],
  );
  const vezPassou = semAVez || fila.vezPassou;
  const gateSemAVez = squadGate !== null && (semAVez || (!!fila.atual && fila.semAVez.includes(fila.atual.id)));

  /* Entrou na fila: a pessoa fica sabendo na hora, e não pelo silêncio da sala. O aviso
     espera a primeira leitura da lista para dizer de quem é a sessão à frente; sem a lista
     (ou sem o nome), sai a versão do time. Uma vez por entrada na fila: a reconexão do
     stream reenvia o frame. */
  const filaProntaParaAvisar = naFila && sessoesDoCliente.pronta && ((squadQueuePosition ?? 0) > 0 || !!fila.aFrente);
  useEffect(() => {
    if (!filaProntaParaAvisar || filaAvisadaRef.current) return;
    filaAvisadaRef.current = true;
    pushMessage("system", filaParaRetomar ? avisoDeFilaParaRetomar(squadProgress) : avisoDeEntradaNaFila(fila));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filaProntaParaAvisar]);

  /** Baixa o entregável da sessão de squad no formato escolhido: .md usa o
      texto da síntese; PDF imprime o readout estilizado (capítulos A4
      coloridos, ver readout-print.tsx) quando há dado estruturado — o mesmo
      documento que o usuário vê na tela; fallback no HTML interno do motor. */
  const handleDownload = useCallback(
    (format: "pdf" | "md") => {
      const synthesis = [...squadPhases].reverse().find((p) => p.primitive === "synthesis");
      const html = squadDeliverable?.html ?? "";
      const data = squadDeliverable?.data ?? null;
      if (format === "md") {
        // Markdown adaptado do JSON estruturado (linguagem por seção, sem campos
        // vazios); fallback no texto cru da fase de síntese.
        const md = data ? deliverableToMarkdown(data) : synthesis?.text ?? "";
        if (!md.trim()) {
          toast.error("Sem conteúdo para baixar.");
          return;
        }
        const slug = data ? slugify(readoutTitle(data)) : "entregavel";
        triggerDownload(`${slug}.md`, md, "text/markdown");
      } else if (data) {
        void printDeliverable(data);
      } else if (html) {
        printForPdf(html);
      } else if (synthesis?.text) {
        printForPdf(
          `<pre style="white-space:pre-wrap;font-family:system-ui,sans-serif;padding:2rem">${synthesis.text}</pre>`,
        );
      } else {
        toast.error("Sem conteúdo para gerar PDF.");
      }
    },
    [squadPhases, squadDeliverable],
  );

  /* Sem catálogo não há canvas: sem fallback para mock (decisão D3), enquanto o
     catálogo real não carrega o canvas fica em skeleton simples e, em falha, num
     estado de erro discreto. null = o catálogo está de pé, pode montar.
     Catálogo carregado e VAZIO não é "carregando": um cliente sem squad na
     audiência recebe `[]` da API, e a sessão aberta pela URL não depende da
     vitrine — o entregável dela vem do motor. */
  const renderCatalogFallback = (): ReactNode => {
    if (catalog.loading) {
      return (
        <div className="flex h-full min-h-0 flex-1 items-center justify-center bg-background text-sm text-muted-foreground">
          Carregando catálogo…
        </div>
      );
    }
    if (catalog.error) {
      return (
        <div className="flex h-full min-h-0 flex-1 flex-col items-center justify-center gap-3 bg-background p-8 text-center">
          <p className="text-sm text-muted-foreground">
            Não foi possível carregar o catálogo de squads.
          </p>
          <Button size="sm" variant="outline" onClick={catalog.refresh}>
            Tentar de novo
          </Button>
        </div>
      );
    }
    return null;
  };

  /* Palco do canvas por estágio. Função chamada em `{renderCanvas()}` — e não um
     subcomponente — de propósito: a árvore renderizada fica idêntica à de antes,
     então nada remonta (o entregável e o canvas do squad guardam estado). */
  const renderCanvas = (): ReactNode => {
    if (squadActive) {
      return (
        <SquadSessionCanvas
          phases={squadPhases}
          deliverable={squadDeliverable}
          readoutMarkdown={squadReadout}
          deliverableLayout={squadLayout}
          running={stage !== "delivered"}
          plan={squadPlan}
          progress={squadProgress}
          momento={momento}
          tab={activeHubTab}
          error={squadError}
          title={sessionName}
          focusPhaseId={squadGate?.phase_id ?? null}
          attachments={sessionContext}
          versoesDaFase={versoesDaFase}
        />
      );
    }
    if (stage === "working") return <CanvasSkeleton />;
    if (stage === "delivered" && selectedSquad) {
      /* As duas abas saem do mesmo corpo montado: a árvore desliza entre elas em
         vez de montar/desmontar, e o entregável entra como slot (mesmo padrão do
         SquadSessionCanvas, no caminho do motor). */
      return (
        <ProcessFilesView
          squad={selectedSquad}
          process={processDocs}
          tab={activeHubTab}
          readoutSlot={
            <FinalDeliverableView
              squad={selectedSquad}
              final={finalDeliverable}
              experts={catalog.experts}
            />
          }
        />
      );
    }
    return (
<CanvasEmpty onStartTriage={() => navigate("/canvas/triage")} />
    );
  };

  /* Segmento reservado no lugar do id (/canvas/squads, que não tem rota própria):
     não é sessão. Mesmo destino do catch-all de antes — e nenhum
     GET /squad/sessions/<reservado> saiu, porque `routeSessionId` já é null. */
  if (reservedSegment) return <Navigate to="/" replace />;

  const catalogFallback = renderCatalogFallback();
  if (catalogFallback) return catalogFallback;

  if (trava.status === "bloqueada" || bloqueadaPor) {
    return (
      <SessaoEmEdicao
        porNome={trava.status === "bloqueada" ? trava.porNome : (bloqueadaPor ?? "outra pessoa")}
        onVoltar={() => navigate("/canvas/library/sessions")}
      />
    );
  }

  const tabDaJanela = stage === "idle" ? null : activeHubTab;

  return (
    <CanvasComJanela
      ref={canvasRef}
      chatRecolhivel
      onChatRecolhidoChange={setChatCollapsed}
      /* O header em partes: com o chat recolhido, o logo e o nome vão à barra da janela,
         seguidos do histórico e do mostrar. */
      header={{
        logo: <OpenSidebarButton />,
        titulo: tabDaJanela === null ? null : <NomeDaSessao nome={sessionName} onChange={setSessionName} />,
        fim: (c) => (
          <>
            {canToggleChat && (
              <HistoricoDeVersoes versoes={versoes} atualId={squadSessionIdRef.current} onAbrir={abrirVersao} />
            )}
            {c.janelaFechada && (
              <IconButton label="Mostrar arquivos" size="xs" className={ALVO_DO_TOTEM} onClick={c.mostrarJanela}>
                <Folder />
              </IconButton>
            )}
            {(canToggleChat || c.chatRecolhido) && (
              <CanvasChatToggle collapsed={c.chatRecolhido} onToggle={c.alternarChat} className={ALVO_DO_TOTEM} />
            )}
          </>
        ),
      }}
      chat={
        /* Chat — interação contínua: desafio, logs da sessão e ajustes. Após a
           entrega, o toggle do header recolhe a coluna (o motion mora no
           CanvasChatPane) para o entregável ocupar a tela cheia. */
        <HubChatPanel
          items={items}
          streaming={streaming}
          log={sessionLog}
          reasoning={
            squadActive
              ? {
                  steps: squadPhases.filter((p) => p.primitive !== "synthesis"),
                  running: stage !== "delivered",
                  plan: squadPlan,
                  progress: squadProgress,
                  momento,
                }
              : null
          }
          onSend={handleSend}
          onAttach={(refs) =>
            setSessionContext((prev) => {
              const known = new Set(prev.map((a) => a.id));
              return [...prev, ...refs.filter((r) => !known.has(r.id))];
            })
          }
          placeholder={chatPlaceholder}
          composerHidden={cancelada}
          optionsHidden={cancelada}
          approvingGate={approvingGate}
          onAnswerGate={(optionIds) => {
            /* As opções marcadas viram o ajuste da fase, pelos rótulos: o `/approve` do v4
               recebe texto, e o registro do card cita o mesmo. Sem nenhuma, aprova como está.
               Erro já vira toast no approveGate. */
            const labels = (squadGate?.question?.options ?? [])
              .filter((o) => optionIds.includes(o.id))
              .map((o) => o.label)
              .join("; ");
            approveGate(labels ? { adjustment: labels } : {}, labels || undefined).catch(() => {});
          }}
          gateFocusRequest={gateFocusRequest}
          confirmingProposalId={confirmingProposalId}
          onConfirmProposal={(id) => {
            confirmProposal(id).catch(() => {});
          }}
          applyingContextId={applyingContextId}
          onChooseContext={(id, escolha) => {
            chooseContext(id, escolha).catch(() => {});
          }}
          onOpenTab={handleTabChange}
          phasesCount={squadPhases.length}
          slashCommands={SLASH_SQUADS}
          slashSelectedId={selectedSquadId}
          toolbarSlot={<RunModeToggle />}
          /* O controle no lugar do enviar: ❚❚ rodando, a seta ativa pausada. Na fila e no gate não há
             controle, e o lugar é o enviar (passar um controle vazio tiraria o enviar). */
          stopAction={
            runControlsVisible && (runState === "running" || runState === "pausing" || runState === "paused") ? (
              <ControleNoEnviar
                state={runState}
                busy={pauseBusy}
                onPause={() => void pauseSession()}
                onUnpause={() => void unpauseSession()}
              />
            ) : undefined
          }
          onSlashSelect={(id) => {
            if (id) setSelectedSquadId(id);
          }}
          richSlash
        />
      }
      janela={(j) => (
        <JanelaDaSessao
          tab={tabDaJanela}
          onTabChange={handleTabChange}
          downloadDisabled={
            stage !== "delivered" || !squadActive || (!squadDeliverable && !squadReadout && squadPhases.length === 0)
          }
          onDownload={handleDownload}
          janela={j}
        >
          {/* O gate escurece a janela, como um modal: a resposta está no chat. */}
          {squadGate && !veuFechado && (
            <VeuDeValidacao
              className="inset-0"
              onResponder={responderAoGate}
              onFechar={fecharVeu}
              segundaLinha={segundaLinhaDoGate(fila)}
            />
          )}
          {/* Fila por tenant: a sessão espera a vez, e a faixa diz por quem; some quando ela
              começa (FILA-13). Quem não quer ficar olhando pede o aviso do navegador. */}
          {naFila && (
            <AvisoDaFila
              texto={faixaDaFila(squadQueuePosition ?? 0, fila, momento === "na-fila-para-retomar")}
              acao={
                avisoDeInicio.estado === "a-pedir"
                  ? { label: AVISAR_QUANDO_COMECAR.pedir, onClick: avisoDeInicio.pedir }
                  : undefined
              }
              feito={avisoDeInicio.estado === "ativado" ? AVISAR_QUANDO_COMECAR.ativado : undefined}
              className="shrink-0 border-x-0 border-t-0"
            />
          )}
          {/* Pausada pelo usuário (PAU-05): diz onde o squad parou, o que ele refaz ao retomar,
              quem espera na fila e, se a vez passou, que retomar leva de volta à fila. */}
          {runControlsVisible && pauseState !== null && (
            <AvisoDaFila
              tom={pauseState === "paused" && vezPassou ? "warning" : "info"}
              icone={<Pause />}
              texto={faixaDaPausa(pauseState, {
                rewind: rewindFrom,
                plan: squadPlan,
                progress: squadProgress,
                vezPassou,
                esperando: fila.esperando.length,
              })}
              className="shrink-0 border-x-0 border-t-0"
            />
          )}
          {/* No gate, a vez também pode passar: a validação devolve a sessão à fila. */}
          {runControlsVisible && gateSemAVez && pauseState === null && !naFila && (
            <AvisoDaFila tom="warning" texto={GATE_SEM_A_VEZ} className="shrink-0 border-x-0 border-t-0" />
          )}
          {/* Refazendo desde a fase K (AD-21): some quando a fase K volta a dar sinal. Na pausa,
              a faixa da pausa já diz o refazer: uma faixa só. */}
          {squadActive && rewindFrom !== null && pauseState === null && stage !== "delivered" && (
            <AvisoDaFila
              icone={<RotateCcw />}
              texto={textoDoRewind(rewindFrom, squadPlan)}
              className="shrink-0 border-x-0 border-t-0"
            />
          )}
          {/* Canvas — skeletons no processamento; entrega controlada pelas abas */}
          {renderCanvas()}
        </JanelaDaSessao>
      )}
    />
  );
}

function CanvasEmpty({ onStartTriage }: { onStartTriage?: () => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 p-8 text-center">
      <div className="rounded-full bg-muted p-4">
        <MessageSquareDashed className="size-8 text-muted-foreground" />
      </div>
      <p className="text-sm font-medium text-foreground">Nenhuma tarefa em andamento</p>
      <p className="max-w-xs text-sm text-muted-foreground">
        Descreva seu desafio no chat: a Flint valida o entendimento e monta o squad
        na triagem antes de acionar os especialistas.
      </p>
      {onStartTriage && (
        <Button size="sm" variant="outline" onClick={onStartTriage}>
          <Play className="size-3.5" />
          Iniciar triagem
        </Button>
      )}
    </div>
  );
}
