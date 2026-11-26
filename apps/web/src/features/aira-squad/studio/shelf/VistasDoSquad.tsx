import { useMemo, type ReactNode } from "react";
import { ArtifactTree } from "@aira/ui/patterns/artifact-tree";
import { ProcessoDoSquad } from "../../components/SquadExplorerModal";
import type { CelulaDoCliente } from "../../lib/use-comportamentos";
import type { ExpertSquad } from "../../types";
import { ProcessoEmGrade, type AlvoDaCelula } from "../client/ProcessoEmGrade";
import { describePhase, facesByRole, type ModuleFace } from "../compose/page/phase-module";
import { FontesDaWeb, politicaDeFonte } from "../compose/sections/BuscaNaWebDoSquad";
import { buscaNaWeb } from "../compose/sections/BuscaNaWebToggle";
import { templateDaForma } from "../lib/templates";
import type { StudioAgent, StudioRecipe, StudioSquad } from "../lib/studio-types";
import { fasesEmOrdem } from "../plan/plan-summary";

/**
 * As vistas do squad aberto, que a coluna do segundo nível escolhe: **Squad**, a ficha;
 * **Processos**, a grade agentes × fases com o processo fase a fase embaixo; e
 * **Entregável**, o conteúdo do diálogo do card na página. Nasceram na aba do cliente
 * (`ClientSquadsView`, 23/10) e no mesmo dia foram para a aba Squads do Squad Studio
 * (`ComposeView`): as duas colunas navegam igual, e o que muda é a versão do processo,
 * a do cliente numa, a do acervo na outra.
 */
export type VistaDoSquad = "squad" | "processos" | "entregavel";

export const VISTAS_DO_SQUAD: { id: VistaDoSquad; rotulo: string }[] = [
  { id: "squad", rotulo: "Squad" },
  { id: "processos", rotulo: "Processos" },
  { id: "entregavel", rotulo: "Entregável" },
];

export const rotuloDaVista = (vista: VistaDoSquad) => VISTAS_DO_SQUAD.find((v) => v.id === vista)?.rotulo ?? "";

/** A árvore da coluna do squad aberto: uma linha por vista, a acesa é a da ficha. */
export function NavegacaoDoSquad({
  vista,
  onVista,
}: {
  vista: VistaDoSquad;
  onVista: (vista: VistaDoSquad) => void;
}) {
  return (
    <ArtifactTree
      mode="navigate"
      size="xs"
      selectedId={vista}
      /* `source` é o que torna a linha ativável na árvore. */
      nodes={VISTAS_DO_SQUAD.map((v) => ({ id: v.id, name: v.rotulo, kind: "file" as const, source: v.id }))}
      onActivate={(node) => onVista(node.source as VistaDoSquad)}
    />
  );
}

/** A vista Entregável: o nome e a descrição do template, e o documento desenhado. */
export function EntregavelNaPagina({
  squad,
  entregavelDesenhado,
}: {
  squad: ExpertSquad;
  /** O bloco 4 do Workflows (`DeliverableSummary`); ausente = sem forma declarada. */
  entregavelDesenhado?: ReactNode;
}) {
  const template = templateDaForma(squad.deliverable?.form);
  return (
    <section className="flex min-w-0 flex-col gap-4" aria-label="Entregável">
      {template && (
        <div className="flex flex-col gap-1">
          <h3 className="text-body font-medium text-foreground">{template.nome}</h3>
          {template.descricao && <p className="text-small text-muted-foreground">{template.descricao}</p>}
        </div>
      )}
      {entregavelDesenhado ?? (
        <p className="text-small text-muted-foreground">Sem forma declarada: a sessão entrega o texto da síntese.</p>
      )}
    </section>
  );
}

/**
 * A vista Processos: a grade agentes × fases (`ProcessoEmGrade`), a busca na web do
 * squad e, embaixo, o processo fase a fase. Com `celulaDe` a grade é a do cliente, com a
 * versão dele em cada célula; sem, é a do acervo, e o clique na célula vai aonde
 * `onEditar` mandar (no Squad Studio, o Workflows).
 */
export function ProcessosDoSquad({
  squad,
  ficha,
  recipe,
  agentes,
  nomeDoCliente,
  celulaDe,
  onEditar,
  gestoDoClique,
}: {
  squad: StudioSquad;
  /** A ficha do squad (`studioSquadToExpertSquad`), para o processo fase a fase. */
  ficha: ExpertSquad;
  recipe: StudioRecipe | null;
  agentes: readonly StudioAgent[];
  nomeDoCliente?: string;
  celulaDe?: (faseId: string, face: ModuleFace) => CelulaDoCliente;
  onEditar: (alvo: AlvoDaCelula) => void;
  /** O rodapé do cartão da célula de agente, quando o clique não é o do cliente. */
  gestoDoClique?: string;
}) {
  const agentsBySlug = useMemo(() => new Map(agentes.map((a) => [a.slug, a])), [agentes]);
  const occupants = useMemo(() => facesByRole(squad, agentsBySlug), [squad, agentsBySlug]);
  const fases = useMemo(() => (recipe ? fasesEmOrdem(recipe) : []), [recipe]);
  const resumoDasFases = useMemo(
    () =>
      recipe
        ? fases.map((phase, i) => describePhase({ phase, index: i + 1, roles: recipe.roles, squad, agentsBySlug }))
        : [],
    [fases, recipe, squad, agentsBySlug],
  );

  return (
    <>
      <section className="flex min-w-0 flex-col" aria-label="Processo">
        {recipe && fases.length > 0 ? (
          <ProcessoEmGrade
            fases={fases}
            resumoDasFases={resumoDasFases}
            roles={recipe.roles}
            occupants={occupants}
            orchestratorTitle={squad.orchestratorTitle}
            nomeDoCliente={nomeDoCliente}
            celulaDe={celulaDe}
            onEditar={onEditar}
            gestoDoClique={gestoDoClique}
          />
        ) : (
          <p className="text-small text-muted-foreground">Este squad ainda não tem processo.</p>
        )}
        {/* A busca na web do squad, só leitura (spec 2026-10-19 §10.4.1): quantas
            fases buscam, os sites de pesquisa e se cita a URL. Vazia, some. */}
        <div className="mt-3">
          <FontesDaWeb politica={politicaDeFonte(squad)} fasesQueBuscam={fases.filter((f) => buscaNaWeb(f.spec)).length} />
        </div>
      </section>
      {/* Sob a grade, o processo fase a fase, o mesmo da vista Squad (23/10). */}
      <ProcessoDoSquad fases={ficha.phases} />
    </>
  );
}
