import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { PlayCircle } from "lucide-react";

import { Badge } from "@aira/ui/components/badge";
import { Button } from "@aira/ui/components/button";
import { Empty, EmptyTitle, EmptyDescription, EmptyAction } from "@aira/ui/components/empty";
import { COPY } from "@/lib/ui/copy";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { Skeleton } from "@aira/ui/components/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@aira/ui/components/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@aira/ui/components/tooltip";

import { PageHeader } from "@aira/ui/patterns/page-header";
import { Avatar, AvatarFallback, AvatarImage } from "@aira/ui/components/avatar";
import { ItemCard } from "@aira/ui/components/item-card";
import { generateAvatar } from "@/lib/avatar";
import { useReview } from "@/providers/ReviewContext";
import { useCanUseFeature } from "@/providers/AuthProvider";
import { usePersonas } from "@/features/synthetic-users/hooks/use-personas";
import { useEntrevistaResultados } from "@/features/research/hooks/use-entrevista-resultados";
import { entrevistaPersonaToProfile } from "@/features/research/lib/entrevista-persona";
import type { QuestionnaireBlock } from "@/mocks";

import { MOBILE_CTA_CLEARANCE } from "@/lib/ui/spacing";

import { QuestionnaireTabContent } from "./components/QuestionnaireTabContent";
import { useEnsureGroupQuestionnaire } from "./hooks/use-ensure-group-questionnaire";
import { useIniciarPesquisa } from "./hooks/use-iniciar-pesquisa";
import { useAutosaveQuestionario } from "./hooks/use-autosave-questionario";

const FALLBACK_GROUP = { id: "ouvintes-mundo-livre", label: "Ouvintes Mundo Livre" };

const PARTICIPANTS_SKELETON_KEYS = Array.from(
  { length: 10 },
  (_, i) => `participant-skeleton-${i}`,
);

type MainTab = "questionario" | "participantes";

