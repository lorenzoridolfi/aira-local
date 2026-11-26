// src/features/review/ReviewAttributesView.tsx
import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import { useReview, type ReviewGroup, type ReviewState } from "@/providers/ReviewContext";
import { useAuth } from "@/providers/AuthProvider";
import { useTenantScope } from "@/providers/TenantProvider";
import { MOCK_B2B_ATTRIBUTES } from "@/mocks"; // @mock — B2B schema-required chips only
import { fetchGerarDiretoTicket, gerarDiretoEventSource, type GerarDiretoOutcome, type SSEChunk } from "@/features/synthetic-users/services/personas-sse";
import { orquestracaoEventSource, solicitarOrquestracao } from "@/features/synthetic-users/services/personas-orquestracao";
import { PERSONAS_ASYNC_ENABLED } from "@/lib/env";
import { personasApi } from "@/features/synthetic-users/services/personas-api";
import { lerLimiteCapacidade } from "@/features/synthetic-users/lib/limite-capacidade";
import { PageSidebarLayout } from "@/layouts/PageSidebarLayout";

import type { AttributeChip, PersonasWizardStep } from "./types";
import { PERSONAS_STEP_ORDER } from "./types";
import { PersonasCreationSidebar } from "./components/PersonasCreationSidebar";
import { BriefingStep, type BriefingData } from "./steps/BriefingStep";
import { AttributesStep } from "./steps/AttributesStep";
import { mapAtributosToChips } from "./lib/map-atributos-to-chips";
import { mapChipsToAtributos } from "./lib/map-chips-to-atributos";
import { camposDoResumo, resumoDaFase1 } from "./lib/resumo-fase1";


interface ReviewAttributesViewProps {
  descricao: string;
  objetivos: string;
  startAt?: PersonasWizardStep;
}

