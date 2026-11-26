import {
  createContext,
  useContext,
  useState,
  useRef,
  useCallback,
  useEffect,
  useMemo,
  type ReactNode,
} from "react";
import type { QuestionnaireBlock } from "@/mocks";
import type { EntrevistaResultado } from "@/features/users/types";
import type { ResumoFase1 } from "@/features/review/types";
import { resetTodos } from "@/features/quali-research/services/setup-session";

export type ProjectPhase =
  | "attributes"
  | "processing"
  | "personas"
  | "audience"
  | "interviews";

/**
 * Tipo do processo em andamento — determina label/steps do banner global
 * no AppLayout. Cada caller de `startProcessing` declara qual fluxo está
 * rodando pra evitar copy genérica ("Processando…") fora de contexto.
 */
export type ProcessingKind = "personas" | "interviews" | "research";

/** Tipo de público-alvo do briefing. B2C é default (alinhado aos mocks atuais). */
export type Audience = "b2c" | "b2b";

export interface ReviewGroup {
  id: string;
  label: string;
  description?: string;
  attributes?: { label: string; value: string }[];
  questions?: string[];
  /** Tags livres associadas ao grupo. Catálogo persistido em localStorage. */
  tags?: string[];
  /**
   * Personas alocadas ao grupo. Reflete o drag-and-drop + seleção individual
   * feitos em /personas/selection (UsersView). Array vazio = grupo sem personas
   * marcadas; ausente = nunca foi editado nesse fluxo.
   */
  personaIds?: string[];
}

/**
 * Objetivo específico de um grupo dentro de uma pesquisa quali.
 * Um por grupo selecionado no step Personas do wizard /quali.
 */
export interface GroupObjective {
  groupId: string;
  nome: string;
  objetivo: string;
  /** @deprecated — upload descartava conteúdo. Mantido para compat de leitura. */
  contextFileNames?: string[];
  /**
   * O que o gerador de roteiro devolveu para este grupo além dos blocos: a
   * chave do foco, a introdução (material apresentado ao entrevistado) e o
   * guia de condução. Vão no `/v2/gerar` para a entrevista saber do que é a
   * pesquisa. Regenerar o roteiro substitui; ausentes em review de antes deles
   * ou com questionário reaproveitado.
   */
  foco?: string;
  introducao?: string;
  guia?: Record<string, unknown>;
}

export interface ReviewState {
  name?: string;
  /** Tags livres ao nível da pesquisa. Catálogo persistido em localStorage. */
  tags?: string[];
  /** Público-alvo escolhido no briefing. Default 'b2b' quando omitido. */
  audience?: Audience;
  descricao: string;
  /** Contexto do produto informado no briefing, persistido para os steps seguintes. */
  contextoProduto?: string;
  /**
   * Resumo da Fase 1 (gerar-atributos), enviado na geração das personas.
   * Regenerar os atributos o substitui. Ausente em review montado antes dele.
   */
  resumoFase1?: ResumoFase1;
  /**
   * Texto único legado — mantido para retrocompatibilidade com leitores
   * (ResearchView, QualiCard, ReviewAttributesView). Quando
   * `groupObjectives` existir, este campo espelha o primeiro objetivo.
   */
  objetivos: string;
  template?: string;
  contextFileNames?: string[];
  groupObjectives?: GroupObjective[];
  participantes: number;
  groups: ReviewGroup[];
  /**
   * Blocos do questionário compartilhados. Edições em /audience →
   * tab "Questionário" atualizam este campo e refletem no dropdown de
   * perguntas do GroupHeader em /audience e /research.
   */
  questionnaireBlocks?: QuestionnaireBlock[];
  phase: ProjectPhase;
  returnTo?: string;
  /**
   * ID da entrevista em edição. Quando presente, o wizard /quali opera em modo
   * edição: ao salvar, atualiza a entrevista existente (PUT) em vez de criar uma
   * nova. Ausente no fluxo de criação. Ref: feature quali-entrevistas-editar-apagar.
   */
  editingEntrevistaId?: string;
  /**
   * ID da entrevista **criada** ao iniciar a pesquisa (evento SSE `iniciada` do
   * endpoint v2). Distinto de `editingEntrevistaId` (que aciona o modo edição/PUT):
   * este marca qual entrevista a tela de resultados deve referenciar.
   * Ref: feature iniciar-pesquisa-frontend-v2.
   */
  entrevistaId?: string;
}

export interface ProcessingMeta {
  personaAtual?: number;
  totalPersonas?: number;
  personaNome?: string | null;
  subEtapaLabel?: string | null;
  /** True when the progress value is being simulated by the pulse timer (no real backend event). */
  isSimulated?: boolean;
  etapaGlobalAtual?: number;
  totalEtapas?: number;
}

