import { useMemo, useState } from "react";
import { useNavigate } from "react-router";

import { toast } from "sonner";
import { Badge } from "@aira/ui/components/badge";
import { Button } from "@aira/ui/components/button";
import { PencilSparkles } from "@/components/icons/pencil-sparkles";
import { useConfirm } from "@/hooks/use-confirm";
import { cn } from "@/lib/utils";
import { copiaAtualizada, originalMudou } from "../lib/copia-do-cliente";
import {
  AcoesDeAutoria,
  EntregavelDoSquad,
  MesaDoSquad,
  mesaDoSquad,
} from "../../components/SquadExplorerModal";
import type { Expert } from "../../types";
import { DETAIL_FRAME } from "../../lib/catalog-card";
import { CELULA_VAZIA, useComportamentos } from "../../lib/use-comportamentos";
import { politicaDeFonte } from "../compose/sections/BuscaNaWebDoSquad";
import { DeliverableSummary } from "../deliverable/DeliverableSummary";
import { loadModulosCorpus } from "../lib/modulos";
import { recipeBySlug, useStudioStore } from "../lib/studio-store";
import { studioSquadToExpertSquad } from "../lib/studio-to-vitrine";
import type { StudioSquad } from "../lib/studio-types";
import { useDuplicateSquad } from "../lib/use-duplicate-squad";
import type { GestosDoSquad } from "../shelf/ArvoreDeSquads";
import { EntregavelNaPagina, ProcessosDoSquad, type VistaDoSquad } from "../shelf/VistasDoSquad";
import { studioPath } from "../studio-routes";
import { CelulaDoClienteDialog } from "./DialogosDaCelula";
import { GESTO_DO_WORKFLOWS, type AlvoDaCelula } from "./ProcessoEmGrade";
import { RECURSOS_DA_CAMADA } from "./recursos-da-camada";

/** A vista da ficha que a coluna do squad aberto escolhe (`VistasDoSquad`). */
export type { VistaDoSquad };

/**
 * A ficha do squad PARA O CLIENTE (spec 2026-10-19 §10.2): o nome, o processo em grade
 * (`ProcessoEmGrade`), agentes nas linhas e fases nas colunas, e o Entregável
 * (`EntregavelDoSquad`, o mesmo bloco da ficha do acervo), cada um na sua vista (abaixo).
 * A célula de cada agente tem a versão do cliente das duas coisas
 * que a fase configura por agente no Workflows (§10.7, revisto em 21/10): o rosto abre
 * um popup com a tarefa e a busca na web (`DialogosDaCelula`, um só desde 23/10),
 * gravadas por squad, fase, agente e cliente (`useComportamentos`).
 *
 * A linha do nome é a da ficha do acervo (21/10): os ícones de autoria (Arquivar ·
 * Excluir · Duplicar, `AcoesDeAutoria`, só com os `gestos` de quem cria squad) e o
 * Editar Workflow, que leva ao Workflows do squad NO CONTEXTO DO CLIENTE (22/10, spec
 * `2026-10-22-copia-do-cliente-design.md`): a primeira gravação lá cria a cópia do
 * cliente, e daí em diante esta ficha é a da cópia, com o selo, o aviso de que o
 * original mudou e o Voltar ao original. Até então o botão abria o squad do acervo, e
 * editar "para o Bradesco" mudava o squad de todos os clientes. As duas fichas são do mesmo squad e
 * o leitor passa de uma para a outra no mesmo Studio: a cabeça é uma, o corpo muda.
 * A descrição fica aberta, em prosa, na vista Squad, como no acervo, e some nas outras,
 * sem dica (23/10; de 20/10 até então ela morava no ⓘ ao lado do nome). "Editar conteúdo" (nome e
 * descrição) ficou só no acervo, porque edita o campo em linha, e aqui não há campo.
 *
 * O processo não se edita aqui, nem pelo mjv-admin, desde 20/10. Até então o painel do
 * Workflows montado nesta vista gravava `recipe/update` direto na loja: o interruptor
 * parecia mexer só no cliente e mudava o squad, e desligar quem traz um componente na
 * fase que o alimenta deixa o entregável sem quem o gere (guarda 3 de `graph.py`). O
 * Workflows tem a validação (`use-studio-draft`) e o Publicar; esta vista não tinha
 * nenhum dos dois.
 *
 * As regras do cliente para o agente, que valiam em toda fase e em todo squad (a camada
 * `?agent=`, 19/10), saíram da ficha no mesmo dia: herança atravessando squads não
 * combina com o comportamento livre por fase, e o que estava gravado virou cópia em
 * cada fase em que o agente participa.
 *
 * Três vistas desde 23/10, que a coluna do squad aberto escolhe (`ClientSquadsView`):
 * **Squad**, a ficha como a do acervo (a descrição, os cards da mesa e o card do
 * Entregável); **Processos**, a grade agentes × fases com o processo fase a fase
 * embaixo; e **Entregável**, o conteúdo do diálogo do card na página. A cabeça, com o
 * nome, as ações e o aviso da cópia, é a mesma nas três.
 */
