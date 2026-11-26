/**
 * SquadSessionCanvas — render da sessão do motor de squad REAL dentro da janela do
 * canvas (`JanelaDaSessao`, spec `2026-10-23-arquivos` §4.1).
 *
 * Mapeia direto nas abas do hub: "deliverable" mostra o readout (fase synthesis);
 * "files" mostra a árvore de arquivos por fase (SquadFilesView). As fases chegam
 * ao vivo via SSE conforme completam.
 *
 * O feed de raciocínio ao vivo NÃO vive aqui: roda no chat (HubChatPanel) durante
 * o processamento. O canvas fica na aba Arquivos preenchendo por fase e, ao
 * consolidar, o hub abre a aba Entregável com o readout pronto.
 */

import { Loader2, Sparkles } from "lucide-react";
import { Card } from "@aira/ui/components/card";
import { Heading } from "@aira/ui/components/heading";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { ChatMarkdown } from "@/features/workspaces/components/ChatMarkdown";
import type { AttachmentRef } from "@/features/workspaces/components/attachments/types";
import { SquadFilesView } from "./SquadFilesView";
import { DeliverableReadout } from "./DeliverableReadout";
import { deliverableKind } from "../lib/readout";
import type {
  SquadDeliverable,
  SquadPhase,
  SquadPhaseVersion,
  SquadPlan,
  SquadProgress,
  SquadSessionDetail,
} from "../lib/squad-engine";
import type { MomentoParado } from "../lib/session-activity";
import { ReadoutComposto } from "../readout-modules/ReadoutComposto";
import { layoutDoDocumento } from "../studio/lib/documento-do-squad";
import type { HubTab } from "../types";

export function SquadSessionCanvas({
  phases,
  deliverable,
  readoutMarkdown = null,
  deliverableLayout = null,
  running,
  tab,
  error,
  title,
  attachments,
  focusPhaseId,
  plan = null,
  progress = null,
  momento = null,
  versoesDaFase,
}: {
  phases: SquadPhase[];
  /** Roteiro e fase corrente do stream: o andamento da aba Arquivos antes do primeiro
      arquivo ("Fase 1 de 2 · Análise"). Sem eles, a aba só sabe dizer "montando o roteiro". */
  plan?: SquadPlan | null;
  progress?: SquadProgress | null;
  /** A sessão viva parada (pausada ou na fila). */
  momento?: MomentoParado | null;
  deliverable: SquadDeliverable | null;
  /** O readout em markdown do motor, para o squad sem template e sem fase de síntese. */
  readoutMarkdown?: string | null;
  /** As abas escolhidas no Studio (`deliverable_layout`); sem elas, o desenho do template. */
  deliverableLayout?: SquadSessionDetail["deliverable_layout"];
  running: boolean;
  tab: HubTab;
  error: string | null;
  title?: string;
  /** Base local de anexos da sessão, exibida na aba Arquivos. */
  attachments?: AttachmentRef[];
  /** Fase focada externamente (doc em validação num gate). */
  focusPhaseId?: string | null;
  /** As versões do documento de uma fase refeita (aba Arquivos, VER-06). */
  versoesDaFase?: (phaseId: string) => Promise<SquadPhaseVersion[]>;
}) {
  /* A fase de síntese é o readout; sem ela (squad sem template e sem fase `synthesis`,
     22/10), o markdown que o motor mandou no fim da sessão, assinado pelo título dela. */
  const readout =
    [...phases].reverse().find((p) => p.primitive === "synthesis") ??
    (readoutMarkdown && !running ? readoutDoMotor(readoutMarkdown, title) : null);
  return (
    /* A aba Arquivos fica montada nas duas abas, só escondida fora dela: é o que guarda a
       fase selecionada e as pastas abertas na ida e volta. Até 23/10 a árvore deslizava
       pelo `CanvasTreePane` e o entregável entrava como slot dela. */
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div className={tab === "files" ? "flex min-h-0 flex-1 flex-col" : "hidden"} inert={tab !== "files"}>
        <SquadFilesView
          phases={phases}
          deliverable={deliverable}
          running={running}
          plan={plan}
          progress={progress}
          momento={momento}
          error={error}
          title={title}
          attachments={attachments}
          focusPhaseId={focusPhaseId}
          versoesDaFase={versoesDaFase}
        />
      </div>
      {tab === "deliverable" && (
        <ReadoutView
          readout={readout}
          deliverable={deliverable}
          deliverableLayout={deliverableLayout}
          error={error}
          running={running}
        />
      )}
    </div>
  );
}