export function QualiFormsView() {
  const navigate = useNavigate();
  const { review, setReview, isProcessing, processingKind, processingMeta } = useReview();
  const { iniciar } = useIniciarPesquisa();
  // Sem a tool de pesquisa do usuário o questionário abre só para ver: somem o
  // "Iniciar pesquisa" (header em md+ e barra flutuante em mobile), as edições
  // do questionário (adicionar bloco/pergunta, editar, remover) e a escolha de
  // participantes (checkbox dos cards e o CTA do vazio). Spec
  // `personas-somente-leitura-tool-do-usuario`, PRO-19/PRO-20.
  // Só a tool de pesquisa, como o setup (App.tsx; spec
  // `quali-edicao-pela-tool-de-pesquisa`, QED-04). A de Personas só entra no CTA
  // do vazio, que leva à seleção de personas (QED-06); os hooks rodam sempre.
  const podeIniciar = useCanUseFeature("pesquisa_quali");
  const podeEditarPersonas = useCanUseFeature("personas_sinteticas");

  // Loading do disparo da entrevista: do clique até o evento terminal `done`/`error`
  // do stream SSE (ver useIniciarPesquisa → begin/endProcessing). Filtra por
  // "interviews" pra não reagir a outros fluxos globais de processing.
  const isStarting = isProcessing && processingKind === "interviews";
  // Durante o disparo o botão narra a fase — a mesma que o banner de progresso
  // lê. Antes do primeiro `progress` ainda não há fase: as entrevistas abrem.
  const iniciarConteudo = isStarting ? (
    processingMeta.subEtapaLabel || COPY.loading.interviewing
  ) : (
    <>
      <PlayCircle className="size-4" />
      Iniciar pesquisa
    </>
  );

  const group = review?.groups?.[0] ?? FALLBACK_GROUP;
  const objective = review?.groupObjectives?.find((o) => o.groupId === group.id);
  const questionnaireBlocks = review?.questionnaireBlocks ?? [];

  const [mainTab, setMainTab] = useState<MainTab>("questionario");

  useEnsureGroupQuestionnaire({
    groupId: group.id,
    groupLabel: group.label,
    objetivo: objective?.objetivo,
  });

  // Pesquisa já realizada (aberta pela aba "Questionário" do resultado): os
  // participantes são os que ela ENTREVISTOU, do GET /resultados — não as
  // personas atuais do grupo. O review hidratado do resultado traz o NOME do
  // grupo em `group.id`, e a busca por grupo (que espera o uuid) voltava vazia.
  const entrevistaRealizada =
    review?.phase === "interviews" && review.entrevistaId ? review.entrevistaId : undefined;
  const resultados = useEntrevistaResultados(entrevistaRealizada);

  // Pesquisa em montagem: cada edição vai para o rascunho. Fora dela (edição de
  // pesquisa existente, que salva pelo próprio botão; pesquisa já realizada;
  // sem grupo escolhido) não há rascunho.
  const autosave = useAutosaveQuestionario(
    group.id,
    Boolean(review?.groups?.[0]) && !review?.editingEntrevistaId && !entrevistaRealizada,
  );

  // Pesquisa em montagem: personas reais do grupo atual (GET por grupo_id).
  const doGrupo = usePersonas(group.id, { enabled: !entrevistaRealizada });
  // Memo: o `useEffect` abaixo reseleciona tudo quando a lista muda de
  // identidade — um `map` solto a cada render viraria loop de render.
  const entrevistados = useMemo(
    () => resultados.data?.personas.map(entrevistaPersonaToProfile) ?? null,
    [resultados.data],
  );
  const personas = entrevistaRealizada ? entrevistados : doGrupo.personas;
  const personasLoading = entrevistaRealizada ? resultados.loading : doGrupo.loading;
  const personasError = entrevistaRealizada ? resultados.error : doGrupo.error;
  const refetchPersonas = entrevistaRealizada ? resultados.refetch : doGrupo.refetch;
  const participants = useMemo(() => personas ?? [], [personas]);

  const [selectedParticipants, setSelectedParticipants] = useState<Set<string>>(
    () => new Set(participants.map((p) => p.id)),
  );

  useEffect(() => {
    setSelectedParticipants(new Set(participants.map((p) => p.id)));
  }, [participants]);

  const toggleParticipant = (id: string, checked: boolean) => {
    setSelectedParticipants((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const questionCount = useMemo(
    () =>
      questionnaireBlocks
        .filter((b) => b.scope === group.id)
        .reduce((sum, b) => sum + b.questions.length, 0),
    [questionnaireBlocks, group.id],
  );

  const validation = useMemo(() => {
    if (selectedParticipants.size === 0) {
      return { ok: false, reason: "Selecione ao menos um participante." };
    }
    if (questionCount === 0) {
      return { ok: false, reason: "O questionário está vazio." };
    }
    return { ok: true, reason: "" };
  }, [selectedParticipants.size, questionCount]);

  const handleBlocksChange = (next: QuestionnaireBlock[]) => {
    if (!review) return;
    setReview({ ...review, questionnaireBlocks: next });
    autosave.agendar(next);
  };

  const handleStartResearch = () => {
    if (!validation.ok) return;
    // O início leva os blocos e promove o rascunho; a gravação pendente sobra.
    autosave.cancelar();
    // Bump de phase para "interviews" libera a tab Resultado no header.
    if (review) setReview({ ...review, phase: "interviews" });
    // Dispara a entrevista real (POST multipart) e dirige o loading/navegação
    // pelo stream SSE do endpoint v2 (ver useIniciarPesquisa).
    iniciar({
      blocks: questionnaireBlocks,
      scope: group.id,
      nome: review?.name ?? group.label,
      personaIds: [...selectedParticipants],
    });
  };

  // Conteúdo da aba ativa: questionário, ou os estados da lista de participantes.
  const renderTabContent = () => {
    if (mainTab === "questionario") {
      return (
        <QuestionnaireTabContent
          groupId={group.id}
          allBlocks={questionnaireBlocks}
          onBlocksChange={handleBlocksChange}
          disabled={isStarting || !podeIniciar}
        />
      );
    }
    if (personasLoading) {
      return (
        <div
          data-testid="participants-loading"
          className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2"
        >
          {PARTICIPANTS_SKELETON_KEYS.map((key) => (
            <Skeleton key={key} className="h-[88px] rounded-lg" />
          ))}
        </div>
      );
    }
    if (personasError) {
      return (
        <div className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-border py-12 gap-2">
          <p className="text-sm text-muted-foreground">
            Não foi possível carregar os participantes.
          </p>
          <Button variant="outline" size="sm" onClick={refetchPersonas}>
            Tentar novamente
          </Button>
        </div>
      );
    }
    if (participants.length === 0) {
      return (
        <Empty variant="default" className="rounded-lg border-2 border-dashed border-border">
          <EmptyTitle>{COPY.empty.noParticipants.title}</EmptyTitle>
          <EmptyDescription>{COPY.empty.noParticipants.body}</EmptyDescription>
          {podeIniciar && podeEditarPersonas && (
            <EmptyAction>
              <Button variant="outline" size="sm" onClick={() => navigate("/personas/selection")}>
                {COPY.empty.noParticipants.cta}
              </Button>
            </EmptyAction>
          )}
        </Empty>
      );
    }
    return (
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
        {participants.map((user) => {
          const isSelected = selectedParticipants.has(user.id);
          const initials = user.nome.split(" ").map((n) => n[0]).slice(0, 2).join("");
          return (
            <ItemCard
              key={user.id}
              media={
                <Avatar className="h-8 w-8 bg-accent/10">
                  <AvatarImage
                    src={generateAvatar({
                      seed: user.nome,
                      sexo: user.sexo as "Feminino" | "Masculino",
                      idade: user.idade,
                    })}
                    alt={user.nome}
                  />
                  <AvatarFallback className="text-[9px]">{initials}</AvatarFallback>
                </Avatar>
              }
              title={user.nome}
              subtitle={user.profissao}
              meta={`${user.idade} · ${user.classe}`}
              selected={isSelected}
              onCheckedChange={podeIniciar ? (checked) => toggleParticipant(user.id, checked) : undefined}
              onClick={podeIniciar ? () => toggleParticipant(user.id, !isSelected) : undefined}
            />
          );
        })}
      </div>
    );
  };

  return (
    <div className="flex w-full flex-1 max-w-[1080px] mx-auto min-h-0">
      <main className="flex-1 flex flex-col min-w-0 relative overflow-hidden bg-background">
        <ScrollArea className="flex-1 h-0 min-h-0">
          <div className={`px-4 sm:px-8 pt-8 ${MOBILE_CTA_CLEARANCE}`}>
          <PageHeader
            title={group.label}
            actions={
              podeIniciar && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="hidden md:inline-flex">
                      <Button
                        size="sm"
                        className="shadow-sm disabled:shadow-none"
                        onClick={handleStartResearch}
                        disabled={!validation.ok || isStarting}
                        isLoading={isStarting}
                      >
                        {iniciarConteudo}
                      </Button>
                    </span>
                  </TooltipTrigger>
                  {!validation.ok && (
                    <TooltipContent side="bottom" className="max-w-[240px]">
                      <p className="text-[11px] leading-snug">{validation.reason}</p>
                    </TooltipContent>
                  )}
                </Tooltip>
              )
            }
          />

          <div className="flex items-end justify-center sm:justify-between gap-2 mb-6 border-b border-border">
            <Tabs
              value={mainTab}
              onValueChange={(v) => setMainTab(v as MainTab)}
              className="-mb-px"
            >
              <TabsList variant="underline" size="sm" overflow="scroll" className="border-b-0">
                <TabsTrigger value="questionario" className="gap-1.5">
                  Questionário
                  <Badge variant="secondary" className="text-[10px] tabular-nums px-1.5 py-0 h-4">
                    {questionCount}
                  </Badge>
                </TabsTrigger>
                <TabsTrigger value="participantes" className="gap-1.5">
                  Participantes
                  <Badge variant="secondary" className="text-[10px] tabular-nums px-1.5 py-0 h-4">
                    {selectedParticipants.size}
                  </Badge>
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </div>

          {renderTabContent()}
          </div>
        </ScrollArea>

        {/* CTA bar mobile — flutuante na base */}
        {podeIniciar && (
          <div className="md:hidden absolute bottom-0 left-0 right-0 z-40 p-4 bg-gradient-to-t from-background via-background/95 to-transparent">
            <Button
              size="default"
              className="w-full shadow-md disabled:shadow-none"
              onClick={handleStartResearch}
              disabled={!validation.ok || isStarting}
              isLoading={isStarting}
            >
              {iniciarConteudo}
            </Button>
            {!validation.ok && (
              <p className="text-[11px] leading-snug text-muted-foreground text-center mt-2">
                {validation.reason}
              </p>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