export function FichaDoSquadParaOCliente({
  tenantId,
  nomeDoCliente,
  squad,
  gestos,
  vista = "squad",
  experts = [],
}: {
  tenantId: string;
  nomeDoCliente: string;
  squad: StudioSquad;
  /** Arquivar e excluir, os do `ComposeView`; presentes só para quem cria squad, e com
      eles vem o Duplicar. Ausentes, a linha do nome fica só com o Editar Workflow. */
  gestos?: GestosDoSquad;
  vista?: VistaDoSquad;
  /** O pool de experts dos cards da mesa, na vista Squad. */
  experts?: readonly Expert[];
}) {
  const { state, dispatch } = useStudioStore();
  /* Os agentes como o cliente os vê, com a cópia dele no lugar do acervo: a aba monta a
     loja por `StudioVistaProvider` (23/10). */
  const agentes = state.agents;
  const recipe = recipeBySlug(state, squad.recipeSlug);
  /* A ficha do acervo para o bloco Entregável: a mesma conversão que a aba Squads faz,
     com a receita, que é quem traz a forma do entregável. */
  const fichaDoAcervo = useMemo(
    () => studioSquadToExpertSquad(squad, recipe, agentes),
    [squad, recipe, agentes],
  );
  const mesa = useMemo(() => mesaDoSquad(fichaDoAcervo, experts), [fichaDoAcervo, experts]);
  /* O entregável desenhado (o bloco 4 do Workflows): o card da vista Squad o abre num
     diálogo, e a vista Entregável o mostra na página. */
  const entregavelDesenhado = recipe ? (
    <DeliverableSummary squad={squad} recipe={recipe} corpus={loadModulosCorpus()} />
  ) : undefined;
  const duplicar = useDuplicateSquad();

  const navigate = useNavigate();
  const confirm = useConfirm();
  const ehCopia = squad.doCliente === tenantId;
  const original = ehCopia ? (state.squads.find((s) => s.slug === squad.originSlug) ?? null) : null;
  const mudouNoOriginal = ehCopia && originalMudou(state, squad);

  /* O Editar Workflow vale para quem vê esta aba, mjv-admin e mjv-member (spec 2026-10-22
     cópia do cliente, §2.3): no contexto do cliente ele edita a cópia, nunca o acervo. A
     cópia abre direto; o squad do acervo abre com `?cliente=`, e a primeira gravação lá
     cria a cópia. */
  const abrirWorkflow = () =>
    navigate(
      ehCopia
        ? studioPath(squad.slug, "workflows")
        : `${studioPath(squad.slug, "workflows")}?cliente=${encodeURIComponent(tenantId)}`,
    );

  const atualizarDoOriginal = async () => {
    const ok = await confirm({
      title: "Atualizar do original?",
      description: `A personalização de ${nomeDoCliente} dá lugar ao squad do acervo como ele está hoje. As mudanças feitas para ${nomeDoCliente} se perdem.`,
      confirmLabel: "Atualizar",
      tone: "destructive",
    });
    if (!ok) return;
    const nova = copiaAtualizada(state, squad);
    if (!nova) return;
    dispatch({ type: "squad/update", squad: nova.squad, savedAt: new Date().toISOString() });
    dispatch({ type: "recipe/update", recipe: nova.recipe });
    toast.success("Squad atualizado do original");
  };

  const voltarAoOriginal = async () => {
    const ok = await confirm({
      title: "Voltar ao original?",
      description: `${nomeDoCliente} passa a usar o squad do acervo, e a personalização sai. As mudanças feitas para ${nomeDoCliente} se perdem.`,
      confirmLabel: "Voltar ao original",
      tone: "destructive",
    });
    if (!ok) return;
    dispatch({ type: "squad/remove", slug: squad.slug });
    toast.success("Personalização desfeita", {
      description: `${nomeDoCliente} volta a usar o squad do acervo.`,
    });
    navigate(studioPath(squad.originSlug ?? null, "client"));
  };

  /* A tarefa e a busca do cliente seguem chaveadas pelo squad do ACERVO (spec §4, fora
     da fase 1): a cópia lê as mesmas células que o original lia. */
  /* A v4 ainda não guarda a célula do cliente (`recursos-da-camada.ts`): sem ela a grade
     não busca nada, e o clique na célula abre o Workflows, como na ficha do acervo. */
  const comCelulas = RECURSOS_DA_CAMADA.comportamentos;
  const comportamentos = useComportamentos(
    comCelulas ? tenantId : null,
    squad.originSlug && ehCopia ? squad.originSlug : squad.slug,
  );
  const [celulaAberta, setCelulaAberta] = useState<AlvoDaCelula | null>(null);

  return (
    <div className={cn(DETAIL_FRAME, "flex min-w-0 flex-col gap-6")}>
      <header className="flex items-center gap-3">
        <span className="flex min-w-0 flex-1 items-center gap-1.5">
          <h2 className="min-w-0 truncate text-body font-medium text-foreground">{squad.name}</h2>
          {ehCopia && (
            <Badge className="shrink-0">
              Personalizado para {nomeDoCliente}
            </Badge>
          )}
        </span>
        <div className="flex shrink-0 items-center gap-2">
          {/* Arquivar, excluir e duplicar são do squad do acervo. A cópia sai pelo
              Voltar ao original, logo abaixo. */}
          {gestos && !ehCopia && (
            <AcoesDeAutoria
              onArchive={() => gestos.arquivar(squad)}
              onDelete={() => gestos.excluir(squad)}
              onDuplicate={() => duplicar(squad)}
            />
          )}
          <Button size="xs" variant="secondary" onClick={abrirWorkflow}>
            <PencilSparkles />
            Editar Workflow
          </Button>
        </div>
      </header>

      {ehCopia && (
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border px-3 py-2 text-small text-muted-foreground">
          <span className="min-w-0 flex-1">
            {mudouNoOriginal
              ? `O original, ${original?.name ?? squad.originSlug}, mudou depois desta personalização.`
              : `Personalização de ${original?.name ?? squad.originSlug} para ${nomeDoCliente}. O squad do acervo segue como está.`}
          </span>
          {mudouNoOriginal && (
            <Button size="xs" variant="secondary" onClick={() => void atualizarDoOriginal()}>
              Atualizar do original
            </Button>
          )}
          <Button size="xs" variant="ghost" onClick={() => void voltarAoOriginal()}>
            Voltar ao original
          </Button>
        </div>
      )}

      {vista === "squad" ? (
        <>
          {/* A vista Squad é a ficha do acervo: a descrição aberta sob o nome, a mesa em
              cards e o Entregável (as peças do `SquadExplorerBody`). O processo fase a
              fase fica só em Processos (23/10). */}
          {squad.description?.trim() && <p className="text-sm text-muted-foreground">{squad.description}</p>}
          <MesaDoSquad squad={fichaDoAcervo} mesa={mesa} />
          {/* O card do template abre o bloco 4 do Workflows num diálogo, como na aba Squads. */}
          <EntregavelDoSquad squad={fichaDoAcervo} entregavelDesenhado={entregavelDesenhado} />
        </>
      ) : vista === "entregavel" ? (
        /* O conteúdo do diálogo do card do Entregável, na página (23/10). */
        <EntregavelNaPagina squad={fichaDoAcervo} entregavelDesenhado={entregavelDesenhado} />
      ) : (
        /* A grade com a versão do cliente em cada célula. */
        <ProcessosDoSquad
          squad={squad}
          ficha={fichaDoAcervo}
          recipe={recipe}
          agentes={agentes}
          nomeDoCliente={nomeDoCliente}
          celulaDe={comCelulas ? (faseId, face) => comportamentos.de(faseId, face.slug) : undefined}
          onEditar={comCelulas ? setCelulaAberta : abrirWorkflow}
          gestoDoClique={comCelulas ? undefined : GESTO_DO_WORKFLOWS}
        />
      )}

      <CelulaDoClienteDialog
        alvo={comCelulas ? celulaAberta : null}
        cliente={nomeDoCliente}
        celula={celulaAberta ? comportamentos.de(celulaAberta.faseId, celulaAberta.face.slug) : CELULA_VAZIA}
        sites={politicaDeFonte(squad).domains}
        onSalvar={(mudanca) =>
          celulaAberta
            ? comportamentos.gravar(celulaAberta.faseId, celulaAberta.face.slug, mudanca)
            : Promise.resolve(false)
        }
        onClose={() => setCelulaAberta(null)}
      />
    </div>
  );
}