/** O readout do motor na forma de fase, para o `ReadoutView` desenhar como a síntese. */
function readoutDoMotor(text: string, title: string | undefined): SquadPhase {
  return {
    phase_id: "__readout__",
    name: title?.trim() || "Entregável",
    primitive: "synthesis",
    text,
    contributors: [],
  };
}

function PhaseText({ text }: { text: string }) {
  return <ChatMarkdown content={text} />;
}

function ReadoutView({
  readout,
  deliverable,
  deliverableLayout,
  error,
  running,
}: {
  readout: SquadPhase | null;
  deliverable: SquadDeliverable | null;
  deliverableLayout?: SquadSessionDetail["deliverable_layout"];
  error: string | null;
  running: boolean;
}) {
  // Entregável final NATIVO: quando o motor expõe o JSON da síntese numa forma
  // que reconhecemos, montamos o documento navegável em React (aproveita a
  // estrutura, navega por abas, adapta a linguagem e some com o que ficou sem
  // fonte). Tem prioridade sobre o HTML. Forma desconhecida cai no template.
  /* As abas que o autor escolheu no Studio (22/10): o mesmo `ReadoutComposto` da vista
     Entregável, com o dado da sessão. Só módulos que o registro desenha. Quando a sessão
     traz a forma em `meta.forma` (o motor a copia desde v4_0017), ela vence: é a forma com
     que o dado foi montado, e mudar o squad depois não redesenha sessão antiga. */
  const layoutEscolhido =
    deliverable?.data && deliverableLayout && !deliverable.data.meta?.forma
      ? layoutDoDocumento(deliverableLayout.cabecalho, deliverableLayout.abas)
      : null;
  if (deliverable?.data && layoutEscolhido) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <div className="min-h-0 flex-1">
          <ReadoutComposto data={deliverable.data} layout={layoutEscolhido} />
        </div>
      </div>
    );
  }
  /* Desde 26/10 a forma viaja em `meta.forma` (do PC): com ela o entregável é tela mesmo
     quando a chave do JSON não casa com forma nenhuma; o `DeliverableReadout` monta pela
     forma (`layoutDoEntregavel`). */
  if (deliverable?.data && (deliverableKind(deliverable.data) !== "unknown" || deliverable.data.meta?.forma)) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <div className="min-h-0 flex-1">
          <DeliverableReadout data={deliverable.data} />
        </div>
      </div>
    );
  }

  // Fallback 1: HTML do template do motor (sessões antigas, sem JSON estruturado).
  if (deliverable?.html) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <iframe
          title="Entregável final"
          sandbox=""
          srcDoc={deliverable.html}
          className="min-h-0 w-full flex-1 border-0 bg-white"
        />
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto flex max-w-3xl flex-col gap-4 p-6">
        <Card className="rounded-2xl border-destructive/40 p-6 text-sm text-muted-foreground">
          A sessão falhou: {error}
        </Card>
      </div>
    );
  }

  // Readout em markdown — fallback quando não há entregável HTML estruturado.
  if (readout) {
    return (
      <ScrollArea className="h-full min-h-0">
        <div className="mx-auto flex max-w-3xl flex-col gap-4 p-6">
          <article className="flex w-full flex-col gap-4 rounded-2xl border border-primary/40 bg-card p-8">
            <header className="flex flex-col gap-1.5">
              <p className="flex items-center gap-1.5 text-xs text-primary">
                <Sparkles className="size-3.5" /> Entregável final
              </p>
              <Heading variant="h3" as="h1">
                {readout.name}
              </Heading>
              {readout.contributors.length > 0 && (
                <p className="text-xs text-muted-foreground">{readout.contributors.join(" · ")}</p>
              )}
            </header>
            <PhaseText text={readout.text} />
          </article>
        </div>
      </ScrollArea>
    );
  }

  // Sem entregável ainda: durante o processamento a aba Entregável é o palco
  // (o hub não pula mais pra Arquivos) — spinner + "Processando…" seguram a
  // expectativa aqui enquanto o raciocínio corre no chat.
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
      {running ? (
        <Loader2 className="size-5 animate-spin text-primary" />
      ) : (
        <Sparkles className="size-5 text-muted-foreground" />
      )}
      <p className="text-sm font-medium text-foreground">
        {running ? "Processando…" : "O entregável ainda não está pronto."}
      </p>
      <p className="max-w-xs text-sm text-muted-foreground">
        O raciocínio aparece no chat e os arquivos vão surgindo na aba Arquivos.
      </p>
    </div>
  );
}
