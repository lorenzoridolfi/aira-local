import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { Button } from "@aira/ui/components/button";
import { PageSidebarLayout } from "@/layouts/PageSidebarLayout";
import { useReview, type GroupObjective, type ReviewState } from "@/providers/ReviewContext";
import { useAuth } from "@/providers/AuthProvider";
import { useTenant, useTenantScope } from "@/providers/TenantProvider";
import { SelectCustomerState } from "@/components/shared/SelectCustomerState";
import { useMutation } from "@/hooks/use-mutation";
import {
  blocksParaRoteiro,
  blocosParaBlocks,
  updateEntrevista,
  type AtualizarEntrevistaPayload,
} from "@/features/research/services/entrevistas-api";
import type { QuestionarioReaproveitado } from "./components/QuestionariosSalvosMenu";
import { gravarNoRascunho } from "./services/rascunho";
import { reservarLote } from "./services/setup-session";
import { lerLimiteCapacidade } from "@/features/synthetic-users/lib/limite-capacidade";
import { toast } from "sonner";
import type { QuestionnaireBlock } from "@/mocks";
import { usePersonaGruposContext } from "@/providers/PersonaGruposProvider";
import { QualiResearchSidebar } from "./components/QualiResearchSidebar";
import { PersonasStep } from "./steps/PersonasStep";
import { TemplateStep } from "./steps/TemplateStep";
import { ObjectivesStep } from "./steps/ObjectivesStep";
import { comRoteiro, useCriarQuestionario } from "./hooks/use-criar-questionario";
import { STEP_ORDER, type WizardStep } from "./types";
import { focoDoTemplate } from "./templates";

const PERSONA_SELECT_DELAY_MS = 300;

interface LocationState {
  preSelectedGroupIds?: string[];
  startAt?: WizardStep;
}

function reconcileObjectives(
  existing: GroupObjective[],
  groups: { id: string; label: string }[],
): GroupObjective[] {
  return groups.map((g) => {
    const prev = existing.find((o) => o.groupId === g.id);
    return prev ?? { groupId: g.id, nome: g.label, objetivo: "", contextFileNames: [] };
  });
}