interface ReviewContextValue {
  review: ReviewState | null;
  setReview: (state: ReviewState) => void;
  /**
   * Descarta o `review` atual (volta a `null`). Usado ao iniciar uma nova
   * criação de grupo de personas para que o formulário não herde dados de um
   * grupo criado/editado/aberto anteriormente na sessão.
   * Ref: feature personas-reset-form-criar-novo.
   */
  resetReview: () => void;
  /**
   * Define apenas o `entrevistaId` no review atual (updater funcional, evita
   * closure stale quando chamado dentro do loop de eventos SSE). No-op se não
   * houver review. Ref: feature iniciar-pesquisa-frontend-v2.
   */
  setEntrevistaId: (id: string) => void;
  /**
   * Resultado completo da entrevista recebido via evento SSE `resultado` do
   * endpoint `gerarPesquisa`. Permite que `ResearchView` consuma o payload
   * sem fetch adicional. Ref: feature entrevista-v2-stream-resultado-final.
   */
  entrevistaResultado?: EntrevistaResultado;
  setEntrevistaResultado: (r: EntrevistaResultado) => void;
  isProcessing: boolean;
  processingProgress: number;
  /** Fluxo em curso; usado pelo banner do AppLayout pra escolher copy/steps. */
  processingKind: ProcessingKind | null;
  /** Metadata granular do progresso — persona atual, label da sub-etapa. */
  processingMeta: ProcessingMeta;
  startProcessing: (onComplete: () => void, kind?: ProcessingKind) => void;
  /**
   * Controles de processing dirigidos por evento (ex.: stream SSE), em vez do
   * timer simulado de `startProcessing`. Use quando o fim do loading deve
   * coincidir com o término real do backend (terminal `concluido`).
   */
  beginProcessing: (kind?: ProcessingKind) => void;
  updateProcessing: (progress: number, meta?: ProcessingMeta) => void;
  endProcessing: () => void;
}

const ReviewContext = createContext<ReviewContextValue | null>(null);

const PROCESSING_DURATION = 3000;
const TICK_INTERVAL = 50;

/** Pulse timer constants — simulated slow progress when backend is silent */
const PULSE_DELAY = 3000; // 3s of silence before pulse starts
const PULSE_TICK = 3000; // interval between each simulated increment
const PULSE_INCREMENT = 0.5; // +0.5% per tick
const PULSE_MAX = 7; // ceiling — matches "perfis" weight (8/100)

/** Updater de `processingMeta` usado pelo pulse timer — marca o progresso como simulado. */
const markMetaSimulated = (prev: ProcessingMeta): ProcessingMeta => ({
  ...prev,
  isSimulated: true,
});

