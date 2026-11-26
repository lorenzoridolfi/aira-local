import { useState } from "react";
import { Button } from "@aira/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@aira/ui/components/dialog";
import { Label } from "@aira/ui/components/label";
import {
  componentesMostrados,
  componentesQueSoEleTraz,
  componentesQueTraz,
  listarNomes,
  ordenarParaAssento,
} from "../../lib/agentes-e-componentes";
import { loadModulosCorpus } from "../../lib/modulos";
import type {
  StudioAgent,
  StudioPhase,
  StudioRecipeRole,
  StudioSquad,
} from "../../lib/studio-types";
import { AgentPickList } from "./AgentPickList";

/** Quem sai, e de que assento. */
export interface TrocaAlvo {
  roleId: string;
  agentSlug: string;
}

/**
 * Substituir é UMA ação (§6.3 do PRD de 01/09) e o alcance dela se lê ANTES de
 * confirmar (§8.1): trocar num processo de oito fases não pode exigir lembrar
 * em quantas se mexeu.
 *
 * Mora aqui, e não no `CastSection`, desde 2026-09-04: o cartão da raia no
 * canvas ganhou o MESMO menu ⋮ da linha do elenco ("traga o moreButton no
 * hover, o mesmo que está presente no card ao lado"), e duas superfícies que
 * escrevem a mesma coisa não podem ter dois dialogs — o dia em que uma delas
 * ganhasse o alcance e a outra não, o alcance viraria detalhe de tela.
 *
 * Quem entra assume o assento: `member.role` não muda, então o dossiê e as
 * fases que citam o assento ficam onde estavam.
 *
 * O alcance tem duas partes desde 23/09: as fases que citam o assento (como
 * sempre) e os COMPONENTES do entregável que ficam sem ninguém quando este
 * agente sai (`componentesQueSoEleTraz`). Quem os repõe vem no topo da lista,
 * e cada linha diz o que traz. Era um `<select>` nativo, sem lugar para nada
 * disso: a pessoa trocava o avaliador crítico e só descobria na revisão que
 * "Riscos por oportunidade" tinha ficado órfão.
 */
export function ReplaceAgentDialog({
  alvo,
  squad,
  roles,
  template,
  agents,
  phases,
  onChange,
  onClose,
}: {
  /** `null` fecha — o dialog é controlado por quem abriu o menu. */
  alvo: TrocaAlvo | null;
  squad: StudioSquad;
  /** Os assentos do processo, para ordenar a lista pela afinidade com o
      assento de quem sai. */
  roles: StudioRecipeRole[];
  /** O template do entregável (`templateDoSquad`), para saber o que a mesa
      mostra e o que se perde. */
  template: string | null;
  agents: StudioAgent[];
  /** Fases da receita, para dizer o alcance da troca. */
  phases: StudioPhase[];
  onChange: (updater: (atual: StudioSquad) => StudioSquad) => void;
  onClose: () => void;
}) {
  const [entra, setEntra] = useState("");

  const fechar = () => {
    setEntra("");
    onClose();
  };

  const substituir = () => {
    if (!alvo || !entra) return;
    onChange((s) => ({
      ...s,
      members: s.members.map((m) =>
        m.role === alvo.roleId && m.agentSlug === alvo.agentSlug
          ? { ...m, agentSlug: entra }
          : m,
      ),
    }));
    fechar();
  };

  return (
    <Dialog open={alvo !== null} onOpenChange={(open) => { if (!open) fechar(); }}>
      <DialogContent className="max-w-md">
        {alvo &&
          (() => {
            const sai = agents.find((a) => a.slug === alvo.agentSlug);
            const nomeSai = sai?.name ?? alvo.agentSlug;
            /* `["all"]` conta: é "todo o elenco", e o assento está nele. */
            const fases = [...phases]
              .sort((a, b) => a.ordinal - b.ordinal)
              .filter(
                (p) =>
                  p.spec.participants.includes(alvo.roleId) ||
                  p.spec.participants.includes("all"),
              );
            const jaNoAssento = new Set(
              squad.members.filter((m) => m.role === alvo.roleId).map((m) => m.agentSlug),
            );

            const corpus = loadModulosCorpus();
            const mostrados = componentesMostrados(squad, template, corpus);
            const perdidos = componentesQueSoEleTraz(squad, template, agents, corpus, alvo.agentSlug);
            const slugsPerdidos = perdidos.map((m) => m.slug);
            const candidatos = agents.filter((a) => !jaNoAssento.has(a.slug));
            /* Quem repõe: traz pelo menos um dos que se perdem. */
            const repoem = new Set(
              candidatos
                .filter((a) => componentesQueTraz(a, slugsPerdidos, corpus).length > 0)
                .map((a) => a.slug),
            );
            const assento = roles.find((r) => r.roleId === alvo.roleId) ?? null;
            const lista = ordenarParaAssento(candidatos, assento, repoem);
            const meta = (a: StudioAgent) => {
              if (repoem.has(a.slug)) {
                return `Repõe ${listarNomes(componentesQueTraz(a, slugsPerdidos, corpus).map((m) => m.nome))}`;
              }
              const traz = componentesQueTraz(a, mostrados, corpus);
              return traz.length > 0 ? `Traz ${listarNomes(traz.map((m) => m.nome))}` : null;
            };

            return (
              <>
                <DialogHeader>
                  <DialogTitle>Substituir {nomeSai}</DialogTitle>
                  <DialogDescription>
                    Quem entrar assume o assento — o dossiê e as fases ficam.
                  </DialogDescription>
                </DialogHeader>
                <div className="grid gap-3">
                  {/* O que se perde vem ANTES da lista: é o que muda a escolha.
                      `text-warning` é o token do estado pendente (resumo do
                      bloco do plano), e não do erro: a troca continua válida,
                      o entregável é que fica com um componente a menos. */}
                  {perdidos.length > 0 && (
                    <p className="text-caption text-warning">
                      Sem {nomeSai}, {listarNomes(perdidos.map((m) => m.nome))}{" "}
                      {perdidos.length === 1 ? "fica" : "ficam"} sem ninguém.
                    </p>
                  )}
                  <div className="grid gap-1.5">
                    <Label>Quem entra no lugar</Label>
                    <AgentPickList
                      agents={lista}
                      meta={meta}
                      selecionado={entra || null}
                      vazio="Todos os agentes da biblioteca já estão neste assento."
                      onPick={(a) => setEntra(a.slug)}
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {fases.length > 0
                      ? `A troca alcança ${fases.length === 1 ? "a fase" : "as fases"}: ${fases
                          .map((p) => p.spec.name || `fase ${p.phaseId}`)
                          .join(", ")}.`
                      : "Nenhuma fase cita este assento ainda."}
                  </p>
                </div>
                <DialogFooter>
                  <Button variant="outline" size="sm" onClick={fechar}>
                    Cancelar
                  </Button>
                  <Button size="sm" disabled={!entra} onClick={substituir}>
                    Substituir
                  </Button>
                </DialogFooter>
              </>
            );
          })()}
      </DialogContent>
    </Dialog>
  );
}