export function QualiResearchView() {
  const navigate = useNavigate();
  const location = useLocation();
  const { review, setReview, isProcessing, startProcessing } = useReview();
  const { accessToken } = useAuth();
  const { currentTenantId } = useTenant();
  const { deferred, customerHeaders } = useTenantScope();
  const criarQuestionario = useCriarQuestionario();

  // Modo edição: o wizard foi reaberto com uma entrevista existente hidratada
  // (ver hydrateReviewFromEntrevista). Em vez do fluxo de criação, expõe a ação
  // "Salvar alterações" que persiste nome+roteiro sem re-disparar a pesquisa.
  const editingEntrevistaId = review?.editingEntrevistaId;

  const salvarAlteracoes = useMutation({
    mutationFn: async (entrevistaId: string) => {
      const payload: AtualizarEntrevistaPayload = { nome: review?.name };
      const blocks = review?.questionnaireBlocks;
      if (blocks && blocks.length > 0) {
        payload.roteiro = JSON.stringify(blocksParaRoteiro(blocks));
      }
      return updateEntrevista(entrevistaId, payload, accessToken, currentTenantId);
    },
    successMessage: "Alterações salvas",
    errorMessage: "Não foi possível salvar as alterações.",
    onSuccess: () => {
      navigate("/quali");
    },
  });

  const handleSalvarAlteracoes = () => {
    if (!editingEntrevistaId) return;
    void salvarAlteracoes.mutate(editingEntrevistaId);
  };
  const { grupos, loading: gruposLoading, error: gruposError } = usePersonaGruposContext();
  const [gruposSearch, setGruposSearch] = useState('');
  const filteredGrupos = useMemo(() => {
    if (!gruposSearch) return grupos;
    const q = gruposSearch.toLowerCase();
    return grupos.filter(
      (g) => g.label.toLowerCase().includes(q) || g.description.toLowerCase().includes(q),
    );
  }, [grupos, gruposSearch]);
  const initializedRef = useRef(false);

  const [currentStep, setCurrentStep] = useState<WizardStep>("personas");
  const [completed, setCompleted] = useState<Set<WizardStep>>(new Set());
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());

  // Bootstrap from location.state quando chegamos de HomePersonasView, etc.
  useEffect(() => {
    if (initializedRef.current) return;
    // Aguarda os grupos da API carregarem — commitPersonas reconstrói os
    // grupos a partir dos ids e precisa dos labels vindos de /personas/grupos.
    if (gruposLoading) return;
    initializedRef.current = true;

    const state = location.state as LocationState | null;
    if (!state) return;

    if (state.preSelectedGroupIds?.length) {
      setSelectedIds(new Set(state.preSelectedGroupIds));
      commitPersonas(new Set(state.preSelectedGroupIds), { markCompleted: true });
    }
    if (state.startAt && STEP_ORDER.includes(state.startAt)) {
      setCurrentStep(state.startAt);
    }

    window.history.replaceState({}, "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gruposLoading]);

  const selectedGroups = useMemo(
    () => grupos.filter((g) => selectedIds.has(g.id)).map((g) => ({ id: g.id, label: g.label })),
    [grupos, selectedIds],
  );

  const commitPersonas = (ids: Set<string>, opts?: { markCompleted?: boolean }) => {
    const base: ReviewState = review ?? {
      descricao: "",
      objetivos: "",
      participantes: 5,
      groups: [],
      phase: "personas",
    };
    // Preserva personaIds vindos de /personas/selection (UsersView) quando o
    // grupo já existe no review — reconstruir a partir do MOCK perderia essa
    // seleção individual.
    const groups = grupos.filter((g) => ids.has(g.id)).map((g) => {
      const existing = base.groups.find((rg) => rg.id === g.id);
      return existing ?? { id: g.id, label: g.label };
    });
    const reconciled = reconcileObjectives(base.groupObjectives ?? [], groups);
    // Não promove phase aqui — selecionar personas em /quali/setup não deve
    // desbloquear Questionário/Resultado no header. A transição acontece
    // apenas em handleRun (Criar questionário → audience) e depois em
    // QualiFormsView (Iniciar pesquisa → interviews).
    setReview({
      ...base,
      groups,
      groupObjectives: reconciled,
    });
    if (opts?.markCompleted) {
      setCompleted((prev) => new Set(prev).add("personas"));
    }
  };

  const advance = (from: WizardStep, to: WizardStep) => {
    setCompleted((prev) => new Set(prev).add(from));
    setCurrentStep(to);
  };

  const handleEditStep = (step: WizardStep) => {
    setCurrentStep(step);
    // Invalida o step editado e todos depois dele.
    const idx = STEP_ORDER.indexOf(step);
    setCompleted((prev) => {
      const next = new Set(prev);
      STEP_ORDER.slice(idx).forEach((s) => next.delete(s));
      return next;
    });
  };

  const handlePersonaSelect = (id: string) => {
    const next = new Set([id]);
    setSelectedIds(next);
    commitPersonas(next);
    setTimeout(() => advance("personas", "template"), PERSONA_SELECT_DELAY_MS);
  };

  const handleTemplateContinue = () => {
    advance("template", "objectives");
  };

  /**
   * Reserva a vaga do clique no teto "Pesquisas quali" da Capacidade. `false`
   * quando o cliente chegou ao limite — o toast já mostrou a mensagem, e quem
   * chama não segue (sem navegar, objetivos preservados no step).
   */
  const [reservando, setReservando] = useState(false);
  const reservarVaga = async (): Promise<boolean> => {
    setReservando(true);
    try {
      await reservarLote(accessToken, customerHeaders);
      return true;
    } catch (err) {
      toast.error(lerLimiteCapacidade(err) ?? "Não foi possível iniciar o questionário.");
      return false;
    } finally {
      setReservando(false);
    }
  };

  const handleRun = async () => {
    if (!review) return;
    const objectives = review.groupObjectives ?? [];
    if (!(await reservarVaga())) return;

    // Gera o questionário via agente de IA (1 chamada por grupo). Em erro o
    // useMutation já exibe o toast e retorna undefined — não navegamos e os
    // objetivos seguem preservados no step.
    const gerado = await criarQuestionario.mutate(objectives, focoDoTemplate(review.template));
    if (!gerado) return;
    abrirQuestionario(gerado.blocks, gerado.objectives);
  };

  /**
   * Usa o questionário de outra pesquisa do cliente no lugar de
   * gerar: os mesmos blocos em cada grupo, sem chamar o LLM. Cada grupo grava o
   * questionário no próprio rascunho, como a geração faria.
   */
  const handleUsarSalvo = async (questionario: QuestionarioReaproveitado) => {
    if (!(await reservarVaga())) return;
    const objectives = review?.groupObjectives ?? [];
    // Sem roteiro gerado: limpa foco/introdução/guia de uma geração anterior.
    abrirQuestionario(
      objectives.flatMap((o) => blocosParaBlocks(questionario.blocos, o.groupId)),
      objectives.map((o) => comRoteiro(o)),
    );
    for (const o of objectives) {
      void gravarNoRascunho(o.groupId, questionario.blocos, accessToken, customerHeaders);
    }
  };

  const abrirQuestionario = (blocks: QuestionnaireBlock[], objectives: GroupObjective[]) => {
    if (!review) return;
    const firstObjetivo = objectives[0]?.objetivo ?? "";
    const combinedFileNames = objectives.flatMap((o) => o.contextFileNames ?? []);

    // Popula questionnaireBlocks com scope = groupId para que
    // useEnsureGroupQuestionnaire não re-semeie o mock em /quali/forms.
    // Bump de phase para "audience" libera a tab Questionário no header.
    setReview({
      ...review,
      questionnaireBlocks: blocks,
      groupObjectives: objectives,
      objetivos: firstObjetivo,
      contextFileNames: combinedFileNames,
      phase: "audience",
    });

    startProcessing(() => {
      navigate("/quali/forms", {
        state: { objetivos: firstObjetivo, fromStandalone: true },
      });
    }, "research");
  };

  return (
    <PageSidebarLayout
      mobileSidebar="hidden"
      sidebar={
        <QualiResearchSidebar
          currentStep={currentStep}
          completed={completed}
          selectedGroups={selectedGroups}
          template={review?.template}
          projectName={review?.name}
          groupObjectives={review?.groupObjectives}
          onEditStep={handleEditStep}
        />
      }
    >
      {editingEntrevistaId && (
        <div className="mb-4 flex justify-end">
          <Button
            size="sm"
            onClick={handleSalvarAlteracoes}
            disabled={salvarAlteracoes.isPending}
            isLoading={salvarAlteracoes.isPending}
          >
            Salvar alterações
          </Button>
        </div>
      )}
      {/* mjv-admin sem cliente: o PersonaGruposProvider nem buscou, então o
          vazio/skeleton do step mentiria sobre o motivo da lista estar sem
          nada. Só o step de personas depende dos grupos — sem seleção o wizard
          não avança. */}
      {currentStep === "personas" && deferred && (
        <SelectCustomerState areaName="grupos de personas" />
      )}
      {currentStep === "personas" && !deferred && (
        <PersonasStep
          clusters={filteredGrupos ?? []}
          grupos={grupos}
          isLoading={gruposLoading}
          error={gruposError}
          // Context não expõe refetch manual — reconexão do EventSource já é automática
          onRetry={() => {}}
          selectedIds={selectedIds}
          onSelect={handlePersonaSelect}
          search={gruposSearch}
          onSearchChange={setGruposSearch}
        />
      )}
      {currentStep === "template" && <TemplateStep onContinue={handleTemplateContinue} />}
      {currentStep === "objectives" && (
        <ObjectivesStep
          onRun={handleRun}
          isProcessing={isProcessing}
          isGenerating={criarQuestionario.isPending || reservando}
          onUsarSalvo={handleUsarSalvo}
        />
      )}
    </PageSidebarLayout>
  );
}