export function ReviewProvider({
  children,
  initialReview = null,
}: {
  children: ReactNode;
  /** Estado inicial em memória (seed para testes/mock). Sem persistência. */
  initialReview?: ReviewState | null;
}) {
  const [review, setReviewInternal] = useState<ReviewState | null>(
    initialReview,
  );
  const [entrevistaResultado, setEntrevistaResultadoState] = useState<EntrevistaResultado | undefined>(undefined);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingProgress, setProcessingProgress] = useState(0);
  const [processingKind, setProcessingKind] = useState<ProcessingKind | null>(null);
  const [processingMeta, setProcessingMeta] = useState<ProcessingMeta>({});
  const timerRef = useRef<ReturnType<typeof setInterval>>(null);
  /** Ref for the pulse interval (simulated slow progress) */
  const pulseRef = useRef<ReturnType<typeof setInterval> | null>(null);
  /** Ref for the initial delay before the pulse starts */
  const pulseDelayRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Tracks the current simulated progress value (avoids stale closures) */
  const simulatedProgressRef = useRef<number>(0);

  const setReview = useCallback((state: ReviewState) => {
    setReviewInternal(state);
  }, []);

  const resetReview = useCallback(() => {
    setReviewInternal(null);
    // Começar do zero descarta os setups de TODOS os grupos: o roteiro que
    // vier depois é outro custo e não deve agregar com o que foi jogado fora.
    // Estes ids nunca viraram pesquisa, então `resetTodos` também dispara o
    // DELETE de cada um — best-effort, sem bloquear o descarte.
    resetTodos();
  }, []);

  const setEntrevistaId = useCallback((id: string) => {
    setReviewInternal((prev) => (prev ? { ...prev, entrevistaId: id } : prev));
  }, []);

  const setEntrevistaResultado = useCallback((r: EntrevistaResultado) => {
    setEntrevistaResultadoState(r);
  }, []);

  /** Clear all pulse-related timers */
  const clearPulse = useCallback(() => {
    if (pulseDelayRef.current) {
      clearTimeout(pulseDelayRef.current);
      pulseDelayRef.current = null;
    }
    if (pulseRef.current) {
      clearInterval(pulseRef.current);
      pulseRef.current = null;
    }
    simulatedProgressRef.current = 0;
  }, []);

  const startProcessing = useCallback(
    (onComplete: () => void, kind: ProcessingKind = "personas") => {
      if (timerRef.current) clearInterval(timerRef.current);
      clearPulse();
      setIsProcessing(true);
      setProcessingProgress(0);
      setProcessingKind(kind);
      let elapsed = 0;
      timerRef.current = setInterval(() => {
        elapsed += TICK_INTERVAL;
        const t = elapsed / PROCESSING_DURATION;
        // ease-out curve: fast start, slow finish
        const progress = Math.min(1 - Math.pow(1 - t, 3), 1) * 100;
        setProcessingProgress(progress);
        if (elapsed >= PROCESSING_DURATION) {
          clearInterval(timerRef.current!);
          timerRef.current = null;
          setProcessingProgress(100);
          setTimeout(() => {
            setIsProcessing(false);
            setProcessingProgress(0);
            setProcessingKind(null);
            onComplete();
          }, 200);
        }
      }, TICK_INTERVAL);
    },
    [clearPulse],
  );

  // Processing dirigido por evento: liga o loading sem timer e só desliga
  // quando o caller chamar endProcessing() (ex.: ao receber o SSE `concluido`).
  const beginProcessing = useCallback((kind: ProcessingKind = "personas") => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    clearPulse();
    setProcessingKind(kind);
    setProcessingProgress(0);
    setProcessingMeta({});
    setIsProcessing(true);
    simulatedProgressRef.current = 0;

    // Start the pulse delay — after PULSE_DELAY ms of silence, begin
    // incrementing progress slowly to give the user visual feedback.
    pulseDelayRef.current = setTimeout(() => {
      pulseDelayRef.current = null;
      pulseRef.current = setInterval(() => {
        simulatedProgressRef.current = Math.min(
          simulatedProgressRef.current + PULSE_INCREMENT,
          PULSE_MAX,
        );
        setProcessingProgress(simulatedProgressRef.current);
        setProcessingMeta(markMetaSimulated);

        // Stop pulsing once we hit the ceiling
        if (simulatedProgressRef.current >= PULSE_MAX && pulseRef.current) {
          clearInterval(pulseRef.current);
          pulseRef.current = null;
        }
      }, PULSE_TICK);
    }, PULSE_DELAY);
  }, [clearPulse]);

  const updateProcessing = useCallback((progress: number, meta?: ProcessingMeta) => {
    const clampedProgress = Math.max(0, Math.min(100, progress));

    // If the real progress exceeds the simulated value, cancel the pulse —
    // real backend events are now driving the progress bar.
    if (clampedProgress > simulatedProgressRef.current) {
      clearPulse();
    }

    // Monotonic: never regress the progress bar
    setProcessingProgress((prev) => Math.max(prev, clampedProgress));
    if (meta) setProcessingMeta({ ...meta, isSimulated: false });
  }, [clearPulse]);

  const endProcessing = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    clearPulse();
    setProcessingProgress(100);
    setTimeout(() => {
      setIsProcessing(false);
      setProcessingProgress(0);
      setProcessingKind(null);
      setProcessingMeta({});
    }, 200);
  }, [clearPulse]);

  // Deps = os 6 estados expostos + as 8 funções já memoizadas. Todas elas ou
  // têm deps [] ou dependem só de `clearPulse` (que é []), e as que tocam
  // estado usam updater funcional (`setReviewInternal((prev) => ...)`,
  // `setProcessingProgress((prev) => ...)`) ou refs — nenhuma lê estado do
  // render, logo nenhuma pode carregar closure obsoleta.
  const value = useMemo(
    () => ({
      review,
      setReview,
      resetReview,
      setEntrevistaId,
      entrevistaResultado,
      setEntrevistaResultado,
      isProcessing,
      processingProgress,
      processingKind,
      processingMeta,
      startProcessing,
      beginProcessing,
      updateProcessing,
      endProcessing,
    }),
    [
      review,
      setReview,
      resetReview,
      setEntrevistaId,
      entrevistaResultado,
      setEntrevistaResultado,
      isProcessing,
      processingProgress,
      processingKind,
      processingMeta,
      startProcessing,
      beginProcessing,
      updateProcessing,
      endProcessing,
    ],
  );

  return (
    <ReviewContext.Provider value={value}>
      {children}
    </ReviewContext.Provider>
  );
}

export function useReview() {
  const ctx = useContext(ReviewContext);
  if (!ctx) throw new Error("useReview must be used within ReviewProvider");
  return ctx;
}

/** Which tabs are reachable given the current phase — sequential unlock */
export function getReachablePhases(
  phase: ProjectPhase | undefined,
): Set<string> {
  const ORDER: ProjectPhase[] = [
    "attributes",
    "personas",
    "audience",
    "interviews",
  ];
  const reachable = new Set<string>(["attributes"]);
  if (!phase || phase === "processing") return reachable;
  for (const p of ORDER) {
    reachable.add(p);
    if (p === phase) break;
  }
  return reachable;
}