export function ReviewAttributesView({
  descricao: initialDescricao,
  objetivos: initialObjetivos,
  startAt,
}: ReviewAttributesViewProps) {
  const navigate = useNavigate();
  const { review, setReview, resetReview, beginProcessing, updateProcessing, endProcessing, isProcessing } = useReview();

  // Initial step: explicit startAt wins; otherwise land on attributes (edit flow).
  const [currentStep, setCurrentStep] = useState<PersonasWizardStep>(
    startAt ?? "attributes",
  );

  // Briefing step is completed when the user arrived with existing data (edit flow)
  // or when they already advanced past it in this session.
  const [completed, setCompleted] = useState<Set<PersonasWizardStep>>(() => {
    if (startAt === "briefing") return new Set();
    return new Set(["briefing"]);
  });

  const { accessToken } = useAuth();
  // Escopo de cliente do wizard. Grupo e personas nascem com o `tenant_id` que o
  // backend resolve na requisição: sem este header, um usuário MJV cria no tenant
  // de origem e o grupo não aparece na lista do cliente selecionado.
  const { customerHeaders } = useTenantScope();
  const abortRef = useRef<AbortController | null>(null);

  const isEditFlow = startAt !== "briefing";

  const [briefing, setBriefing] = useState<BriefingData>(() => {
    // No fluxo create-new (`startAt === "briefing"`, !isEditFlow) o form deve
    // iniciar em branco — não pode herdar `review` residual de um grupo
    // criado/editado/aberto antes na sessão. Ref: personas-reset-form-criar-novo.
    if (isEditFlow) {
      return {
        name: review?.name ?? "",
        descricao: review?.descricao || initialDescricao || "",
        participantes: review?.participantes ?? 12,
        contexto: review?.contextoProduto ?? "",
        tags: review?.groups?.[0]?.tags ?? [],
        audience: review?.audience ?? "b2c",
      };
    }
    return {
      name: "",
      descricao: initialDescricao || "",
      participantes: 12,
      contexto: "",
      tags: [],
      audience: "b2c",
    };
  });

  const objetivos = isEditFlow
    ? review?.objetivos || initialObjetivos || ""
    : initialObjetivos || "";

  // Attribute state — global (no-groups) and per-group.
  const [attributes, setAttributes] = useState<AttributeChip[]>([]);
  const [groupAttributes, setGroupAttributes] = useState<Record<string, AttributeChip[]>>({});

  const [groups, setGroups] = useState<ReviewGroup[]>(
    isEditFlow && review?.groups?.length ? review.groups : [],
  );

  const [isGeneratingAttrs, setIsGeneratingAttrs] = useState(false);

  const getGroupAttrs = (groupId: string): AttributeChip[] =>
    groupAttributes[groupId] ?? [];

  const setGroupAttrs = (groupId: string, fn: (prev: AttributeChip[]) => AttributeChip[]) => {
    setGroupAttributes((prev) => ({
      ...prev,
      [groupId]: fn(prev[groupId] ?? []),
    }));
  };

  const attributesCount = useMemo(() => {
    if (groups.length > 0) {
      return groups.reduce((sum, g) => sum + getGroupAttrs(g.id).length, 0);
    }
    return attributes.length;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groups, attributes, groupAttributes]);

  /**
   * Ao iniciar uma nova criação de grupo (create-new), descarta o `review`
   * residual do Context para que consumidores downstream não herdem dados de
   * um grupo criado/editado/aberto antes na sessão. Os seeds locais já iniciam
   * em branco quando `!isEditFlow` (acima); este efeito limpa o estado global.
   * Ref: feature personas-reset-form-criar-novo.
   */
  useEffect(() => {
    if (!isEditFlow) resetReview();
    // Apenas no mount — `startAt` (logo `isEditFlow`) não muda em runtime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * O fim da geração navega para a seleção, que é carregada sob demanda. Com o build
   * antigo em cache, o chunk dela não existe mais e a tela caía só depois da geração.
   * Buscar ao abrir o briefing antecipa a falha para quando nada se perde: a recarga
   * do `vite:preloadError` acontece antes de a pessoa preencher qualquer coisa.
   */
  useEffect(() => {
    void import("@/features/users/UsersView").catch(() => {});
  }, []);

  /**
   * Sincroniza chips do bloco "Profissional" (category="b2b") com o audience
   * do briefing. Reflete a regra do schema da etapa 1 (`1.gerar-briefing.md`):
   * os 4 campos B2B (setor, porte, cargo, autoridade) só existem quando
   * `tipo_perfil === "B2B"`.
   *
   * Adição idempotente por id: se o usuário removeu manualmente um chip B2B
   * e depois flipou audience, só os chips faltantes voltam. Custom blocks
   * (`category` não-b2b) ficam intocados.
   */
  useEffect(() => {
    if (briefing.audience === "b2b") {
      const mergeB2b = (chips: AttributeChip[]) => {
        const existingIds = new Set(chips.map((c) => c.id));
        const missing = MOCK_B2B_ATTRIBUTES.filter((c) => !existingIds.has(c.id));
        return missing.length === 0 ? chips : [...chips, ...missing];
      };
      setAttributes(mergeB2b);
      setGroupAttributes((prev) => {
        const next: Record<string, AttributeChip[]> = {};
        for (const [gid, chips] of Object.entries(prev)) next[gid] = mergeB2b(chips);
        return next;
      });
    } else {
      const stripB2b = (chips: AttributeChip[]) => chips.filter((c) => c.category !== "b2b");
      setAttributes(stripB2b);
      setGroupAttributes((prev) => {
        const next: Record<string, AttributeChip[]> = {};
        for (const [gid, chips] of Object.entries(prev)) next[gid] = stripB2b(chips);
        return next;
      });
    }
  }, [briefing.audience]);

  const handleBriefingContinue = async () => {
    // Update or create the first group from the briefing.
    const baseGroups = groups.length > 0 ? groups : review?.groups ?? [];
    const existing = baseGroups[0];
    const firstGroup: ReviewGroup = {
      id: briefing.name,
      label: briefing.name,
      description: briefing.descricao,
      attributes: existing?.attributes,
      questions: existing?.questions,
      tags: briefing.tags,
    };
    const nextGroups: ReviewGroup[] = existing
      ? [firstGroup, ...baseGroups.slice(1)]
      : [firstGroup];

    const base: ReviewState = review ?? {
      descricao: "",
      objetivos: "",
      participantes: briefing.participantes,
      groups: [],
      phase: "attributes",
    };

    setIsGeneratingAttrs(true);
    try {
      const resp = await personasApi.gerarAtributos(accessToken, {
        quantidade: briefing.participantes,
        instrucoes: briefing.descricao,
        tipo_publico: briefing.audience === "b2b" ? "B2B" : "B2C",
        nome_grupo: briefing.name,
        perfil_personas: briefing.descricao,
        contexto_produto: briefing.contexto?.trim() || null,
      }, customerHeaders);
      const chips = mapAtributosToChips(resp);

      // grava no primeiro grupo (AttributesStep usa getGroupAttrs(groups[0].id)).
      // Semântica regenerate-and-replace (D3): sobrescreve chips anteriores.
      setGroups(nextGroups);
      setGroupAttributes((prev) => ({ ...prev, [firstGroup.id]: chips }));
      setReview({
        ...base,
        name: briefing.name,
        descricao: briefing.descricao,
        contextoProduto: briefing.contexto?.trim() || undefined,
        // Regenerate-and-replace, como os chips: o resumo anterior não sobrevive.
        resumoFase1: resumoDaFase1(resp),
        participantes: briefing.participantes,
        audience: briefing.audience,
        groups: nextGroups,
        phase: "attributes",
      });

      setCompleted((prev) => new Set(prev).add("briefing"));
      setCurrentStep("attributes");
    } catch {
      toast.error("Não foi possível gerar os atributos. Tente novamente.");
      // permanece no briefing (não avança)
    } finally {
      setIsGeneratingAttrs(false);
    }
  };

  const handleEditStep = (step: PersonasWizardStep) => {
    setCurrentStep(step);
    const idx = PERSONAS_STEP_ORDER.indexOf(step);
    setCompleted((prev) => {
      const next = new Set(prev);
      PERSONAS_STEP_ORDER.slice(idx).forEach((s) => next.delete(s));
      return next;
    });
  };

  const handleGenerate = async () => {
    // Resolve os chips efetivos: se há grupos, usa os do primeiro grupo; senão, o state global.
    const effectiveAttributes = groups.length > 0
      ? getGroupAttrs(groups[0].id)
      : attributes;

    const basePayload = {
      descricao: briefing.descricao,
      contextoProduto: briefing.contexto?.trim() || undefined,
      // Mantido no review para que uma nova tentativa (após erro) ainda o envie.
      resumoFase1: review?.resumoFase1,
      objetivos,
      participantes: briefing.participantes,
      audience: briefing.audience,
      groups,
      returnTo: review?.returnTo,
    };
    setReview({ ...basePayload, name: briefing.name, phase: "processing" });
    beginProcessing("personas");

    const controller = new AbortController();
    abortRef.current = controller;

    // Grupo criado NESTE clique. Se a geração for recusada pelo teto de personas
    // por grupo, ele é descartado: sobrando vazio, ainda contaria no teto de grupos.
    let grupoCriadoId: string | null = null;
    const descartarGrupoCriado = () => {
      if (!grupoCriadoId) return;
      personasApi.deleteGrupo(accessToken, grupoCriadoId, customerHeaders).catch(() => {
        /* best-effort: o grupo vazio fica, e o usuário pode excluí-lo na home */
      });
    };

    try {
      const grupoResult = await personasApi.criarGrupo(accessToken, {
        label: briefing.name || groups[0]?.id || "Grupo sem nome",
        tipo: briefing.audience === "b2b" ? "b2b" : "b2c",
        description: briefing.descricao || undefined,
        tags: briefing.tags?.length ? briefing.tags : undefined,
        participantes: briefing.participantes,
        attributes: effectiveAttributes.map((a) => ({ id: a.id, label: a.label, value: a.value, type: a.type, category: a.category, source: a.source })),
        briefing: briefing.contexto ? { contexto: briefing.contexto } : undefined,
      }, customerHeaders);
      grupoCriadoId = grupoResult.id;

      // Propaga o UUID real do grupo (criado no backend) para o ReviewContext,
      // substituindo o id local (= nome do briefing). Sem isso, a tela
      // /personas/selection não consegue filtrar personas por grupo_id no servidor.
      const groupsComId: ReviewGroup[] = groups.length > 0
        ? [{ ...groups[0], id: grupoResult.id }, ...groups.slice(1)]
        : [{ id: grupoResult.id, label: briefing.name, description: briefing.descricao }];

      const payloadGeracao = {
        quantidade: briefing.participantes,
        instrucoes: briefing.descricao,
        grupo: briefing.name || groups[0]?.id || undefined,
        grupo_id: grupoResult.id,
        atributos: effectiveAttributes.length > 0 ? mapChipsToAtributos(effectiveAttributes) : undefined,
        contexto_produto: briefing.contexto?.trim() || undefined,
        ...camposDoResumo(basePayload.resumoFase1),
      };

      // O shape do evento é o MESMO nos dois caminhos (o SSE do job assíncrono
      // reusa o contrato de progress.py), então este handler não se ramifica.
      const onProgress = (chunk: SSEChunk) => {
        const progress = chunk.progresso_percentual
          ?? ((typeof chunk.atual === 'number' && typeof chunk.total === 'number' && chunk.total > 0)
            ? (chunk.atual / chunk.total) * 100
            : undefined);
        if (progress != null) {
          updateProcessing(progress, {
            personaAtual: chunk.persona_atual,
            totalPersonas: chunk.total_personas,
            personaNome: chunk.persona_nome,
            subEtapaLabel: chunk.sub_etapa_label,
            etapaGlobalAtual: chunk.etapa_global_atual,
            totalEtapas: chunk.total_etapas,
          });
        }
      };

      let outcome: GerarDiretoOutcome;
      if (PERSONAS_ASYNC_ENABLED) {
        // Fluxo assíncrono: SQS → lambdas → Redis. O POST devolve job_id + ticket
        // (503 se a fila não estiver configurada, 502 se a publicação falhar —
        // nos dois casos SEM job_id, então não há job órfão).
        let job: Awaited<ReturnType<typeof solicitarOrquestracao>>;
        try {
          job = await solicitarOrquestracao(payloadGeracao, accessToken, customerHeaders);
        } catch (err) {
          // Erro tratado AQUI, e não no catch geral, para dizer o que falhou: com
          // a flag ligada não existe fallback silencioso para o fluxo síncrono.
          const limite = lerLimiteCapacidade(err);
          if (limite) descartarGrupoCriado();
          toast.error(limite ?? "Não foi possível iniciar a geração assíncrona. Verifique a configuração da fila e tente novamente.");
          setReview({ ...basePayload, name: briefing.name, phase: "attributes" });
          return;
        }
        outcome = await orquestracaoEventSource(job.job_id, job.ticket, {
          signal: controller.signal,
          onProgress,
        });
      } else {
        // Fluxo síncrono atual: ticket + SSE que roda dentro do processo da API.
        const { ticket } = await fetchGerarDiretoTicket(payloadGeracao, accessToken, customerHeaders);

        outcome = await gerarDiretoEventSource(ticket, {
          signal: controller.signal,
          onProgress,
        });
      }

      // Cancelamento (usuário/cleanup) → silencioso, sem navegar.
      if (outcome.status === 'cancelado') return;

      // Erro terminal reportado pelo backend.
      if (outcome.status === 'erro') {
        toast.error(outcome.mensagem ?? "Erro na geração");
        setReview({ ...basePayload, name: briefing.name, phase: "attributes" });
        return;
      }

      // Stream fechou sem o terminal `concluido` (timeout de proxy/ALB, reset de rede,
      // worker do backend reciclado): NÃO é sucesso — não navegar.
      if (outcome.status === 'interrompido') {
        toast.error("A geração foi interrompida antes de terminar. Tente novamente.");
        setReview({ ...basePayload, name: briefing.name, phase: "attributes" });
        return;
      }

      toast.success("Personas geradas com sucesso!");
      // flushSync garante que a phase "personas" seja commitada ANTES do navigate.
      // Sem isso, o navigate (store externo do react-router → re-render síncrono)
      // renderiza a rota /personas/selection antes do setState commitar, e o guard
      // RequirePhase lê a phase antiga ("processing"), bloqueando com "Gere personas
      // primeiro". A corrida só se manifesta em gerações longas (2+ personas).
      flushSync(() => {
        setReview({ ...basePayload, groups: groupsComId, name: briefing.name, phase: "personas" });
      });
      navigate("/personas/selection");
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
      // Teto de Capacidade do tenant: grupos (no `criarGrupo`, nada a descartar)
      // ou personas por grupo (no ticket, com o grupo recém-criado a descartar).
      const limite = lerLimiteCapacidade(err);
      if (limite) descartarGrupoCriado();
      toast.error(limite ?? "Erro na geração de personas");
      setReview({ ...basePayload, name: briefing.name, phase: "attributes" });
    } finally {
      endProcessing();
      abortRef.current = null;
    }
  };

  return (
    <PageSidebarLayout
      mobileSidebar="hidden"
      sidebar={
        <PersonasCreationSidebar
          currentStep={currentStep}
          completed={completed}
          briefing={briefing}
          attributesCount={attributesCount}
          onEditStep={handleEditStep}
        />
      }
    >
      {currentStep === "briefing" && (
        <BriefingStep
          value={briefing}
          onChange={setBriefing}
          onContinue={handleBriefingContinue}
          isSubmitting={isGeneratingAttrs}
        />
      )}
      {currentStep === "attributes" && (
        <AttributesStep
          audience={briefing.audience}
          groups={groups}
          attributes={attributes}
          getGroupAttrs={getGroupAttrs}
          onUpdateChip={(id, value) =>
            setAttributes((prev) => prev.map((a) => (a.id === id ? { ...a, value } : a)))
          }
          onUpdateChipLabel={(id, label) =>
            setAttributes((prev) => prev.map((a) => (a.id === id ? { ...a, label } : a)))
          }
          onRemoveChip={(id) => setAttributes((prev) => prev.filter((a) => a.id !== id))}
          onRestoreChip={(chip) => setAttributes((prev) => [...prev, chip])}
          onAddChip={(chip) => setAttributes((prev) => [...prev, chip])}
          onUpdateGroupChip={(groupId, id, value) =>
            setGroupAttrs(groupId, (prev) => prev.map((a) => (a.id === id ? { ...a, value } : a)))
          }
          onUpdateGroupChipLabel={(groupId, id, label) =>
            setGroupAttrs(groupId, (prev) => prev.map((a) => (a.id === id ? { ...a, label } : a)))
          }
          onRemoveGroupChip={(groupId, id) =>
            setGroupAttrs(groupId, (prev) => prev.filter((a) => a.id !== id))
          }
          onRestoreGroupChip={(groupId, chip) =>
            setGroupAttrs(groupId, (prev) => [...prev, chip])
          }
          onAddGroupChip={(groupId, chip) =>
            setGroupAttrs(groupId, (prev) => [...prev, chip])
          }
          onGenerate={handleGenerate}
          isProcessing={isProcessing}
        />
      )}
    </PageSidebarLayout>
  );
}
